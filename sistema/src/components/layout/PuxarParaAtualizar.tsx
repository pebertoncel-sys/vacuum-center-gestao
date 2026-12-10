// Celular: puxar a tela para baixo (estando no topo) atualiza os dados, como nos apps.
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

const LIMITE = 72;

export function PuxarParaAtualizar() {
  const qc = useQueryClient();
  const [puxado, setPuxado] = useState(0);
  const [atualizando, setAtualizando] = useState(false);
  const ini = useRef<number | null>(null);
  const valor = useRef(0);

  useEffect(() => {
    if (!window.matchMedia('(max-width: 1023px)').matches) return;
    const livre = (alvo: EventTarget | null) => {
      if (window.scrollY > 0 || document.querySelector('dialog[open], [role=dialog], .mobile-chat')) return false;
      // Dentro de uma lista que rola sozinha e não está no topo: deixa a lista rolar
      let el = alvo as HTMLElement | null;
      while (el && el !== document.body) {
        if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) return false;
        el = el.parentElement;
      }
      return true;
    };
    const start = (e: TouchEvent) => { ini.current = e.touches.length === 1 && livre(e.target) ? e.touches[0].clientY : null; };
    const move = (e: TouchEvent) => {
      if (ini.current === null) return;
      const d = e.touches[0].clientY - ini.current;
      if (d <= 0 || window.scrollY > 0) { valor.current = 0; setPuxado(0); return; }
      valor.current = Math.min(d * 0.5, LIMITE * 1.4);
      setPuxado(valor.current);
    };
    const end = async () => {
      const v = valor.current; ini.current = null; valor.current = 0; setPuxado(0);
      if (v >= LIMITE) {
        setAtualizando(true);
        navigator.vibrate?.(10);
        await qc.invalidateQueries();
        setTimeout(() => setAtualizando(false), 350);
      }
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', start); window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end); window.removeEventListener('touchcancel', end);
    };
  }, [qc]);

  if (!puxado && !atualizando) return null;
  const pronto = puxado >= LIMITE;
  return (
    <div className="puxar lg:hidden" role="status" aria-label={atualizando ? 'Atualizando' : pronto ? 'Solte para atualizar' : 'Puxe para atualizar'}
      style={{ transform: `translateY(${atualizando ? 8 : puxado * 0.6 - 30}px)`, opacity: atualizando ? 1 : Math.min(puxado / LIMITE, 1) }}>
      <RefreshCw className={`h-5 w-5 ${atualizando ? 'animate-spin' : ''}`} style={atualizando ? undefined : { transform: `rotate(${puxado * 4}deg)`, color: pronto ? '#315cdd' : '#9aa7c2' }} />
    </div>
  );
}
