// Tela da parceria Vacuum Center + SENAI (abre ao clicar na logo).
// 3D de verdade: peças com volume, luz e reflexo, que giram em qualquer direção.
import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { criarCena, type Cena3D } from './parceria3dCena';

export function Parceria3D({ onClose }: { onClose: () => void }) {
  const palco = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'sem3d'>('carregando');

  useEffect(() => {
    let cena: Cena3D | null = null; let vivo = true;
    criarCena(palco.current!)
      .then((c) => { if (vivo) { cena = c; setEstado('ok'); } else c.destruir(); })
      .catch(() => { if (vivo) setEstado('sem3d'); });
    return () => { vivo = false; cena?.destruir(); };
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = antes; };
  }, [onClose]);

  return (
    <div className="parceria-3d fixed inset-0 z-[60] flex flex-col overflow-hidden text-white" role="dialog" aria-modal="true" aria-label="Parceria Vacuum Center e SENAI"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <button type="button" onClick={onClose} aria-label="Fechar"
        className="absolute right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20"
        style={{ top: 'calc(env(safe-area-inset-top) + 16px)' }}>
        <X className="h-5 w-5" />
      </button>

      <div className="pointer-events-none relative z-[1] pt-14 text-center sm:pt-10">
        <p className="p3d-entra mb-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-blue-200">Parceria</p>
        <h2 className="p3d-entra px-6 text-2xl font-semibold sm:text-3xl" style={{ animationDelay: '80ms' }}>Vacuum Center <span className="text-white/50">+</span> SENAI</h2>
      </div>

      <div ref={palco} className="relative min-h-0 flex-1 cursor-grab active:cursor-grabbing" aria-label="Peça 3D: arraste para girar, use dois dedos para aproximar">
        {estado === 'carregando' && <Loader2 className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-spin text-white/60" />}
        {estado === 'sem3d' && (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="grid w-full max-w-md grid-cols-2 overflow-hidden rounded-3xl shadow-2xl">
              <div className="flex aspect-square items-center justify-center bg-white p-4"><img src="/brand/vacuum-center.svg" alt="Vacuum Center" className="w-full" /></div>
              <div className="flex aspect-square items-center justify-center bg-[#d40012] text-4xl font-black">SENAI</div>
            </div>
          </div>
        )}
      </div>

      <div className="pointer-events-none relative z-[1] pb-8 text-center">
        <p className="p3d-entra mx-auto max-w-md px-6 text-sm text-blue-100/80" style={{ animationDelay: '160ms' }}>
          Tecnologia em termoformagem e selagem de blister unida à formação técnica e à inovação industrial.
        </p>
        <p className="mt-2 text-[11px] text-white/40">{estado === 'sem3d' ? 'Este aparelho não mostra 3D' : 'Arraste para girar · pinça ou rolagem para aproximar'}</p>
      </div>
    </div>
  );
}
