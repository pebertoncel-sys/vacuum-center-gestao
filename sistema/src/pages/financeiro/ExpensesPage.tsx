import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDate, toIsoDate } from '@/lib/format';
import { EXPENSE_CATEGORY } from '@/lib/labels';
import { expenseSchema } from '@/lib/validation';
import { orNull, useDepartments, useOpenOrders } from '@/lib/pickers';
import { Can } from '@/auth/guards';
import type { Expense, ExpenseCategory } from '@/types/domain';
import { Card, PageHeader, StatCard, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

function monthStart(offset = 0) {
  const d = new Date();
  return toIsoDate(new Date(d.getFullYear(), d.getMonth() + offset, 1));
}

export function ExpensesPage() {
  const [from, setFrom] = useState(monthStart(-2));
  const [to, setTo] = useState(toIsoDate(new Date()));
  const [category, setCategory] = useState<ExpenseCategory | ''>('');
  const [creating, setCreating] = useState(false);

  const expenses = useQuery({
    queryKey: ['expenses', from, to],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('expenses')
          .select('*, departments(name), production_orders(code)')
          .gte('expense_date', from)
          .lte('expense_date', to)
          .order('expense_date', { ascending: false })
          .limit(1000),
      ) as Expense[],
  });

  const rows = useMemo(() => (expenses.data ?? []).filter((e) => !category || e.category === category), [expenses.data, category]);
  const total = rows.reduce((a, e) => a + Number(e.amount), 0);
  const thisMonth = (expenses.data ?? []).filter((e) => e.expense_date >= monthStart()).reduce((a, e) => a + Number(e.amount), 0);
  const byCategory = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of rows) m.set(EXPENSE_CATEGORY[e.category], (m.get(EXPENSE_CATEGORY[e.category]) ?? 0) + Number(e.amount));
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [rows]);

  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Financeiro"
        title="Gastos"
        description="Despesas por categoria, setor e OP. Gastos vinculados a uma OP entram como “outros” no centro de custos."
        actions={
          <Can permission="expenses.write">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>Registrar gasto</Button>
          </Can>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Total no período filtrado" value={formatCurrency(total)} tone="info" hint={`${rows.length} lançamentos`} />
        <StatCard onClick={() => { setFrom(monthStart(0)); setTo(toIsoDate(new Date())); }} ativo={from === monthStart(0)} label="Gastos do mês" value={formatCurrency(thisMonth)} tone="accent" />
        <StatCard label="Maior categoria" onClick={() => { const k = Object.entries(EXPENSE_CATEGORY).find(([, l]) => l === byCategory[0]?.name)?.[0] as ExpenseCategory | undefined; if (k) setCategory((c) => (c === k ? '' : k)); }} ativo={!!category && EXPENSE_CATEGORY[category] === byCategory[0]?.name} value={byCategory[0]?.name ?? '—'} hint={byCategory[0] ? formatCurrency(byCategory[0].value) : undefined} />
      </div>

      {byCategory.length > 0 && (
        <Card title="Por categoria" className="mb-6">
          <div className="h-56 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byCategory} margin={{ left: 24 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tickFormatter={(v: number) => formatCurrency(v).replace(/,\d+$/, '')} tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v: number) => formatCurrency(v)} />
                <Bar dataKey="value" name="Total" fill="#f97316" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-steel-100 p-4">
          <Field label="De"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Até"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Categoria">
            <Select className="w-56" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory | '')}>
              <option value="">Todas</option>
              {(Object.keys(EXPENSE_CATEGORY) as ExpenseCategory[]).map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY[c]}</option>)}
            </Select>
          </Field>
        </div>
        <QueryState isLoading={expenses.isLoading} error={expenses.error} isEmpty={!rows.length} emptyTitle="Nenhum gasto no período">
          <AdminBar rows={rows} selection={sel} filename="gastos" itemLabel="gasto(s)" table="expenses" invalidate={[['expenses'], ['production-costs']]} />
          <Table caption="Gastos" head={<>{sel.head}<th className="th">Data</th><th className="th">Categoria</th><th className="th">Descrição</th><th className="th">Setor</th><th className="th">OP</th><th className="th text-right">Valor</th></>}>
            {rows.map((e) => (
              <tr key={e.id}>{sel.cell(e.id)}
                <td className="td whitespace-nowrap">{formatDate(e.expense_date)}</td>
                <td className="td">{EXPENSE_CATEGORY[e.category]}</td>
                <td className="td">
                  <p>{e.description}</p>
                  {e.notes && <p className="text-xs text-steel-500">{e.notes}</p>}
                </td>
                <td className="td">{e.departments?.name ?? '—'}</td>
                <td className="td code">{e.production_orders?.code && e.production_order_id ? <Link to={`/producao/ordens/${e.production_order_id}`} className="hover:underline">{e.production_orders.code}</Link> : '—'}</td>
                <td className="td text-right tabular-nums">{formatCurrency(Number(e.amount))}</td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {creating && <ExpenseModal onClose={() => setCreating(false)} />}
    </>
  );
}

type ExpenseForm = z.input<typeof expenseSchema>;

function ExpenseModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const departments = useDepartments();
  const orders = useOpenOrders();
  const { register, handleSubmit, formState: { errors } } = useForm<ExpenseForm>({
    resolver: zodResolver(expenseSchema),
    defaultValues: { category: 'MATERIAL', expense_date: toIsoDate(new Date()) },
  });
  const save = useMutation({
    mutationFn: async (d: ExpenseForm) => {
      const v = expenseSchema.parse(d);
      unwrap(
        await supabase.from('expenses').insert({
          ...v,
          department_id: orNull(v.department_id),
          production_order_id: orNull(v.production_order_id),
          notes: orNull(v.notes),
        }),
      );
    },
    onSuccess: () => {
      toast.success('Gasto registrado.');
      void qc.invalidateQueries({ queryKey: ['expenses'] });
      void qc.invalidateQueries({ queryKey: ['production-costs'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title="Registrar gasto"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="exp-form" loading={save.isPending}>Registrar</Button></>}>
      <form id="exp-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Categoria" required>
          <Select {...register('category')}>
            {(Object.keys(EXPENSE_CATEGORY) as ExpenseCategory[]).map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY[c]}</option>)}
          </Select>
        </Field>
        <Field label="Data" error={errors.expense_date?.message} required><Input type="date" {...register('expense_date')} /></Field>
        <Field label="Descrição" error={errors.description?.message} required className="sm:col-span-2"><Input {...register('description')} /></Field>
        <Field label="Valor (R$)" error={errors.amount?.message} required><Input type="number" min={0} step="0.01" {...register('amount')} /></Field>
        <Field label="Setor">
          <Select {...register('department_id')}>
            <option value="">Não informado</option>
            {departments.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="OP relacionada" className="sm:col-span-2" hint="Opcional. Soma no centro de custos da OP.">
          <Select {...register('production_order_id')}>
            <option value="">Nenhuma</option>
            {orders.data?.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.title}</option>)}
          </Select>
        </Field>
        <Field label="Observações" className="sm:col-span-2"><Textarea rows={2} {...register('notes')} /></Field>
      </form>
    </Modal>
  );
}
