// Tela da parceria Vacuum Center + SENAI: abre ao clicar na logo.
// 3D feito só com CSS (leve, roda bem no celular): uma peça dividida ao meio,
// metade Vacuum Center e metade SENAI, com profundidade em camadas.
// Arraste (ou mova o celular) para girar. Se existir /brand/senai.svg, usa a logo oficial.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';

const CAMADAS = 14;          // espessura da peça (camadas empilhadas)
const PASSO = 1.6;           // px entre camadas

function Extrusao({ children, cor, frente }: { children: (i: number) => React.ReactNode; cor: string; frente?: string }) {
  return (
    <div className="p3d-extrusao" style={{ '--cor': cor } as CSSProperties}>
      {Array.from({ length: CAMADAS }, (_, k) => CAMADAS - 1 - k).map((i) => (
        <div key={i} className="p3d-camada" style={{ transform: `translateZ(${-i * PASSO}px)`, filter: i === 0 ? undefined : `brightness(${0.55 - i * 0.015})` }}>
          {children(i)}
        </div>
      ))}
      {frente && <div className="p3d-brilho" style={{ background: frente }} aria-hidden />}
    </div>
  );
}

export function Parceria3D({ onClose }: { onClose: () => void }) {
  const palco = useRef<HTMLDivElement>(null);
  const peca = useRef<HTMLDivElement>(null);
  const ang = useRef({ x: -8, y: -18 });
  // Gira direto no elemento (sem redesenhar a tela a cada quadro: fica leve no celular)
  const aplicar = (a: { x: number; y: number }) => {
    ang.current = a;
    if (peca.current) peca.current.style.transform = `rotateX(${a.x}deg) rotateY(${a.y}deg)`;
  };
  const [arrastando, setArrastando] = useState(false);
  const [senaiLogo, setSenaiLogo] = useState(false);
  const ini = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const auto = useRef(true);

  // Usa a logo oficial do SENAI se ela for colocada em public/brand/senai.svg
  useEffect(() => {
    const img = new Image();
    img.onload = () => setSenaiLogo(true);
    img.src = '/brand/senai.svg';
  }, []);

  // Giro automático suave até a pessoa mexer
  useEffect(() => {
    let raf = 0; let t0 = performance.now();
    const loop = (t: number) => {
      if (auto.current) aplicar({ x: -8 + Math.sin(t / 1400) * 6, y: Math.sin((t - t0) / 2200) * 32 });
      raf = requestAnimationFrame(loop);
    };
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(loop);
    t0 = performance.now();
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = antes; };
  }, [onClose]);

  const down = (e: React.PointerEvent) => {
    auto.current = false; setArrastando(true);
    ini.current = { px: e.clientX, py: e.clientY, ...ang.current };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!ini.current) return;
    const dx = e.clientX - ini.current.px; const dy = e.clientY - ini.current.py;
    aplicar({ x: Math.max(-60, Math.min(60, ini.current.x - dy * 0.4)), y: ini.current.y + dx * 0.5 });
  };
  const up = () => { ini.current = null; setArrastando(false); };

  return (
    <div className="parceria-3d fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-hidden text-white" role="dialog" aria-modal="true" aria-label="Parceria Vacuum Center e SENAI"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <button type="button" onClick={onClose} aria-label="Fechar"
        className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20"
        style={{ marginTop: 'env(safe-area-inset-top)' }}>
        <X className="h-5 w-5" />
      </button>

      <p className="p3d-entra mb-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-blue-200">Parceria</p>
      <h2 className="p3d-entra mb-8 px-6 text-center text-2xl font-semibold sm:text-3xl" style={{ animationDelay: '80ms' }}>Vacuum Center <span className="text-white/50">+</span> SENAI</h2>

      <div ref={palco} className={`p3d-palco ${arrastando ? 'cursor-grabbing' : 'cursor-grab'}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        aria-label="Arraste para girar" title="Arraste para girar">
        <div ref={peca} className="p3d-peca" style={{ transform: 'rotateX(-8deg) rotateY(-18deg)' }}>
          {/* Metade Vacuum Center */}
          <div className="p3d-metade p3d-esq">
            <Extrusao cor="#0b2a8f" frente="linear-gradient(135deg,#ffffff40,transparent 45%)">
              {(i) => (
                <div className="p3d-face" style={{ background: i === 0 ? 'linear-gradient(150deg,#ffffff,#e8eeff)' : '#1b3fae' }}>
                  {i === 0 && <img src="/brand/vacuum-center.svg" alt="Vacuum Center" draggable={false} className="w-[80%] select-none" />}
                </div>
              )}
            </Extrusao>
          </div>
          {/* Metade SENAI */}
          <div className="p3d-metade p3d-dir">
            <Extrusao cor="#8f0010" frente="linear-gradient(135deg,#ffffff38,transparent 45%)">
              {(i) => (
                <div className="p3d-face" style={{ background: i === 0 ? 'linear-gradient(150deg,#e30613,#b0000f)' : '#7d000c' }}>
                  {i === 0 && (senaiLogo
                    ? <img src="/brand/senai.svg" alt="SENAI" draggable={false} className="w-[72%] select-none" />
                    : <span className="p3d-senai select-none">SENAI</span>)}
                </div>
              )}
            </Extrusao>
          </div>
          <div className="p3d-junta" aria-hidden />
        </div>
        <div className="p3d-sombra" aria-hidden />
      </div>

      <p className="p3d-entra mt-10 max-w-md px-6 text-center text-sm text-blue-100/80" style={{ animationDelay: '160ms' }}>
        Tecnologia em termoformagem e selagem de blister unida à formação técnica e à inovação industrial.
      </p>
      <p className="mt-3 text-[11px] text-white/40">Arraste para girar</p>
    </div>
  );
}
