// Tema da tela da Vacuum Center: claro (branco e azul) ou escuro (azul-marinho, letras claras).
// A escolha fica guardada no aparelho. O index.html aplica antes de a tela aparecer (sem "piscar").
import { useEffect, useState } from 'react';

export type Tema = 'vacuum' | 'escuro';
const CHAVE = 'vc-tema';
const COR_BARRA: Record<Tema, string> = { vacuum: '#ffffff', escuro: '#0b1226' };

export const temaAtual = (): Tema => (document.documentElement.classList.contains('tema-escuro') ? 'escuro' : 'vacuum');

function aplicar(t: Tema) {
  document.documentElement.classList.toggle('tema-escuro', t === 'escuro');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', COR_BARRA[t]);
  try { localStorage.setItem(CHAVE, t); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new CustomEvent('vc-tema', { detail: t }));
}

/** Troca o tema com um círculo que se abre a partir do botão (quando o navegador permite). */
export function trocarTema(t: Tema, origem?: { x: number; y: number }) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
  const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduzir || !origem) {
    document.documentElement.classList.add('tema-trocando');
    aplicar(t);
    window.setTimeout(() => document.documentElement.classList.remove('tema-trocando'), 450);
    return;
  }
  const raio = Math.hypot(Math.max(origem.x, innerWidth - origem.x), Math.max(origem.y, innerHeight - origem.y));
  const vt = doc.startViewTransition(() => aplicar(t));
  vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${origem.x}px ${origem.y}px)`, `circle(${raio}px at ${origem.x}px ${origem.y}px)`] },
      { duration: 550, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' },
    );
  }).catch(() => {});
}

export function useTema() {
  const [tema, setTema] = useState<Tema>(temaAtual);
  useEffect(() => {
    const f = () => setTema(temaAtual());
    window.addEventListener('vc-tema', f);
    return () => window.removeEventListener('vc-tema', f);
  }, []);
  return tema;
}
