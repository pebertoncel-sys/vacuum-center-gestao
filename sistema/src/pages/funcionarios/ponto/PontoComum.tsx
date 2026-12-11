// Peças usadas nas telas do ponto: tabela de dias, filtro de período e as janelas de correção.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { supabase, unwrap } from '@/lib/supabase';
import {
  diaSemana, formatarMinutos, hora, periodo, SITUACAO_DIA, TIPO_MARCACAO, type DiaPonto, type Marcacao, type TipoMarcacao,
} from '@/lib/ponto';
import { StatusBadge, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useConfirmar } from '@/components/ui/Confirmar';

const TIPOS = Object.keys(TIPO_MARCACAO) as TipoMarcacao[];

/** ISO → valor do campo "data e hora" (fuso local). */
export function paraCampo(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function FiltroPeriodo({ valor, onChange }: { valor: { inicio: string; fim: string }; onChange: (v: { inicio: string; fim: string }) => void }) {
  const atalhos: [Parameters<typeof periodo>[0], string][] = [['hoje', 'Hoje'], ['semana', 'Esta semana'], ['mes', 'Este mês'], ['mes-passado', 'Mês passado']];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-wrap gap-1.5">
        {atalhos.map(([id, rotulo]) => {
          const p = periodo(id);
          const ativo = p.inicio === valor.inicio && p.fim === valor.fim;
          return (
            <button key={id} type="button" onClick={() => onChange(p)} aria-pressed={ativo}
              className={clsx('rounded-full border px-3 py-1.5 text-sm font-medium', ativo ? 'border-heat-500 bg-heat-50 text-heat-800' : 'border-steel-200 text-steel-600 hover:bg-steel-50')}>
              {rotulo}
            </button>
          );
        })}
      </div>
      <label className="text-xs font-medium text-steel-600">De
        <Input type="date" className="mt-1 w-40" value={valor.inicio} max={valor.fim} onChange={(e) => e.target.value && onChange({ ...valor, inicio: e.target.value })} />
      </label>
      <label className="text-xs font-medium text-steel-600">Até
        <Input type="date" className="mt-1 w-40" value={valor.fim} min={valor.inicio} onChange={(e) => e.target.value && onChange({ ...valor, fim: e.target.value })} />
      </label>
    </div>
  );
}

function Chip({ m, onClick }: { m: Marcacao; onClick?: () => void }) {
  const corrigida = !!m.original_at || !!m.original_kind;
  const conteudo = (
    <>
      <b className="tabular-nums">{hora(m.at)}</b>
      <span className="text-steel-600">{TIPO_MARCACAO[m.kind].label}</span>
      {m.anulada && <span className="text-red-600">anulada</span>}
      {!m.anulada && corrigida && <span className="text-amber-700" title={m.note ?? undefined}>corrigida{m.original_at ? ` (era ${hora(m.original_at)})` : ''}</span>}
      {!m.anulada && m.source === 'MANUAL' && <span className="text-sky-700" title={m.note ?? undefined}>lançada</span>}
    </>
  );
  const cls = clsx('inline-flex flex-wrap items-center gap-x-1.5 rounded-lg border px-2.5 py-1 text-left text-sm',
    m.anulada ? 'border-red-200 bg-red-50/50 line-through decoration-red-400' : 'border-steel-200 bg-white');
  return onClick
    ? <button type="button" className={clsx(cls, 'hover:border-heat-400 hover:bg-heat-50')} onClick={onClick} title="Corrigir esta marcação">{conteudo}</button>
    : <span className={cls}>{conteudo}</span>;
}

export function DiasTabela({ dias, onMarcacao, onAdicionar, comNome = false }: {
  dias: DiaPonto[];
  onMarcacao?: (m: Marcacao, d: DiaPonto) => void;
  onAdicionar?: (d: DiaPonto) => void;
  comNome?: boolean;
}) {
  return (
    <Table caption="Marcações por dia" head={<>
      {comNome && <th className="th">Funcionário</th>}
      <th className="th">Dia</th><th className="th">Marcações</th><th className="th text-right">Trabalhado</th>
      <th className="th text-right">Intervalo</th><th className="th">Situação</th>{onAdicionar && <th className="th" />}
    </>}>
      {dias.map((d) => (
        <tr key={d.employee_id + d.dia}>
          {comNome && <td className="td font-medium">{d.full_name}</td>}
          <td className="td whitespace-nowrap capitalize">{diaSemana(d.dia)}</td>
          <td className="td">
            {d.marcacoes.length
              ? <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">{d.marcacoes.map((m) => <Chip key={m.id} m={m} onClick={onMarcacao ? () => onMarcacao(m, d) : undefined} />)}</div>
              : <span className="text-steel-400">—</span>}
          </td>
          <td className="td text-right tabular-nums">{d.minutos_trabalhados ? formatarMinutos(d.minutos_trabalhados) : '—'}
            {d.minutos_esperados > 0 && <span className="block text-xs text-steel-500">de {formatarMinutos(d.minutos_esperados)}</span>}</td>
          <td className="td text-right tabular-nums">{d.minutos_intervalo ? formatarMinutos(d.minutos_intervalo) : '—'}</td>
          <td className="td"><StatusBadge map={SITUACAO_DIA} value={d.situacao} /></td>
          {onAdicionar && (
            <td className="td text-right"><Button size="sm" variant="ghost" onClick={() => onAdicionar(d)}>Lançar marcação</Button></td>
          )}
        </tr>
      ))}
    </Table>
  );
}

function useCorrecao(onClose: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return (msg: string) => ({
    onSuccess: () => { toast.success(msg); void qc.invalidateQueries({ queryKey: ['ponto-dias'] }); onClose(); },
  });
}

const AVISO = 'Só vale para dias que o funcionário autorizou (Ponto › Ajustes). A correção não muda o salário cadastrado. O horário original e o motivo ficam guardados, e o funcionário recebe um aviso.';

export function CorrigirModal({ m, nome, onClose }: { m: Marcacao; nome: string; onClose: () => void }) {
  const [tipo, setTipo] = useState<TipoMarcacao>(m.kind);
  const [quando, setQuando] = useState(paraCampo(m.at));
  const [motivo, setMotivo] = useState('');
  const confirmar = useConfirmar();
  const fim = useCorrecao(onClose);
  const salvar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_corrigir', {
      p_id: m.id, p_horario: new Date(quando).toISOString(), p_tipo: tipo, p_motivo: motivo,
    })),
    ...fim('Marcação corrigida.'),
  });
  const anular = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_anular', { p_id: m.id, p_motivo: motivo })),
    ...fim('Marcação anulada.'),
  });
  const erro = (salvar.error ?? anular.error) as Error | null;
  const motivoOk = motivo.trim().length >= 5;

  return (
    <Modal open onClose={onClose} title="Corrigir marcação" description={`${nome} · ${TIPO_MARCACAO[m.kind].label} às ${hora(m.at)}`}
      footer={m.anulada ? <Button variant="secondary" onClick={onClose}>Fechar</Button> : <>
        <Button variant="ghost" className="mr-auto !text-red-600 hover:!bg-red-50" disabled={!motivoOk} loading={anular.isPending}
          onClick={async () => { if (await confirmar({ titulo: 'Anular esta marcação?', mensagem: 'Ela deixa de contar nas horas, mas continua guardada como anulada.', botao: 'Anular' })) anular.mutate(); }}>
          Anular
        </Button>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={!motivoOk || !quando} loading={salvar.isPending} onClick={() => salvar.mutate()}>Salvar correção</Button>
      </>}>
      {m.anulada ? (
        <Alert tone="info" title="Marcação anulada">{m.void_reason ?? 'Sem motivo informado.'}</Alert>
      ) : (
        <div className="space-y-4">
          {erro && <Alert tone="error">{erro.message}</Alert>}
          {(m.original_at || m.note) && (
            <p className="rounded-lg bg-steel-50 p-3 text-sm text-steel-600">
              {m.original_at && <>Horário original: <b>{hora(m.original_at)}</b>{m.original_kind && ` (${TIPO_MARCACAO[m.original_kind].label})`}. </>}
              {m.note && <>Motivo anterior: “{m.note}”</>}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo"><Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoMarcacao)}>{TIPOS.map((t) => <option key={t} value={t}>{TIPO_MARCACAO[t].label}</option>)}</Select></Field>
            <Field label="Data e hora"><Input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} /></Field>
          </div>
          <Field label="Motivo da correção" required hint="Obrigatório. Ex.: marcou a saída no QR errado."><Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Field>
          <p className="text-xs text-steel-500">{AVISO}</p>
        </div>
      )}
    </Modal>
  );
}

export function AdicionarModal({ funcionario, nome, dia, onClose }: { funcionario: string; nome: string; dia: string; onClose: () => void }) {
  const [tipo, setTipo] = useState<TipoMarcacao>('ENTRADA');
  const [quando, setQuando] = useState(`${dia}T08:00`);
  const [motivo, setMotivo] = useState('');
  const fim = useCorrecao(onClose);
  const salvar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_adicionar', {
      p_employee: funcionario, p_tipo: tipo, p_horario: new Date(quando).toISOString(), p_motivo: motivo,
    })),
    ...fim('Marcação lançada.'),
  });
  return (
    <Modal open onClose={onClose} title="Lançar marcação" description={`${nome} · ${diaSemana(dia)}`}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={motivo.trim().length < 5 || !quando} loading={salvar.isPending} onClick={() => salvar.mutate()}>Lançar</Button>
      </>}>
      <div className="space-y-4">
        {salvar.error && <Alert tone="error">{(salvar.error as Error).message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo"><Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoMarcacao)}>{TIPOS.map((t) => <option key={t} value={t}>{TIPO_MARCACAO[t].label}</option>)}</Select></Field>
          <Field label="Data e hora"><Input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} /></Field>
        </div>
        <Field label="Motivo" required hint="Obrigatório. Ex.: esqueceu de marcar a entrada."><Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Field>
        <p className="text-xs text-steel-500">{AVISO}</p>
      </div>
    </Modal>
  );
}
