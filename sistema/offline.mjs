// Servidor do Vacuum Center Gestão na rede local.
// Este computador guarda o banco (Supabase no Docker) e serve o app na porta 5173.
// Celulares, tablets e outros computadores da MESMA rede abrem http://<IP-deste-PC>:5173.
// A API do banco é repassada pela mesma porta (/auth, /rest, /functions, /storage),
// então só a porta 5173 precisa ficar acessível na rede.
import { createServer, request } from 'node:http';
import { readFile, writeFile, mkdir, rm, readdir, rename, stat, statfs } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { qrSvg, qrTerminal } from './qr.mjs';
import { cabecalhosDaResposta, credenciais, criarLimite, limitesDoLogin, limparEndereco, politica, ASSINATURA_PADRAO, SEGREDO_PADRAO } from './porteiro.mjs';
import { criarChaves } from './chaves.mjs';

const PORT = Number(process.env.VC_PORT) || 5173;
const API = { host: '127.0.0.1', port: Number(process.env.VC_API_PORT) || 55321 };
const CLI = './node_modules/@supabase/cli-windows-x64/bin/supabase.exe';
// Nome do container do banco a partir do project_id (permite mais de uma instalação no mesmo PC).
const PROJECT = (await readFile('supabase/config.toml', 'utf8').catch(() => '')).match(/^project_id\s*=\s*"([^"]+)"/m)?.[1] ?? 'vacuum-center-gestao';

async function ready() {
  try { return (await fetch(`http://${API.host}:${API.port}/auth/v1/health`, { signal: AbortSignal.timeout(3000) })).status < 500; }
  catch { return false; }
}
// ---------- Chaves só desta instalação ----------
// O Supabase local vem com chaves iguais em todas as instalações do mundo. Aqui cada computador cria as
// suas (em supabase/.env, que não vai para o GitHub) e, se o banco ainda estiver com as padrão, reinicia
// uma vez para trocá-las. Os dados não mudam, e ninguém precisa entrar de novo.
await criarChaves().catch((e) => console.error(`Não consegui criar as chaves do banco: ${e.message}`));
const containers = (filtro = []) => spawnSync('docker', ['ps', '-a', '--filter', `label=com.supabase.cli.project=${PROJECT}`, ...filtro, '--format', '{{.Names}}'],
  { encoding: 'utf8', timeout: 20000, windowsHide: true }).stdout ?? '';
/** O banco está no ar com as chaves padrão? */
function chavesPadrao() {
  const r = spawnSync('docker', ['inspect', `supabase_auth_${PROJECT}`, '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8', timeout: 20000, windowsHide: true });
  return [`GOTRUE_JWT_SECRET=${SEGREDO_PADRAO}`, ASSINATURA_PADRAO].some((p) => (r.stdout ?? '').includes(p));
}
const rodarCli = (args) => new Promise((ok) => {
  const p = spawn(CLI, args, { windowsHide: true, stdio: 'ignore' });
  const fim = setTimeout(() => p.kill(), 600_000);
  p.on('error', () => { clearTimeout(fim); ok(false); });
  p.on('close', (c) => { clearTimeout(fim); ok(c === 0); });
});
let trocasDeChave = 0;
async function trocarChaves() {
  if (trocasDeChave >= 2 || religandoBanco || !chavesPadrao()) return;
  trocasDeChave++; religandoBanco = true;
  bancoNoAr = false; bancoCaiuEm = Date.now();
  console.log('Trocando as chaves padrão do banco por chaves só deste computador (leva cerca de 2 minutos, os dados ficam).');
  try {
    await criarChaves();
    const fora = ['imgproxy', 'logflare', 'vector', 'supavisor'];
    const nomes = containers();
    if (!nomes.includes('edge_runtime')) fora.push('edge-runtime');
    await rodarCli(['stop']);
    if (!await rodarCli(['start', '-x', fora.join(',')])) await rodarCli(['start', '-x', fora.join(',')]);
  } finally {
    chaves = null; religandoBanco = false;
    bancoNoAr = await ready(); if (bancoNoAr) bancoCaiuEm = null;
    console.log(bancoNoAr && !chavesPadrao() ? 'Chaves trocadas.' : 'As chaves padrão ainda não foram trocadas: o sistema tenta de novo.');
  }
}

if (!await ready()) {
  console.log('Iniciando banco local. Abra o Docker Desktop se estiver fechado.');
  spawnSync(CLI, ['start'], { stdio: ['ignore', 'ignore', 'inherit'] });
  // Mesmo sem banco o servidor fica no ar: o app abre, as pessoas entram com os dados guardados
  // no aparelho, e o vigia abaixo religa o banco sozinho.
  if (!await ready()) console.error('Banco indisponível por enquanto. O sistema abre com os dados guardados nos aparelhos e tenta religar o banco sozinho.');
}

// ---------- Vigia do banco ----------
// A cada 30 s confere se o banco responde. Se caiu, religa: abre o Docker Desktop (se estiver
// fechado) e liga de novo os containers do banco desta instalação. Com o banco no ar, a cada
// 2 minutos também religa as outras peças que pararam (ex.: funções de convite por e-mail). Enquanto isso, o app mostra
// os dados guardados no aparelho e guarda os lançamentos para enviar depois.
let bancoNoAr = await ready();
let bancoCaiuEm = bancoNoAr ? null : Date.now();
let religandoBanco = false;
/** Chaves em uso no banco (guardadas na memória; relidas quando ele reinicia). */
let chaves = null;
let chavesLidasEm = 0;
function chavesDoBanco() {
  if (chaves || religandoBanco || Date.now() - chavesLidasEm < 10_000) return chaves;
  chavesLidasEm = Date.now();
  const t = spawnSync(CLI, ['status', '-o', 'env'], { encoding: 'utf8', timeout: 30000, windowsHide: true }).stdout ?? '';
  const ler = (n) => t.match(new RegExp(`^${n}="?([^"\\r\\n]+)"?`, 'm'))?.[1] ?? null;
  const c = { anon: ler('ANON_KEY'), service: ler('SERVICE_ROLE_KEY') };
  chavesLidasEm = Date.now();
  if (c.anon && c.service) chaves = c;
  return chaves;
}
const DOCKER_DESKTOP = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'DockerDesktop', 'Docker Desktop.exe'),
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Docker', 'Docker', 'Docker Desktop.exe')].filter(Boolean).find((c) => existsSync(c));
// Banco reserva: esta máquina só recebe os aparelhos quando já trocou dados com as outras desde que o banco subiu.
let trocouDesdeQueSubiu = false;
let papelVisto = '';
let voltasVigia = 0;
/** Com o banco no ar, religa as outras peças desta instalação que pararam sozinhas
 *  (ex.: as funções que enviam os convites por e-mail). Confere a cada 2 minutos. */
function religarPecasParadas() {
  if (++voltasVigia % 4 !== 1 || religandoBanco) return;
  const r = spawnSync('docker', ['ps', '-aq', '--filter', `label=com.supabase.cli.project=${PROJECT}`, '--filter', 'status=exited'],
    { encoding: 'utf8', timeout: 20000, windowsHide: true });
  const ids = r.stdout?.split(/\s+/).filter(Boolean) ?? [];
  if (!ids.length) return;
  console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ${ids.length} parte(s) do sistema estavam paradas: religando.`);
  spawnSync('docker', ['start', ...ids], { timeout: 120000, windowsHide: true, stdio: 'ignore' });
}
// As funções (convites e e-mail) só leem o código novo quando reiniciam: depois de uma atualização, reinicia só essa peça, uma vez.
const ARQ_FUNCOES = '.vc/funcoes.txt';
let conferindoFuncoes = false;
async function recarregarFuncoes() {
  if (conferindoFuncoes) return;
  conferindoFuncoes = true;
  try {
    const h = createHash('sha256');
    for (const f of (await readdir('supabase/functions', { recursive: true })).filter((n) => /\.(ts|json)$/.test(n)).sort()) h.update(f).update(await readFile(join('supabase/functions', f)));
    const atual = h.digest('hex');
    if (atual === (await readFile(ARQ_FUNCOES, 'utf8').catch(() => '')).trim()) return;
    const p = spawn('docker', ['restart', `supabase_edge_runtime_${PROJECT}`], { windowsHide: true, stdio: 'ignore' });
    const ok = await new Promise((r) => { p.on('error', () => r(false)); p.on('close', (c) => r(c === 0)); });
    if (ok) { await writeFile(ARQ_FUNCOES, atual); console.log('Convites e e-mail: versão nova carregada.'); }
  } catch (e) { console.error(`Não consegui recarregar as funções: ${e.message}`); } finally { conferindoFuncoes = false; }
}
if (bancoNoAr) void recarregarFuncoes();
async function vigiarBanco() {
  const ok = await ready();
  if (ok && !bancoNoAr) { chaves = null; void recarregarFuncoes(); setTimeout(() => void trocarChaves(), 1000); }
  if (ok !== bancoNoAr) console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Banco ${ok ? 'de volta no ar.' : 'fora do ar: tentando religar.'}`);
  if (!ok) trocouDesdeQueSubiu = false;
  else if (!bancoNoAr) setTimeout(() => syncOnce().catch(() => {}), 1500);
  bancoNoAr = ok;
  if (ok) { bancoCaiuEm = null; religarPecasParadas(); return; }
  bancoCaiuEm ??= Date.now();
  if (religandoBanco) return;
  religandoBanco = true;
  try {
    const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 20000, windowsHide: true });
    if (docker.status !== 0) {
      if (DOCKER_DESKTOP) spawn(DOCKER_DESKTOP, [], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return;   // o Docker leva 1 ou 2 minutos para subir; na próxima volta os containers são ligados
    }
    const ids = spawnSync('docker', ['ps', '-aq', '--filter', `label=com.supabase.cli.project=${PROJECT}`], { encoding: 'utf8', timeout: 20000, windowsHide: true })
      .stdout?.split(/\s+/).filter(Boolean) ?? [];
    if (ids.length) spawnSync('docker', ['start', ...ids], { timeout: 120000, windowsHide: true, stdio: 'ignore' });
    else spawnSync(CLI, ['start'], { timeout: 600000, windowsHide: true, stdio: 'ignore' });
  } finally { religandoBanco = false; }
}
setInterval(() => { vigiarBanco().catch(() => {}); }, 30_000).unref();

function isPrivate(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}
/** IPv4 de rede privada (Wi-Fi/Ethernet), ignorando adaptadores virtuais (WSL, Docker, VPN). */
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    if (/vEthernet|WSL|Docker|VirtualBox|VMware|Hyper-V|Loopback|Bluetooth/i.test(name)) continue;
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && isPrivate(a.address)) out.push({ name, address: a.address });
    }
  }
  return out.sort((x, y) => Number(/wi-?fi|ethernet/i.test(y.name)) - Number(/wi-?fi|ethernet/i.test(x.name)));
}
/** Aceita só localhost e IPs de rede privada (protege contra DNS rebinding). */
const isTailscaleIp = (ip) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);
function allowedHost(host = '') {
  // Link https do Tailscale Funnel / MagicDNS (ex.: meu-pc.tail1234.ts.net), com ou sem porta.
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d+)?$/i.test(host)) return true;
  const m = host.match(/^(.+):(\d+)$/);
  if (!m || Number(m[2]) !== PORT) return false;
  return ['localhost', '127.0.0.1'].includes(m[1]) || isPrivate(m[1]) || isTailscaleIp(m[1]);
}

// ---------- Tailscale: rede privada (app no aparelho) e link https público (Funnel) ----------
// Procurado a cada uso: o Tailscale pode ser instalado com o sistema já aberto.
const TS_PASTA = process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Tailscale', 'tailscale.exe') : '';
const tsExe = () => (TS_PASTA && existsSync(TS_PASTA) ? TS_PASTA : 'tailscale');
function ts(args, timeout = 15000) {
  const r = spawnSync(tsExe(), args, { encoding: 'utf8', timeout, windowsHide: true });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), error: r.error };
}
function tailscaleInfo() {
  const st = ts(['status', '--json']);
  if (st.error) return { instalado: false };
  let j = {};
  try { j = JSON.parse(st.out.slice(st.out.indexOf('{'))); } catch { return { instalado: true, estado: 'Desconhecido' }; }
  const dns = (j.Self?.DNSName ?? '').replace(/\.$/, '');
  const ip = (j.Self?.TailscaleIPs ?? []).find((a) => a.includes('.')) ?? null;
  let funnel = false;
  if (j.BackendState === 'Running') {
    const f = ts(['funnel', 'status', '--json']);
    try { const fj = JSON.parse(f.out.slice(f.out.indexOf('{'))); funnel = Object.values(fj.AllowFunnel ?? {}).some(Boolean); } catch { /* sem funnel */ }
  }
  return {
    instalado: true, estado: j.BackendState ?? 'Desconhecido', loginUrl: j.AuthURL || null,
    conta: j.CurrentTailnet?.Name ?? null,
    privado: ip ? `http://${ip}:${PORT}` : null,
    publico: funnel && dns ? `https://${dns}` : null,
    dns: dns || null,
  };
}

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', mp3: 'audio/mpeg', json: 'application/json', webmanifest: 'application/manifest+json' };
const API_PREFIX = /^\/(auth|rest|functions|storage)\/v1\//;

// Senhas erradas, pedidos de nova senha e convites: poucas tentativas por vez (contra adivinhação).
const limite = criarLimite();
const MUITAS = { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached', error: 'Muitas tentativas. Espere 15 minutos e tente de novo.' };
function corpoInteiro(req, max) {
  return new Promise((ok) => {
    const p = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { ok(null); req.destroy(); } else p.push(c); });
    req.on('end', () => ok(Buffer.concat(p))); req.on('close', () => ok(null));
  });
}
/**
 * "Esqueci minha senha": sai pela mesma conta de e-mail dos convites (Meu perfil). A resposta é igual exista
 * ou não a conta; só avisa quando o envio de e-mails não funciona neste sistema.
 */
async function recuperarSenha(req, res, ip) {
  const erro = (status, error_code, msg) => sendJson(res, status, { code: status, error_code, msg });
  const corpo = await corpoInteiro(req, 5000);
  let email = ''; try { email = String(JSON.parse(corpo?.toString('utf8') ?? '')?.email ?? '').trim().toLowerCase(); } catch { /* recusado abaixo */ }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return erro(422, 'validation_failed', 'E-mail inválido.');
  const limites = [[`r:${ip}`, 6], [`re:${email}`, 4]];
  if (limite.estourou(limites)) return sendJson(res, 429, MUITAS);
  limite.anotar(limites.map(([k]) => k));
  // O link do e-mail pode ser aberto em outro aparelho: vale o endereço da internet; sem ele, o que a pessoa está usando.
  let usado = null; try { usado = new URL(new URL(req.url, 'http://x').searchParams.get('redirect_to')); } catch { /* sem endereço */ }
  if (usado && !allowedHost(usado.host)) usado = null;
  const local = !usado || ['localhost', '127.0.0.1'].includes(usado.hostname);
  const base = linkDosEmails ?? (local ? meuEndereco() ?? `http://localhost:${PORT}` : usado.origin);
  const service = chavesDoBanco()?.service;
  const r = service && await fetch(`http://${API.host}:${API.port}/functions/v1/invitations`, {
    method: 'POST', headers: { apikey: service, authorization: `Bearer ${service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'recuperar_senha', email, destino: `${base}/redefinir-senha` }), signal: AbortSignal.timeout(45_000),
  }).then(async (x) => ({ ok: x.ok, ...(await x.json().catch(() => ({}))) })).catch(() => null);
  if (r?.ok) return sendJson(res, 200, {});
  // Banco reserva sem conta de e-mail própria: outra máquina da rede envia (a senha nova chega aqui pela sincronização).
  if (!req.headers['x-vc-rede']) for (const url of enderecosDaRede) {
    const foi = await fetch(`${url}/auth/v1/recover?redirect_to=${encodeURIComponent(`${url}/redefinir-senha`)}`, {
      method: 'POST', headers: { apikey: String(req.headers.apikey ?? ''), 'content-type': 'application/json', 'x-vc-rede': '1' }, body: JSON.stringify({ email }), signal: AbortSignal.timeout(45_000),
    }).then((x) => x.ok, () => false);
    if (foi) return sendJson(res, 200, {});
  }
  console.error(`[${new Date().toLocaleTimeString('pt-BR')}] Recuperação de senha: ${r?.error ?? 'o serviço de e-mail não respondeu.'}`);
  return erro(422, 'email_indisponivel', 'Este sistema não está conseguindo enviar e-mails agora.');
}
async function proxy(req, res, ip) {
  const caminho = (req.url ?? '').split('?')[0];
  const cred = credenciais(req.headers, chavesDoBanco()?.anon);
  if (!cred) return sendJson(res, 401, { message: 'Credencial não aceita.' });
  // Repassa só o que interessa; o endereço de quem pediu é sempre o verdadeiro.
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !/^(x-forwarded-|x-real-ip|forwarded$|tailscale-|authorization$|apikey$|cookie$)/.test(k)));
  Object.assign(headers, cred, { host: `${API.host}:${API.port}`, 'x-forwarded-for': ip });
  let corpo = null, chavesLimite = null;
  if (req.method === 'POST' && caminho === '/auth/v1/token' && /[?&]grant_type=password(&|$)/.test(req.url ?? '')) {
    corpo = await corpoInteiro(req, 20_000);
    if (!corpo) return res.headersSent ? undefined : sendJson(res, 413, { error: 'Pedido grande demais.' });
    let email = ''; try { email = String(JSON.parse(corpo.toString('utf8'))?.email ?? '').trim().toLowerCase(); } catch { /* o banco recusa */ }
    chavesLimite = limitesDoLogin(ip, email);
  } else if (req.method === 'POST' && caminho === '/auth/v1/recover') return recuperarSenha(req, res, ip);
  else if (req.method === 'POST' && caminho === '/functions/v1/accept-invitation') chavesLimite = [[`c:${ip}`, 20]];
  if (chavesLimite && limite.estourou(chavesLimite)) return sendJson(res, 429, MUITAS);
  if (corpo) { delete headers['transfer-encoding']; headers['content-length'] = String(corpo.length); }
  const up = request({ ...API, method: req.method, path: limparEndereco(req.url ?? '/'), headers }, (r) => {
    const st = r.statusCode ?? 502;
    if (chavesLimite) {
      if (st >= 400 && st < 500) limite.anotar(chavesLimite.map(([k]) => k));
      else if (st < 300) limite.limpar([chavesLimite[0][0]]);
    }
    if (st < 300 && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && caminho.startsWith('/rest/v1/')) r.on('end', avisarMudanca);
    res.writeHead(st, cabecalhosDaResposta(caminho, r.headers));
    r.pipe(res);
  });
  if (corpo) { up.on('error', () => { if (!res.headersSent) res.writeHead(502).end('Banco indisponível'); else res.end(); }); up.end(corpo); return; }
  up.on('error', () => { if (!res.headersSent) res.writeHead(502).end('Banco indisponível'); else res.end(); });
  req.pipe(up);
}

const seen = new Set();
// Última vez que um totem de ponto buscou os QR codes pelo link da internet (para avisar antes de desligar o link).
let totemPelaInternetEm = null;
const acessos = []; // últimos aparelhos conectados (para a tela de Configurações)
function device(ua = '') {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad|Macintosh.*Mobile/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android (celular)' : 'Android (tablet)';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return 'outro aparelho';
}

// ---------- Administração da rede (aba "Rede e celulares" em Configurações) ----------
// Pasta com hotspot.ps1 e iniciar-oculto.vbs: ao lado do projeto (desenvolvimento) ou em scripts\ (pacote completo).
const BASE = [resolve('windows'), resolve('..'), resolve('../scripts')].find((d) => existsSync(join(d, 'hotspot.ps1'))) ?? resolve('..');
const HOTSPOT_PS1 = join(BASE, 'hotspot.ps1');
const LAUNCHER_VBS = join(BASE, 'iniciar-oculto.vbs');

// Proteções do navegador em todas as respostas do app: não deixa outro site abrir o sistema
// escondido dentro de uma moldura (clickjacking), não deixa o navegador "adivinhar" tipo de
// arquivo, não manda o endereço completo para outros sites e só libera a câmera para o próprio app.
const SEGURANCA = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEGURANCA }).end(JSON.stringify(body));
}
function readBody(req, max = 10000) {
  return new Promise((ok) => { let d = ''; req.on('data', (c) => { d += c; if (d.length > max) { ok({}); req.destroy(); } }); req.on('close', () => ok({})); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { ok({}); } }); });
}
/** Roda um comando PowerShell; argumentos chegam como $env:VC_A0, $env:VC_A1... (sem problemas de aspas/espaços). */
function ps(script, ...args) {
  const env = { ...process.env };
  args.forEach((a, i) => { env[`VC_A${i}`] = a; });
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', timeout: 60000, windowsHide: true, env });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}
function psFile(file, ...args) {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
}
/** Acesso do usuário da requisição, conferido no banco com a sessão dele. */
async function acessoDe(req) {
  if (!req.headers.authorization || !req.headers.apikey) return null;
  const cred = credenciais(req.headers, chavesDoBanco()?.anon);
  if (!cred) return null;
  try {
    const r = await fetch(`http://${API.host}:${API.port}/rest/v1/rpc/get_my_access`, {
      method: 'POST', headers: { ...cred, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    const a = await r.json();
    return a?.profile?.status === 'ACTIVE' && Array.isArray(a?.permissions) ? a : null;
  } catch { return null; }
}
/** Só administradores (permissão settings.manage). */
async function isAdmin(req) {
  return !!(await acessoDe(req))?.permissions.includes('settings.manage');
}
/** Só o TI: perfil administrador com a permissão storage.manage. */
async function isTI(req) {
  const a = await acessoDe(req);
  return !!a && a.profile?.role === 'admin' && a.permissions.includes('storage.manage');
}
function startupLink() {
  const r = ps("[Environment]::GetFolderPath('Startup')");
  return join(r.out, 'Vacuum Center (servidor).lnk');
}
function hotspotInfo() {
  if (!existsSync(HOTSPOT_PS1)) return { disponivel: false };
  const r = psFile(HOTSPOT_PS1, 'json');
  try { return { disponivel: true, ...JSON.parse(r.out.split(/\r?\n/).pop()) }; } catch { return { disponivel: true, estado: 'Desconhecido' }; }
}
// O Windows desliga o hotspot sozinho quando fica sem aparelhos (economia de energia).
// Com --manter-hotspot, o servidor confere a cada minuto e religa; o botão "Desligar hotspot" da tela pausa isso.
let manterHotspot = process.argv.includes('--manter-hotspot');
let conferindo = false;
function vigiarHotspot() {
  if (!manterHotspot || conferindo || !existsSync(HOTSPOT_PS1)) return;
  conferindo = true;
  const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HOTSPOT_PS1, 'ligar'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  p.stdout.on('data', (c) => { out += c; });
  p.on('close', () => {
    conferindo = false;
    if (out.includes('RELIGADO')) console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Hotspot tinha desligado sozinho: religado.`);
  });
}
setInterval(vigiarHotspot, 60000).unref();


// ---------- Link público (Tailscale Funnel) sempre ligado ----------
// O Tailscale às vezes desliga o Funnel sozinho. Se o administrador ativou o link público,
// o servidor confere a cada 3 minutos e religa sem ninguém precisar fazer nada.
const LINK_FILE = join(resolve('.vc'), 'internet.json');
async function lembrarLinkPublico(manter) {
  await mkdir(resolve('.vc'), { recursive: true });
  await writeFile(LINK_FILE, JSON.stringify({ manter_link_publico: manter, em: new Date().toISOString() }));
}
async function querLinkPublico() {
  try { return JSON.parse(await readFile(LINK_FILE, 'utf8')).manter_link_publico === true; } catch { return null; }
}
let religandoLink = false;
let avisouSemConta = false;
let linkDosEmails = null;
async function vigiarLinkPublico() {
  if (religandoLink) return;
  const info = tailscaleInfo();
  if (!info.instalado) return;
  // Links dos convites: na partida o link público pode ainda não ter subido, e ficava valendo o endereço da rede interna.
  if (info.publico && info.publico !== linkDosEmails) {
    const p = spawn('docker', ['exec', `supabase_db_${PROJECT}`, 'psql', '-U', 'postgres', '-q', '-c',
      `update public.system_settings set value = to_jsonb('${info.publico}'::text) where key = 'app.public_url'`], { windowsHide: true, stdio: 'ignore' });
    p.on('error', () => {}); p.on('close', (c) => { if (c === 0) linkDosEmails = info.publico; });
  }
  let quer = await querLinkPublico();
  if (quer === null) {
    // Primeira vez com esta versão: adota o estado atual (se já estava ligado, passa a manter).
    if (info.publico) await lembrarLinkPublico(true);
    return;
  }
  if (!quer || info.publico) { avisouSemConta = false; return; }
  if (info.estado !== 'Running') {
    if (!avisouSemConta) console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Link público fora do ar: o Tailscale está "${info.estado}" (entre na conta em Configurações › Rede e celulares).`);
    avisouSemConta = true;
    return;
  }
  religandoLink = true;
  const p = spawn(tsExe(), ['funnel', '--bg', String(PORT)], { windowsHide: true, stdio: 'ignore' });
  const fim = setTimeout(() => p.kill(), 30000);
  p.on('close', () => {
    clearTimeout(fim); religandoLink = false;
    const ok = !!tailscaleInfo().publico;
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Link público tinha caído: ${ok ? 'religado.' : 'não consegui religar (tento de novo em 3 minutos).'}`);
  });
}
setTimeout(vigiarLinkPublico, 20_000).unref();
setInterval(vigiarLinkPublico, 3 * 60_000).unref();

/** Texto padrão de QR de Wi-Fi (Android e iPhone conectam ao ler com a câmera). */
function wifiQrText(ssid, senha) {
  const esc = (v) => String(v ?? '').replace(/([\\;,:"])/g, '\\$1');
  return `WIFI:T:WPA;S:${esc(ssid)};P:${esc(senha)};;`;
}
/** QR code em SVG, gerado aqui mesmo (sem Python nem internet). */
function qrImagem(texto) {
  try { return Buffer.from(qrSvg(texto)); } catch { return null; }
}
let linkAppCache = null;
const SVG = { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' };

// Compartilhar estoque na mesma rede, sem o banco: o app deixa os dados aqui (só na memória) e o colega abre com o código.
const caixas = new Map();
const usosCaixa = new Map();
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
async function compartilharEndpoint(req, res, path, ip) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Método não permitido.' });
  const agora = Date.now();
  for (const [k, c] of caixas) if (c.ate < agora) caixas.delete(k);
  for (const [k, l] of usosCaixa) if (l[l.length - 1] < agora - 10 * 60_000) usosCaixa.delete(k);
  const usos = (usosCaixa.get(ip) ?? []).filter((t) => agora - t < 10 * 60_000);
  if (usos.length >= 30) return sendJson(res, 429, { error: 'Muitas tentativas. Espere 10 minutos.' });
  usosCaixa.set(ip, [...usos, agora]);
  const body = await readBody(req, 1_000_000);
  if (path === '/__vc/compartilhar/abrir') {
    const c = caixas.get(String(body.codigo ?? '').toUpperCase());
    return c ? sendJson(res, 200, { dados: c.dados }) : sendJson(res, 404, { error: 'Código não encontrado ou vencido.' });
  }
  if (typeof body.dados !== 'string' || !body.dados.startsWith('{"app":"vacuum-center"')) return sendJson(res, 400, { error: 'Dados inválidos.' });
  if (caixas.size >= 40) return sendJson(res, 503, { error: 'Muitos envios ao mesmo tempo. Tente de novo em alguns minutos.' });
  const codigo = Array.from({ length: 6 }, () => LETRAS[randomInt(LETRAS.length)]).join('');
  caixas.set(codigo, { dados: body.dados, ate: agora + 10 * 60_000 });
  return sendJson(res, 200, { codigo });
}

let saudeAgora = null;
/** O banco de dados em si responde? (o serviço de login pode estar no ar sem ele) */
async function bancoRespondeMesmo() {
  const chave = chavesDoBanco()?.anon;
  if (!chave) return false;
  return fetch(`http://${API.host}:${API.port}/rest/v1/rpc/rede_passe`, { method: 'POST', headers: { apikey: chave, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(2500) })
    .then((r) => r.status < 500, () => false);
}

// ---------- Banco reserva ----------
/** Máquinas da rede (endereços conhecidos): só o app delas pode falar com esta pelo navegador. */
let enderecosDaRede = [];
/** Servidores da rede na ordem de prioridade (o central primeiro). O app recebe junto com a conferência de saúde. */
let servidoresDaRede = null, estaMaquina = null;
function origemDaRede(origem) {
  let u; try { u = new URL(origem); } catch { return false; }
  if (enderecosDaRede.includes(u.origin)) return true;
  // O app do central também é aberto pelo endereço da rede interna ou no próprio computador.
  return u.protocol === 'http:' && enderecosDaRede.length > 0 && (['localhost', '127.0.0.1'].includes(u.hostname) || isPrivate(u.hostname) || isTailscaleIp(u.hostname));
}
/** Libera o app de outra máquina da rede. Devolve true quando era só a pergunta do navegador (OPTIONS). */
function liberarOrigem(req, res) {
  const origem = req.headers.origin;
  if (!origem || origem.replace(/^https?:\/\//, '') === req.headers.host || !origemDaRede(origem)) return false;
  res.setHeader('Access-Control-Allow-Origin', origem);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Expose-Headers', 'date, content-range, x-total-count');
  if (req.method !== 'OPTIONS') return false;
  res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD', 'Access-Control-Max-Age': '600',
    'Access-Control-Allow-Headers': String(req.headers['access-control-request-headers'] ?? 'authorization, apikey, content-type').replace(/[^\w\-, ]/g, '') }).end();
  return true;
}
let entregouEm = 0;
async function redeEndpoint(req, res, path, ip) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Método não permitido.' });
  // Antes de o app voltar para o central: entrega agora o que foi feito aqui.
  if (path === '/__vc/rede/entregar') {
    while (sincronizando) await new Promise((r) => setTimeout(r, 200));
    if (Date.now() - entregouEm > 1500) { await syncOnce(true); entregouEm = Date.now(); }
    return sendJson(res, 200, { ok: true });
  }
  if (path !== '/__vc/rede/sessao') return sendJson(res, 404, { error: 'Rota não encontrada.' });
  // Passe da rede (assinado pelo central enquanto ele estava no ar): vira um login de verdade nesta máquina.
  if (limite.estourou([[`s:${ip}`, 30]])) return sendJson(res, 429, MUITAS);
  const { passe } = await readBody(req, 2000);
  const p = typeof passe === 'string' ? await rpc('rede_passe_conferir', { p_passe: passe }) : null;
  if (!p?.email) { limite.anotar([`s:${ip}`]); return sendJson(res, 401, { error: 'Passe vencido. Entre com a senha.' }); }
  const chaves = chavesDoBanco();
  const auth = (rota, chave, corpo) => fetch(`http://${API.host}:${API.port}/auth/v1/${rota}`, {
    method: 'POST', headers: { apikey: chave, authorization: `Bearer ${chave}`, 'content-type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(10_000),
  }).then((r) => r.json());
  const l = await auth('admin/generate_link', chaves.service, { type: 'magiclink', email: p.email });   // só gera o código, não envia e-mail
  const s = l?.hashed_token ? await auth('verify', chaves.anon, { type: 'magiclink', token_hash: l.hashed_token }) : null;
  if (!s?.access_token || s.user?.id !== p.id) return sendJson(res, 502, { error: 'Não consegui abrir a sessão nesta máquina.' });
  return sendJson(res, 200, s);
}

async function admin(req, res, ip) {
  const path = (req.url ?? '').split('?')[0];
  // Situação do banco (a tela de entrada usa para entrar com os dados do aparelho quando ele cai)
  if (path === '/__vc/saude') {
    // ?agora=1: confere na hora (o app usa para decidir se passa para a máquina reserva ou volta dela).
    if (/[?&]agora=1/.test(req.url ?? '')) {
      if (!saudeAgora || Date.now() - saudeAgora.em > 1500) saudeAgora = { em: Date.now(), ok: bancoRespondeMesmo() };
      const banco = await saudeAgora.ok;
      if (!banco) trocouDesdeQueSubiu = false;
      return sendJson(res, 200, { banco, em_dia: banco && trocouDesdeQueSubiu, eu: estaMaquina, rede: servidoresDaRede });
    }
    return sendJson(res, 200, { banco: bancoNoAr, fora_desde: bancoCaiuEm ? new Date(bancoCaiuEm).toISOString() : null });
  }
  if (path === '/__vc/compartilhar' || path === '/__vc/compartilhar/abrir') return compartilharEndpoint(req, res, path, ip);
  if (path.startsWith('/__vc/rede/')) return redeEndpoint(req, res, path, ip);
  // Link para baixar o app (https da internet), usado no Painel por qualquer usuário
  if (path === '/__vc/link-app') {
    if (!linkAppCache || Date.now() - linkAppCache.em > 60_000) linkAppCache = { em: Date.now(), publico: tailscaleInfo().publico ?? null };
    return sendJson(res, 200, { publico: linkAppCache.publico });
  }
  // QR code (imagem pública: só codifica endereços desta rede)
  if (path === '/__vc/qr.png' || path === '/__vc/qr.svg') {
    const url = new URL(req.url, 'http://x').searchParams.get('url') ?? '';
    const m = url.match(/^http:\/\/([\d.]+):(\d+)$/);
    const okLocal = m && (isPrivate(m[1]) || isTailscaleIp(m[1])) && Number(m[2]) === PORT;
    const okPublico = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/i.test(url);
    if (!okLocal && !okPublico) return res.writeHead(400).end();
    const img = qrImagem(url);
    return img ? res.writeHead(200, SVG).end(img) : res.writeHead(500).end();
  }
  if (!(await isAdmin(req))) return sendJson(res, 403, { error: 'Apenas administradores podem ver e alterar a rede.' });

  // QR do Wi-Fi do hotspot: contém a senha, por isso só para administradores.
  if ((path === '/__vc/wifi-qr.png' || path === '/__vc/wifi-qr.svg') && req.method === 'GET') {
    const h = hotspotInfo();
    if (!h.ssid) return sendJson(res, 404, { error: 'Hotspot não disponível neste computador.' });
    const img = qrImagem(wifiQrText(h.ssid, h.senha));
    return img ? res.writeHead(200, SVG).end(img) : sendJson(res, 500, { error: 'Não foi possível gerar o QR code do Wi-Fi.' });
  }
  if (path === '/__vc/rede' && req.method === 'GET') {
    const lan = lanAddresses();
    const hotspot = lan.find((a) => a.address.startsWith('192.168.137.'));
    return sendJson(res, 200, {
      porta: PORT,
      enderecos: lan.map((a) => ({ url: `http://${a.address}:${PORT}`, rede: a.name, hotspot: a === hotspot })),
      recomendado: (hotspot ?? lan[0]) ? `http://${(hotspot ?? lan[0]).address}:${PORT}` : null,
      hotspot: hotspotInfo(),
      internet: tailscaleInfo(),
      autostart: { disponivel: existsSync(LAUNCHER_VBS), ativo: existsSync(startupLink()) },
      totem_pela_internet: !!totemPelaInternetEm && Date.now() - totemPelaInternetEm < 15 * 60_000,
      acessos,
    });
  }
  if (path === '/__vc/hotspot' && req.method === 'POST') {
    const { acao } = await readBody(req);
    if (!['ligar', 'desligar'].includes(acao)) return sendJson(res, 400, { error: 'Ação inválida.' });
    if (!existsSync(HOTSPOT_PS1)) return sendJson(res, 404, { error: 'Controle do hotspot não instalado neste computador.' });
    manterHotspot = acao === 'ligar';
    const r = psFile(HOTSPOT_PS1, acao);
    return sendJson(res, r.ok ? 200 : 500, r.ok ? { message: acao === 'ligar' ? 'Hotspot ligado.' : 'Hotspot desligado.', hotspot: hotspotInfo() } : { error: 'O Windows não conseguiu alterar o hotspot.' });
  }
  if (path === '/__vc/internet' && req.method === 'POST') {
    const { acao } = await readBody(req);
    const info = tailscaleInfo();
    // Abre na tela deste computador a janela que instala, entra na conta e liga o link.
    if (acao === 'instalar') {
      const script = join(BASE, 'tailscale.ps1');
      if (!existsSync(script)) return sendJson(res, 404, { error: 'Instale o Tailscale por https://tailscale.com/download/windows.' });
      const p = spawn('cmd.exe', ['/d', '/s', '/c', `"start "Tailscale" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${script}" -Porta ${PORT} -Janela"`], { windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: 'ignore' });
      const abriu = await new Promise((r) => { p.on('error', () => r(false)); p.on('spawn', () => r(true)); });
      p.unref();
      return sendJson(res, abriu ? 200 : 500, abriu ? { message: 'Abri uma janela no computador do sistema. Siga o que ela pedir: autorizar o Windows e entrar na conta do Tailscale.' } : { error: 'Não consegui abrir a janela de instalação.' });
    }
    if (!info.instalado) return sendJson(res, 404, { error: 'Instale o Tailscale neste computador primeiro.' });
    if (acao === 'entrar') {
      // Só pausado: volta sem pedir a conta de novo.
      if (info.estado === 'Stopped') ts(['up', '--timeout=8s'], 15000);
      let novo = tailscaleInfo();
      if (novo.estado === 'Running') return sendJson(res, 200, { message: 'Tailscale conectado.' });
      const r = ts(['login', '--timeout=8s'], 15000);
      novo = tailscaleInfo();
      const link = (r.out.match(/https:\/\/login\.tailscale\.com\/\S+/) ?? [])[0] ?? novo.loginUrl;
      if (novo.estado === 'Running') return sendJson(res, 200, { message: 'Tailscale conectado.' });
      if (link) return sendJson(res, 200, { link, message: 'Abra o link que apareceu na tela para entrar na sua conta Tailscale.' });
      return sendJson(res, 500, { error: 'O Tailscale não respondeu. Abra o Tailscale pelo menu Iniciar deste computador e tente de novo.' });
    }
    if (acao === 'ligar') {
      if (info.estado !== 'Running') return sendJson(res, 400, { error: 'Entre na conta do Tailscale primeiro.' });
      const r = ts(['funnel', '--bg', String(PORT)], 20000);
      const link = (r.out.match(/https:\/\/login\.tailscale\.com\/\S+/) ?? [])[0];
      if (link) return sendJson(res, 200, { link, message: 'Falta autorizar na sua conta Tailscale: abra o link que apareceu na tela, confirme e clique de novo em Ativar.' });
      const novo = tailscaleInfo();
      if (novo.publico) {
        await lembrarLinkPublico(true);
        spawnSync('docker', ['exec', `supabase_db_${PROJECT}`, 'psql', '-U', 'postgres', '-q', '-c',
          `update public.system_settings set value = to_jsonb('${novo.publico}'::text) where key = 'app.public_url'`], { stdio: 'ignore' });
      }
      return sendJson(res, novo.publico ? 200 : 500, novo.publico ? { message: 'Link público ativado.', publico: novo.publico } : { error: r.out.slice(0, 300) || 'Não foi possível ativar o link público.' });
    }
    if (acao === 'desligar') {
      const r = ts(['funnel', 'reset'], 20000);
      if (r.ok) await lembrarLinkPublico(false);
      return sendJson(res, r.ok ? 200 : 500, r.ok ? { message: 'Link público desativado. A rede privada continua funcionando.' } : { error: r.out.slice(0, 300) });
    }
    return sendJson(res, 400, { error: 'Ação inválida.' });
  }
  if (path === '/__vc/autostart' && req.method === 'POST') {
    const { ativo } = await readBody(req);
    if (typeof ativo !== 'boolean') return sendJson(res, 400, { error: 'Valor inválido.' });
    if (!existsSync(LAUNCHER_VBS)) return sendJson(res, 404, { error: 'Inicializador não instalado neste computador.' });
    const lnk = startupLink();
    const r = ativo
      ? ps(`$s=New-Object -ComObject WScript.Shell; $l=$s.CreateShortcut($env:VC_A0); $l.TargetPath="$env:WINDIR\\System32\\wscript.exe"; $l.Arguments='"'+$env:VC_A1+'"'; $l.WorkingDirectory=$env:VC_A2; $l.Description='Liga Docker, hotspot e servidor do Vacuum Center ao entrar no Windows'; $l.IconLocation="$env:WINDIR\\System32\\shell32.dll,13"; $l.Save()`, lnk, LAUNCHER_VBS, BASE)
      : ps('Remove-Item -LiteralPath $env:VC_A0 -Force -ErrorAction SilentlyContinue', lnk);
    return sendJson(res, 200, { message: ativo ? 'O sistema vai ligar sozinho ao entrar no Windows.' : 'Inicialização automática desligada.', ativo: existsSync(lnk), ok: r.ok });
  }
  if (path.startsWith('/__vc/armazenamento')) {
    if (!(await isTI(req))) return sendJson(res, 403, { error: 'Apenas o TI pode ver e limpar o armazenamento.' });
    return armazenamentoAdmin(req, res, path);
  }
  if (path.startsWith('/__vc/sync')) {
    if (!(await isTI(req))) return sendJson(res, 403, { error: 'Só contas de TI podem cuidar da rede de bancos.' });
    return syncAdmin(req, res, path);
  }
  if (path.startsWith('/__vc/atualizacao')) return atualizacaoAdmin(req, res, path);
  return sendJson(res, 404, { error: 'Rota não encontrada.' });
}

// ---------- Sincronizar Dados (central e filiais) ----------
// Desligada por padrão. Quando ativa, a filial envia o que mudou aqui e recebe o que as
// outras máquinas publicaram; a central recebe e repassa. Só tabelas da Vacuum Center.
const getServiceKey = () => chavesDoBanco()?.service ?? null;
async function rpc(fn, args = {}) {
  const key = getServiceKey();
  if (!key) throw new Error('Chave do banco indisponível.');
  const r = await fetch(`http://${API.host}:${API.port}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(args), signal: AbortSignal.timeout(120000),
  });
  const txt = await r.text();
  let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { /* texto */ }
  if (!r.ok) throw new Error(data?.message ?? `Erro do banco (${r.status}).`);
  return data;
}
function tailscaleAddress() {
  for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) {
    if (a.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address)) return a.address;
  }
  return null;
}
const encodeCode = (o) => 'VC1.' + Buffer.from(JSON.stringify(o)).toString('base64url');
function decodeCode(code) {
  const m = String(code ?? '').trim().match(/^VC1\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try { return JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { return null; }
}

/** Endereço pelo qual as outras máquinas alcançam esta (link público > Tailscale > rede local). */
let enderecoCache = { em: 0, valor: null };
function meuEndereco() {
  if (Date.now() - enderecoCache.em < 60_000) return enderecoCache.valor;
  enderecoCache = { em: Date.now(), valor: calcularEndereco() };
  return enderecoCache.valor;
}
function calcularEndereco() {
  // Endereço fixo desta máquina para a rede (ex.: atrás de outro roteador ou proxy).
  if (/^https?:\/\/[\w.:-]+$/.test(process.env.VC_MEU_ENDERECO ?? '')) return process.env.VC_MEU_ENDERECO;
  const pub = tailscaleInfo().publico;
  if (pub) return pub;
  const ts = tailscaleAddress();
  if (ts) return `http://${ts}:${PORT}`;
  const lan = lanAddresses()[0];
  return lan ? `http://${lan.address}:${PORT}` : null;
}

// Pedidos de entrada na rede por endereço (além do limite guardado no banco).
const tentativasEntrar = new Map();
function podeTentarEntrar(ip) {
  const agora = Date.now();
  const lista = (tentativasEntrar.get(ip) ?? []).filter((t) => agora - t < 15 * 60_000);
  lista.push(agora); tentativasEntrar.set(ip, lista);
  return lista.length <= 10;
}

async function syncEndpoint(req, res, ip) {
  const path = (req.url ?? '').split('?')[0];
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Método não permitido.' });
  // Máquina nova pedindo para entrar na rede com a senha da rede (única rota sem chave de máquina).
  if (path === '/__sync/entrar') {
    if (!podeTentarEntrar(ip)) return sendJson(res, 429, { error: 'Muitas tentativas. Espere 15 minutos.' });
    const body = await readBody(req, 5000);
    const url = typeof body.url === 'string' && /^https?:\/\/[\w.:-]+\/?$/.test(body.url) ? body.url : '';
    const r = await rpc('sync_entrar', { p_senha: String(body.senha ?? ''), p_nome: String(body.nome ?? ''), p_url: url, p_ip: ip })
      .catch((e) => ({ erro: e.message }));
    if (r?.erro) return sendJson(res, 403, { error: r.erro });
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Rede de bancos: "${r.name}" entrou como máquina ${r.node} (${ip}).`);
    return sendJson(res, 200, r);
  }
  if (limite.estourou([[`m:${ip}`, 20]])) return sendJson(res, 429, { error: 'Muitas tentativas. Espere 15 minutos.' });
  const body = await readBody(req, 50_000_000);
  if (!(await rpc('sync_node_check', { p_node: body.node, p_key: body.key, p_ip: ip }).catch(() => null))) {
    limite.anotar([`m:${ip}`]);
    return sendJson(res, 401, { error: 'Máquina não autorizada ou sincronização desligada nesta máquina.' });
  }
  if (path === '/__sync/push') {
    // Em malha cada máquina também repassa o que recebeu das outras (origem = qualquer máquina da rede).
    const changes = Array.isArray(body.changes) ? body.changes.filter((c) => typeof c?.origin === 'string' && /^[A-Z]$/.test(c.origin)) : [];
    const r = changes.length ? await aplicarMudancas(changes) : { applied: 0 };
    return sendJson(res, 200, r);
  }
  if (path === '/__sync/pull') {
    const r = await rpc('sync_changes_since', { p_after: Number(body.after) || 0, p_exclude_origin: body.todos === true ? null : body.node, p_limit: 500 });
    return sendJson(res, 200, r);
  }
  // Lista das máquinas da rede (endereço e impressão da chave) e senha da rede (só a impressão):
  // as duas máquinas juntam as listas, e cada uma fica com a cópia completa.
  if (path === '/__sync/rede') {
    if (typeof body.url === 'string' && body.url) await rpc('sync_node_url', { p_node: body.node, p_url: body.url }).catch(() => {});
    if (body.registro && typeof body.registro === 'object') {
      await rpc('sync_registro_salvar', { p_maquinas: body.registro.maquinas ?? [], p_rede: body.registro.rede ?? null }).catch(() => {});
    }
    return sendJson(res, 200, { registro: await rpc('sync_registro') });
  }
  // Arquivos anexados: a lista dos que esta máquina tem e o conteúdo de um deles.
  if (path === '/__sync/arquivos') return sendJson(res, 200, { arquivos: await rpc('sync_arquivos') });
  if (path === '/__sync/arquivo') {
    const r = await arquivo('GET', body.b, body.n).catch(() => null);
    if (!r?.ok) return sendJson(res, 404, { error: 'Arquivo não encontrado.' });
    return res.writeHead(200, { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' }).end(Buffer.from(await r.arrayBuffer()));
  }
  // Cópia completa do central, para a reserva que acabou de ligar.
  if (path === '/__sync/copia') {
    return sendJson(res, 200, body.inicio === true ? await rpc('sync_copia_inicio')
      : await rpc('sync_copia_pagina', { p_tbl: String(body.tbl ?? ''), p_pk: String(body.pk ?? ''), p_limit: 500 }));
  }
  if (path === '/__sync/contagem') return sendJson(res, 200, { tabelas: await rpc('sync_contagem') });
  if (path === '/__sync/ping') { anotarVersao(body.node, body.versao); return sendJson(res, 200, { ok: true, versao: versaoRodando }); }
  // A TI pediu, na tela de outra máquina da rede, para esta se atualizar. O código vem sempre do GitHub.
  if (path === '/__sync/atualizar') {
    const u = await verificarAtualizacao();
    if (u?.erro) return sendJson(res, 400, { error: u.erro });
    if (!u?.nova) return sendJson(res, 200, { message: 'Essa máquina já está com a última versão.' });
    try { await aplicarAtualizacao(); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    return sendJson(res, 200, { message: 'Atualizando a outra máquina. Ela fica fora do ar por 1 ou 2 minutos e volta sozinha.' });
  }
  return sendJson(res, 404, { error: 'Rota não encontrada.' });
}

const BALDES = ['tarefas', 'mensagens', 'relatorios'];
/** Lê ou grava um arquivo anexado neste banco. */
function arquivo(method, balde, nome, corpo, tipo) {
  if (!BALDES.includes(balde) || typeof nome !== 'string' || !nome || nome.split('/').includes('..')) throw new Error('Arquivo inválido.');
  const key = getServiceKey();
  return fetch(`http://${API.host}:${API.port}/storage/v1/object/${balde}/${nome.split('/').map(encodeURIComponent).join('/')}`, {
    method, headers: { apikey: key, authorization: `Bearer ${key}`, ...(corpo ? { 'content-type': tipo } : {}) }, body: corpo, signal: AbortSignal.timeout(120_000),
  });
}

/** Grava as mudanças recebidas, uma leva por vez (as que chegam das outras e as que esta busca não se atropelam). */
let ultimaLeva = Promise.resolve();
function aplicarMudancas(changes) {
  const minha = ultimaLeva.then(() => rpc('sync_apply', { p_changes: changes }));
  ultimaLeva = minha.catch(() => {});
  return minha;
}

class ForaDoAr extends Error {}

/**
 * "Abre a porta" desta máquina para a rede de bancos: liga o link pela internet do Tailscale
 * (Funnel), que funciona mesmo para máquinas de OUTRAS contas do Tailscale, e o mantém ligado.
 * Devolve { publico } ou { link } (autorização pendente na conta do Tailscale) ou { error }.
 */
async function ligarPortaDaRede() {
  const info = tailscaleInfo();
  if (!info.instalado) return { error: 'Tailscale não instalado nesta máquina.' };
  if (info.publico) { await lembrarLinkPublico(true); enderecoCache.em = 0; return { publico: info.publico }; }
  if (info.estado !== 'Running') return { error: 'Entre na conta do Tailscale nesta máquina (Configurações › Rede e celulares).' };
  const r = ts(['funnel', '--bg', String(PORT)], 20000);
  const link = (r.out.match(/https:\/\/login\.tailscale\.com\/\S+/) ?? [])[0];
  if (link) return { link };
  const novo = tailscaleInfo();
  if (!novo.publico) return { error: r.out.slice(0, 300) || 'Não foi possível ligar o link pela internet.' };
  await lembrarLinkPublico(true);
  enderecoCache.em = 0;
  return { publico: novo.publico };
}

/** Fala com outra máquina da rede. */
function chamador(url, s) {
  return async (rota, payload, espera = 60000) => {
    const r = await fetch(`${url.replace(/\/$/, '')}/__sync/${rota}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ node: s.node, key: s.node_key, ...payload }), signal: AbortSignal.timeout(espera),
    }).catch(() => { throw new ForaDoAr('fora do alcance'); });
    if (r.status >= 502) throw new ForaDoAr(`respondeu ${r.status}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error ?? `Respondeu ${r.status}.`), { status: r.status });
    return j;
  };
}

/**
 * Reserva: toda vez que liga e o central responde, apaga os dados dela e fica com uma cópia exata do central.
 * Com o central fora do ar nada é apagado: ela segue servindo de ponto de acesso, e a limpeza fica para quando ele voltar.
 * O que foi gravado aqui nesse meio-tempo é enviado ao central antes (o banco recusa a limpeza se faltar algo lá).
 */
const limpeza = { pendente: true, situacao: 'esperando', em: null, registros: null, sobra: null, backup: null, erro: null, tentarEm: 0 };
const ANTES_DE_LIMPAR = 'antes-de-limpar', MANTER_LIMPEZAS = 5;
async function limparEIgualar(url, s) {
  const call = chamador(url, s);
  const hora = () => new Date().toLocaleTimeString('pt-BR');
  Object.assign(limpeza, { situacao: 'andamento', erro: null });
  try {
    const inicio = await call('copia', { inicio: true });
    if (!limpeza.backup) {
      limpeza.backup = await backupDaqui(ANTES_DE_LIMPAR, 'Não consegui fazer o backup desta máquina, então nada foi apagado.');
      for (const b of (await listarBackups()).filter((x) => x.nome.startsWith(`${ANTES_DE_LIMPAR}-`)).slice(MANTER_LIMPEZAS)) await rm(join(BACKUPS_DIR, b.nome), { force: true });
    }
    await rpc('sync_espelho_comecar', { p_inicio: inicio });
    for (let p = { tbl: '', pk: '', fim: false }; !p.fim;) {
      p = await call('copia', { tbl: p.tbl, pk: p.pk });
      if (p.linhas.length) await rpc('sync_espelho_guardar', { p_linhas: p.linhas });
    }
    // Direto no banco (sem o limite de tempo dos pedidos) e na fila das mudanças recebidas: uma coisa por vez.
    const minha = ultimaLeva.then(() => new Promise((ok, erro) => {
      const p = spawn('docker', ['exec', `supabase_db_${PROJECT}`, 'psql', '-U', 'postgres', '-q', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', 'select sync.espelhar()'], { windowsHide: true });
      let out = '', err = '';
      p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
      p.on('error', erro);
      p.on('close', (c) => { try { if (c !== 0) throw 0; ok(JSON.parse(out)); } catch { erro(new Error(err.match(/ERROR:\s*(.+)/)?.[1] ?? 'O banco não respondeu.')); } });
    }));
    ultimaLeva = minha.catch(() => {});
    const r = await minha;
    if (r.falta) {
      // O central ainda não tem algo daqui: manda tudo de novo e tenta na próxima volta. Nada foi apagado.
      await rpc('sync_reenviar', { p_peer: 'A' });
      enviarTudo.A = true;
      throw Object.assign(new Error(`${r.falta} registro(s) desta máquina ainda não chegaram ao central. Enviando antes de limpar.`), { falta: true });
    }
    Object.assign(limpeza, { pendente: false, situacao: 'feita', em: new Date().toISOString(), registros: r.registros, sobra: r.sobra });
    for (const k of Object.keys(copias)) delete copias[k];
    console.log(`[${hora()}] Reserva limpa e igualada ao central: ${r.registros} registros (${r.sobra} que só existiam aqui saíram; backup em backups\\${limpeza.backup}).`);
  } catch (e) {
    // Central ainda na versão anterior (404) ou caiu no meio: continua como está e tenta de novo.
    const espera = e instanceof ForaDoAr || e.status === 404;
    Object.assign(limpeza, { situacao: espera ? 'esperando' : 'erro', erro: e.status === 404 ? 'O central ainda está com uma versão antiga do sistema.' : espera ? null : String(e.message ?? e), tentarEm: Date.now() + (e.falta ? 3_000 : espera ? 10_000 : 30_000) });
    if (!espera) console.log(`[${hora()}] Limpeza da reserva adiada (nada foi apagado): ${limpeza.erro}`);
  }
}

/** Envia o que esta máquina fez e recebe o que as outras fizeram, com uma máquina da rede. */
async function trocarCom(url, s, peer, cursor, gravar, completo) {
  const resumo = { sent: 0, received: 0, conflicts: 0 };
  const call = chamador(url, s);
  anotarVersao(peer, (await call('ping', { versao: versaoRodando }, 6000)).versao);   // máquina fora do alcance: desiste rápido e tenta a próxima
  // Um registro pode chegar antes daquele de que depende (ex.: a pessoa numa leva e a conta dela na seguinte).
  // Se algo foi recusado e havia mais de uma leva, passa tudo de novo uma vez: o que já entrou é só conferido.
  let push = cursor.push, recusados = 0, levas = 0, repetiu = false;
  for (let i = 0; i < 400; i++) {
    // Tudo o que esta máquina tem (feito aqui ou recebido de outras), menos o que veio da própria máquina de destino.
    const out = await rpc('sync_changes_since', { p_after: push, p_exclude_origin: enviarTudo[peer] ? null : peer, p_limit: 500 });
    if (out.changes.length) { const r = await call('push', { changes: out.changes }); resumo.sent += r.applied ?? 0; recusados += r.errors ?? 0; levas++; }
    const avancou = out.last_seq > push;
    push = out.last_seq;
    if (!out.more || !avancou) {
      if (!recusados || levas < 2 || repetiu) { await gravar({ push }); break; }
      repetiu = true; push = cursor.push; continue;
    }
    if (!recusados) await gravar({ push });
  }
  delete enviarTudo[peer];
  let pull = cursor.pull;
  recusados = 0; levas = 0; repetiu = false;
  for (let i = 0; i < 400; i++) {
    const inc = await call('pull', { after: pull, todos: !!refazer[peer] });
    if (inc.changes?.length) {
      const r = await aplicarMudancas(inc.changes);
      resumo.received += r.applied ?? 0; resumo.conflicts += r.conflicts ?? 0; recusados += r.errors ?? 0; levas++;
    }
    const avancou = inc.last_seq > pull;
    pull = Math.max(pull, inc.last_seq ?? pull);
    if (!inc.more || !avancou) {
      if (!recusados || levas < 2 || repetiu) { await gravar({ pull }); resumo.incompleto = !!inc.more; break; }
      repetiu = true; pull = cursor.pull; continue;
    }
    if (!recusados) await gravar({ pull });
  }
  delete refazer[peer];
  await rpc('sync_erros_resolvidos').catch(() => {});
  // Número recebido acima da numeração local: a numeração desta máquina pula para cima (evita repetir número).
  if (resumo.received) await rpc('sync_ajustar_numeracao').catch(() => {});
  if (!completo) return resumo;
  // Arquivos anexados que a outra máquina tem e esta ainda não (até 25 por vez).
  try {
    const { arquivos } = await call('arquivos', {});
    for (const a of arquivos?.length ? await rpc('sync_arquivos_faltando', { p_lista: arquivos }) : []) {
      const r = await fetch(`${url.replace(/\/$/, '')}/__sync/arquivo`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ node: s.node, key: s.node_key, b: a.b, n: a.n }), signal: AbortSignal.timeout(120_000) });
      if (r.ok) await arquivo('POST', a.b, a.n, Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') ?? 'application/octet-stream');
    }
  } catch { /* a outra máquina ainda não tem esta versão, ou a rede caiu: tenta na próxima volta */ }
  const meu = await rpc('sync_registro').catch(() => null);
  const rede = await call('rede', { url: meuEndereco() ?? '', registro: meu }).catch(() => null);
  if (rede?.registro) await rpc('sync_registro_salvar', { p_maquinas: rede.registro.maquinas ?? [], p_rede: rede.registro.rede ?? null }).catch(() => {});
  if (!resumo.incompleto) await conferirCopia(peer, await call('contagem', {}).catch(() => null)).catch(() => {});
  return resumo;
}
/** Confere se as duas máquinas têm exatamente os mesmos dados. Diferença que não some sozinha: passa tudo de novo. */
const copias = {};
/** Máquinas de onde tudo vai ser buscado de novo, até o que nasceu aqui (e se perdeu aqui). */
const refazer = {};
/** Máquinas que perderam algo que elas mesmas tinham mandado (ex.: voltaram um backup antigo): recebem de volta também o que é delas. */
const enviarTudo = {};
async function conferirCopia(peer, la) {
  if (!la?.tabelas) return;   // a outra máquina ainda não tem esta versão
  const aqui = await rpc('sync_contagem');
  const dif = Object.keys(aqui).filter((t) => la.tabelas[t] && (la.tabelas[t].n !== aqui[t].n || la.tabelas[t].v !== aqui[t].v))
    .map((t) => ({ tabela: t, aqui: aqui[t].n, la: la.tabelas[t].n }));
  const antes = copias[peer] ?? { vezes: 0, refeita: 0 };
  const c = copias[peer] = { em: new Date().toISOString(), tabelas: Object.keys(aqui).length, registros: Object.values(aqui).reduce((n, x) => n + x.n, 0), dif, vezes: dif.length ? antes.vezes + 1 : 0, refeita: antes.refeita };
  if (c.vezes >= 4 && Date.now() - c.refeita > 6 * 3600_000) {
    c.refeita = Date.now(); c.vezes = 0;
    // Na reserva vale o que está no central: limpa e copia de novo, em vez de mandar para lá o que sobrou aqui.
    if (peer === 'A') { Object.assign(limpeza, { pendente: true, situacao: 'esperando', backup: null, tentarEm: 0 }); return; }
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Rede de bancos: ${dif.length} tabela(s) diferente(s) da máquina ${peer}; copiando tudo de novo.`);
    await rpc('sync_recopiar', { p_peer: peer });
    refazer[peer] = true;
  }
}

let sincronizando = false;
/**
 * Rede em malha: a cada 5 s esta máquina troca dados com TODAS as outras máquinas da rede que
 * estiverem no ar (não só com a principal). Cada uma guarda a cópia completa e repassa o que
 * recebeu; enquanto sobrar uma máquina ligada, nenhum dado se perde.
 */
async function syncOnce(completo = true) {
  if (sincronizando) return { skipped: true };
  sincronizando = true;
  const hora = () => new Date().toLocaleTimeString('pt-BR');
  try {
    const s = await rpc('sync_secret');
    // Acabou de entrar na rede: ainda não tem os dados do central.
    if (s && `${s.role}${s.node}` !== papelVisto) { trocouDesdeQueSubiu = false; papelVisto = `${s.role}${s.node}`; }
    if (!s?.enabled) { enderecosDaRede = []; servidoresDaRede = []; trocouDesdeQueSubiu = true; return { off: true }; }
    const eu = await rpc('sync_eu', { p_url: meuEndereco() ?? '' }).catch(() => 'ok');
    if (eu === 'removida') {
      servidoresDaRede = [];
      await rpc('sync_record', { p_push: null, p_pull: null, p_sent: 0, p_error: 'Esta máquina foi removida da rede pela TI. Ela continua funcionando sozinha, sem trocar dados.' }).catch(() => {});
      return { error: 'Máquina removida da rede.' };
    }
    estaMaquina = s.node;
    servidoresDaRede = (await rpc('rede_servidores').catch(() => null))?.map(({ no, url, central }) => ({ no, url, central })) ?? servidoresDaRede;
    const st = await rpc('sync_status');
    const outras = (st.nodes ?? []).filter((n) => !n.eu && !n.removido && n.node !== s.node);
    // Máquina pela qual esta entrou: o endereço digitado na entrada também vale.
    if (s.central_url && s.role === 'filial' && !outras.some((n) => n.node === (s.central_node || 'A'))) {
      outras.push({ node: s.central_node || 'A', name: 'principal', url: s.central_url });
    }
    enderecosDaRede = [...new Set(outras.map((n) => n.url).concat(s.role === 'filial' ? s.central_url : null).filter(Boolean).map((u) => u.replace(/\/$/, '')))].sort();
    if (!outras.length) { trocouDesdeQueSubiu = true; return { off: true }; }
    const total = { sent: 0, received: 0, conflicts: 0, ok: [], fora: [], incompleto: false };
    for (const n of outras.sort((a, b) => a.node.localeCompare(b.node))) {
      const enderecos = [...new Set([n.url, n.node === (s.central_node || 'A') && s.role === 'filial' ? s.central_url : null].filter(Boolean))];
      if (!enderecos.length) { total.fora.push(n.name); continue; }
      const pc = await rpc('sync_peer', { p_peer: n.node });
      let feito = false, erro = null;
      for (const url of enderecos) {
        try {
          const r = await trocarCom(url, s, n.node, { push: Number(pc.push_cursor), pull: Number(pc.pull_cursor) },
            (c) => rpc('sync_peer_record', { p_peer: n.node, p_push: c.push ?? null, p_pull: c.pull ?? null, p_error: null }), completo);
          total.sent += r.sent; total.received += r.received; total.conflicts += r.conflicts; total.incompleto ||= !!r.incompleto;
          await rpc('sync_peer_record', { p_peer: n.node, p_push: null, p_pull: null, p_error: null });
          feito = true;
          if (limpeza.pendente && n.node === 'A' && s.role === 'filial' && !r.incompleto && Date.now() >= limpeza.tentarEm) await limparEIgualar(url, s);
          break;
        } catch (e) { erro = e; if (!(e instanceof ForaDoAr)) break; }
      }
      if (feito) total.ok.push(n.name);
      else {
        total.fora.push(n.name);
        await rpc('sync_peer_record', { p_peer: n.node, p_push: null, p_pull: null, p_error: erro instanceof ForaDoAr ? 'Fora do ar ou fora do alcance.' : String(erro?.message ?? erro) }).catch(() => {});
      }
    }
    const msg = !total.ok.length
      ? 'Nenhuma outra máquina da rede respondeu (sem internet, Tailscale desligado ou computadores desligados). Esta máquina segue funcionando sozinha e envia tudo quando a rede voltar.'
      : total.fora.length ? `Fora do ar agora: ${total.fora.join(', ')}. Dados trocados com: ${total.ok.join(', ')} às ${hora()}.` : null;
    // Trocou com pelo menos uma: marca a hora da última sincronização (e depois o aviso das que estão fora).
    if (total.ok.length) await rpc('sync_record', { p_push: null, p_pull: null, p_sent: total.sent, p_error: null }).catch(() => {});
    if (msg) await rpc('sync_record', { p_push: null, p_pull: null, p_sent: 0, p_error: msg }).catch(() => {});
    if (total.sent || total.received) console.log(`[${hora()}] Rede de bancos: ${total.sent} enviado(s), ${total.received} recebido(s) (com ${total.ok.join(', ')}).`);
    // Em dia: trocou com quem está no ar. Uma cópia que nunca recebeu os dados não serve de reserva.
    trocouDesdeQueSubiu = total.incompleto ? trocouDesdeQueSubiu : total.ok.length > 0 || s.role === 'central' || !!st.last_ok;
    return total.ok.length ? total : { error: msg };
  } catch (e) {
    return { error: String(e.message ?? e) };
  } finally {
    sincronizando = false;
  }
}
// Dados novos a cada 5 s; anexos, lista de máquinas e conferência da cópia a cada 30 s.
let voltas = 0;
setInterval(() => { if (!sincronizando) syncOnce(++voltas % 6 === 0).catch(() => {}); }, 5000).unref();
setTimeout(() => { syncOnce().catch(() => {}); }, 3000).unref();
/** Gravaram algo aqui: copia já para as outras máquinas, sem esperar a próxima volta (se esta cair, o dado já está lá). */
let avisoMudanca = null, ultimaMudanca = 0, maisMudanca = false;
function avisarMudanca() {
  if (!enderecosDaRede.length) return;
  if (avisoMudanca) { maisMudanca = true; return; }   // gravaram durante a cópia: repete assim que ela terminar
  avisoMudanca = setTimeout(async () => {
    try {
      const n = await rpc('sync_ultima');
      if (n !== ultimaMudanca) {
        for (let i = 0; sincronizando && i < 40; i++) await new Promise((r) => setTimeout(r, 100));
        ultimaMudanca = n;
        await syncOnce(false);
      }
    } catch { /* fica para a próxima volta */ }
    setTimeout(() => { avisoMudanca = null; if (maisMudanca) { maisMudanca = false; avisarMudanca(); } }, 300);
  }, 150);
}
/** Cópia de segurança deste banco (em backups\\, ao lado do sistema). */
async function backupDaqui(motivo, falha = 'Não consegui fazer o backup desta máquina, então nada foi trocado.') {
  await mkdir(BACKUPS_DIR, { recursive: true });
  const nome = `${motivo}-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}.sql`;
  const ok = await new Promise((fim) => {
    const p = spawn('cmd.exe', ['/d', '/s', '/c', `"docker exec supabase_db_${PROJECT} pg_dumpall -U postgres > "${join(BACKUPS_DIR, nome)}.parcial""`], { windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' });
    p.on('error', () => fim(false)); p.on('close', (c) => fim(c === 0));
  });
  // Só vira backup de verdade quando terminou inteiro.
  const parcial = join(BACKUPS_DIR, `${nome}.parcial`);
  const st = ok ? await stat(parcial).catch(() => null) : null;
  if (!st || st.size < 10_000) { await rm(parcial, { force: true }).catch(() => {}); throw new Error(falha); }
  await rename(parcial, join(BACKUPS_DIR, nome));
  return nome;
}

// ---------- Backup automático: cada máquina guarda o seu, 2 vezes por dia ----------
const AUTOMATICO = 'automatico', BACKUP_A_CADA = 12 * 3600_000, MANTER_AUTOMATICOS = 10;
let backupErro = null, fazendoBackup = null;
const automaticos = async () => (await listarBackups()).filter((b) => b.nome.startsWith(`${AUTOMATICO}-`));
function backupAutomatico() {
  fazendoBackup ??= (async () => {
    const nome = await backupDaqui(AUTOMATICO, 'Não consegui fazer o backup. Confira se o banco está ligado e se há espaço no disco.');
    backupErro = null;
    for (const b of (await automaticos()).slice(MANTER_AUTOMATICOS)) await rm(join(BACKUPS_DIR, b.nome), { force: true });
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Backup automático feito: backups\\${nome}`);
    return nome;
  })().catch((e) => { backupErro = e.message; throw e; }).finally(() => { fazendoBackup = null; });
  return fazendoBackup;
}
async function conferirBackup() {
  const ultimo = (await automaticos())[0];
  if (bancoNoAr && (!ultimo || Date.now() - Date.parse(ultimo.em) > BACKUP_A_CADA)) await backupAutomatico();
}
setTimeout(() => conferirBackup().catch(() => {}), 3 * 60_000).unref();
setInterval(() => conferirBackup().catch(() => {}), 30 * 60_000).unref();

async function syncAdmin(req, res, path) {
  try {
    if (path === '/__vc/sync' && req.method === 'GET') {
      const [status, conflicts] = await Promise.all([rpc('sync_status'), rpc('sync_conflicts', { p_limit: 30 })]);
      const ts = tailscaleAddress();
      const lan = lanAddresses()[0];
      return sendJson(res, 200, {
        ...status, conflicts,
        servidores: await rpc('rede_servidores').catch(() => []), copias,
        versoes: { ...versoes, [status.node]: versaoRodando }, versao_github: upd.ultima?.sha ?? null,
        limpeza: status.enabled && status.role === 'filial' ? { situacao: limpeza.situacao, em: limpeza.em, registros: limpeza.registros, sobra: limpeza.sobra, backup: limpeza.backup, erro: limpeza.erro } : null,
        backup: { ultimo: (await automaticos())[0] ?? null, quantidade: (await automaticos()).length, erro: backupErro },
        sugestao_endereco: meuEndereco() ?? (ts ? `http://${ts}:${PORT}` : lan ? `http://${lan.address}:${PORT}` : null),
        tailscale: ts,
        link_publico: tailscaleInfo().publico ?? null,
      });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Método não permitido.' });
    const body = await readBody(req);
    if (path === '/__vc/sync/config') {
      const p = {};
      if (typeof body.machine_name === 'string') p.machine_name = body.machine_name.slice(0, 60);
      if (body.role === 'central') p.role = 'central';
      if (body.role === 'filial') {
        const c = decodeCode(body.code);
        if (!c?.u || !c?.n || !c?.k) return sendJson(res, 400, { error: 'Código de conexão inválido. Copie o código inteiro gerado na central.' });
        // Confere a central antes de salvar.
        const ok = await fetch(`${c.u.replace(/\/$/, '')}/__sync/ping`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ node: c.n, key: c.k }), signal: AbortSignal.timeout(15000),
        }).then((r) => r.status).catch(() => 0);
        if (ok === 0) return sendJson(res, 400, { error: `Não consegui falar com a central em ${c.u}. Confira se a central está ligada, com a sincronização ativa, e se as duas máquinas estão no Tailscale.` });
        if (ok === 401) return sendJson(res, 400, { error: 'A central recusou este código (máquina removida ou sincronização desligada na central).' });
        Object.assign(p, { role: 'filial', node: c.n, central_url: c.u, node_key: c.k, machine_name: body.machine_name || c.m || '' });
      }
      if (typeof body.enabled === 'boolean') p.enabled = body.enabled;
      const r = await rpc('sync_configure', { p });
      if (p.enabled) setTimeout(() => syncOnce().catch(() => {}), 500);
      return sendJson(res, 200, { ...r, message: p.enabled === true ? 'Sincronização ativada.' : p.enabled === false ? 'Sincronização desativada.' : 'Configuração salva.' });
    }
    if (path === '/__vc/sync/backup') return sendJson(res, 200, { message: `Backup feito: backups\\${await backupAutomatico()}` });
    if (path === '/__vc/sync/atualizar') {
      const [s, st] = await Promise.all([rpc('sync_secret'), rpc('sync_status')]);
      const m = (st.nodes ?? []).find((n) => n.node === body.node && !n.eu && !n.removido);
      if (!m?.url) return sendJson(res, 400, { error: 'Máquina não encontrada ou sem endereço.' });
      const r = await fetch(`${m.url.replace(/\/$/, '')}/__sync/atualizar`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ node: s.node, key: s.node_key }), signal: AbortSignal.timeout(90_000) }).catch(() => null);
      if (!r || r.status >= 502) return sendJson(res, 400, { error: 'Essa máquina não respondeu agora.' });
      if (r.status === 404) return sendJson(res, 400, { error: `A versão de "${m.name}" é antiga e ainda não aceita este pedido. Só desta vez, atualize nela: Configurações › Atualizações › Atualizar agora.` });
      const j = await r.json().catch(() => ({}));
      return sendJson(res, r.ok ? 200 : 400, j);
    }
    if (path === '/__vc/sync/recopiar') {
      if (!/^[A-Z]$/.test(body.node ?? '')) return sendJson(res, 400, { error: 'Máquina inválida.' });
      while (sincronizando) await new Promise((r) => setTimeout(r, 200));
      const s = await rpc('sync_secret');
      const limpar = s.role === 'filial' && body.node === 'A';
      if (limpar) Object.assign(limpeza, { pendente: true, situacao: 'esperando', backup: null, tentarEm: 0 });
      else { await rpc('sync_recopiar', { p_peer: body.node }); refazer[body.node] = true; }
      const r = await syncOnce(true);
      if (limpar && !r.error && limpeza.situacao !== 'feita') return sendJson(res, 400, { error: limpeza.erro ?? 'O central não respondeu. Nada foi apagado; tento de novo sozinho.' });
      return sendJson(res, r.error ? 400 : 200, r.error ? { error: r.error } : { message: 'Cópia refeita e conferida.' });
    }
    if (path === '/__vc/sync/entrar-rede') {
      const endereco = String(body.endereco ?? '').trim().replace(/\/$/, '');
      if (!/^https?:\/\/[\w.:-]+$/.test(endereco)) return sendJson(res, 400, { error: 'Informe o endereço da máquina principal, ex.: https://nome.ts.net ou http://100.101.102.103:5173' });
      const substituir = body.substituir === true;
      // Confere tudo e guarda uma cópia antes: só depois os dados desta máquina dão lugar aos da rede.
      const antes = await rpc('sync_status');
      if (antes.enabled && (antes.nodes ?? []).some((n) => !n.eu && !n.removido)) return sendJson(res, 400, { error: 'Esta máquina já faz parte de uma rede de bancos.' });
      if (endereco === meuEndereco()) return sendJson(res, 400, { error: 'Este é o endereço desta própria máquina. Digite o do banco central.' });
      const copia = substituir ? await backupDaqui('antes-de-entrar-na-rede') : null;
      const r = await fetch(`${endereco}/__sync/entrar`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ senha: String(body.senha ?? ''), nome: String(body.nome ?? ''), url: meuEndereco() ?? '' }), signal: AbortSignal.timeout(20000),
      }).catch(() => null);
      if (!r) return sendJson(res, 400, { error: `Não consegui falar com a principal em ${endereco}. Confira o endereço e se ela está ligada e na internet.` });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return sendJson(res, 400, { error: j.error ?? `A principal respondeu ${r.status}.` });
      const st = await rpc('sync_entrar_configurar', { p: { node: j.node, node_key: j.key, central_url: endereco, central_node: j.central_node ?? 'A', machine_name: j.name, limites: j.limites ?? {}, substituir } });
      trocouDesdeQueSubiu = false;
      await ligarPortaDaRede();
      setTimeout(() => syncOnce().catch(() => {}), 500);
      return sendJson(res, 200, { ...st, message: `Pronto: esta máquina entrou na rede como "${j.name}" (máquina ${j.node}). Os dados do central estão chegando.${copia ? ` Os dados antigos ficaram em backups\\${copia}. Entre de novo com a conta que você usa no central.` : ''}`, trocou: substituir });
    }
    if (path === '/__vc/sync/node-add') {
      const endereco = String(body.address ?? '').trim().replace(/\/$/, '');
      if (!/^https?:\/\/[\w.:-]+$/.test(endereco)) return sendJson(res, 400, { error: 'Informe o endereço da central, ex.: http://100.101.102.103:5173' });
      const n = await rpc('sync_node_add', { p_name: body.name });
      return sendJson(res, 200, { ...n, code: encodeCode({ u: endereco, n: n.node, k: n.key, m: n.name }) });
    }
    if (path === '/__vc/sync/porta') {
      const r = await ligarPortaDaRede();
      if (r.error) return sendJson(res, 400, { error: r.error });
      if (r.link) return sendJson(res, 200, { link: r.link, message: 'Autorize o link pela internet na conta do Tailscale desta máquina (abra o link) e clique de novo.' });
      setTimeout(() => syncOnce().catch(() => {}), 500);
      return sendJson(res, 200, { publico: r.publico, message: `Porta aberta: as outras máquinas (de qualquer conta do Tailscale) chegam aqui por ${r.publico}.` });
    }
    if (path === '/__vc/sync/node-remove') { await rpc('sync_node_remove', { p_node: body.node }); return sendJson(res, 200, { message: 'Máquina removida.' }); }
    if (path === '/__vc/sync/resolve') { await rpc('sync_conflict_resolve', { p_id: body.id ?? null }); return sendJson(res, 200, { message: 'Marcado como resolvido.' }); }
    if (path === '/__vc/sync/now') {
      const r = await syncOnce();
      if (r.error) return sendJson(res, 502, { error: r.error });
      return sendJson(res, 200, { ...r, message: r.off ? 'Nada a fazer: ainda não há outra máquina na rede.' : `Sincronizado: ${r.sent ?? 0} enviado(s), ${r.received ?? 0} recebido(s).` });
    }
    return sendJson(res, 404, { error: 'Rota não encontrada.' });
  } catch (e) {
    return sendJson(res, 400, { error: String(e.message ?? e) });
  }
}


// ---------- Atualizações pelo GitHub ----------
// Confere de hora em hora (quando há internet) se há versão nova no repositório e, se o
// administrador ligou a opção, baixa e instala sozinho (windows/atualizar.ps1 faz cópia dos
// dados, troca os arquivos, aplica as mudanças do banco e religa; se falhar, volta à versão anterior).
const UPD_CFG = JSON.parse(await readFile('atualizacao.json', 'utf8').catch(() => '{}'));
const UPD_API = process.env.VC_ATUALIZACAO_API || 'https://api.github.com';
const VC_DIR = resolve('.vc');
const DEV = existsSync(resolve('..', '.git'));
const upd = { verificando: false, aplicando: false, ultima: null };
async function lerJson(f, padrao) { try { return JSON.parse((await readFile(f, 'utf8')).replace(/^\uFEFF/, '')); } catch { return padrao; } }
// Instalado pelo ZIP: atualiza sozinho, a não ser que a TI desligue. Na pasta do repositório (git), só quando pedirem.
const updConfig = async () => ({ automatico: !DEV, horario: 'sempre', ...(await lerJson(join(VC_DIR, 'atualizacao.json'), {})) });
async function salvarUpdConfig(c) {
  await mkdir(VC_DIR, { recursive: true });
  const f = join(VC_DIR, 'atualizacao.json');
  await writeFile(f, JSON.stringify(c, null, 2));
  // A chave do GitHub fica legível só para o usuário do Windows que roda o sistema.
  spawnSync('icacls', [f, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`], { stdio: 'ignore', windowsHide: true });
}
async function versaoInstalada() {
  if (DEV) {
    const r = spawnSync('git', ['-C', resolve('..'), 'log', '-1', '--format=%H|%cI|%s'], { encoding: 'utf8', windowsHide: true });
    const [sha, data, ...msg] = (r.stdout ?? '').trim().split('|');
    return { sha: sha || null, data: data || null, mensagem: msg.join('|') || null };
  }
  const v = await lerJson(join(VC_DIR, 'versao.json'), {});
  // O próprio ZIP do GitHub diz qual versão é (vale também para quem instalou de novo por cima).
  const [sha, data] = (await readFile('versao-git.txt', 'utf8').catch(() => '')).trim().split('|');
  if (/^[0-9a-f]{40}$/.test(sha)) return { sha, data: data || null, atualizado_em: v.sha === sha ? v.atualizado_em || null : null };
  return { sha: v.sha || null, data: v.data || null, atualizado_em: v.atualizado_em || null };
}
function ghHeaders(token) {
  const h = { accept: 'application/vnd.github+json', 'user-agent': 'vacuum-center-atualizador', 'x-github-api-version': '2022-11-28' };
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}
async function verificarAtualizacao() {
  if (upd.verificando) return upd.ultima;
  upd.verificando = true;
  const cfg = await updConfig();
  const em = new Date().toISOString();
  try {
    if (!UPD_CFG.repositorio) throw new Error('Repositório não configurado (atualizacao.json).');
    const r = await fetch(`${UPD_API}/repos/${UPD_CFG.repositorio}/commits/${encodeURIComponent(UPD_CFG.ramo || 'main')}`,
      { headers: ghHeaders(cfg.token), signal: AbortSignal.timeout(20000) });
    if (r.status === 401) throw new Error('A chave do GitHub é inválida ou venceu. Cadastre uma nova.');
    if (r.status === 404 || r.status === 403) throw new Error(cfg.token ? 'A chave do GitHub não tem acesso a este repositório.' : 'Não encontrei o repositório no GitHub (ele pode ter ficado privado): confira o endereço ou cadastre a chave do GitHub abaixo.');
    if (!r.ok) throw new Error(`O GitHub respondeu com erro (${r.status}).`);
    const c = await r.json();
    const inst = await versaoInstalada();
    let nova = c.sha !== inst.sha, atras = nova ? null : 0, pendentes = [];
    if (nova && inst.sha) {
      // Compara a versão deste computador com a do GitHub: quantas atualizações faltam e quais são.
      const cmp = await fetch(`${UPD_API}/repos/${UPD_CFG.repositorio}/compare/${inst.sha}...${c.sha}`,
        { headers: ghHeaders(cfg.token), signal: AbortSignal.timeout(20000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (cmp?.status === 'behind' || cmp?.status === 'identical') { nova = false; atras = 0; }   // este computador já está à frente
      else if (cmp) {
        atras = cmp.ahead_by ?? null;
        pendentes = (cmp.commits ?? []).slice(-20).reverse().map((x) => ({
          sha: x.sha, data: x.commit?.committer?.date ?? null, mensagem: (x.commit?.message ?? '').split('\n')[0],
        }));
      }
    }
    upd.ultima = { em, sha: c.sha, data: c.commit?.committer?.date ?? null, mensagem: (c.commit?.message ?? '').split('\n')[0], nova, atras, pendentes, erro: null };
  } catch (e) {
    const semRede = e?.name === 'TimeoutError' || /fetch failed|ENOTFOUND|EAI_AGAIN|ECONN/i.test(String(e?.cause?.code ?? e?.message));
    upd.ultima = { ...(upd.ultima ?? {}), em, erro: semRede ? 'Sem internet no momento. O sistema tenta de novo sozinho.' : e.message };
  } finally { upd.verificando = false; }
  return upd.ultima;
}
const psq = (v) => `'${String(v).replace(/'/g, "''")}'`;
function iniciarAtualizador(comandoBase) {
  // Roda o atualizador fora deste processo (ele para este servidor e o religa depois).
  // "cmd start" sobrevive ao fim do servidor; os argumentos vão codificados (caminhos com espaço/acentos).
  const nodeArgs = process.argv.slice(1).map((a) => a.replace(/^.*[\\/]offline\.mjs$/, 'offline.mjs')).join(' ');
  const comando = `${comandoBase} -ServidorPid ${process.pid} -NodeExe ${psq(process.execPath)} -NodeArgs ${psq(nodeArgs)} -Porta ${PORT}`;
  const codificado = Buffer.from(comando, 'utf16le').toString('base64');
  spawn('cmd.exe', ['/c', 'start', '""', '/b', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', codificado],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
async function aplicarAtualizacao() {
  if (upd.aplicando) throw new Error('Uma atualização já está em andamento.');
  const u = await verificarAtualizacao();
  if (!u?.sha || u.erro) throw new Error(u?.erro ?? 'Não foi possível consultar o GitHub.');
  upd.aplicando = true;
  if (DEV) {
    // Pasta do repositório (git): traz a versão nova com git, sem apagar trabalho local.
    try {
      const script = resolve('windows', 'atualizar-git.ps1');
      if (!existsSync(script)) throw new Error('O atualizador (atualizar-git.ps1) não está nesta pasta.');
      await mkdir(VC_DIR, { recursive: true });
      await writeFile(join(VC_DIR, 'atualizacao-estado.json'), JSON.stringify({ etapa: 'Iniciando a atualização', situacao: 'andamento', versao: u.sha, em: new Date().toISOString() }));
      iniciarAtualizador(`& ${psq(script)} -Destino ${psq(resolve('.'))} -Versao ${psq(u.sha)} -Ramo ${psq(UPD_CFG.ramo || 'main')}`);
      console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Atualizando (git) para ${u.sha.slice(0, 7)}: o servidor vai reiniciar.`);
      return;
    } catch (e) { upd.aplicando = false; throw e; }
  }
  try {
    const cfg = await updConfig();
    const pasta = join(VC_DIR, 'download');
    await rm(pasta, { recursive: true, force: true });
    await mkdir(pasta, { recursive: true });
    const r = await fetch(`${UPD_API}/repos/${UPD_CFG.repositorio}/zipball/${u.sha}`, { headers: ghHeaders(cfg.token), signal: AbortSignal.timeout(600000) });
    if (!r.ok) throw new Error(`Não foi possível baixar a versão nova (${r.status}).`);
    const zip = join(pasta, 'versao.zip');
    await writeFile(zip, Buffer.from(await r.arrayBuffer()));
    const x = spawnSync(join(process.env.WINDIR ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', pasta], { windowsHide: true, timeout: 300000 });
    if (x.status !== 0) throw new Error('Não foi possível abrir o arquivo baixado.');
    const topo = (await readdir(pasta, { withFileTypes: true })).find((d) => d.isDirectory());
    const novo = topo && join(pasta, topo.name, 'sistema');
    const script = novo && join(novo, 'windows', 'atualizar.ps1');
    if (!script || !existsSync(script) || !existsSync(join(novo, 'offline.mjs'))) throw new Error('A versão baixada não tem o atualizador.');
    await writeFile(join(VC_DIR, 'atualizacao-estado.json'), JSON.stringify({ etapa: 'Iniciando a atualização', situacao: 'andamento', versao: u.sha, em: new Date().toISOString() }));
    // Roda o atualizador da versão NOVA fora deste processo (ele para este servidor e o religa depois).
    // "cmd start" sobrevive ao fim do servidor; os argumentos vão codificados (caminhos com espaço/acentos).
    iniciarAtualizador(`& ${psq(script)} -Novo ${psq(novo)} -Destino ${psq(resolve('.'))} -Versao ${psq(u.sha)} -Data ${psq(u.data ?? '')}`);
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Atualizando para ${u.sha.slice(0, 7)}: o servidor vai reiniciar.`);
  } catch (e) { upd.aplicando = false; throw e; }
}
/** Versão que está rodando agora e a das outras máquinas da rede (contada por elas na troca de dados). */
let versaoRodando = null;
versaoInstalada().then((v) => { versaoRodando = v.sha; }, () => {});
const versoes = {}, versoesVistas = new Set();
function anotarVersao(no, sha) {
  versoes[no] = typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  // Outra máquina está com uma versão diferente: confere o GitHub já, sem esperar a próxima hora.
  if (!versoes[no] || versoes[no] === versaoRodando || versoesVistas.has(versoes[no]) || process.env.VC_SEM_ATUALIZACAO === '1') return;
  versoesVistas.add(versoes[no]);
  setTimeout(cicloAtualizacao, 5_000);
}
async function cicloAtualizacao() {
  try {
    const cfg = await updConfig();
    const u = await verificarAtualizacao();   // mesmo sem o automático, mantém a tela informada
    if (!cfg.automatico) return;
    const hora = new Date().getHours();
    // Não repete sozinho uma versão que já falhou (o administrador pode tentar de novo pela tela).
    const est = await lerJson(join(VC_DIR, 'atualizacao-estado.json'), null);
    // Se nada chegou a ser alterado (Docker ou internet fora na hora), tenta de novo na próxima hora.
    if (est?.situacao === 'erro' && est?.versao === u?.sha && !/Nada foi alterado/.test(est.erro ?? '')) return;
    if (u?.nova && !u.erro && (cfg.horario !== 'madrugada' || hora < 6)) await aplicarAtualizacao();
  } catch (e) { console.error('Atualização automática:', e.message); }
}
// VC_SEM_ATUALIZACAO=1: servidor extra (teste ou segunda instalação no mesmo PC) não se atualiza sozinho.
if (process.env.VC_SEM_ATUALIZACAO !== '1') {
  setTimeout(cicloAtualizacao, 2 * 60_000);
  setTimeout(() => verificarAtualizacao(), 15_000);
  setInterval(cicloAtualizacao, 60 * 60_000);
}

// ---------- Armazenamento (aba "Armazenamento" em Configurações, só TI) ----------
const BACKUPS_DIR = resolve('..', 'backups');
const MANTER_BACKUPS = 5;
/** "12.98GB" -> bytes */
function bytesDe(t) {
  const m = String(t ?? '').match(/([\d.]+)\s*([kKMGT]?B)/);
  if (!m) return 0;
  return Math.round(Number(m[1]) * ({ B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 }[m[2]] ?? 1));
}
function docker(args, timeout = 60000) {
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout, windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}
/** Imagens antigas do Supabase que nenhum container usa (sobras de atualizações). Não mexe em imagens de outros programas. */
function imagensAntigas() {
  const usadas = new Set();
  const ids = docker(['ps', '-aq']).out.split(/\s+/).filter(Boolean);
  if (ids.length) docker(['inspect', '--format', '{{.Image}}', ...ids]).out.split(/\r?\n/).forEach((x) => usadas.add(x.trim()));
  return docker(['images', '--no-trunc', '--format', '{{.ID}}\t{{.Repository}}:{{.Tag}}\t{{.Size}}']).out.split(/\r?\n/)
    .map((l) => l.split('\t')).filter((c) => c.length === 3)
    .map(([id, nome, tam]) => ({ id, nome, bytes: bytesDe(tam) }))
    .filter((i) => i.nome.startsWith('public.ecr.aws/supabase/') && !usadas.has(i.id));
}
async function listarBackups() {
  try {
    const nomes = (await readdir(BACKUPS_DIR)).filter((n) => n.endsWith('.sql'));
    const itens = await Promise.all(nomes.map(async (n) => { const st = await stat(join(BACKUPS_DIR, n)); return { nome: n, bytes: st.size, em: st.mtime.toISOString() }; }));
    return itens.sort((a, b) => b.em.localeCompare(a.em));
  } catch { return []; }
}
async function discoDocker() {
  const pasta = join(process.env.LOCALAPPDATA ?? '', 'Docker', 'wsl');
  let total = 0;
  for (const sub of ['disk', 'main', 'data']) {
    try { for (const n of await readdir(join(pasta, sub))) if (/\.vhdx$/i.test(n)) total += (await stat(join(pasta, sub, n))).size; } catch { /* não existe */ }
  }
  return total || null;
}
async function armazenamentoAdmin(req, res, path) {
  try {
    if (path === '/__vc/armazenamento' && req.method === 'GET') {
      let disco = null;
      try {
        const f = await statfs(resolve('.').slice(0, 3));
        disco = { unidade: resolve('.').slice(0, 2), total: f.blocks * f.bsize, livre: f.bavail * f.bsize };
      } catch { /* sem informação */ }
      const df = docker(['system', 'df', '--format', '{{json .}}']);
      const tipos = df.ok ? df.out.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
      const de = (t) => tipos.find((x) => x.Type === t);
      const antigas = df.ok ? imagensAntigas() : [];
      const backups = await listarBackups();
      return sendJson(res, 200, {
        disco,
        docker: df.ok ? {
          arquivo_disco: await discoDocker(),
          imagens: bytesDe(de('Images')?.Size), volumes: bytesDe(de('Local Volumes')?.Size),
          cache: bytesDe(de('Build Cache')?.Size), containers: bytesDe(de('Containers')?.Size),
          imagens_antigas: { quantidade: antigas.length, bytes: antigas.reduce((s, i) => s + i.bytes, 0), nomes: antigas.map((i) => i.nome) },
        } : null,
        backups: { quantidade: backups.length, bytes: backups.reduce((s, b) => s + b.bytes, 0), manter: MANTER_BACKUPS, itens: backups.slice(0, 50) },
      });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Método não permitido.' });
    const { acao } = await readBody(req);
    if (acao === 'imagens') {
      let ok = 0; let liberado = 0;
      for (const i of imagensAntigas()) { if (docker(['rmi', i.id], 180000).ok) { ok += 1; liberado += i.bytes; } }
      console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Armazenamento: ${ok} imagem(ns) antiga(s) do Docker removida(s).`);
      return sendJson(res, 200, { message: ok ? `${ok} versão(ões) antiga(s) removida(s) (~${(liberado / 1e9).toFixed(1)} GB).` : 'Nada para remover.' });
    }
    if (acao === 'cache') {
      const r = docker(['builder', 'prune', '-f'], 180000);
      return sendJson(res, r.ok ? 200 : 500, r.ok ? { message: 'Cache do Docker limpo.' } : { error: 'Não consegui limpar o cache do Docker.' });
    }
    if (acao === 'backups') {
      const antigos = (await listarBackups()).slice(MANTER_BACKUPS);
      for (const b of antigos) await rm(join(BACKUPS_DIR, b.nome), { force: true });
      console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Armazenamento: ${antigos.length} backup(s) antigo(s) apagado(s).`);
      return sendJson(res, 200, { message: antigos.length ? `${antigos.length} backup(s) antigo(s) apagado(s). Os ${MANTER_BACKUPS} mais recentes foram mantidos.` : 'Nada para apagar.' });
    }
    return sendJson(res, 400, { error: 'Ação inválida.' });
  } catch (e) {
    return sendJson(res, 500, { error: e?.message ?? 'Falha ao ler o armazenamento.' });
  }
}

async function atualizacaoAdmin(req, res, path) {
  try {
    if (path === '/__vc/atualizacao' && req.method === 'GET') {
      const cfg = await updConfig();
      return sendJson(res, 200, {
        repositorio: UPD_CFG.repositorio ?? null, ramo: UPD_CFG.ramo ?? 'main', desenvolvimento: DEV,
        instalada: await versaoInstalada(), ultima: upd.ultima, verificando: upd.verificando,
        automatico: !!cfg.automatico, horario: cfg.horario ?? 'sempre', tem_chave: !!cfg.token,
        estado: await lerJson(join(VC_DIR, 'atualizacao-estado.json'), null),
      });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Método não permitido.' });
    const body = await readBody(req);
    if (path === '/__vc/atualizacao/config') {
      const cfg = await updConfig();
      if (typeof body.automatico === 'boolean') cfg.automatico = body.automatico;
      if (body.horario === 'sempre' || body.horario === 'madrugada') cfg.horario = body.horario;
      if (body.remover_chave) delete cfg.token;
      if (typeof body.token === 'string' && body.token.trim()) {
        const t = body.token.trim();
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) return sendJson(res, 400, { error: 'Isso não parece uma chave do GitHub (começa com github_pat_ ou ghp_).' });
        cfg.token = t;
      }
      await salvarUpdConfig(cfg);
      if (body.token || body.remover_chave) await verificarAtualizacao();
      return sendJson(res, 200, { message: body.token ? 'Chave salva neste computador.' : body.remover_chave ? 'Chave removida.' : 'Preferência salva.' });
    }
    if (path === '/__vc/atualizacao/verificar') {
      const u = await verificarAtualizacao();
      if (u?.erro) return sendJson(res, 200, { message: u.erro });
      if (!u?.nova) return sendJson(res, 200, { message: 'Atualizado: este computador já tem a última versão do GitHub.' });
      const cfg = await updConfig();
      const est = await lerJson(join(VC_DIR, 'atualizacao-estado.json'), null);
      const falhou = est?.situacao === 'erro' && est?.versao === u.sha;
      if (cfg.automatico && !falhou && (cfg.horario !== 'madrugada' || new Date().getHours() < 6)) {
        setTimeout(() => aplicarAtualizacao().catch((e) => console.error('Atualização automática:', e.message)), 1500);
        return sendJson(res, 200, { atualizando: true, message: 'Versão nova encontrada: o sistema vai atualizar agora (fica fora do ar 1 ou 2 minutos).' });
      }
      return sendJson(res, 200, { message: cfg.automatico && !falhou ? 'Versão nova encontrada: vai atualizar sozinho de madrugada.' : 'Há uma versão nova: clique em "Atualizar agora".' });
    }
    if (path === '/__vc/atualizacao/aplicar') {
      await aplicarAtualizacao();
      return sendJson(res, 200, { message: 'Atualizando. O sistema fica fora do ar por 1 ou 2 minutos e volta sozinho.' });
    }
    return sendJson(res, 404, { error: 'Rota não encontrada.' });
  } catch (e) { return sendJson(res, 400, { error: e.message }); }
}

const server = createServer(async (req, res) => {
  let ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  // Pelo link da internet (Funnel) o pedido chega pelo próprio Tailscale (127.0.0.1); o endereço real vem no cabeçalho.
  if ((ip === '127.0.0.1' || ip === '::1') && /\.ts\.net(:\d+)?$/i.test(req.headers.host ?? '')) {
    const xf = String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim();
    if (/^[\d.:a-f]+$/i.test(xf)) ip = xf;
  }
  if (!seen.has(ip)) {
    seen.add(ip);
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Novo acesso: ${ip} — ${device(req.headers['user-agent'])}`);
    acessos.unshift({ ip, aparelho: device(req.headers['user-agent']), em: new Date().toISOString() });
    acessos.length = Math.min(acessos.length, 30);
  }
  // Troca de dados entre máquinas (pela internet/Tailscale): protegida pela chave de cada máquina.
  if ((req.url ?? '').startsWith('/__sync/')) return syncEndpoint(req, res, ip).catch(() => sendJson(res, 500, { error: 'Falha interna.' }));
  if (!allowedHost(req.headers.host)) return res.writeHead(403).end();
  if (liberarOrigem(req, res)) return;
  if (API_PREFIX.test(req.url ?? '')) {
    if ((req.url ?? '').startsWith('/rest/v1/rpc/ponto_totem_qr') && /\.ts\.net(:\d+)?$/i.test(req.headers.host ?? '')) totemPelaInternetEm = Date.now();
    return proxy(req, res, ip).catch(() => { if (!res.headersSent) res.writeHead(502).end('Banco indisponível'); });
  }
  if ((req.url ?? '').startsWith('/__vc/')) return admin(req, res, ip).catch(() => sendJson(res, 500, { error: 'Falha interna do servidor.' }));
  const path = (req.url ?? '/').split('?')[0];
  const file = /^\/(assets|brand|icons)\/[\w.-]+\.(js|css|svg|jpg|png|webp|woff2|mp3|json)$/.test(path) || /^\/[\w.-]+\.(svg|png|json|js|webmanifest)$/.test(path) ? path : '/index.html';
  try {
    let data = await readFile('dist-offline' + file);
    // A marca muda quando muda a lista de máquinas: o app guardado no aparelho se atualiza com a permissão nova.
    if (file === '/index.html' && enderecosDaRede.length) data = Buffer.concat([data, Buffer.from(`<!--rede ${createHash('sha256').update(enderecosDaRede.join()).digest('hex').slice(0, 12)}-->`)]);
    // Arquivos com nome versionado podem ficar guardados; o resto (telas, sw.js) é sempre conferido.
    const cache = file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    const extra = file === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : file === '/index.html' ? { 'Content-Security-Policy': politica(data.toString('utf8'), enderecosDaRede) } : {};
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] ?? 'application/octet-stream', 'Cache-Control': cache, ...SEGURANCA, ...extra }).end(data);
  } catch { res.writeHead(404).end(); }
});

server.on('error', () => { console.error(`Porta ${PORT} indisponível. Feche a outra instância e tente novamente.`); process.exitCode = 1; });
server.listen(PORT, '0.0.0.0', () => {
  if (bancoNoAr) setTimeout(() => void trocarChaves(), 500);
  const lan = lanAddresses();
  // Hotspot Móvel do Windows usa sempre 192.168.137.1: é o endereço preferido quando ligado.
  const hotspot = lan.find((a) => a.address.startsWith('192.168.137.'));
  const main = hotspot ?? lan[0];
  const url = main ? `http://${main.address}:${PORT}` : null;
  console.log('');
  console.log('=== Vacuum Center Gestão — servidor ligado ===');
  console.log(`Neste computador:  http://localhost:${PORT}`);
  for (const a of lan) {
    const tag = a === hotspot ? 'HOTSPOT deste PC (recomendado)' : `rede ${a.name}`;
    console.log(`Pela rede:         http://${a.address}:${PORT}   (${tag})`);
  }
  const internet = tailscaleInfo();
  if (internet.publico) console.log(`Pela internet:     ${internet.publico}   (link público)`);
  if (internet.privado) console.log(`Rede privada:      ${internet.privado}   (aparelhos com Tailscale)`);
  if (url) {
    // Links dos convites por e-mail: o link público (abre em qualquer lugar) ou o endereço da rede.
    const linkEmail = internet.publico ?? url;
    spawnSync('docker', ['exec', `supabase_db_${PROJECT}`, 'psql', '-U', 'postgres', '-q', '-c',
      `update public.system_settings set value = to_jsonb('${linkEmail}'::text) where key = 'app.public_url'`], { stdio: 'ignore' });
    // QR code para abrir no celular: o link da internet quando existe (funciona em qualquer rede e instala o app).
    const qrUrl = internet.publico ?? url;
    console.log(`QR code de ${qrUrl}${!internet.publico && hotspot ? '  (conecte antes no Wi-Fi do hotspot deste PC)' : ''}:`);
    try { console.log(qrTerminal(qrUrl)); } catch { /* terminal sem suporte */ }
  } else {
    console.log('Nenhuma rede encontrada: só este computador consegue acessar.');
  }
  console.log('Mantenha esta janela aberta enquanto o sistema estiver em uso.');
  if (!process.argv.includes('--no-browser')) spawn('explorer.exe', [`http://localhost:${PORT}`]);
});
