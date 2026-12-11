import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { CalendarPlus, CheckCircle2, Play } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate, formatDateTime } from '@/lib/format';
import { MAINTENANCE_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { CustomerMachine, MaintenanceKind, MaintenanceOrder, MaintenanceStatus, PreventiveDue, StaffMember } from '@/types/domain';
import { Badge, Card, PageHeader, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function MaintenanceSchedulePage() {
  const { can } = useAuth();
  const [scheduling, setScheduling] = useState<{ machineId?: string; kind?: MaintenanceKind } | null>(null);
  const [completing, setCompleting] = useState<MaintenanceOrder | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();

  const orders = useQuery({
    queryKey: ['maintenance-orders', showClosed],
    queryFn: async () => {
      let q = supabase
        .from('maintenance_orders')
        .select('*, customer_machines(serial_number, customers(name), machine_models(name))')
        .order('scheduled_for');
      if (!showClosed) q = q.in('status', ['AGENDADA', 'EM_EXECUCAO']);
      return unwrap(await q) as unknown as MaintenanceOrder[];
    },
  });
  const due = useQuery({
    queryKey: ['preventive-due'],
    queryFn: async () => unwrap(await supabase.from('preventive_due').select('*').eq('already_scheduled', false).order('next_due_date')) as PreventiveDue[],
  });
  const staff = useQuery({
    queryKey: ['staff', 'manutencao'],
    enabled: can('maintenance.write'),
    queryFn: async () => unwrap(await supabase.rpc('list_staff', { p_roles: ['manutencao'] })) as StaffMember[],
  });
  const techName = (id: string | null) => staff.data?.find((s) => s.id === id)?.full_name ?? (id ? 'Técnico' : '—');

  const start = useMutation({
    mutationFn: async (o: MaintenanceOrder) => unwrap(await supabase.from('maintenance_orders').update({ status: 'EM_EXECUCAO', started_at: new Date().toISOString() }).eq('id', o.id).select('id')),
    onSuccess: () => { toast.success('Atendimento iniciado.'); void qc.invalidateQueries({ queryKey: ['maintenance-orders'] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const grouped = useMemo(() => {
    const now = Date.now();
    const week = now + 7 * 86400_000;
    const g = { overdue: [] as MaintenanceOrder[], week: [] as MaintenanceOrder[], later: [] as MaintenanceOrder[], closed: [] as MaintenanceOrder[] };
    orders.data?.forEach((o) => {
      const t = new Date(o.scheduled_for).getTime();
      if (o.status === 'CONCLUIDA' || o.status === 'CANCELADA') g.closed.push(o);
      else if (o.status === 'AGENDADA' && t < now) g.overdue.push(o);
      else if (t < week) g.week.push(o);
      else g.later.push(o);
    });
    return g;
  }, [orders.data]);

  const sel = useSelection(orders.data);
  const renderRows = (list: MaintenanceOrder[]) =>
    list.map((o) => (
      <tr key={o.id} data-href="/manutencao/maquinas?aba=instaladas" title="Ver a máquina e o histórico">
        {sel.cell(o.id, o.code)}
        <td className="td whitespace-nowrap">{formatDateTime(o.scheduled_for)}</td>
        <td className="td code">{o.code}</td>
        <td className="td">
          <p className="font-medium">{o.customer_machines?.customers?.name}</p>
          <p className="text-xs text-steel-500">{o.customer_machines?.machine_models?.name} · <span className="code">{o.customer_machines?.serial_number}</span></p>
        </td>
        <td className="td"><Badge tone={o.kind === 'PREVENTIVA' ? 'info' : 'warning'}>{o.kind === 'PREVENTIVA' ? 'Preventiva' : 'Corretiva'}</Badge></td>
        <td className="td max-w-xs"><p className="line-clamp-2 text-steel-700">{o.description}</p></td>
        <td className="td text-steel-600">{techName(o.technician_id)}</td>
        <td className="td"><StatusBadge map={MAINTENANCE_STATUS} value={o.status} /></td>
        <td className="td text-right">
          <Can permission="maintenance.write">
            {o.status === 'AGENDADA' && <Button size="sm" variant="secondary" icon={<Play className="h-3.5 w-3.5" aria-hidden />} onClick={() => start.mutate(o)}>Iniciar</Button>}
            {o.status === 'EM_EXECUCAO' && <Button size="sm" variant="accent" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => setCompleting(o)}>Concluir</Button>}
          </Can>
        </td>
      </tr>
    ));

  const head = (
    <>
      {sel.head}
      <th className="th">Data</th><th className="th">OS</th><th className="th">Cliente / máquina</th><th className="th">Tipo</th>
      <th className="th">Serviço</th><th className="th">Técnico</th><th className="th">Status</th><th className="th" />
    </>
  );

  return (
    <>
      <PageHeader
        eyebrow="Manutenção e Suporte"
        title="Cronograma de manutenção"
        description="Preventivas e corretivas oferecidas aos clientes."
        actions={<Can permission="maintenance.write"><Button icon={<CalendarPlus className="h-4 w-4" aria-hidden />} onClick={() => setScheduling({})}>Agendar</Button></Can>}
      />

      {!!due.data?.length && (
        <Card className="mb-6" title={`Preventivas a agendar (${due.data.length})`}>
          <ul className="divide-y divide-steel-100">
            {due.data.map((d) => {
              const late = new Date(`${d.next_due_date}T12:00:00`) < new Date();
              return (
                <li key={d.customer_machine_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="code">{d.serial_number}</span>
                  <span className="font-medium">{d.customer_name}</span>
                  <span className="text-steel-500">{d.model_name}</span>
                  <span className={`ml-auto text-xs ${late ? 'font-semibold text-red-700' : 'text-steel-500'}`}>
                    {late ? 'Vencida em' : 'Prevista para'} {formatDate(d.next_due_date)}
                  </span>
                  <Can permission="maintenance.write">
                    <Button size="sm" variant="secondary" onClick={() => setScheduling({ machineId: d.customer_machine_id, kind: 'PREVENTIVA' })}>Agendar</Button>
                  </Can>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <QueryState isLoading={orders.isLoading} error={orders.error} isEmpty={!orders.data?.length} emptyTitle="Nenhuma manutenção programada">
        <div className="space-y-6">
          <Card><AdminBar rows={showClosed ? orders.data : orders.data?.filter((o) => o.status !== 'CONCLUIDA' && o.status !== 'CANCELADA')} selection={sel} filename="manutencoes" itemLabel="ordem(ns) de manutenção" table="maintenance_orders" invalidate={[['maintenance-orders'], ['preventive-due']]} /></Card>
          {grouped.overdue.length > 0 && (
            <Card title={<span className="text-red-700">Atrasadas ({grouped.overdue.length})</span>}><Table caption="Atrasadas" head={head}>{renderRows(grouped.overdue)}</Table></Card>
          )}
          {grouped.week.length > 0 && <Card title={`Próximos 7 dias e em execução (${grouped.week.length})`}><Table caption="Próximos 7 dias" head={head}>{renderRows(grouped.week)}</Table></Card>}
          {grouped.later.length > 0 && <Card title={`Mais adiante (${grouped.later.length})`}><Table caption="Mais adiante" head={head}>{renderRows(grouped.later)}</Table></Card>}
          {showClosed && grouped.closed.length > 0 && <Card title="Encerradas"><Table caption="Encerradas" head={head}>{renderRows(grouped.closed)}</Table></Card>}
        </div>
      </QueryState>
      <label className="mt-4 flex items-center gap-2 text-sm text-steel-600">
        <input type="checkbox" className="h-4 w-4 rounded" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Mostrar encerradas
      </label>

      {scheduling && <ScheduleModal initial={scheduling} staff={staff.data ?? []} onClose={() => setScheduling(null)} />}
      {completing && <CompleteModal order={completing} onClose={() => setCompleting(null)} />}
    </>
  );
}

type ScheduleForm = { customer_machine_id: string; kind: MaintenanceKind; scheduled_for: string; technician_id: string; description: string };

function ScheduleModal({ initial, staff, onClose }: { initial: { machineId?: string; kind?: MaintenanceKind }; staff: StaffMember[]; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { access } = useAuth();
  const { register, handleSubmit, formState: { errors } } = useForm<ScheduleForm>({
    defaultValues: { customer_machine_id: initial.machineId ?? '', kind: initial.kind ?? 'PREVENTIVA', description: initial.kind === 'PREVENTIVA' ? 'Manutenção preventiva periódica' : '' },
  });
  const machines = useQuery({
    queryKey: ['customer-machines', 'options'],
    queryFn: async () => unwrap(await supabase.from('customer_machines').select('id, serial_number, customers(name), machine_models(name)').eq('active', true).order('serial_number')) as unknown as CustomerMachine[],
  });
  const save = useMutation({
    mutationFn: async (f: ScheduleForm) =>
      unwrap(await supabase.from('maintenance_orders').insert({
        customer_machine_id: f.customer_machine_id, kind: f.kind, scheduled_for: new Date(f.scheduled_for).toISOString(),
        technician_id: f.technician_id || null, description: f.description.trim(), created_by: access!.profile.id,
      }).select('code').single()) as { code: string },
    onSuccess: (o) => {
      toast.success(`${o.code} agendada.`);
      void qc.invalidateQueries({ queryKey: ['maintenance-orders'] });
      void qc.invalidateQueries({ queryKey: ['preventive-due'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title="Agendar manutenção" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="sched-form" loading={save.isPending}>Agendar</Button></>}>
      <form id="sched-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((f) => save.mutate(f))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Máquina" error={errors.customer_machine_id?.message} required className="sm:col-span-2">
          <Select {...register('customer_machine_id', { required: 'Selecione a máquina.' })}>
            <option value="">Selecione…</option>
            {machines.data?.map((m) => <option key={m.id} value={m.id}>{m.serial_number} · {m.customers?.name} · {m.machine_models?.name}</option>)}
          </Select>
        </Field>
        <Field label="Tipo"><Select {...register('kind')}><option value="PREVENTIVA">Preventiva</option><option value="CORRETIVA">Corretiva</option></Select></Field>
        <Field label="Data e hora" error={errors.scheduled_for?.message} required><Input type="datetime-local" {...register('scheduled_for', { required: 'Informe a data.' })} /></Field>
        <Field label="Técnico responsável" className="sm:col-span-2" hint={staff.length ? undefined : 'Nenhum usuário com o perfil Manutenção ainda. Dá para dar esse perfil em Usuários.'}>
          <Select {...register('technician_id')}><option value="">A definir</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</Select>
        </Field>
        <Field label="Descrição do serviço" error={errors.description?.message} required className="sm:col-span-2">
          <Textarea {...register('description', { required: 'Descreva o serviço.', minLength: { value: 5, message: 'Mínimo de 5 caracteres.' } })} />
        </Field>
      </form>
    </Modal>
  );
}

function CompleteModal({ order, onClose }: { order: MaintenanceOrder; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [report, setReport] = useState('');
  const save = useMutation({
    mutationFn: async () => {
      if (report.trim().length < 10) throw new Error('Descreva o laudo técnico (mínimo 10 caracteres).');
      unwrap(await supabase.from('maintenance_orders').update({ status: 'CONCLUIDA' as MaintenanceStatus, report: report.trim(), completed_at: new Date().toISOString() }).eq('id', order.id).select('id'));
    },
    onSuccess: () => {
      toast.success(`${order.code} concluída.`);
      void qc.invalidateQueries({ queryKey: ['maintenance-orders'] });
      void qc.invalidateQueries({ queryKey: ['preventive-due'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={`Concluir ${order.code}`} description={order.description}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Concluir</Button></>}>
      <div className="space-y-4">
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Field label="Laudo técnico" required hint="Serviços executados, peças trocadas e recomendações ao cliente.">
          <Textarea rows={5} value={report} onChange={(e) => setReport(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
