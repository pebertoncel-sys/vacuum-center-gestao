import { useEffect, useState } from 'react';

/** Já está em tela cheia (app instalado em modo tela cheia/standalone ou API de tela cheia ativa)? */
export function emTelaCheia() {
  return !!document.fullscreenElement
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.matchMedia('(display-mode: standalone)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

/** Está aberto como app instalado (o app já abre em tela cheia)? */
export const appInstaladoTela = () => window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;

/** O navegador deixa entrar em tela cheia? (Android/computador sim; iPhone só instalando o app.) */
export const podeTelaCheia = () => typeof document.documentElement.requestFullscreen === 'function' && !appInstaladoTela();

export async function alternarTelaCheia() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch { /* o navegador recusou */ }
}

export function useTelaCheia() {
  const [ativa, setAtiva] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const f = () => setAtiva(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  return ativa;
}
