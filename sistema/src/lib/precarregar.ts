// Lista das telas do sistema para baixar em segundo plano (ver precarregarTelas).
const carregadores: (() => Promise<unknown>)[] = [];

/**
 * Baixa o código de todas as telas em segundo plano, uma por vez, logo depois que o
 * sistema abre: assim trocar de tela no celular é imediato (não espera a rede).
 */
export function precarregarTelas() {
  const conexao = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conexao?.saveData) return; // modo de economia de dados do celular
  let i = 0;
  const proxima = () => {
    const c = carregadores[i++];
    if (!c) return;
    c().catch(() => undefined).finally(() => {
      const ric = (window as Window & { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
      if (ric) ric(proxima); else window.setTimeout(proxima, 50);
    });
  };
  proxima();
}

export function registrarTela(c: () => Promise<unknown>) {
  carregadores.push(c);
}
