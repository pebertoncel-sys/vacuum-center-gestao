import { useEffect, useState } from 'react';

/** Instalação do app (PWA): guarda o pedido de instalação do navegador para qualquer tela usar. */
export interface PedidoInstalacao extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

let pedido: PedidoInstalacao | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedido = e as PedidoInstalacao; avisar(); });
  window.addEventListener('appinstalled', () => { pedido = null; avisar(); });
}

export const appInstalado = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const ehIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Aparelho atual, para destacar as instruções certas. */
export function aparelhoAtual(): 'iphone' | 'android' | 'windows' | 'linux' | 'mac' | 'outro' {
  const ua = navigator.userAgent;
  if (ehIOS()) return 'iphone';
  if (/android/i.test(ua)) return 'android';
  if (/windows/i.test(ua)) return 'windows';
  if (/linux|cros/i.test(ua)) return 'linux';
  if (/mac/i.test(ua)) return 'mac';
  return 'outro';
}

/** Pedido de instalação disponível agora (ou null) e função para abrir a janela de instalar. */
export function useInstalarApp() {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    ouvintes.add(f);
    return () => { ouvintes.delete(f); };
  }, []);
  return {
    disponivel: pedido !== null && !appInstalado(),
    instalado: appInstalado(),
    async instalar() {
      if (!pedido) return false;
      const p = pedido;
      await p.prompt();
      const { outcome } = await p.userChoice;
      pedido = null; avisar();
      return outcome === 'accepted';
    },
    dispensar() { pedido = null; avisar(); },
  };
}
