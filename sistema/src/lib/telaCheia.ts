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

// ---------------- Tela cheia automática no celular ----------------
// Como nas plataformas de streaming: no celular o app ocupa a tela toda, sem barras do navegador
// nem do sistema. Para sair, arrasta de baixo para cima e toca em "Início" (ou usa o gesto de voltar).
// O navegador só permite entrar em tela cheia depois de um toque, então entra no primeiro toque
// (e volta sozinho no próximo toque se a pessoa sair). Dá para desligar no Menu.
const CHAVE = 'vc-tela-cheia';
export const telaCheiaAutoLigada = () => localStorage.getItem(CHAVE) !== 'nao';
export const ehCelular = () => window.matchMedia('(pointer: coarse) and (max-width: 1023px)').matches;

export function definirTelaCheiaAuto(ligar: boolean) {
  localStorage.setItem(CHAVE, ligar ? 'sim' : 'nao');
  if (ligar && !document.fullscreenElement) void alternarTelaCheia();
  if (!ligar && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

export function iniciarTelaCheiaAutomatica() {
  if (!podeTelaCheia()) return;   // app instalado já abre em tela cheia; iPhone não permite
  const entrar = () => {
    if (!ehCelular() || !telaCheiaAutoLigada() || document.fullscreenElement) return;
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  };
  document.addEventListener('click', entrar, true);
  document.addEventListener('touchend', entrar, true);
}
