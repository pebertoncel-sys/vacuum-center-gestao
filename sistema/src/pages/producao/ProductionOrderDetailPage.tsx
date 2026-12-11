import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowLeft, Ban, Check, Lock, Play, RotateCcw } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate, formatDateTime } from '@/lib/format';
import { PRODUCTION_STATUS, STAGE_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import type { ProductionStage, ProductionStatus, StageEvent, StageStatus, StaffMember } from '@/types/domain';
import { Card, DescriptionList, PageHeader, ProgressBar, StatusBadge } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

interface OrderRow {
  id: string;
  code: string;
  title: string;
  status: ProductionStatus;
  priority: number;
  planned_start: string | null;
  due_date: string | null;
  started_at: string | null;
  completed_at: string | null;
  notes: string | null;
  machine_models: { name: string; code: string } | null;
}

export function ProductionOrderDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const canWrite = can('production.write');
  const [action, setAction] = useState<{ stage: ProductionStage; to: StageStatus } | null>(null);

  const data = useQuery({
    queryKey: ['production-order', id],
    queryFn: async () => {
      const [order, stages, events] = await Promise.all([
        supabase.from('production_orders').select('id, code, title, status, priority, planned_start, due_date, started_at, completed_at, notes, machine_models(name, code)').eq('id', id).single(),
        supabase.from('production_stages').select('*').eq('production_order_id', id).order('sequence'),
        supabase.from('stage_events').select('*').eq('production_order_id', id).order('created_at', { ascending: false }).limit(50),
      ]);
      return {
        order: unwrap(order) as unknown as OrderRow,
        stages: unwrap(stages) as ProductionStage[],
        events: unwrap(events) as StageEvent[],
      };
    },
  });

  const staff = useQuery({
    queryKey: ['staff'],
    enabled: canWrite,
    queryFn: async () => unwrap(await supabase.rpc('list_staff')) as StaffMember[],
  });
  const nameOf = (uid: string | null) => (uid && staff.data?.find((s) => s.id === uid)?.full_name) || null;

  const order = data.data?.order;
  const stages = data.data?.stages ?? [];
  const done = stages.filter((s) => s.status === 'CONCLUIDA').length;
  const closed = order?.status === 'CONCLUIDA' || order?.status === 'CANCELADA';
  const firstOpen = stages.find((s) => s.status !== 'CONCLUIDA');

  return (
    <>
      <Link to="/producao" className="mb-4 hidden items-center gap-1 text-sm text-steel-600 lg:inline-flex hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Ordens de produção
      </Link>
      <QueryState isLoading={data.isLoading} error={data.error}>
        {order && (
          <>
            <PageHeader eyebrow={order.code} title={order.title} actions={<StatusBadge map={PRODUCTION_STATUS} value={order.status} />} />

            <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
              <Card title="Etapas de fabricação" actions={<div className="w-40"><ProgressBar value={done} max={stages.length} /></div>}>
                <ol className="divide-y divide-steel-100">
                  {stages.map((s) => {
                    const isNext = firstOpen?.id === s.id;
                    return (
                      <li key={s.id} className={clsx('flex items-start gap-3 px-4 py-3 sm:items-center sm:gap-4', isNext && !closed && 'bg-heat-50/40')}>
                        <span
                          className={clsx(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                            s.status === 'CONCLUIDA' && 'bg-emerald-600 text-white',
                            s.status === 'EM_ANDAMENTO' && 'bg-sky-600 text-white',
                            s.status === 'BLOQUEADA' && 'bg-red-600 text-white',
                            s.status === 'PENDENTE' && 'bg-steel-100 text-steel-600',
                          )}
                          aria-hidden
                        >
                          {s.status === 'CONCLUIDA' ? <Check className="h-4 w-4" /> : s.status === 'BLOQUEADA' ? <Lock className="h-3.5 w-3.5" /> : s.sequence}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium text-steel-900">{s.name}</p>
                            <span className="shrink-0 sm:hidden"><StatusBadge map={STAGE_STATUS} value={s.status} /></span>
                          </div>
                          <p className="text-xs text-steel-500">
                            {s.completed_at ? `Concluída em ${formatDateTime(s.completed_at)}` : s.started_at ? `Iniciada em ${formatDateTime(s.started_at)}` : 'Não iniciada'}
                            {nameOf(s.responsible_id) && ` · ${nameOf(s.responsible_id)}`}
                          </p>
                          {s.notes && <p className="mt-1 text-xs text-steel-600">“{s.notes}”</p>}
                        </div>
                        <span className="hidden sm:inline-flex"><StatusBadge map={STAGE_STATUS} value={s.status} /></span>
                        {canWrite && !closed && (
                          <div className="flex flex-wrap gap-1">
                            {s.status === 'PENDENTE' && isNext && (
                              <Button size="sm" icon={<Play className="h-3.5 w-3.5" aria-hidden />} onClick={() => setAction({ stage: s, to: 'EM_ANDAMENTO' })}>Iniciar</Button>
                            )}
                            {s.status === 'EM_ANDAMENTO' && (
                              <>
                                <Button size="sm" variant="accent" icon={<Check className="h-3.5 w-3.5" aria-hidden />} onClick={() => setAction({ stage: s, to: 'CONCLUIDA' })}>Concluir</Button>
                                <Button size="sm" variant="ghost" icon={<Ban className="h-3.5 w-3.5" aria-hidden />} onClick={() => setAction({ stage: s, to: 'BLOQUEADA' })}>Bloquear</Button>
                              </>
                            )}
                            {s.status === 'BLOQUEADA' && (
                              <Button size="sm" variant="secondary" icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />} onClick={() => setAction({ stage: s, to: 'EM_ANDAMENTO' })}>Retomar</Button>
                            )}
                          </div>
                        )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </Card>

              <div className="space-y-6">
                <Card title="Dados da ordem" bodyClassName="p-4">
                  <DescriptionList
                    items={[
                      { label: 'Modelo', value: order.machine_models ? `${order.machine_models.code} · ${order.machine_models.name}` : 'Molde / ferramental' },
                      { label: 'Prioridade', value: ({ 1: 'Alta', 2: 'Normal', 3: 'Baixa' } as Record<number, string>)[order.priority] },
                      { label: 'Início planejado', value: formatDate(order.planned_start) },
                      { label: 'Prazo', value: formatDate(order.due_date) },
                      { label: 'Iniciada', value: formatDateTime(order.started_at) },
                      { label: 'Concluída', value: formatDateTime(order.completed_at) },
                    ]}
                  />
                  {order.notes && <p className="mt-4 border-t border-steel-100 pt-3 text-sm text-steel-600">{order.notes}</p>}
                </Card>
                <Card title="Histórico de avanço">
                  {data.data?.events.length ? (
                    <ul className="divide-y divide-steel-100 text-sm">
                      {data.data.events.map((e) => (
                        <li key={e.id} className="px-4 py-2.5">
                          <p className="text-steel-800">
                            {stages.find((s) => s.id === e.stage_id)?.name}: {e.from_status ? STAGE_STATUS[e.from_status].label : '—'} → <strong>{STAGE_STATUS[e.to_status].label}</strong>
                          </p>
                          <p className="text-xs text-steel-500">{formatDateTime(e.created_at)}{nameOf(e.actor_id) ? ` · ${nameOf(e.actor_id)}` : ''}</p>
                          {e.note && <p className="mt-0.5 text-xs text-steel-600">{e.note}</p>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 py-6 text-sm text-steel-500">Nenhum avanço registrado ainda.</p>
                  )}
                </Card>
              </div>
            </div>
          </>
        )}
      </QueryState>
      {action && <AdvanceModal orderId={id} stage={action.stage} to={action.to} onClose={() => setAction(null)} />}
    </>
  );
}

function AdvanceModal({ orderId, stage, to, onClose }: { orderId: string; stage: ProductionStage; to: StageStatus; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const needsNote = to === 'BLOQUEADA';

  const mutation = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('advance_stage', { p_stage_id: stage.id, p_status: to, p_note: note.trim() || null })),
    onSuccess: () => {
      toast.success(`Etapa “${stage.name}”: ${STAGE_STATUS[to].label.toLowerCase()}.`);
      void qc.invalidateQueries({ queryKey: ['production-order', orderId] });
      void qc.invalidateQueries({ queryKey: ['production-orders'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
  });

  const verb = to === 'CONCLUIDA' ? 'Concluir' : to === 'BLOQUEADA' ? 'Bloquear' : 'Iniciar';

  return (
    <Modal
      open
      onClose={onClose}
      title={`${verb} etapa`}
      description={`${stage.sequence}. ${stage.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button variant={to === 'BLOQUEADA' ? 'danger' : 'primary'} loading={mutation.isPending} disabled={needsNote && note.trim().length < 5} onClick={() => mutation.mutate()}>
            {verb}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {mutation.error && <Alert tone="error">{mutation.error.message}</Alert>}
        <Field label={needsNote ? 'Motivo do bloqueio' : 'Observação (opcional)'} required={needsNote} hint={needsNote ? 'Ex.: aguardando componente, falha em teste, retrabalho.' : undefined}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
      </div>
    </Modal>
  );
}
