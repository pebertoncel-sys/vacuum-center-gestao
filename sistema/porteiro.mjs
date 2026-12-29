// Porteiro do sistema: tudo o que chega de fora para o banco passa por aqui.
// 1) A chave mestra do banco (service_role) nunca é aceita vinda da rede ou da internet.
// 2) O app usa a chave comum deste computador, colocada aqui: cada instalação pode ter chaves só dela.
// 3) Limite de senhas erradas, e arquivos enviados nunca rodam como página do sistema.
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';

// ---------- Credenciais ----------
function papelDoToken(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1] ?? '', 'base64url').toString('utf8'))?.role ?? null; } catch { return null; }
}
/**
 * Confere as credenciais do pedido. Devolve null quando deve ser recusado, ou só os cabeçalhos que
 * podem seguir para o banco. A assinatura do login continua sendo conferida pelo próprio banco.
 */
export function credenciais(headers, chaveComum) {
  const saida = {};
  const auth = headers.authorization;
  if (auth !== undefined) {
    const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    if (!token) return null;
    const papel = papelDoToken(token);
    if (papel === 'authenticated') saida.authorization = `Bearer ${token}`;
    else if (papel === 'anon' || /^sb_publishable_/.test(token)) saida.authorization = `Bearer ${chaveComum ?? token}`;
    else return null;
  }
  const chave = headers.apikey;
  if (chave !== undefined) {
    if (papelDoToken(chave) !== 'anon' && !/^sb_publishable_/.test(chave)) return null;
    saida.apikey = chaveComum ?? chave;
  }
  return saida;
}
/** A chave também pode vir no endereço (?apikey=): sai de lá, só vale a do cabeçalho. */
export function limparEndereco(url) {
  const u = new URL(url, 'http://x');
  const nomes = [...u.searchParams.keys()].filter((k) => k.toLowerCase() === 'apikey');
  if (!nomes.length) return url;
  nomes.forEach((k) => u.searchParams.delete(k));
  return u.pathname + u.search;
}

// ---------- Chaves próprias desta instalação ----------
/** Segredo que o Supabase usa em qualquer instalação local do mundo: não pode ficar em uso. */
export const SEGREDO_PADRAO = 'super-secret-jwt-token-with-at-least-32-characters-long';
/** Chave de assinatura dos logins que vem em qualquer Supabase local (também pública). */
export const ASSINATURA_PADRAO = 'b81269f1-21d8-4f2e-b719-c2240a840d90';
/** Nova chave de assinatura dos logins (ES256), no formato que o Supabase lê. */
export function novaAssinatura() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return JSON.stringify([{ ...privateKey.export({ format: 'jwk' }), kid: randomUUID(), alg: 'ES256', use: 'sig', key_ops: ['sign', 'verify'], ext: true }]);
}
/** Linhas que faltam no supabase/.env para esta instalação ter chaves só dela ('' = já tem). */
export function linhasDeChave(env) {
  const tem = (n) => new RegExp(`^${n}=\\S+`, 'm').test(env);
  return [
    ['SUPABASE_AUTH_JWT_SECRET', () => randomBytes(32).toString('hex')],
    ['SUPABASE_AUTH_SECRET_KEY', () => `sb_secret_${randomBytes(16).toString('hex')}`],
    ['SUPABASE_AUTH_SIGNING_KEYS_PATH', () => '../.vc/chave-login.json'],
    ['SUPABASE_AUTH_PUBLISHABLE_KEY', () => `sb_publishable_${randomBytes(16).toString('hex')}`],
  ].filter(([n]) => !tem(n)).map(([n, f]) => `${n}=${f()}`).join('\r\n');
}

// ---------- Limite de tentativas ----------
const JANELA = 15 * 60_000;
export function criarLimite() {
  const erros = new Map();
  const recentes = (k, agora) => (erros.get(k) ?? []).filter((t) => agora - t < JANELA);
  return {
    /** limites: [[chave, máximo], ...] */
    estourou: (limites, agora = Date.now()) => limites.some(([k, max]) => recentes(k, agora).length >= max),
    anotar(chaves, agora = Date.now()) {
      if (erros.size > 5000) for (const [k, l] of erros) if (agora - l[l.length - 1] >= JANELA) erros.delete(k);
      for (const k of chaves) erros.set(k, [...recentes(k, agora), agora].slice(-60));
    },
    limpar: (chaves) => chaves.forEach((k) => erros.delete(k)),
  };
}
/** Limites de senha errada: por pessoa neste endereço, por endereço e por pessoa em qualquer endereço. */
export const limitesDoLogin = (ip, email) => [[`p:${ip}:${email}`, 8], [`i:${ip}`, 40], [`e:${email}`, 60]];

// ---------- Cabeçalhos de proteção ----------
/** Política do navegador: só roda código do próprio sistema (os trechos dentro da página são liberados pela impressão deles). */
export function politica(html, rede = []) {
  // Banco reserva: o app também fala com as outras máquinas da rede (link do Tailscale ou endereço conhecido).
  const maquinas = ['https://*.ts.net', ...rede].join(' ');
  const trechos = [...html.replace(/\r\n/g, '\n').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return ["default-src 'self'", `script-src 'self' ${trechos.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", `img-src 'self' data: blob: ${maquinas}`,
    "font-src 'self' data:", `connect-src 'self' blob: data: ${maquinas}`, `media-src 'self' blob: ${maquinas}`, "worker-src 'self' blob:", "object-src 'none'",
    "base-uri 'none'", "form-action 'self'", "frame-ancestors 'self'"].join('; ');
}
/** Resposta do banco: sem liberar outros sites, e anexos nunca viram página do sistema. */
export function cabecalhosDaResposta(caminho, headers) {
  const h = Object.fromEntries(Object.entries(headers).filter(([k]) => !k.startsWith('access-control-') && !['server', 'via', 'x-powered-by'].includes(k) && !k.startsWith('x-kong')));
  h['x-content-type-options'] = 'nosniff';
  if (/^\/storage\/v1\//.test(caminho)) {
    const tipo = String(h['content-type'] ?? '').toLowerCase();
    if (/^(text\/html|text\/xml|application\/xml|application\/xhtml\+xml|(text|application)\/(x-)?(java|ecma)script)/.test(tipo)) {
      h['content-type'] = 'application/octet-stream';
      if (!/^attachment/i.test(h['content-disposition'] ?? '')) h['content-disposition'] = 'attachment';
    }
    if (!tipo.includes('pdf')) h['content-security-policy'] = "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox";
  }
  return h;
}
