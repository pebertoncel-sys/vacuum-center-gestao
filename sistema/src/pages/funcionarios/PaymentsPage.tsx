import { useConfirmar } from '@/components/ui/Confirmar';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { CheckCircle2, Plus, XCircle } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDate, toIsoDate } from '@/lib/format';
import { PAYMENT_STATUS } from '@/lib/labels';
import { paymentSchema } from '@/lib/validation';
import { orNull, useStaff } from '@/lib/pickers';
import { Can } from '@/auth/guards';
import type { PaymentStatus, PayrollPayment } from '@/types/domain';
import { Card, PageHeader, StatCard, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

const PAYMENTS_SELECT = '*, employee:profiles!payroll_payments_employee_id_fkey(full_name)';

export function PaymentsPage() {
  const confirmar = useConfirmar();
  const toast = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState<PaymentStatus | ''>('');
  const [creating, setCreating] = useState(false);

  const payments = useQuery({
    queryKey: ['payments'],
    queryFn: async () =>
      unwrap(await supabase.from('payroll_payments').select(PAYMENTS_SELECT).order('period_start', { ascending: false }).limit(500)) as PayrollPayment[],
  });
  const rows = useMemo(() => (payments.data ?? []).filter((p) => !status || p.status === status), [payments.data, status]);
  const totals = useMemo(() => {
    const all = payments.data ?? [];
    const sum = (s: PaymentStatus) => all.filter((p) => p.status === s).reduce((a, p) => a + Number(p.amount), 0);
    return { pending: sum('PENDENTE'), paid: sum('PAGO') };
  }, [payments.data]);

  const update = useMutation({
    mutationFn: async ({ p, to }: { p: PayrollPayment; to: PaymentStatus }) =>
      unwrap(await supabase.from('payroll_payments').update({ status: to, payment_date: to === 'PAGO' ? toIsoDate(new Date()) : p.payment_date }).eq('id', p.id)),
    onSuccess: () => {
      toast.success('Pagamento atualizado.');
      void qc.invalidateQueries({ queryKey: ['payments'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Funcionários · dados restritos"
        title="Pagamentos"
        description="Registros financeiros da equipe. Visível apenas para perfis com permissão de folha; cada funcionário vê os próprios em Meu perfil."
        actions={
          <Can permission="payroll.manage">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>Registrar pagamento</Button>
          </Can>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <StatCard onClick={() => setStatus((s) => (s === 'PENDENTE' ? '' : 'PENDENTE'))} ativo={status === 'PENDENTE'} label="A pagar" value={formatCurrency(totals.pending)} tone={totals.pending ? 'warning' : 'success'} />
        <StatCard onClick={() => setStatus((s) => (s === 'PAGO' ? '' : 'PAGO'))} ativo={status === 'PAGO'} label="Pago (registros listados)" value={formatCurrency(totals.paid)} tone="success" />
      </div>
      <Card>
        <div className="flex gap-3 border-b border-steel-100 p-4">
          <Select className="w-56" value={status} onChange={(e) => setStatus(e.target.value as PaymentStatus | '')} aria-label="Status">
            <option value="">Todos os status</option>
            {(Object.keys(PAYMENT_STATUS) as PaymentStatus[]).map((s) => <option key={s} value={s}>{PAYMENT_STATUS[s].label}</option>)}
          </Select>
        </div>
        <QueryState isLoading={payments.isLoading} error={payments.error} isEmpty={!rows.length} emptyTitle="Nenhum pagamento encontrado">
          <AdminBar rows={rows} selection={sel} filename="pagamentos" itemLabel="pagamento(s)" table="payroll_payments" invalidate={[['payments']]} />
          <Table caption="Pagamentos" head={<>{sel.head}<th className="th">Funcionário</th><th className="th">Período</th><th className="th text-right">Valor</th><th className="th">Status</th><th className="th">Pago em</th><th className="th">Observações</th><th className="th text-right">Ações</th></>}>
            {rows.map((p) => (
              <tr key={p.id}>{sel.cell(p.id)}
                <td className="td font-medium">{p.employee?.full_name ?? '—'}</td>
                <td className="td whitespace-nowrap">{formatDate(p.period_start)} – {formatDate(p.period_end)}</td>
                <td className="td text-right tabular-nums">{formatCurrency(Number(p.amount))}</td>
                <td className="td"><StatusBadge map={PAYMENT_STATUS} value={p.status} /></td>
                <td className="td">{formatDate(p.payment_date)}</td>
                <td className="td text-steel-600">{p.notes ?? '—'}</td>
                <td className="td">
                  {p.status === 'PENDENTE' && (
                    <Can permission="payroll.manage">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="secondary" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => update.mutate({ p, to: 'PAGO' })}>Marcar pago</Button>
                        <Button size="sm" variant="ghost" icon={<XCircle className="h-3.5 w-3.5" aria-hidden />} onClick={async () => { if (await confirmar({ titulo: 'Cancelar este pagamento?', mensagem: 'O lançamento fica como cancelado e deixa de contar nos totais.', botao: 'Cancelar pagamento' })) update.mutate({ p, to: 'CANCELADO' }); }} aria-label="Cancelar pagamento" />
                      </div>
                    </Can>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {creating && <PaymentModal onClose={() => setCreating(false)} />}
    </>
  );
}

type PaymentForm = z.input<typeof paymentSchema>;

function PaymentModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const employees = useStaff();
  const { register, handleSubmit, watch, formState: { errors } } = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { status: 'PENDENTE' },
  });
  const save = useMutation({
    mutationFn: async (d: PaymentForm) => {
      const v = paymentSchema.parse(d);
      unwrap(await supabase.from('payroll_payments').insert({ ...v, payment_date: orNull(v.payment_date), notes: orNull(v.notes) }));
    },
    onSuccess: () => {
      toast.success('Pagamento registrado. O funcionário foi notificado.');
      void qc.invalidateQueries({ queryKey: ['payments'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title="Registrar pagamento"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="pay-form" loading={save.isPending}>Registrar</Button></>}>
      <form id="pay-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Funcionário" error={errors.employee_id?.message} required className="sm:col-span-2">
          <Select {...register('employee_id')}>
            <option value="">Selecione…</option>
            {employees.data?.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </Select>
        </Field>
        <Field label="Início do período" error={errors.period_start?.message} required><Input type="date" {...register('period_start')} /></Field>
        <Field label="Fim do período" error={errors.period_end?.message} required><Input type="date" {...register('period_end')} /></Field>
        <Field label="Valor (R$)" error={errors.amount?.message} required><Input type="number" min={0} step="0.01" {...register('amount')} /></Field>
        <Field label="Status" required>
          <Select {...register('status')}>
            <option value="PENDENTE">Pendente</option>
            <option value="PAGO">Pago</option>
          </Select>
        </Field>
        {watch('status') === 'PAGO' && (
          <Field label="Data do pagamento" error={errors.payment_date?.message} required><Input type="date" {...register('payment_date')} /></Field>
        )}
        <Field label="Observações" className="sm:col-span-2"><Textarea rows={2} {...register('notes')} /></Field>
      </form>
    </Modal>
  );
}
