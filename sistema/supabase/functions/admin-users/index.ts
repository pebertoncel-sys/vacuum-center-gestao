// POST /functions/v1/admin-users  (exige users.manage)
//   { action: "approve" | "suspend" | "reactivate" | "archive" | "restore", user_id, reason? }
//   { action: "change_role", user_id, role, customer_id?, is_sector_lead? }
//
// Além de mudar o status no banco, bloqueia/desbloqueia o login no Supabase
// Auth (ban), impedindo novos logins e a renovação de tokens.
// Ordem pensada para falhar de forma segura:
//   - ações que BLOQUEIAM: bloqueia no Auth primeiro, depois grava no banco;
//   - ações que LIBERAM:   grava no banco primeiro, depois libera no Auth.

import { HttpError, UUID_RE, fromDbError, handler, json, requireString } from '../_shared/http.ts';
import { admin, requirePermission } from '../_shared/supabase.ts';
import { ROLES } from '../_shared/roles.ts';

const BLOCKING = new Set(['suspend', 'archive']);
const UNBLOCKING = new Set(['approve', 'reactivate', 'restore']);
const BAN_FOREVER = '876000h'; // ~100 anos

const MESSAGES: Record<string, string> = {
  approve: 'Cadastro aprovado. O usuário já pode acessar o sistema.',
  suspend: 'Acesso suspenso. O usuário não consegue mais entrar.',
  reactivate: 'Acesso reativado.',
  archive: 'Usuário arquivado. O histórico foi preservado e pode ser restaurado.',
  restore: 'Usuário restaurado com acesso ativo.',
  change_role: 'Papel atualizado. As novas permissões valem a partir da próxima ação do usuário.',
};

async function setBan(userId: string, banned: boolean) {
  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: banned ? BAN_FOREVER : 'none',
  });
  if (error) {
    console.error('ban', error);
    throw new HttpError(502, 'Falha ao atualizar o bloqueio de login. Nenhuma alteração foi aplicada.');
  }
}

Deno.serve(
  handler(async (req, body) => {
    const access = await requirePermission(req, 'users.manage');
    const action = requireString(body, 'action');
    const userId = requireString(body, 'user_id');
    if (!UUID_RE.test(userId)) throw new HttpError(400, 'Identificador inválido');
    if (!(action in MESSAGES)) throw new HttpError(400, 'Ação desconhecida');

    const role = typeof body.role === 'string' ? body.role : null;
    if (action === 'change_role' && (!role || !ROLES.includes(role))) throw new HttpError(400, 'Papel inválido');
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : null;
    const customerId = typeof body.customer_id === 'string' && UUID_RE.test(body.customer_id) ? body.customer_id : null;

    if (BLOCKING.has(action)) await setBan(userId, true);

    const { data: profile, error } = await admin.rpc('admin_apply_user_change', {
      p_actor: access.profile.id,
      p_user: userId,
      p_action: action,
      p_role: role,
      p_reason: reason,
      p_customer_id: customerId,
    });

    if (error) {
      // Desfaz o bloqueio se o banco recusou a transição
      if (BLOCKING.has(action)) {
        const { data: current } = await admin.from('profiles').select('status').eq('id', userId).maybeSingle();
        if (current?.status === 'ACTIVE' || current?.status === 'PENDING') await setBan(userId, false);
      }
      throw fromDbError(error);
    }

    if (UNBLOCKING.has(action)) await setBan(userId, false);

    // Chefe do setor: gravado depois da troca de setor (usuário do portal nunca é chefe)
    if (action === 'change_role' && typeof body.is_sector_lead === 'boolean') {
      const { data: led, error: leadError } = await admin.rpc('set_sector_lead', {
        p_actor: access.profile.id,
        p_user: userId,
        p_lead: role === 'cliente' ? false : body.is_sector_lead,
      });
      if (leadError) throw fromDbError(leadError);
      return json(req, 200, { profile: led, message: MESSAGES[action] });
    }

    return json(req, 200, { profile, message: MESSAGES[action] });
  }),
);
