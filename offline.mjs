// Servidor do Vacuum Center Gestão na rede local.
// Este computador guarda o banco (Supabase no Docker) e serve o app na porta 5173.
// Celulares, tablets e outros computadores da MESMA rede abrem http://<IP-deste-PC>:5173.
// A API do banco é repassada pela mesma porta (/auth, /rest, /functions, /storage),
// então só a porta 5173 precisa ficar acessível na rede.
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

const PORT = 5173;
const API = { host: '127.0.0.1', port: 55321 };
const CLI = './node_modules/@supabase/cli-windows-x64/bin/supabase.exe';

async function ready() {
  try { return (await fetch(`http://${API.host}:${API.port}/auth/v1/health`, { signal: AbortSignal.timeout(3000) })).status < 500; }
  catch { return false; }
}
if (!await ready()) {
  console.log('Iniciando banco local. Abra o Docker Desktop se estiver fechado.');
  spawnSync(CLI, ['start'], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (!await ready()) { console.error('Banco indisponível. Consulte OFFLINE.txt.'); process.exit(1); }
}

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
function allowedHost(host = '') {
  const m = host.match(/^(.+):(\d+)$/);
  if (!m || Number(m[2]) !== PORT) return false;
  return ['localhost', '127.0.0.1'].includes(m[1]) || isPrivate(m[1]);
}

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', mp3: 'audio/mpeg', json: 'application/json' };
const API_PREFIX = /^\/(auth|rest|functions|storage)\/v1\//;

function proxy(req, res) {
  const headers = { ...req.headers, host: `${API.host}:${API.port}` };
  const up = request({ ...API, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502).end('Banco indisponível'); else res.end(); });
  req.pipe(up);
}

const seen = new Set();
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
const BASE = [resolve('..'), resolve('../scripts')].find((d) => existsSync(join(d, 'hotspot.ps1'))) ?? resolve('..');
const HOTSPOT_PS1 = join(BASE, 'hotspot.ps1');
const LAUNCHER_VBS = join(BASE, 'iniciar-oculto.vbs');

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((ok) => { let d = ''; req.on('data', (c) => { d += c; if (d.length > 10000) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { ok({}); } }); });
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
/** Só administradores (permissão settings.manage), conferido no banco com a sessão do próprio usuário. */
async function isAdmin(req) {
  const auth = req.headers.authorization; const apikey = req.headers.apikey;
  if (!auth || !apikey) return false;
  try {
    const r = await fetch(`http://${API.host}:${API.port}/rest/v1/rpc/get_my_access`, {
      method: 'POST', headers: { authorization: auth, apikey, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return false;
    const a = await r.json();
    return a?.profile?.status === 'ACTIVE' && Array.isArray(a?.permissions) && a.permissions.includes('settings.manage');
  } catch { return false; }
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

/** Texto padrão de QR de Wi-Fi (Android e iPhone conectam ao ler com a câmera). */
function wifiQrText(ssid, senha) {
  const esc = (v) => String(v ?? '').replace(/([\\;,:"])/g, '\\$1');
  return `WIFI:T:WPA;S:${esc(ssid)};P:${esc(senha)};;`;
}
function qrPng(url) {
  const r = spawnSync('python', ['-c', 'import qrcode,sys,io; b=io.BytesIO(); qrcode.make(sys.argv[1], border=2, box_size=10).save(b, format="PNG"); sys.stdout.buffer.write(b.getvalue())', url], { timeout: 20000, windowsHide: true });
  return r.status === 0 && r.stdout?.length ? r.stdout : null;
}

async function admin(req, res) {
  const path = (req.url ?? '').split('?')[0];
  // QR code (imagem pública: só codifica endereços desta rede)
  if (path === '/__vc/qr.png') {
    const url = new URL(req.url, 'http://x').searchParams.get('url') ?? '';
    const m = url.match(/^http:\/\/([\d.]+):(\d+)$/);
    if (!m || !isPrivate(m[1]) || Number(m[2]) !== PORT) return res.writeHead(400).end();
    const png = qrPng(url);
    return png ? res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(png) : res.writeHead(404).end();
  }
  if (!(await isAdmin(req))) return sendJson(res, 403, { error: 'Apenas administradores podem ver e alterar a rede.' });

  // QR do Wi-Fi do hotspot: contém a senha, por isso só para administradores.
  if (path === '/__vc/wifi-qr.png' && req.method === 'GET') {
    const h = hotspotInfo();
    if (!h.ssid) return sendJson(res, 404, { error: 'Hotspot não disponível neste computador.' });
    const png = qrPng(wifiQrText(h.ssid, h.senha));
    return png ? res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(png) : sendJson(res, 500, { error: 'Não foi possível gerar o QR code (Python com qrcode).' });
  }
  if (path === '/__vc/rede' && req.method === 'GET') {
    const lan = lanAddresses();
    const hotspot = lan.find((a) => a.address.startsWith('192.168.137.'));
    return sendJson(res, 200, {
      porta: PORT,
      enderecos: lan.map((a) => ({ url: `http://${a.address}:${PORT}`, rede: a.name, hotspot: a === hotspot })),
      recomendado: (hotspot ?? lan[0]) ? `http://${(hotspot ?? lan[0]).address}:${PORT}` : null,
      hotspot: hotspotInfo(),
      autostart: { disponivel: existsSync(LAUNCHER_VBS), ativo: existsSync(startupLink()) },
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
  return sendJson(res, 404, { error: 'Rota não encontrada.' });
}

const server = createServer(async (req, res) => {
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  if (!seen.has(ip)) {
    seen.add(ip);
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Novo acesso: ${ip} — ${device(req.headers['user-agent'])}`);
    acessos.unshift({ ip, aparelho: device(req.headers['user-agent']), em: new Date().toISOString() });
    acessos.length = Math.min(acessos.length, 30);
  }
  if (!allowedHost(req.headers.host)) return res.writeHead(403).end();
  if (API_PREFIX.test(req.url ?? '')) return proxy(req, res);
  if ((req.url ?? '').startsWith('/__vc/')) return admin(req, res).catch(() => sendJson(res, 500, { error: 'Falha interna do servidor.' }));
  const path = (req.url ?? '/').split('?')[0];
  const file = /^\/(assets|brand)\/[\w.-]+\.(js|css|svg|jpg|png|webp|woff2|mp3|json)$/.test(path) || /^\/[\w.-]+\.(svg|png|json)$/.test(path) ? path : '/index.html';
  try {
    const data = await readFile('dist-offline' + file);
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data);
  } catch { res.writeHead(404).end(); }
});

server.on('error', () => { console.error(`Porta ${PORT} indisponível. Feche a outra instância e tente novamente.`); process.exitCode = 1; });
server.listen(PORT, '0.0.0.0', () => {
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
  if (url) {
    // Links dos convites por e-mail passam a apontar para o endereço da rede.
    spawnSync('docker', ['exec', 'supabase_db_vacuum-center-gestao', 'psql', '-U', 'postgres', '-q', '-c',
      `update public.system_settings set value = to_jsonb('${url}'::text) where key = 'app.public_url'`], { stdio: 'ignore' });
    console.log(`QR code de ${url}${hotspot ? '  (conecte antes no Wi-Fi do hotspot deste PC)' : ''}:`);
    // QR code para abrir no celular (se o Python com qrcode estiver instalado).
    spawnSync('python', ['-c', 'import qrcode,sys; q=qrcode.QRCode(border=1); q.add_data(sys.argv[1]); q.print_ascii(invert=True)', url], { stdio: 'inherit' });
  } else {
    console.log('Nenhuma rede encontrada: só este computador consegue acessar.');
  }
  console.log('Mantenha esta janela aberta enquanto o sistema estiver em uso.');
  if (!process.argv.includes('--no-browser')) spawn('explorer.exe', [`http://localhost:${PORT}`]);
});
