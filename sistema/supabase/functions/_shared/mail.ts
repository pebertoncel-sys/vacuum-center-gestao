import nodemailer from 'npm:nodemailer@6.9.16';
import { getSetting } from './supabase.ts';
import { type ContaEmail, lerConta } from './conta-email.ts';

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

const GMAIL = { host: 'smtp.gmail.com', port: 465 };
const conexao = (host: string, port: number, user: string, pass: string) => nodemailer.createTransport({
  host, port, secure: port === 465, auth: { user, pass }, requireTLS: true, tls: { minVersion: 'TLSv1.2' },
  connectionTimeout: 15_000, greetingTimeout: 15_000,
});
/** Mensagem clara para quem está convidando. */
function motivo(e: unknown, user: string): string {
  const erro = e instanceof Error ? e.message : 'Falha no envio';
  // 535/534: o servidor recusou a senha de quem envia (não tem a ver com o destinatário).
  if (/\b53[45]\b|Invalid login/i.test(erro)) return `O Google recusou a senha da conta que envia os convites (${user}). Crie uma senha de app nova e vincule a conta em Meu perfil.`;
  if (/ECONN|ETIMEDOUT|ENOTFOUND|EDNS|timeout/i.test(erro)) return 'Não consegui falar com o servidor de e-mail. Verifique a internet deste computador e tente de novo.';
  return erro;
}
/** Entra na conta sem enviar nada, para só vincular o que funciona. */
export async function conferirConta(c: ContaEmail): Promise<MailResult> {
  try { await conexao(GMAIL.host, GMAIL.port, c.email, c.senha).verify(); return { ok: true }; } catch (e) { return { ok: false, error: motivo(e, c.email) }; }
}

/** Conta que envia: a vinculada em Meu perfil; sem ela, a configuração antiga (Configurações › E-mail e SMTP_PASSWORD). */
async function remetente() {
  // Conta vinculada em Meu perfil; sem ela, a configuração antiga (Configurações › E-mail e SMTP_PASSWORD).
  const lida = await lerConta();
  const conta = lida && lida !== 'ilegivel' ? lida : null;
  const host = conta ? GMAIL.host : await getSetting<string>('smtp.host', '');
  const port = conta ? GMAIL.port : await getSetting<number>('smtp.port', 465);
  const user = conta?.email ?? await getSetting<string>('smtp.username', '');
  const fromEmail = conta?.email ?? await getSetting<string>('smtp.from_email', '');
  const fromName = await getSetting<string>('smtp.from_name', 'Vacuum Center');
  const pass = conta?.senha ?? Deno.env.get('SMTP_PASSWORD') ?? '';
  // Valores provisórios da instalação: é o mesmo que não ter conta.
  const falta = !host || !user || !pass || !fromEmail || pass === 'nao-configurada' || /@exemplo\.com$/i.test(user);
  return { host, port, user, fromEmail, fromName, pass, falta };
}
const SEM_CONTA = 'Nenhuma conta de e-mail vinculada. Vincule uma em Meu perfil.';
const semEnvio = () => Deno.env.get('DEV_LOG_MAIL') === 'true';

/** O envio de e-mails está funcionando? (entra na conta sem enviar nada) */
export async function conferirEnvio(): Promise<MailResult> {
  const r = await remetente();
  if (r.falta) return semEnvio() ? { ok: true } : { ok: false, error: SEM_CONTA };
  try { await conexao(r.host, r.port, r.user, r.pass).verify(); return { ok: true }; } catch (e) { return { ok: false, error: motivo(e, r.user) }; }
}

export async function sendMail(to: string, subject: string, html: string, text: string): Promise<MailResult> {
  const { host, port, user, fromEmail, fromName, pass, falta } = await remetente();

  if (falta) {
    // Somente desenvolvimento local: com DEV_LOG_MAIL=true o e-mail é impresso no
    // terminal das funções (inclui o link do convite) em vez de enviado.
    // Nunca defina DEV_LOG_MAIL em produção.
    if (semEnvio()) {
      console.log(`\n=== [DEV_LOG_MAIL] E-mail para ${to} ===\nAssunto: ${subject}\n\n${text}\n=== fim ===\n`);
      return { ok: true };
    }
    return { ok: false, error: SEM_CONTA };
  }

  try {
    await conexao(host, port, user, pass).sendMail({ from: `"${fromName}" <${fromEmail}>`, to, subject, html, text });
    return { ok: true };
  } catch (e) {
    console.error('Falha SMTP', e instanceof Error ? e.message : e);
    return { ok: false, error: motivo(e, user) };
  }
}

export function recuperarEmail(link: string) {
  const text = `Recebemos uma solicitação para redefinir a senha da sua conta no sistema da Vacuum Center.\n\n` +
    `Crie a nova senha pelo link abaixo (uso único, vale por 1 hora):\n${link}\n\nSe você não fez esta solicitação, ignore este e-mail: sua senha continua a mesma.`;
  const html = `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#1f2937;background:#f3f4f6;padding:24px">
  <table role="presentation" width="100%" style="max-width:560px;margin:auto;background:#fff;border-radius:8px;padding:32px">
    <tr><td>
      <p style="font-size:13px;letter-spacing:.08em;color:#b45309;font-weight:bold;margin:0">VACUUM CENTER</p>
      <h1 style="font-size:20px;margin:8px 0 16px">Redefinição de senha</h1>
      <p>Recebemos uma solicitação para redefinir a senha da sua conta.</p>
      <p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#1e3a5f;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Criar nova senha</a></p>
      <p style="font-size:13px;color:#6b7280">O link é de uso único e expira em 1 hora.</p>
      <p style="font-size:13px;color:#6b7280">Se você não fez esta solicitação, ignore este e-mail: sua senha continua a mesma.</p>
    </td></tr>
  </table></body></html>`;
  return { subject: 'Redefinição de senha — Vacuum Center', html, text };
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
