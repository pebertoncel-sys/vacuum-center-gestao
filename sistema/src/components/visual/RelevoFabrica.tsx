import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { montarFolha, relevoDeMoldes, type Folha } from './folha';

export interface Area { nome: string; valor: number; atencao: number; aviso: string; to: string }

const ALTURA_MAX = 46;
/** Altura do relevo: cresce com o que está aberto, sem uma área enorme esmagar as outras. */
export const alturaDaArea = (valor: number, maior: number) => (valor <= 0 ? 7 : 14 + (ALTURA_MAX - 14) * Math.sqrt(valor / Math.max(maior, 1)));

/** Quantas colunas cabem (sempre fileiras o mais cheias possível). */
export function colunas(largura: number, n: number) {
  const max = Math.max(2, Math.floor(largura / 168));
  return n <= max ? n : Math.min(max, Math.ceil(n / Math.ceil(n / max)));
}

/** A fábrica agora: uma folha formada a vácuo sobre os números reais. Cada relevo abre a área dele. */
export function RelevoFabrica({ areas }: { areas: Area[] }) {
  const quadro = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const folha = useRef<Folha | null>(null);
  const [largura, setLargura] = useState(0);
  const cols = colunas(largura || 1000, areas.length), linhas = Math.ceil(areas.length / cols);
  const alturaLinha = largura && largura < 640 ? 150 : 184;
  const total = linhas * alturaLinha + 40;

  const moldes = useMemo(() => {
    const maior = Math.max(...areas.map((a) => a.valor), 1), margem = 14;
    return areas.map((a, i) => {
      const lin = Math.floor(i / cols), nestaLinha = lin === linhas - 1 ? areas.length - lin * cols : cols;
      const passo = (largura - 2 * margem) / nestaLinha;
      return { x: margem + passo * ((i % cols) + 0.5), y: 34 + alturaLinha * (lin + 0.5), w: passo - (largura < 640 ? 14 : 24), h: alturaLinha - 34, altura: alturaDaArea(a.valor, maior), quente: a.atencao > 0 };
    });
  }, [areas, largura, cols, linhas, alturaLinha]);

  useEffect(() => {
    const el = quadro.current!;
    const o = new ResizeObserver(() => setLargura(el.clientWidth));
    o.observe(el);
    folha.current = montarFolha(tela.current!);
    return () => { o.disconnect(); folha.current?.fechar(); folha.current = null; };
  }, []);

  // Só refaz a formagem quando os números mudam; mudar o tamanho da janela só redesenha.
  const numeros = areas.map((a) => `${a.nome}:${a.valor}:${a.atencao > 0}`).join('|');
  const ultimos = useRef('');
  useEffect(() => {
    if (!largura) return;
    folha.current?.medir();
    folha.current?.formar(relevoDeMoldes(moldes), ultimos.current !== numeros);
    ultimos.current = numeros;
  }, [moldes, largura, numeros]);

  return (
    <section aria-label="A fábrica agora" className="mb-6">
      <div ref={quadro} className="relevo-fabrica" style={{ height: total }}>
        <canvas ref={tela} aria-hidden="true" />
        {largura > 0 && areas.map((a, i) => {
          const m = moldes[i];
          return (
            <Link key={a.nome} to={a.to} className="relevo-area" style={{ left: m.x - m.w / 2, top: m.y - m.h / 2 - m.altura * 0.85, width: m.w, height: m.h }}>
              <b>{a.valor}</b>
              <span>{a.nome}</span>
              <small>{a.aviso}</small>
            </Link>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-steel-500">Quanto mais alto o relevo, mais coisas abertas. Laranja pede atenção.</p>
    </section>
  );
}
