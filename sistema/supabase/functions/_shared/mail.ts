import nodemailer from 'npm:nodemailer@6.9.16';
import { getSetting } from './supabase.ts';

// Observação: as Edge Functions do Supabase bloqueiam saída nas portas 25 e
// 587. Use SMTPS na porta 465 ou um provedor com API HTTP.

export type MailResult = { ok: true } | { ok: false; error: string };

const ROLE_LABEL: Record<string, string> = {
  admin: 'Administração',
  producao: 'Produção',
  estoque: 'Estoque e Ferramental',
  vendas: 'Pedidos e Vendas',
  manutencao: 'Manutenção e Suporte Técnico',
  cliente: 'Portal do Pedido',
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export async function sendMail(to: string, subject: string, html: string, text: string): Promise<MailResult> {
  const host = await getSetting<string>('smtp.host', '');
  const port = await getSetting<number>('smtp.port', 465);
  const user = await getSetting<string>('smtp.username', '');
  const fromEmail = await getSetting<string>('smtp.from_email', '');
  const fromName = await getSetting<string>('smtp.from_name', 'Vacuum Center');
  const pass = Deno.env.get('SMTP_PASSWORD') ?? '';

  if (!host || !user || !pass || !fromEmail) {
    // Somente desenvolvimento local: com DEV_LOG_MAIL=true o e-mail é impresso no
    // terminal das funções (inclui o link do convite) em vez de enviado.
    // Nunca defina DEV_LOG_MAIL em produção.
    if (Deno.env.get('DEV_LOG_MAIL') === 'true') {
      console.log(`\n=== [DEV_LOG_MAIL] E-mail para ${to} ===\nAssunto: ${subject}\n\n${text}\n=== fim ===\n`);
      return { ok: true };
    }
    return { ok: false, error: 'SMTP não configurado (Administração > Configurações e secret SMTP_PASSWORD)' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      requireTLS: true,
      tls: { minVersion: 'TLSv1.2' },
    });
    await transporter.sendMail({ from: `"${fromName}" <${fromEmail}>`, to, subject, html, text });
    return { ok: true };
  } catch (e) {
    console.error('Falha SMTP', e);
    const erro = e instanceof Error ? e.message : 'Falha no envio';
    // 535: o servidor de e-mail recusou a senha de quem envia (não tem a ver com o destinatário).
    if (/\b535\b|Invalid login/i.test(erro)) return { ok: false, error: `O e-mail que envia os convites (${user}) recusou a senha. Gere uma senha de app nova e configure o envio de novo.` };
    return { ok: false, error: erro };
  }
}

export function inviteEmail(opts: { name: string; role: string; link: string; expiresAt: string }) {
  const expires = new Date(opts.expiresAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const sector = ROLE_LABEL[opts.role] ?? opts.role;
  const subject = 'Convite de acesso — Vacuum Center Gestão Industrial';
  const text =
    `Olá, ${opts.name}.\n\nVocê foi convidado(a) para acessar o sistema de Gestão Industrial da Vacuum Center ` +
    `(setor: ${sector}).\n\nConclua seu cadastro pelo link abaixo (uso único, válido até ${expires}):\n${opts.link}\n\n` +
    `Se você não esperava este convite, ignore este e-mail.`;
  const html = `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#1f2937;background:#f3f4f6;padding:24px">
  <table role="presentation" width="100%" style="max-width:560px;margin:auto;background:#fff;border-radius:8px;padding:32px">
    <tr><td>
      <p style="font-size:13px;letter-spacing:.08em;color:#b45309;font-weight:bold;margin:0">VACUUM CENTER</p>
      <h1 style="font-size:20px;margin:8px 0 16px">Convite de acesso</h1>
      <p>Olá, ${escapeHtml(opts.name)}.</p>
      <p>Você foi convidado(a) para acessar o sistema de Gestão Industrial no setor <strong>${escapeHtml(sector)}</strong>.</p>
      <p style="margin:24px 0"><a href="${escapeHtml(opts.link)}" style="background:#1e3a5f;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Concluir cadastro</a></p>
      <p style="font-size:13px;color:#6b7280">O link é de uso único e expira em ${escapeHtml(expires)}. Não o compartilhe.</p>
      <p style="font-size:13px;color:#6b7280">Se você não esperava este convite, ignore este e-mail.</p>
    </td></tr>
  </table></body></html>`;
  return { subject, html, text };
}
