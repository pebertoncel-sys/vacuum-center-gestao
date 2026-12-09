import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';

async function ready() {
  try { return (await fetch('http://127.0.0.1:55321/auth/v1/health', {signal:AbortSignal.timeout(3000)})).status < 500; }
  catch { return false; }
}
if (!await ready()) {
  console.log('Iniciando banco local. Abra o Docker Desktop se estiver fechado.');
  spawnSync('./node_modules/@supabase/cli-windows-x64/bin/supabase.exe', ['start'], {stdio:['ignore','ignore','inherit']});
  if (!await ready()) { console.error('Banco indisponível. Consulte OFFLINE.txt.'); process.exit(1); }
}
const types = {html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',jpg:'image/jpeg',webp:'image/webp',woff2:'font/woff2',mp3:'audio/mpeg'};
const server = createServer(async(req,res)=>{
  if (!['localhost:5173','127.0.0.1:5173'].includes(req.headers.host)) return res.writeHead(403).end();
  const path = req.url.split('?')[0];
  const file = /^\/(assets|brand)\/[\w.-]+\.(js|css|svg|jpg|webp|woff2|mp3)$/.test(path) ? path : '/index.html';
  try {
    const data = await readFile('dist-offline'+file);
    res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-store'}).end(data);
  } catch {res.writeHead(404).end();}
});
server.on('error',()=>{console.error('Porta 5173 indisponível. Feche a outra instância e tente novamente.');process.exitCode=1;});
server.listen(5173,'127.0.0.1',()=>{
  console.log('http://localhost:5173 — mantenha esta janela aberta.');
  spawn('explorer.exe',['http://localhost:5173']);
});
