// Os dois QR codes do ponto (Trabalho e Intervalo). Mudam a cada hora cheia.
// "Tela do ponto" abre os dois em tela cheia para deixar num tablet ou monitor na entrada.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { alternarTelaCheia } from '@/lib/telaCheia';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Coffee, Expand, HardHat, RefreshCw, X } from 'lucide-react';
import { qrSvg } from '../../../../qr.mjs';
import { supabase, unwrap } from '@/lib/supabase';
import { useEnderecoPonto } from '@/lib/ponto';
import { Card } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';

export interface Codigos { trabalho: string; intervalo: string; valido_ate: string; agora: string }

export class TotemDesativado extends Error { constructor() { super('Totem desativado'); } }

export function useCodigos(chaveTotem?: string) {
  const q = useQuery({
    queryKey: ['ponto-qr', chaveTotem ?? 'gestor'],
    retry: (n, e) => !(e instanceof TotemDesativado) && n < (chaveTotem ? 2 : 3),
    retryOnMount: true,
    queryFn: async () => {
      if (!chaveTotem) return unwrap(await supabase.rpc('ponto_qr_atual')) as Codigos;
      const r = await supabase.rpc('ponto_totem_qr', { p_chave: chaveTotem });
      // 28000 = chave desativada ou inválida (o banco recusou o aparelho)
      if (r.error?.code === '28000') throw new TotemDesativado();
      return unwrap(r) as Codigos;
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  // Troca na virada da hora, sem esperar o próximo minuto
  useEffect(() => {
    if (!q.data) return;
    const falta = new Date(q.data.valido_ate).getTime() - Date.now() + 1500;
    const t = window.setTimeout(() => void q.refetch(), Math.max(1000, falta));
    return () => window.clearTimeout(t);
  }, [q.data, q]);
  return q;
}

export function useAgora() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setAgora(new Date()), 1000); return () => window.clearInterval(t); }, []);
  return agora;
}

function QrImagem({ texto, rotulo, className }: { texto: string; rotulo: string; className?: string }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(texto, { margem: 2 }))}`, [texto]);
  return <img src={src} alt={rotulo} className={clsx('aspect-square rounded-xl bg-white p-2', className)} />;
}

const TIPOS = [
  { id: 'trabalho' as const, titulo: 'Trabalho', dica: 'Entrada, volta do intervalo e saída', icone: HardHat, cor: 'border-heat-500', faixa: 'bg-heat-500' },
  { id: 'intervalo' as const, titulo: 'Intervalo', dica: 'Início e fim do intervalo', icone: Coffee, cor: 'border-amber-500', faixa: 'bg-amber-500' },
];

function tempoRestante(ate: string, agora: Date) {
  const s = Math.max(0, Math.round((new Date(ate).getTime() - agora.getTime()) / 1000));
  const m = Math.floor(s / 60);
  return m >= 1 ? `${m} min` : `${s} s`;
}

export function PontoQr() {
  const codigos = useCodigos();
  const { base, local, publico } = useEnderecoPonto();
  const agora = useAgora();
  const [telaPonto, setTelaPonto] = useState(false);
  const link = (c: string) => `${base}/ponto/marcar?c=${c}`;

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Como funciona">
        Para um tablet fixo na entrada, use a aba <b>Totens</b>: ele mostra os QR codes sem ficar com a sua conta aberta. O funcionário aponta a câmera do celular para o QR code e a marcação
        fica no nome dele. Os QR codes <b>mudam a cada hora</b>: foto antiga não vale.
      </Alert>
      {local && (
        <Alert tone="warning" title="Celulares não abrem “localhost”">
          Esta tela está aberta como <b>localhost</b> e o link público não respondeu. Pela câmera comum o celular não vai abrir o link, mas o botão
          <b> Bater ponto</b> dentro do app (Funcionários › Ponto) lê o QR normalmente.
        </Alert>
      )}
      {!local && !publico && (
        <Alert tone="warning" title="Endereço sem https">
          O QR code leva para <b>{base}</b>, que só abre em celulares ligados ao <b>Wi-Fi da empresa</b>. Nesse endereço o iPhone e o Android
          também não deixam usar a câmera dentro do app. Ligue o link da internet (Configurações › Rede e celulares) para o ponto funcionar em qualquer celular.
        </Alert>
      )}
      <QueryState isLoading={codigos.isLoading} error={codigos.error}>
        {codigos.data && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm text-steel-600">
                <RefreshCw className="h-4 w-4" aria-hidden /> Os QR codes mudam em <b className="tabular-nums text-steel-900">{tempoRestante(codigos.data.valido_ate, agora)}</b>
              </p>
              <Button icon={<Expand className="h-4 w-4" aria-hidden />} onClick={() => { setTelaPonto(true); void document.documentElement.requestFullscreen?.().catch(() => {}); }}>
                Tela do ponto
              </Button>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {TIPOS.map((t) => (
                <Card key={t.id} className={clsx('overflow-hidden border-t-4', t.cor)}>
                  <div className="flex flex-col items-center gap-3 p-5 text-center">
                    <div className="flex items-center gap-2"><t.icone className="h-5 w-5 text-steel-700" aria-hidden /><h3 className="text-xl font-semibold text-steel-900">{t.titulo}</h3></div>
                    <p className="text-sm text-steel-600">{t.dica}</p>
                    <QrImagem texto={link(codigos.data[t.id])} rotulo={`QR code de ${t.titulo}`} className="w-full max-w-[18rem] border border-steel-200" />
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}
      </QueryState>
      {telaPonto && codigos.data && <TelaDoPonto codigos={codigos.data} link={link} agora={agora} onClose={() => { setTelaPonto(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }} />}
    </div>
  );
}

/** Tela cheia com os dois QR codes, relógio e contagem até a troca. Mantém a tela do aparelho acesa. */
export function TelaDoPonto({ codigos, link, agora, onClose, rodape }: { codigos: Codigos; link: (c: string) => string; agora: Date; onClose?: () => void; rodape?: ReactNode }) {
  useEffect(() => {
    let trava: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const pedir = () => nav.wakeLock?.request('screen').then((w) => { trava = w; }).catch(() => {});
    void pedir();
    const voltar = () => { if (document.visibilityState === 'visible') void pedir(); };
    document.addEventListener('visibilitychange', voltar);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', esc);
    return () => { void trava?.release().catch(() => {}); document.removeEventListener('visibilitychange', voltar); window.removeEventListener('keydown', esc); };
  }, [onClose]);

  return (
    <div className="tela-ponto fixed inset-0 z-[70] flex flex-col bg-[#0b1226] text-white" role="dialog" aria-modal="true" aria-label="Tela do ponto">
      <div className="flex items-center justify-between gap-4 px-6 py-4">
        <img src="/brand/vacuum-center.svg" alt="Vacuum Center" className="h-8 w-auto brightness-0 invert" />
        <div className="text-right">
          <p className="text-3xl font-semibold tabular-nums sm:text-4xl">{agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>
          <p className="text-sm text-blue-200 first-letter:uppercase">{agora.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}</p>
        </div>
        {onClose
          ? <button type="button" onClick={onClose} className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label="Fechar tela do ponto"><X className="h-7 w-7" /></button>
          : <button type="button" onClick={() => void alternarTelaCheia()} className="rounded-full p-2 text-white/60 hover:bg-white/10" aria-label="Tela cheia"><Expand className="h-6 w-6" /></button>}
      </div>
      <div className="grid flex-1 grid-cols-1 gap-3 overflow-auto px-4 pb-3 sm:grid-cols-2 sm:gap-6 sm:px-6 sm:pb-4">
        {TIPOS.map((t) => (
          <div key={t.id} className="flex flex-col items-center justify-center gap-2 rounded-3xl bg-white/5 p-3 sm:gap-3 sm:p-4">
            <div className={clsx('rounded-full px-5 py-1.5 text-2xl font-bold sm:text-3xl', t.faixa)}>{t.titulo}</div>
            <p className="text-center text-base text-blue-100">{t.dica}</p>
            <QrImagem texto={link(codigos[t.id])} rotulo={`QR code de ${t.titulo}`} className="w-full max-w-[min(28vh,26rem)] sm:max-w-[min(42vh,26rem)]" />
          </div>
        ))}
      </div>
      <p className="px-6 pb-5 text-center text-sm text-blue-200">
        Aponte a câmera do celular para o QR code. Os códigos mudam em <b className="tabular-nums text-white">{tempoRestante(codigos.valido_ate, agora)}</b>.
        {rodape}
      </p>
    </div>
  );
}
