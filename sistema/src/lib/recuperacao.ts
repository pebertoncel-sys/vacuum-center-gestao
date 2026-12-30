// Evita a "tela branca" no celular e no navegador.
// Causa: depois de uma atualização, os arquivos das telas ganham nomes novos e os antigos
// deixam de existir. Quem estava com a versão antiga aberta (app em segundo plano) volta,
// abre uma tela, o arquivo não existe mais e a página inteira caía.
// Aqui: recarrega sozinho nesses casos (uma vez) e confere se há versão nova ao voltar ao app.

const CHAVE = 'vc-recarregou-em';

/** Erro de "arquivo da tela não encontrado" (versão antiga aberta depois de uma atualização). Um pedido ao banco que falhou não conta. */
export function ehErroDeArquivo(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e ?? '');
  return /dynamically imported module|Importing a module script failed|module script|ChunkLoadError|Loading chunk|error loading dynamically|Unable to preload CSS|preload/i.test(m);
}

/**
 * Recarrega a página, no máximo uma vez a cada 20 s (para nunca entrar em ciclo). Com o servidor fora do ar e sem a cópia
 * do app no aparelho, recarregar trocaria o app pela tela de erro do navegador: nesse caso continua como está.
 */
export function recarregarUmaVez(): boolean {
  try {
    const ultimo = Number(sessionStorage.getItem(CHAVE) || 0);
    if (Date.now() - ultimo < 20_000) return false;
    sessionStorage.setItem(CHAVE, String(Date.now()));
  } catch { /* sem sessionStorage: recarrega mesmo assim */ }
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) window.location.reload();
  else void fetch('/', { cache: 'no-store' }).then((r) => { if (r.ok) window.location.reload(); }).catch(() => undefined);
  return true;
}

/** Aberto por http (Wi-Fi ou hotspot) não há cópia do app no aparelho: carrega já todas as telas, para continuar se o servidor cair. */
async function carregarTelas() {
  if ('serviceWorker' in navigator && window.isSecureContext) return;
  const lista = await fetch('/lista-offline.json').then((r) => (r.ok ? r.json() : [])).catch(() => []) as string[];
  for (const a of lista) if (/^\/assets\/.+\.(js|css)$/.test(a)) {
    const l = document.createElement('link');
    if (a.endsWith('.js')) l.rel = 'modulepreload'; else { l.rel = 'preload'; l.as = 'style'; }
    l.href = a;
    document.head.appendChild(l);
  }
}

/** Arquivo principal da versão aberta agora (ex.: /assets/index-AbC123.js). */
const scriptAtual = () =>
  (document.querySelector('script[type=module][src*="/assets/index-"]') as HTMLScriptElement | null)?.getAttribute('src') ?? null;

/** Busca a página do servidor e diz se a versão mudou desde que o app foi aberto. */
async function versaoMudou(): Promise<boolean> {
  const atual = scriptAtual();
  if (!atual) return false; // modo de desenvolvimento
  try {
    const r = await fetch('/', { cache: 'no-store', headers: { Accept: 'text/html' } });
    if (!r.ok) return false;
    const html = await r.text();
    const nova = html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/index-[^"]+)"/)?.[1]
      ?? html.match(/src="([^"]*\/assets\/index-[^"]+\.js)"/)?.[1];
    return !!nova && nova !== atual;
  } catch {
    return false; // sem conexão: continua com o que tem
  }
}

let iniciado = false;
export function iniciarRecuperacao() {
  if (iniciado) return;
  iniciado = true;
  if (import.meta.env.PROD) window.addEventListener('load', () => { window.setTimeout(() => void carregarTelas(), 2_000); });

  // Arquivo de uma tela não carregou (o Vite avisa por este evento)
  window.addEventListener('vite:preloadError', (ev) => {
    if (recarregarUmaVez()) ev.preventDefault();
  });
  window.addEventListener('unhandledrejection', (ev) => {
    if (ehErroDeArquivo(ev.reason)) recarregarUmaVez();
  });

  // Ao voltar para o app depois de um tempo fora: se saiu versão nova, já abre a nova.
  let saiuEm = 0;
  const aoVoltar = async () => {
    if (document.visibilityState === 'hidden') { saiuEm = Date.now(); return; }
    const fora = saiuEm ? Date.now() - saiuEm : 0;
    saiuEm = 0;
    // A página voltou vazia (o sistema do celular a descartou): recarrega
    if (!document.getElementById('root')?.childElementCount) { recarregarUmaVez(); return; }
    if (fora > 15_000 && (await versaoMudou())) recarregarUmaVez();
  };
  document.addEventListener('visibilitychange', () => { void aoVoltar(); });
  // Voltar pelo botão "voltar" e a página vir da memória do navegador
  window.addEventListener('pageshow', (ev) => {
    if ((ev as PageTransitionEvent).persisted && !document.getElementById('root')?.childElementCount) recarregarUmaVez();
  });
}
