// "Meu ponto": situação de agora, botão para bater o ponto pela câmera e as marcações do período.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Clock, Coffee, LogIn, ScanLine } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { toIsoDate } from '@/lib/format';
import {
  extrairCodigo, formatarMinutos, hora, periodo, registrarPonto, resumir, situacaoAgora, TIPO_MARCACAO, usePontoDias,
} from '@/lib/ponto';
import { Card, StatCard } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/Feedback';
import { Leitor, podeLerCodigo } from '@/components/ui/Mobile';
import { useToast } from '@/components/ui/Toast';
import { aparelhoAtual } from '@/lib/instalarApp';
import { DiasTabela, FiltroPeriodo } from './PontoComum';

/** Bater o ponto lendo o QR pela câmera (dentro do app). */
export function useBaterPonto() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: async (texto: string) => {
      const c = extrairCodigo(texto);
      if (!c) throw new Error('Este QR code não é do ponto. Leia o QR code da tela do ponto.');
      return registrarPonto(c);
    },
    onSuccess: (r) => {
      navigator.vibrate?.([40, 60, 40]);
      toast.success(`${TIPO_MARCACAO[r.kind].label} registrada às ${hora(r.punched_at)}.`);
      void qc.invalidateQueries({ queryKey: ['ponto-dias'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível registrar o ponto.'),
  });
}

export function MeuPonto({ compacto = false, lerAoAbrir = false }: { compacto?: boolean; lerAoAbrir?: boolean }) {
  const { access } = useAuth();
  const [per, setPer] = useState(() => periodo('mes'));
  const dias = usePontoDias(per.inicio, per.fim, access?.profile.id);
  const bater = useBaterPonto();
  const podeCamera = podeLerCodigo();
  const [lendo, setLendo] = useState(false);
  useEffect(() => { if (lerAoAbrir && podeCamera) setLendo(true); }, [lerAoAbrir, podeCamera]);

  const hojeIso = toIsoDate(new Date());
  const hoje = dias.data?.find((d) => d.dia === hojeIso);
  const agora = situacaoAgora(hoje);
  const total = resumir(dias.data ?? []);
  const marcHoje = (hoje?.marcacoes ?? []).filter((m) => !m.anulada);

  const painel = {
    fora: { titulo: marcHoje.length ? 'Expediente encerrado' : 'Fora do expediente', cor: 'border-steel-200 bg-steel-50', icone: <LogIn className="h-6 w-6" />,
      dica: 'Para começar, leia o QR code de Trabalho.' },
    trabalhando: { titulo: `Trabalhando desde ${hora(agora.desde)}`, cor: 'border-emerald-200 bg-emerald-50', icone: <Clock className="h-6 w-6 text-emerald-700" />,
      dica: 'Pausa: leia o QR de Intervalo. Fim do dia: leia o QR de Trabalho.' },
    intervalo: { titulo: `Em intervalo desde ${hora(agora.desde)}`, cor: 'border-amber-200 bg-amber-50', icone: <Coffee className="h-6 w-6 text-amber-700" />,
      dica: 'Para voltar ao trabalho, leia qualquer um dos dois QR codes.' },
  }[agora.estado];

  return (
    <div className="space-y-6">
      <Card title={compacto ? 'Meu ponto' : undefined} actions={compacto ? <Link to="/funcionarios/ponto" className="alvo-toque text-sm font-medium text-heat-700 hover:underline">Ver tudo</Link> : undefined}>
        <div className="space-y-4 p-4 sm:p-5">
          <div className={clsx('flex items-start gap-3 rounded-xl border p-4', painel.cor)}>
            <span className="mt-0.5 shrink-0">{painel.icone}</span>
            <div className="min-w-0">
              <p className="text-lg font-semibold text-steel-900">{painel.titulo}</p>
              <p className="text-sm text-steel-600">{painel.dica}</p>
              {hoje && hoje.minutos_trabalhados > 0 && (
                <p className="mt-1 text-sm text-steel-600">Hoje: <b className="text-steel-900">{formatarMinutos(hoje.minutos_trabalhados)}</b> trabalhadas
                  {hoje.minutos_intervalo > 0 && <> · {formatarMinutos(hoje.minutos_intervalo)} de intervalo</>}</p>
              )}
            </div>
          </div>

          {podeCamera ? (
            <Button className="w-full sm:w-auto" icon={<ScanLine className="h-4 w-4" aria-hidden />} loading={bater.isPending} onClick={() => setLendo(true)}>
              Bater ponto (ler QR code)
            </Button>
          ) : (
            <p className="rounded-xl bg-steel-50 p-3 text-sm text-steel-600">
              {aparelhoAtual() === 'iphone' ? (
                <>Para bater o ponto, abra a <b>câmera do iPhone</b> e aponte para o QR code da tela do ponto. O registro abre no <b>Safari</b>: na primeira vez, entre lá com o seu login (o iPhone guarda o login do Safari separado do app).</>
              ) : (
                <>Para bater o ponto, abra a <b>câmera do celular</b> e aponte para o QR code da tela do ponto. O registro abre aqui sozinho.</>
              )}
            </p>
          )}

          {marcHoje.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-steel-500">Marcações de hoje</p>
              <ul className="flex flex-wrap gap-2">
                {marcHoje.map((m) => (
                  <li key={m.id} className="rounded-lg border border-steel-200 bg-white px-3 py-1.5 text-sm">
                    <b className="tabular-nums">{hora(m.at)}</b> <span className="text-steel-600">{TIPO_MARCACAO[m.kind].label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>

      {!compacto && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Dias trabalhados" value={total.diasTrabalhados} />
            <StatCard label="Horas trabalhadas" value={formatarMinutos(total.minutos)} />
            <StatCard label="Faltas" value={total.faltas} tone={total.faltas ? 'danger' : 'neutral'} hint={total.incompletos ? `${total.incompletos} dia(s) com marcação faltando` : undefined} />
            <StatCard label="Saldo de horas" value={formatarMinutos(total.saldo, true)} tone={total.saldo < 0 ? 'warning' : 'success'} hint={`Previsto: ${formatarMinutos(total.esperados)}`} />
          </div>
          <Card title="Minhas marcações">
            <div className="border-b border-steel-100 p-4"><FiltroPeriodo valor={per} onChange={setPer} /></div>
            <QueryState isLoading={dias.isLoading} error={dias.error} isEmpty={!dias.data?.length} emptyTitle="Nenhuma marcação no período">
              <DiasTabela dias={[...(dias.data ?? [])].reverse()} />
            </QueryState>
          </Card>
        </>
      )}

      {lendo && <Leitor onClose={() => setLendo(false)} onRead={(v) => { setLendo(false); bater.mutate(v); }} />}
    </div>
  );
}
