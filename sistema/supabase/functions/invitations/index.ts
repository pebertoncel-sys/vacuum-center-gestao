// POST /functions/v1/invitations
// Ações administrativas sobre convites (exige users.manage):
//   { action: "create", email, full_name, role, customer_id?, is_sector_lead? }
//   { action: "resend", invitation_id }
//   { action: "revoke", invitation_id }

import { EMAIL_RE, HttpError, UUID_RE, fromDbError, handler, json, requireString } from '../_shared/http.ts';
import { admin, audit, getSetting, requirePermission } from '../_shared/supabase.ts';
import { generateToken, sha256Hex } from '../_shared/tokens.ts';
import { inviteEmail, sendMail } from '../_shared/mail.ts';
import { ROLES } from '../_shared/roles.ts';


async function deliver(inv: { id: string; email: string; full_name: string; role: string; expires_at: string }, token: string) {
  const baseUrl = await getSetting<string>('app.public_url', Deno.env.get('APP_PUBLIC_URL') ?? 'http://localhost:5173');
  const link = `${baseUrl.replace(/\/$/, '')}/cadastro-funcionario?token=${encodeURIComponent(token)}`;
  const mail = inviteEmail({ name: inv.full_name, role: inv.role, link, expiresAt: inv.expires_at });
  const result = await sendMail(inv.email, mail.subject, mail.html, mail.text);
  await admin.rpc('mark_invitation_sent', {
    p_invitation_id: inv.id,
    p_ok: result.ok,
    p_error: result.ok ? null : result.error,
  });
  // O e-mail não saiu: quem convidou recebe o link para entregar por outro meio. Só nesta resposta; o banco guarda apenas a impressão dele.
  return { ...result, link: result.ok ? undefined : link };
}

Deno.serve(
  handler(async (req, body) => {
    const access = await requirePermission(req, 'users.manage');
    const actor = access.profile.id;
    const action = body.action;

    if (action === 'create') {
      const email = requireString(body, 'email', { max: 254 }).toLowerCase();
      const fullName = requireString(body, 'full_name', { min: 2, max: 120 });
      const role = requireString(body, 'role');
      const customerId = typeof body.customer_id === 'string' ? body.customer_id : null;

      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'E-mail inválido');
      if (!ROLES.includes(role)) throw new HttpError(400, 'Papel inválido');
      if (role === 'cliente' && (!customerId || !UUID_RE.test(customerId))) {
        throw new HttpError(400, 'Selecione o cliente vinculado ao acesso do portal');
      }

      const token = generateToken();
      const { data: inv, error } = await admin.rpc('create_invitation', {
        p_actor: actor,
        p_email: email,
        p_full_name: fullName,
        p_role: role,
        p_customer_id: customerId,
        p_token_hash: await sha256Hex(token),
      });
      if (error) throw fromDbError(error);

      // Chefe do setor: o perfil criado no aceite do convite já nasce chefe
      if (body.is_sector_lead === true && role !== 'cliente') {
        const { error: leadError } = await admin.from('invitations').update({ is_sector_lead: true }).eq('id', inv.id);
        if (leadError) throw fromDbError(leadError);
      }

      const sent = await deliver(inv, token);
      await audit(actor, 'invite.create', 'invitations', inv.id, { email, role, delivered: sent.ok, link_exibido: !sent.ok });
      return json(req, 201, {
        id: inv.id,
        status: sent.ok ? 'SENT' : 'FAILED',
        link: sent.link,
        message: sent.ok
          ? `Convite enviado para ${email}.`
          : `Convite criado, mas o e-mail não foi enviado: ${sent.ok ? '' : sent.error}`,
      });
    }

    if (action === 'resend' || action === 'revoke') {
      const id = requireString(body, 'invitation_id');
      if (!UUID_RE.test(id)) throw new HttpError(400, 'Identificador inválido');

      if (action === 'revoke') {
        const { error } = await admin.rpc('revoke_invitation', { p_actor: actor, p_invitation_id: id });
        if (error) throw fromDbError(error);
        await audit(actor, 'invite.revoke', 'invitations', id);
        return json(req, 200, { message: 'Convite revogado. O link deixou de funcionar.' });
      }

      // Reenvio: novo token invalida o anterior
      const token = generateToken();
      const { data: inv, error } = await admin.rpc('rotate_invitation_token', {
        p_actor: actor,
        p_invitation_id: id,
        p_token_hash: await sha256Hex(token),
      });
      if (error) throw fromDbError(error);
      const sent = await deliver(inv, token);
      await audit(actor, 'invite.resend', 'invitations', id, { delivered: sent.ok, link_exibido: !sent.ok });
      return json(req, 200, {
        status: sent.ok ? 'SENT' : 'FAILED',
        link: sent.link,
        message: sent.ok ? 'Novo link enviado; o anterior foi invalidado.' : `Falha no envio: ${sent.ok ? '' : sent.error}`,
      });
    }

    throw new HttpError(400, 'Ação desconhecida');
  }),
);
