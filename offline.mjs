// Servidor do Vacuum Center Gestão na rede local.
// Este computador guarda o banco (Supabase no Docker) e serve o app na porta 5173.
// Celulares, tablets e outros computadores da MESMA rede abrem http://<IP-deste-PC>:5173.
// A API do banco é repassada pela mesma porta (/auth, /rest, /functions, /storage),
// então só a porta 5173 precisa ficar acessível na rede.
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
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
function device(ua = '') {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad|Macintosh.*Mobile/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android (celular)' : 'Android (tablet)';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return 'outro aparelho';
}

const server = createServer(async (req, res) => {
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  if (!seen.has(ip)) {
    seen.add(ip);
    console.log(`[${new Date().toLocaleTimeString('pt-BR')}] Novo acesso: ${ip} — ${device(req.headers['user-agent'])}`);
  }
  if (!allowedHost(req.headers.host)) return res.writeHead(403).end();
  if (API_PREFIX.test(req.url ?? '')) return proxy(req, res);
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
