// Evita a "tela branca" no celular e no navegador.
// Causa: depois de uma atualização, os arquivos das telas ganham nomes novos e os antigos
// deixam de existir. Quem estava com a versão antiga aberta (app em segundo plano) volta,
// abre uma tela, o arquivo não existe mais e a página inteira caía.
// Aqui: recarrega sozinho nesses casos (uma vez) e confere se há versão nova ao voltar ao app.

const CHAVE = 'vc-recarregou-em';

/** Erro de "arquivo da tela não encontrado" (versão antiga aberta depois de uma atualização). */
export function ehErroDeArquivo(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e ?? '');
  return /dynamically imported module|Importing a module script failed|module script|Failed to fetch|ChunkLoadError|Loading chunk|error loading dynamically|Unable to preload CSS|preload/i.test(m);
}

/** Recarrega a página, no máximo uma vez a cada 20 s (para nunca entrar em ciclo). */
export function recarregarUmaVez(): boolean {
  try {
    const ultimo = Number(sessionStorage.getItem(CHAVE) || 0);
    if (Date.now() - ultimo < 20_000) return false;
    sessionStorage.setItem(CHAVE, String(Date.now()));
  } catch { /* sem sessionStorage: recarrega mesmo assim */ }
  window.location.reload();
  return true;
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
