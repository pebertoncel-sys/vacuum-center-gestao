// Vacuum Center - service worker: deixa o app instalável e abrindo mesmo sem internet.
// Telas e arquivos do app ficam guardados no aparelho. Os dados do banco são guardados pelo próprio app (src/lib/offline.ts).
const APP = 'vc-app-v4';
const BASE = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/brand/vacuum-center.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('vc-app-') && k !== APP).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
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

  // Telas: busca a versão nova; sem conexão, abre a guardada.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(APP).then((k) => k.put('/', c)); }
      return r;
    }).catch(() => caches.match('/', { ignoreSearch: true })));
    return;
  }
  // Arquivos com nome versionado (assets): guardados de vez.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(APP).then((k) => k.put(req, c)); }
      return r;
    })));
    return;
  }
  // Demais arquivos (ícones, imagens, modelos): versão nova quando der, guardada se não.
  e.respondWith(fetch(req).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(APP).then((k) => k.put(req, c)); }
    return r;
  }).catch(() => caches.match(req)));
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
