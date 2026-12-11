// Ajustes do ponto com autorização do funcionário.
// - Funcionário: autoriza ou recusa os pedidos da empresa, pede alteração e vê o resumo do que mudou.
// - Administração/TI: pede autorização, corrige as marcações do período autorizado e finaliza
//   (depois de finalizado, nada mais muda sem nova autorização do funcionário).
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePenLine, ShieldCheck } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { toIsoDate } from '@/lib/format';
import { periodo, usePontoDias } from '@/lib/ponto';
import type { Tone } from '@/lib/labels';
import { Card, StatusBadge } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useConfirmar } from '@/components/ui/Confirmar';
import { DetalheFuncionario } from './PontoHoras';

export type StatusAjuste = 'AGUARDANDO' | 'AUTORIZADO' | 'FINALIZADO' | 'RECUSADO' | 'CANCELADO';
export interface Ajuste {
  id: string; employee_id: string; full_name: string; inicio: string; fim: string;
  origem: 'EMPRESA' | 'FUNCIONARIO'; status: StatusAjuste; motivo: string; ciente_texto: string | null;
  pedido_por_nome: string | null; pedido_em: string; autorizado_em: string | null; respondido_em: string | null;
  resposta: string | null; finalizado_em: string | null; resumo: string | null; alteracoes: number;
}

export const STATUS_AJUSTE: Record<StatusAjuste, { label: string; tone: Tone }> = {
  AGUARDANDO: { label: 'Aguardando o funcionário', tone: 'warning' },
  AUTORIZADO: { label: 'Autorizado: pode corrigir', tone: 'info' },
  FINALIZADO: { label: 'Finalizado', tone: 'success' },
  RECUSADO: { label: 'Recusado pelo funcionário', tone: 'danger' },
  CANCELADO: { label: 'Encerrado sem alteração', tone: 'neutral' },
};

const data = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR');
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const periodoTexto = (a: { inicio: string; fim: string }) => (a.inicio === a.fim ? data(a.inicio) : `${data(a.inicio)} a ${data(a.fim)}`);

export function useAjustes(funcionario?: string | null) {
  return useQuery({
    queryKey: ['ponto-ajustes', funcionario ?? 'todos'],
    refetchInterval: 60_000,
    queryFn: async () => unwrap(await supabase.rpc('ponto_ajustes_listar', { p_employee: funcionario ?? null })) as Ajuste[],
  });
}

function useAtualizar() {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries({ queryKey: ['ponto-ajustes'] }); void qc.invalidateQueries({ queryKey: ['ponto-dias'] }); };
}

/** Texto do aviso que o funcionário aceita (o mesmo que o banco guarda). */
export const textoCiente = (inicio: string, fim: string) =>
  `Estou ciente de que as marcações do meu ponto de ${data(inicio)} a ${data(fim)} podem ser corrigidas pela empresa. `
  + 'Cada correção guarda o horário original e o motivo, e eu recebo o resumo quando o ajuste for finalizado. '
  + 'Depois de finalizado, nada mais pode ser alterado sem uma nova autorização minha.';

function Detalhes({ a, gestor }: { a: Ajuste; gestor?: boolean }) {
  return (
    <div className="space-y-1.5 text-sm text-steel-700">
      {gestor && <p className="font-semibold text-steel-900">{a.full_name}</p>}
      <p><b>Período:</b> {periodoTexto(a)}</p>
      <p><b>{a.origem === 'FUNCIONARIO' ? 'Pedido do funcionário' : 'Motivo da empresa'}:</b> {a.motivo}</p>
      <p className="text-xs text-steel-500">
        {a.origem === 'FUNCIONARIO' ? 'Pedido pelo funcionário' : `Pedido por ${a.pedido_por_nome ?? 'Administração'}`} em {quando(a.pedido_em)}
        {a.autorizado_em && <> · autorizado em {quando(a.autorizado_em)}</>}
        {a.finalizado_em && <> · finalizado em {quando(a.finalizado_em)}</>}
      </p>
      {a.resposta && <p><b>{a.status === 'RECUSADO' ? 'Motivo da recusa' : 'Observação'}:</b> {a.resposta}</p>}
      {a.status === 'AUTORIZADO' && a.alteracoes > 0 && <p className="text-xs text-steel-500">{a.alteracoes} alteração(ões) feitas até agora.</p>}
      {a.resumo && (
        <div className="mt-2 rounded-lg bg-steel-50 p-3">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-steel-500">O que mudou</p>
          <ul className="list-disc space-y-0.5 pl-5">{a.resumo.split('\n').map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ funcionário

/** Pedido da empresa esperando a resposta do funcionário: autorizar (ciente) ou recusar. */
function ResponderPedido({ a }: { a: Ajuste }) {
  const toast = useToast();
  const atualizar = useAtualizar();
  const [ciente, setCiente] = useState(false);
  const [recusando, setRecusando] = useState(false);
  const [obs, setObs] = useState('');
  const responder = useMutation({
    mutationFn: async (autoriza: boolean) => unwrap(await supabase.rpc('ponto_ajuste_responder', { p_id: a.id, p_autoriza: autoriza, p_obs: obs || null })),
    onSuccess: (_r, autoriza) => { toast.success(autoriza ? 'Ajuste autorizado. Você recebe o resumo quando a empresa finalizar.' : 'Pedido recusado. A empresa foi avisada.'); atualizar(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível responder.'),
  });
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <Detalhes a={a} />
      {!recusando ? (
        <>
          <label className="flex items-start gap-3 rounded-lg bg-white p-3 text-sm text-steel-800">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={ciente} onChange={(e) => setCiente(e.target.checked)} />
            <span>{textoCiente(a.inicio, a.fim)}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button icon={<ShieldCheck className="h-4 w-4" aria-hidden />} disabled={!ciente} loading={responder.isPending && responder.variables === true}
              onClick={() => responder.mutate(true)}>Autorizar o ajuste</Button>
            <Button variant="secondary" onClick={() => setRecusando(true)}>Recusar</Button>
          </div>
        </>
      ) : (
        <>
          <Field label="Por que você recusa?" required hint="A empresa vai ler esta resposta.">
            <Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" disabled={obs.trim().length < 3} loading={responder.isPending && responder.variables === false} onClick={() => responder.mutate(false)}>Confirmar recusa</Button>
            <Button variant="ghost" onClick={() => setRecusando(false)}>Voltar</Button>
          </div>
        </>
      )}
    </div>
  );
}

/** Funcionário pede uma alteração do próprio ponto (o pedido já é a autorização dele). */
function PedirAlteracao({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const atualizar = useAtualizar();
  const hoje = toIsoDate(new Date());
  const [ini, setIni] = useState(hoje);
  const [fim, setFim] = useState(hoje);
  const [pedido, setPedido] = useState('');
  const [ciente, setCiente] = useState(false);
  const enviar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_ajuste_solicitar', { p_inicio: ini, p_fim: fim, p_pedido: pedido, p_ciente: ciente })),
    onSuccess: () => { toast.success('Pedido enviado. A Administração vai analisar e você recebe o resumo quando terminar.'); atualizar(); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="Pedir alteração do ponto" description="Diga o dia e o que está errado. A Administração corrige e você recebe o resumo."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={!ciente || pedido.trim().length < 10 || !ini || !fim} loading={enviar.isPending} onClick={() => enviar.mutate()}>Enviar pedido</Button>
      </>}>
      <div className="space-y-4">
        {enviar.error && <Alert tone="error">{(enviar.error as Error).message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="De"><Input type="date" value={ini} max={hoje} onChange={(e) => { setIni(e.target.value); if (e.target.value > fim) setFim(e.target.value); }} /></Field>
          <Field label="Até"><Input type="date" value={fim} min={ini} max={hoje} onChange={(e) => setFim(e.target.value)} /></Field>
        </div>
        <Field label="O que precisa mudar?" required hint="Ex.: esqueci de marcar a saída; saí às 17:30.">
          <Textarea rows={3} value={pedido} onChange={(e) => setPedido(e.target.value)} />
        </Field>
        {ini && fim && (
          <label className="flex items-start gap-3 rounded-lg bg-steel-50 p-3 text-sm text-steel-800">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={ciente} onChange={(e) => setCiente(e.target.checked)} />
            <span>{textoCiente(ini, fim)}</span>
          </label>
        )}
      </div>
    </Modal>
  );
}

/** Página do funcionário: Ponto › Ajustes do ponto. */
export function AjustesDoFuncionario() {
  const q = useAjustes();
  const [pedindo, setPedindo] = useState(false);
  const meus = q.data ?? [];
  const aguardando = meus.filter((a) => a.status === 'AGUARDANDO');
  const demais = meus.filter((a) => a.status !== 'AGUARDANDO');
  return (
    <div className="space-y-5">
      <Alert tone="info">
        Seu ponto só pode ser corrigido com a <b>sua autorização</b>. Quando a empresa precisar corrigir, o pedido aparece aqui para você autorizar ou recusar.
        Você também pode pedir uma alteração. Depois de finalizado, nada muda sem uma nova autorização sua.
      </Alert>
      <Button icon={<FilePenLine className="h-4 w-4" aria-hidden />} onClick={() => setPedindo(true)}>Pedir alteração do ponto</Button>
      <QueryState isLoading={q.isLoading} error={q.error}>
        {aguardando.length > 0 && (
          <Card title={`Esperando sua resposta (${aguardando.length})`}>
            <div className="space-y-3 p-4">{aguardando.map((a) => <ResponderPedido key={a.id} a={a} />)}</div>
          </Card>
        )}
        <Card title="Histórico de ajustes">
          {demais.length === 0
            ? <p className="p-6 text-center text-sm text-steel-500">Nenhum ajuste do seu ponto até agora.</p>
            : <ul className="divide-y divide-steel-100">{demais.map((a) => (
                <li key={a.id} className="space-y-2 p-4"><StatusBadge map={STATUS_AJUSTE} value={a.status} /><Detalhes a={a} /></li>
              ))}</ul>}
        </Card>
      </QueryState>
      {pedindo && <PedirAlteracao onClose={() => setPedindo(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ Administração / TI

function PedirAutorizacao({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const atualizar = useAtualizar();
  const mes = periodo('mes');
  const dias = usePontoDias(mes.inicio, mes.fim, null);
  const nomes = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of dias.data ?? []) m.set(d.employee_id, d.full_name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [dias.data]);
  const hoje = toIsoDate(new Date());
  const [func, setFunc] = useState('');
  const [ini, setIni] = useState(hoje);
  const [fim, setFim] = useState(hoje);
  const [motivo, setMotivo] = useState('');
  const enviar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_ajuste_pedir_autorizacao', { p_employee: func, p_inicio: ini, p_fim: fim, p_motivo: motivo })),
    onSuccess: () => { toast.success('Pedido enviado. O funcionário recebe o aviso e autoriza pelo app.'); atualizar(); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="Pedir autorização ao funcionário" description="O ponto só pode ser corrigido depois que o funcionário autorizar pelo app."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={!func || motivo.trim().length < 5 || !ini || !fim} loading={enviar.isPending} onClick={() => enviar.mutate()}>Enviar pedido</Button>
      </>}>
      <div className="space-y-4">
        {enviar.error && <Alert tone="error">{(enviar.error as Error).message}</Alert>}
        <Field label="Funcionário" required>
          <Select value={func} onChange={(e) => setFunc(e.target.value)}>
            <option value="">Escolha…</option>
            {nomes.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="De"><Input type="date" value={ini} max={hoje} onChange={(e) => { setIni(e.target.value); if (e.target.value > fim) setFim(e.target.value); }} /></Field>
          <Field label="Até"><Input type="date" value={fim} min={ini} max={hoje} onChange={(e) => setFim(e.target.value)} /></Field>
        </div>
        <Field label="Motivo (o funcionário vai ler)" required hint="Ex.: a saída de terça foi marcada no QR errado.">
          <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** Abre as marcações do período autorizado para corrigir. */
function CorrigirPeriodo({ a, onClose }: { a: Ajuste; onClose: () => void }) {
  const dias = usePontoDias(a.inicio, a.fim, a.employee_id);
  if (!dias.data) return <Modal open onClose={onClose} title={`Ponto de ${a.full_name}`}><QueryState isLoading={dias.isLoading} error={dias.error}><span /></QueryState></Modal>;
  return <DetalheFuncionario id={a.employee_id} nome={a.full_name} dias={dias.data} onClose={onClose} diaInicial={a.fim} />;
}

function LinhaGestor({ a }: { a: Ajuste }) {
  const toast = useToast();
  const confirmar = useConfirmar();
  const atualizar = useAtualizar();
  const [corrigindo, setCorrigindo] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const finalizar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_ajuste_finalizar', { p_id: a.id })),
    onSuccess: () => { toast.success('Ajuste finalizado. O funcionário recebeu o resumo e o período travou de novo.'); atualizar(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível finalizar.'),
  });
  const cancelar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_ajuste_cancelar', { p_id: a.id, p_motivo: motivo })),
    onSuccess: () => { toast.success('Ajuste encerrado sem alteração. O funcionário foi avisado.'); setCancelando(false); atualizar(); },
  });
  const aberto = a.status === 'AGUARDANDO' || a.status === 'AUTORIZADO';
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge map={STATUS_AJUSTE} value={a.status} />
        {a.origem === 'FUNCIONARIO' && <span className="text-xs font-medium text-sky-700">Pedido do funcionário</span>}
      </div>
      <Detalhes a={a} gestor />
      {aberto && (
        <div className="flex flex-wrap gap-2 pt-1">
          {a.status === 'AUTORIZADO' && <>
            <Button size="sm" onClick={() => setCorrigindo(true)}>Corrigir marcações</Button>
            <Button size="sm" variant="secondary" loading={finalizar.isPending}
              onClick={async () => { if (await confirmar({ titulo: 'Finalizar o ajuste?', mensagem: `O ponto de ${a.full_name} (${periodoTexto(a)}) trava de novo e ele recebe o resumo do que mudou. Nova correção só com nova autorização.`, botao: 'Finalizar' })) finalizar.mutate(); }}>
              Finalizar ajuste
            </Button>
          </>}
          {a.alteracoes === 0 && <Button size="sm" variant="ghost" onClick={() => setCancelando(true)}>{a.origem === 'FUNCIONARIO' ? 'Não aceitar o pedido' : 'Cancelar pedido'}</Button>}
        </div>
      )}
      {corrigindo && <CorrigirPeriodo a={a} onClose={() => { setCorrigindo(false); atualizar(); }} />}
      {cancelando && (
        <Modal open onClose={() => setCancelando(false)} title={a.origem === 'FUNCIONARIO' ? 'Não aceitar o pedido' : 'Cancelar o pedido'}
          footer={<>
            <Button variant="secondary" onClick={() => setCancelando(false)}>Voltar</Button>
            <Button disabled={motivo.trim().length < 5} loading={cancelar.isPending} onClick={() => cancelar.mutate()}>Confirmar</Button>
          </>}>
          <div className="space-y-3">
            {cancelar.error && <Alert tone="error">{(cancelar.error as Error).message}</Alert>}
            <Field label="Motivo (o funcionário vai ler)" required><Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Field>
          </div>
        </Modal>
      )}
    </li>
  );
}

/** Aba "Ajustes" da Administração/TI. */
export function AjustesGestor() {
  const q = useAjustes(null);
  const [pedindo, setPedindo] = useState(false);
  const [ver, setVer] = useState<'abertos' | 'todos'>('abertos');
  const lista = (q.data ?? []).filter((a) => ver === 'todos' || a.status === 'AGUARDANDO' || a.status === 'AUTORIZADO');
  return (
    <div className="space-y-4">
      <Alert tone="info">
        Para corrigir, anular ou lançar marcações é preciso a <b>autorização do funcionário</b> para o período. Envie o pedido; quando ele autorizar no app,
        use <b>Corrigir marcações</b> e, no fim, <b>Finalizar ajuste</b>: o período trava de novo e ele recebe o resumo.
      </Alert>
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={<ShieldCheck className="h-4 w-4" aria-hidden />} onClick={() => setPedindo(true)}>Pedir autorização ao funcionário</Button>
        <Select className="ml-auto w-48" value={ver} onChange={(e) => setVer(e.target.value as 'abertos' | 'todos')} aria-label="Mostrar">
          <option value="abertos">Só os abertos</option>
          <option value="todos">Todos</option>
        </Select>
      </div>
      <Card>
        <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!lista.length} emptyTitle={ver === 'abertos' ? 'Nenhum ajuste aberto' : 'Nenhum ajuste ainda'}>
          <ul className="divide-y divide-steel-100">{lista.map((a) => <LinhaGestor key={a.id} a={a} />)}</ul>
        </QueryState>
      </Card>
      {pedindo && <PedirAutorizacao onClose={() => setPedindo(false)} />}
    </div>
  );
}
