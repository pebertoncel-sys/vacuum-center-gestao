// Os dois QR codes do ponto (Trabalho e Intervalo). Mudam a cada hora cheia.
// "Tela do ponto" abre os dois em tela cheia para deixar num tablet ou monitor na entrada.
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Coffee, Expand, HardHat, RefreshCw, X } from 'lucide-react';
import { qrSvg } from '../../../../qr.mjs';
import { supabase, unwrap } from '@/lib/supabase';
import { useEnderecoPonto } from '@/lib/ponto';
import { Card } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';

interface Codigos { trabalho: string; intervalo: string; valido_ate: string; agora: string }

function useCodigos() {
  const q = useQuery({
    queryKey: ['ponto-qr'],
    queryFn: async () => unwrap(await supabase.rpc('ponto_qr_atual')) as Codigos,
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

function useAgora() {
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
  const { base, local } = useEnderecoPonto();
  const agora = useAgora();
  const [telaPonto, setTelaPonto] = useState(false);
  const link = (c: string) => `${base}/ponto/marcar?c=${c}`;

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Como funciona">
        Deixe esta tela aberta num tablet ou monitor na entrada (botão <b>Tela do ponto</b>). O funcionário aponta a câmera do celular para o QR code e a marcação
        fica no nome dele. Os QR codes <b>mudam a cada hora</b>: foto antiga não vale.
      </Alert>
      {local && (
        <Alert tone="warning" title="Celulares não abrem “localhost”">
          Esta tela está aberta como <b>localhost</b> e o link público não respondeu. Pela câmera comum o celular não vai abrir o link, mas o botão
          <b> Bater ponto</b> dentro do app (Funcionários › Ponto) lê o QR normalmente.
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
function TelaDoPonto({ codigos, link, agora, onClose }: { codigos: Codigos; link: (c: string) => string; agora: Date; onClose: () => void }) {
  useEffect(() => {
    let trava: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const pedir = () => nav.wakeLock?.request('screen').then((w) => { trava = w; }).catch(() => {});
    void pedir();
    const voltar = () => { if (document.visibilityState === 'visible') void pedir(); };
    document.addEventListener('visibilitychange', voltar);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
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
        <button type="button" onClick={onClose} className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label="Fechar tela do ponto"><X className="h-7 w-7" /></button>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-6 overflow-auto px-6 pb-4 sm:grid-cols-2">
        {TIPOS.map((t) => (
          <div key={t.id} className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-white/5 p-4">
            <div className={clsx('rounded-full px-5 py-1.5 text-2xl font-bold sm:text-3xl', t.faixa)}>{t.titulo}</div>
            <p className="text-center text-base text-blue-100">{t.dica}</p>
            <QrImagem texto={link(codigos[t.id])} rotulo={`QR code de ${t.titulo}`} className="w-full max-w-[min(42vh,26rem)]" />
          </div>
        ))}
      </div>
      <p className="px-6 pb-5 text-center text-sm text-blue-200">
        Aponte a câmera do celular para o QR code. Os códigos mudam em <b className="tabular-nums text-white">{tempoRestante(codigos.valido_ate, agora)}</b>.
      </p>
    </div>
  );
}
