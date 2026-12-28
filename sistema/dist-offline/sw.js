// Vacuum Center - service worker: deixa o app instalável e abrindo mesmo sem internet.
// Telas e arquivos do app ficam guardados no aparelho. Os dados do banco são guardados pelo próprio app (src/lib/offline.ts).
const APP = 'vc-app-v5';
const LISTA = '/lista-offline.json';   // todos os arquivos desta versão (feita na compilação)

/** Guarda a versão inteira do app: só troca a guardada quando a nova está completa. */
let guardando = null;
function guardarVersao() {
  guardando = guardando || (async () => {
    const [tela, lista] = await Promise.all([fetch('/', { cache: 'no-store' }), fetch(LISTA, { cache: 'no-store' })]);
    if (!tela.ok || !lista.ok) throw new Error('servidor fora do ar');
    const arquivos = await lista.clone().json();
    const principal = (await tela.clone().text()).match(/\/assets\/index-[\w-]+\.js/);
    if (!principal || !arquivos.includes(principal[0])) throw new Error('versão incompleta');
    const c = await caches.open(APP);
    const fila = [];
    for (const a of arquivos) if (!a.startsWith('/assets/') || !(await c.match(a))) fila.push(a);
    const baixar = async () => {
      for (let a = fila.shift(); a; a = fila.shift()) {
        const r = (a.startsWith('/assets/') && await caches.match(a)) || await fetch(a, { cache: a.startsWith('/assets/') ? 'default' : 'no-cache' });
        if (!r.ok) throw new Error(a);
        await c.put(a, r);
      }
    };
    await Promise.all([baixar(), baixar(), baixar(), baixar()]);
    const antes = await c.match(LISTA), velhos = antes ? await antes.json() : [];
    await c.put('/', tela); await c.put(LISTA, lista);
    // Fica também a versão anterior: quem está com ela aberta ainda troca de tela.
    const valem = new Set([...arquivos, ...velhos, '/', LISTA]);
    for (const k of await c.keys()) if (!valem.has(new URL(k.url).pathname)) await c.delete(k);
    return arquivos.length;
  })().finally(() => { guardando = null; });
  return guardando;
}
const telaGuardada = async () => (await (await caches.open(APP)).match('/')) || caches.match('/', { ignoreSearch: true });

self.addEventListener('install', (e) => { e.waitUntil(guardarVersao().catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // A cópia antiga só sai quando a nova está completa.
    if (await (await caches.open(APP)).match(LISTA)) for (const k of await caches.keys()) if (k.startsWith('vc-app-') && k !== APP) await caches.delete(k);
    await self.clients.claim();
  })());
});
// O app pede a cópia (e recebe se ela está completa).
self.addEventListener('message', (e) => {
  if (e.data !== 'guardar-telas') return;
  const porta = e.ports[0];
  e.waitUntil(guardarVersao().then(() => true, async () => !!(await (await caches.open(APP)).match(LISTA))).then((ok) => porta && porta.postMessage({ ok })));
});

const API = /^\/(rest|auth|storage|functions|realtime)\/v1\/|^\/__(vc|sync)\b/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Arquivo de estoque recebido pelo menu "Compartilhar" do Android (share_target): guarda e abre a tela de receber.
  if (req.method === 'POST' && new URL(req.url).pathname === '/receber-dados') {
    e.respondWith((async () => {
      try {
        const f = (await req.formData()).get('dados');
        if (f && typeof f !== 'string' && f.size < 5000000) await (await caches.open('vc-recebido')).put('/__recebido', new Response(await f.text()));
      } catch { /* arquivo ilegível: a tela abre sem nada */ }
      return Response.redirect('/perfil/compartilhar', 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || API.test(url.pathname)) return;   // banco e servidor: sempre direto

  // Telas: versão nova quando o servidor responde logo. Fora do ar, com erro ou demorando, abre a guardada.
  if (req.mode === 'navigate') {
    const rede = fetch(req);
    e.waitUntil(rede.then(async (r) => {
      if (!r.ok) return;
      const nova = await r.clone().text(), guardada = await (await caches.open(APP)).match('/');
      if (!guardada || (await guardada.text()) !== nova) await guardarVersao();
    }).catch(() => {}));
    e.respondWith((async () => {
      const guardada = await telaGuardada();
      if (!guardada) return rede;
      if (!navigator.onLine) return guardada;
      const r = await Promise.race([rede.then((x) => x.clone()).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 3000))]);
      return r && (r.ok || r.type === 'opaqueredirect') ? r : guardada;
    })());
    return;
  }
  if (url.pathname === '/' || url.pathname === LISTA || url.pathname === '/sw.js') return;   // conferência de versão: sempre direto
  // Arquivos com nome versionado (assets): guardados de vez.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(APP).then((k) => k.put(req, c)); }
      return r;
    })));
    return;
  }
  // Demais arquivos (ícones, imagens): mostra o guardado na hora e atualiza por trás.
  const nova = fetch(req).then(async (r) => { if (r.ok) await (await caches.open(APP)).put(req, r.clone()); return r; });
  e.waitUntil(nova.catch(() => {}));
  e.respondWith(caches.match(req).then((g) => g || nova.then((r) => r.clone())));
});

// Toque no aviso: abre (ou traz para frente) o app na tela certa.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const alvo = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const aberto = cs.find((c) => 'focus' in c);
    if (aberto) { aberto.navigate(alvo).catch(() => {}); return aberto.focus(); }
    return self.clients.openWindow(alvo);
  }));
});
