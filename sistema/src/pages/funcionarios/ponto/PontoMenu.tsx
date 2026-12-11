// Ponto do funcionário em menu simples: Entrada ou saída · Intervalo · Consultar horas trabalhadas.
// Cada opção abre a sua própria página (/funcionarios/ponto/entrada-saida, /intervalo, /horas).
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowLeft, CheckCircle2, ChevronRight, Clock, Coffee, FilePenLine, LogIn, ScanLine, Timer } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { toIsoDate } from '@/lib/format';
import {
  extrairCodigo, formatarMinutos, hora, periodo, registrarPonto, resumir, situacaoAgora, TIPO_MARCACAO, usePontoDias,
  type DiaPonto, type ResultadoPonto,
} from '@/lib/ponto';
import { Card, StatCard } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/Feedback';
import { Leitor, podeLerCodigo } from '@/components/ui/Mobile';
import { useToast } from '@/components/ui/Toast';
import { DiasTabela, FiltroPeriodo } from './PontoComum';
import { AjustesDoFuncionario, useAjustes } from './PontoAjustes';

const VOLTAR = '/funcionarios/ponto?aba=meu';

/** Situação de hoje do próprio funcionário. */
function useHoje() {
  const { access } = useAuth();
  const hojeIso = toIsoDate(new Date());
  const dias = usePontoDias(hojeIso, hojeIso, access?.profile.id);
  const hoje = dias.data?.find((d) => d.dia === hojeIso);
  return { hoje, agora: situacaoAgora(hoje), carregando: dias.isLoading };
}

function Situacao({ hoje }: { hoje?: DiaPonto }) {
  const agora = situacaoAgora(hoje);
  const marc = (hoje?.marcacoes ?? []).filter((m) => !m.anulada);
  const p = {
    fora: { titulo: marc.length ? 'Expediente encerrado' : 'Fora do expediente', cor: 'border-steel-200 bg-steel-50', icone: <LogIn className="h-6 w-6 text-steel-600" aria-hidden /> },
    trabalhando: { titulo: `Trabalhando desde ${hora(agora.desde)}`, cor: 'border-emerald-200 bg-emerald-50', icone: <Clock className="h-6 w-6 text-emerald-700" aria-hidden /> },
    intervalo: { titulo: `Em intervalo desde ${hora(agora.desde)}`, cor: 'border-amber-200 bg-amber-50', icone: <Coffee className="h-6 w-6 text-amber-700" aria-hidden /> },
  }[agora.estado];
  return (
    <div className={clsx('flex items-start gap-3 rounded-xl border p-4', p.cor)}>
      <span className="mt-0.5 shrink-0">{p.icone}</span>
      <div className="min-w-0">
        <p className="text-lg font-semibold text-steel-900">{p.titulo}</p>
        {hoje && hoje.minutos_trabalhados > 0 && (
          <p className="text-sm text-steel-600">Hoje: <b className="text-steel-900">{formatarMinutos(hoje.minutos_trabalhados)}</b> trabalhadas
            {hoje.minutos_intervalo > 0 && <> · {formatarMinutos(hoje.minutos_intervalo)} de intervalo</>}</p>
        )}
        {marc.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {marc.map((m) => (
              <li key={m.id} className="rounded-lg border border-steel-200 bg-white px-2.5 py-1 text-sm">
                <b className="tabular-nums">{hora(m.at)}</b> <span className="text-steel-600">{TIPO_MARCACAO[m.kind].label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Opcao({ to, icone, titulo, texto, destaque }: { to: string; icone: ReactNode; titulo: string; texto: string; destaque?: boolean }) {
  return (
    <Link to={to}
      className={clsx('flex min-h-[5.5rem] items-center gap-4 rounded-2xl border bg-white p-4 shadow-sm transition hover:border-heat-300 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-heat-500 sm:p-5',
        destaque ? 'border-heat-300 ring-1 ring-heat-200' : 'border-steel-200')}>
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-steel-100 text-steel-800">{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold text-steel-900">{titulo}</span>
        <span className="block text-sm text-steel-600">{texto}</span>
      </span>
      <ChevronRight className="h-6 w-6 shrink-0 text-steel-400" aria-hidden />
    </Link>
  );
}

/** O menu: situação de agora e as três opções. */
export function PontoMenu() {
  const { hoje, agora } = useHoje();
  const ajustes = useAjustes();
  const esperando = (ajustes.data ?? []).filter((a) => a.status === 'AGUARDANDO').length;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Situacao hoje={hoje} />
      <nav aria-label="Opções do ponto" className="grid gap-3">
        <Opcao to="/funcionarios/ponto/entrada-saida" icone={<LogIn className="h-7 w-7" aria-hidden />}
          titulo="Entrada ou saída" destaque={agora.estado !== 'intervalo'}
          texto={agora.estado === 'trabalhando' ? 'Fim do dia: registrar a saída.' : 'Começar o dia: registrar a entrada.'} />
        <Opcao to="/funcionarios/ponto/intervalo" icone={<Coffee className="h-7 w-7" aria-hidden />}
          titulo="Intervalo" destaque={agora.estado === 'intervalo'}
          texto={agora.estado === 'intervalo' ? 'Voltar do intervalo.' : 'Sair para o almoço ou café.'} />
        <Opcao to="/funcionarios/ponto/horas" icone={<Timer className="h-7 w-7" aria-hidden />}
          titulo="Consultar horas trabalhadas" texto="Dias, horas, faltas e saldo do mês." />
        <Opcao to="/funcionarios/ponto/ajustes" icone={<FilePenLine className="h-7 w-7" aria-hidden />}
          titulo="Ajustes do ponto" destaque={esperando > 0}
          texto={esperando ? `${esperando} pedido(s) esperando sua autorização.` : 'Autorizar correções ou pedir uma alteração.'} />
      </nav>
    </div>
  );
}

function Topo({ titulo, descricao }: { titulo: string; descricao: string }) {
  return (
    <div className="mb-5">
      <Link to={VOLTAR} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-steel-600 hover:text-steel-900">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar ao ponto
      </Link>
      <p className="text-xs font-semibold uppercase tracking-wide text-heat-700">Ponto</p>
      <h1 className="text-2xl font-semibold text-steel-900 sm:text-3xl">{titulo}</h1>
      <p className="mt-1 text-steel-600">{descricao}</p>
    </div>
  );
}

/** Página de bater o ponto: 'T' = QR de Trabalho (entrada/saída), 'I' = QR de Intervalo. */
function BaterPonto({ tipo }: { tipo: 'T' | 'I' }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { hoje, agora } = useHoje();
  const [lendo, setLendo] = useState(false);
  const [feito, setFeito] = useState<ResultadoPonto | null>(null);
  const podeCamera = podeLerCodigo();
  const nomeQr = tipo === 'T' ? 'Trabalho' : 'Intervalo';

  const bater = useMutation({
    mutationFn: async (texto: string) => {
      const c = extrairCodigo(texto);
      if (!c) throw new Error('Este QR code não é do ponto. Leia o QR code da tela do ponto.');
      if (!c.startsWith(`VCP1-${tipo}-`) && !c.startsWith(`VCPN-${tipo}-`)) {
        throw new Error(tipo === 'T'
          ? 'Este é o QR de Intervalo. Para entrada ou saída, leia o QR de Trabalho (ou volte e escolha Intervalo).'
          : 'Este é o QR de Trabalho. Para o intervalo, leia o QR de Intervalo (ou volte e escolha Entrada ou saída).');
      }
      return registrarPonto(c);
    },
    onSuccess: (r) => {
      navigator.vibrate?.([40, 60, 40]);
      setFeito(r);
      void qc.invalidateQueries({ queryKey: ['ponto-dias'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível registrar o ponto.'),
  });

  const proximo = tipo === 'T'
    ? (agora.estado === 'trabalhando' ? 'saída' : agora.estado === 'intervalo' ? 'volta do intervalo' : 'entrada')
    : (agora.estado === 'intervalo' ? 'volta do intervalo' : 'início do intervalo');

  return (
    <div className="mx-auto max-w-2xl">
      <Topo titulo={tipo === 'T' ? 'Entrada ou saída' : 'Intervalo'}
        descricao={tipo === 'T' ? 'Registre a chegada ou o fim do dia com o QR code de Trabalho.' : 'Registre a saída e a volta do intervalo com o QR code de Intervalo.'} />
      <div className="space-y-4">
        {feito ? (
          <Card>
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <CheckCircle2 className="h-16 w-16 text-emerald-600" aria-hidden />
              <p className="text-sm font-medium uppercase tracking-wide text-steel-500">Ponto registrado</p>
              <p className="text-2xl font-semibold text-steel-900">{TIPO_MARCACAO[feito.kind].label}</p>
              <p className="text-5xl font-semibold tabular-nums text-steel-900">{hora(feito.punched_at)}</p>
              <Link to={VOLTAR} className="mt-2 w-full sm:w-auto"><Button className="w-full">Voltar ao ponto</Button></Link>
            </div>
          </Card>
        ) : (
          <>
            <Situacao hoje={hoje} />
            <Card>
              <div className="space-y-4 p-4 sm:p-5">
                <p className="text-steel-700">Agora vai ser registrado: <b className="text-steel-900">{proximo}</b>.</p>
                {podeCamera ? (
                  <Button className="w-full text-base" icon={<ScanLine className="h-5 w-5" aria-hidden />} loading={bater.isPending} onClick={() => setLendo(true)}>
                    Ler o QR code de {nomeQr}
                  </Button>
                ) : (
                  <p className="rounded-xl bg-steel-50 p-3 text-sm text-steel-600">
                    Abra a <b>câmera do celular</b> e aponte para o QR code de <b>{nomeQr}</b> na tela do ponto. O registro abre aqui sozinho.
                  </p>
                )}
              </div>
            </Card>
          </>
        )}
      </div>
      {lendo && <Leitor onClose={() => setLendo(false)} onRead={(v) => { setLendo(false); bater.mutate(v); }} />}
    </div>
  );
}

/** Ajustes do ponto: autorizar correções da empresa, pedir alteração e ver o histórico. */
export function PontoAjustesPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <Topo titulo="Ajustes do ponto" descricao="Seu ponto só muda com a sua autorização." />
      <AjustesDoFuncionario />
    </div>
  );
}

export function PontoEntradaSaidaPage() { return <BaterPonto tipo="T" />; }
export function PontoIntervaloPage() { return <BaterPonto tipo="I" />; }

/** Consultar horas trabalhadas: totais do período e as marcações dia a dia. */
export function PontoHorasPage() {
  const { access } = useAuth();
  const [per, setPer] = useState(() => periodo('mes'));
  const dias = usePontoDias(per.inicio, per.fim, access?.profile.id);
  const total = resumir(dias.data ?? []);
  return (
    <div className="mx-auto max-w-5xl">
      <Topo titulo="Horas trabalhadas" descricao="Seus dias, horas, faltas e saldo no período escolhido." />
      <div className="space-y-5">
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
      </div>
    </div>
  );
}
