import { useEffect, useRef } from 'react';
import marca from '../../../public/brand/vacuum-center.svg';
import { montarFolha, type Folha, type Relevo } from './folha';

/** Parte do desenho da marca que vira molde: só o "VC" (o nome já aparece no topo da tela). */
const RECORTE = { x: 0, y: 0, w: 150, h: 103 };

/** Média móvel numa direção (passo 1 = linha, passo w = coluna). */
function media(v: Float32Array, w: number, h: number, passo: number, r: number) {
  const s = new Float32Array(v.length), linha = passo === 1, n = linha ? w : h, voltas = linha ? h : w;
  for (let k = 0; k < voltas; k++) {
    const o = linha ? k * w : k;
    let soma = 0;
    for (let i = -r; i < n; i++) {
      if (i + r < n) soma += v[o + (i + r) * passo];
      if (i - r - 1 >= 0) soma -= v[o + (i - r - 1) * passo];
      if (i >= 0) s[o + i * passo] = soma / (2 * r + 1);
    }
  }
  return s;
}

/** Transforma a marca em alturas: branco é molde, com borda macia como a de um molde usinado. */
async function moldeDaMarca(): Promise<{ v: Float32Array; w: number; h: number }> {
  const img = new Image();
  img.src = marca;
  await img.decode();
  const e = 4, m = 16, c = document.createElement('canvas');
  c.width = (RECORTE.w + 2 * m) * e; c.height = (RECORTE.h + 2 * m) * e;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const corte = document.createElement('canvas');
  corte.width = RECORTE.w * e; corte.height = RECORTE.h * e;
  corte.getContext('2d')!.drawImage(img, -RECORTE.x * e, -RECORTE.y * e, 573 * e, 103 * e);
  g.drawImage(corte, m * e, m * e);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let v = new Float32Array(c.width * c.height);
  for (let i = 0; i < v.length; i++) v[i] = d[i * 4 + 3] / 255;
  // Parede inclinada e lisa: três médias seguidas (o filtro do canvas não existe no Safari).
  for (let n = 0; n < 3; n++) { v = media(v, c.width, c.height, 1, 8); v = media(v, c.width, c.height, c.width, 8); }
  return { v, w: c.width, h: c.height };
}

/** Folha a vácuo que se molda sobre a marca. Afunda sob o dedo ou o mouse; um toque forma de novo. */
export function FolhaMarca({ className }: { className?: string }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = tela.current!;
    let folha: Folha | null = null, relevo: Relevo | null = null, vivo = true;
    void moldeDaMarca().then(({ v, w, h }) => {
      if (!vivo) return;
      folha = montarFolha(el);
      relevo = (x, y) => {
        const L = el.clientWidth, A = el.clientHeight, largura = Math.min(L * 0.72, (A * 0.62 * w) / h, 620), e = w / largura;
        const i = (x - L / 2) * e + w / 2, j = (y - A / 2 - 8) * e + h / 2;
        if (i < 1 || j < 1 || i >= w - 2 || j >= h - 2) return [0, 0];
        const x0 = Math.floor(i), y0 = Math.floor(j), fx = i - x0, fy = j - y0, o = y0 * w + x0;
        const t = (v[o] * (1 - fx) + v[o + 1] * fx) * (1 - fy) + (v[o + w] * (1 - fx) + v[o + w + 1] * fx) * fy;
        const s = Math.min(Math.max((t - 0.12) / 0.76, 0), 1);
        return [s * s * (3 - 2 * s) * Math.min(largura / 12, 46), 0];
      };
      folha?.formar(relevo);
    }).catch(() => { /* sem a folha fica o fundo azul */ });
    const ponto = (e: PointerEvent, f: number) => { const r = el.getBoundingClientRect(); folha?.dedo(e.clientX - r.left, e.clientY - r.top, f); };
    const mover = (e: PointerEvent) => ponto(e, 26);
    const sair = (e: PointerEvent) => ponto(e, 0);
    const tocar = () => { if (relevo) folha?.formar(relevo); };
    el.addEventListener('pointermove', mover); el.addEventListener('pointerleave', sair); el.addEventListener('pointercancel', sair); el.addEventListener('click', tocar);
    return () => {
      vivo = false; folha?.fechar();
      el.removeEventListener('pointermove', mover); el.removeEventListener('pointerleave', sair); el.removeEventListener('pointercancel', sair); el.removeEventListener('click', tocar);
    };
  }, []);
  return <div className={className} style={{ background: '#031a5c' }} aria-hidden="true"><canvas ref={tela} className="block h-full w-full" /></div>;
}
