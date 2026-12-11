import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Coins, Search, UserRound, Zap } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format';
import { COST_KIND, PRODUCTION_STATUS } from '@/lib/labels';
import { energyCostSchema, laborCostSchema, otherCostSchema } from '@/lib/validation';
import { orNull, useOpenOrders, useStaff } from '@/lib/pickers';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { CostEntry, CostKind, ProductionCostRow } from '@/types/domain';
import { Badge, Card, PageHeader, StatCard, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function CostsPage() {
  const [search, setSearch] = useState('');
  const [launch, setLaunch] = useState<CostKind | null>(null);
  const [detail, setDetail] = useState<ProductionCostRow | null>(null);

  const costs = useQuery({
    queryKey: ['production-costs'],
    queryFn: async () => unwrap(await supabase.rpc('list_production_costs')) as ProductionCostRow[],
  });
  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (costs.data ?? []).filter((c) => !t || c.code.toLowerCase().includes(t) || c.title.toLowerCase().includes(t));
  }, [costs.data, search]);
  const sum = (k: keyof Pick<ProductionCostRow, 'materials_total' | 'labor_total' | 'energy_total' | 'other_total' | 'total_cost'>) =>
    rows.reduce((a, r) => a + Number(r[k]), 0);

  return (
    <>
      <PageHeader
        eyebrow="Financeiro · centro de custos"
        title="Custos de fabricação"
        description="Materiais (saídas de estoque vinculadas à OP × custo unitário), mão de obra, energia e outros gastos somados por ordem de produção."
        actions={
          <Can permission="costs.write">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={<UserRound className="h-4 w-4" aria-hidden />} onClick={() => setLaunch('MAO_DE_OBRA')}>Lançar mão de obra</Button>
              <Button variant="secondary" icon={<Zap className="h-4 w-4" aria-hidden />} onClick={() => setLaunch('ENERGIA')}>Lançar energia</Button>
              <Button variant="secondary" icon={<Coins className="h-4 w-4" aria-hidden />} onClick={() => setLaunch('OUTROS')}>Outro custo</Button>
            </div>
          </Can>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Materiais" value={formatCurrency(sum('materials_total'))} tone="info" />
        <StatCard label="Mão de obra" value={formatCurrency(sum('labor_total'))} tone="accent" />
        <StatCard label="Energia" value={formatCurrency(sum('energy_total'))} tone="warning" />
        <StatCard label="Outros" value={formatCurrency(sum('other_total'))} />
        <StatCard label="Custo total" value={formatCurrency(sum('total_cost'))} tone="success" />
      </div>
      <Card>
        <div className="border-b border-steel-100 p-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
            <Input type="search" className="pl-9" placeholder="Buscar OP" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar OP" />
          </div>
        </div>
        <AdminBar rows={rows.map((c) => ({ ...c, id: c.production_order_id }))} filename="custos-por-op" itemLabel="OP(s)" />
        <QueryState isLoading={costs.isLoading} error={costs.error} isEmpty={!rows.length} emptyTitle="Nenhum custo calculado">
          <Table caption="Custos por OP" head={<><th className="th">OP</th><th className="th">Status</th><th className="th text-right">Materiais</th><th className="th text-right">Mão de obra</th><th className="th text-right">Energia</th><th className="th text-right">Outros</th><th className="th text-right">Total</th><th className="th">Atualizado</th></>}>
            {rows.map((c) => (
              <tr key={c.production_order_id}>
                <td className="td">
                  <button type="button" className="code font-medium underline-offset-2 hover:underline" onClick={() => setDetail(c)} data-principal>{c.code}</button>
                  <p className="text-xs text-steel-500">{c.title}</p>
                </td>
                <td className="td"><StatusBadge map={PRODUCTION_STATUS} value={c.status} /></td>
                <td className="td text-right tabular-nums">{formatCurrency(Number(c.materials_total))}</td>
                <td className="td text-right tabular-nums">{formatCurrency(Number(c.labor_total))}</td>
                <td className="td text-right tabular-nums">{formatCurrency(Number(c.energy_total))}</td>
                <td className="td text-right tabular-nums">{formatCurrency(Number(c.other_total))}</td>
                <td className="td text-right font-semibold tabular-nums">{formatCurrency(Number(c.total_cost))}</td>
                <td className="td whitespace-nowrap text-xs">{formatDateTime(c.last_entry_at)}</td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {launch && <CostModal kind={launch} onClose={() => setLaunch(null)} />}
      {detail && <EntriesModal row={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

const SCHEMAS = { MAO_DE_OBRA: laborCostSchema, ENERGIA: energyCostSchema, OUTROS: otherCostSchema } as const;
type AnyCostForm = z.input<typeof laborCostSchema> & z.input<typeof energyCostSchema> & z.input<typeof otherCostSchema>;

function CostModal({ kind, onClose }: { kind: CostKind; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useAuth();
  const orders = useOpenOrders();
  const employees = useStaff(kind === 'MAO_DE_OBRA');
  const equipment = useQuery({
    queryKey: ['equipment-picker'],
    enabled: kind === 'ENERGIA' && can('equipment.read'),
    queryFn: async () => unwrap(await supabase.from('equipment').select('id, tag, name').order('tag')) as { id: string; tag: string; name: string }[],
  });
  const schema = SCHEMAS[kind];
  const { register, handleSubmit, watch, formState: { errors } } = useForm<AnyCostForm>({ resolver: zodResolver(schema) });

  const preview = kind === 'MAO_DE_OBRA'
    ? Number(watch('hours') || 0) * Number(watch('rate') || 0)
    : kind === 'ENERGIA'
      ? Number(watch('consumption_kwh') || 0) * Number(watch('rate') || 0)
      : Number(watch('amount') || 0);

  const save = useMutation({
    mutationFn: async (d: AnyCostForm) => {
      const v = schema.parse(d) as Record<string, unknown>;
      const row: Record<string, unknown> = { kind, production_order_id: v.production_order_id, description: orNull(v.description as string | undefined) };
      if (kind === 'MAO_DE_OBRA') Object.assign(row, { employee_id: v.employee_id, hours: v.hours, rate: v.rate });
      if (kind === 'ENERGIA') Object.assign(row, { equipment_id: orNull(v.equipment_id as string | undefined), consumption_kwh: v.consumption_kwh, rate: v.rate, hours: v.hours === '' ? null : v.hours ?? null });
      if (kind === 'OUTROS') Object.assign(row, { amount: v.amount });
      unwrap(await supabase.from('production_cost_entries').insert(row));
    },
    onSuccess: () => {
      toast.success(`${COST_KIND[kind]} lançada no centro de custos.`);
      void qc.invalidateQueries({ queryKey: ['production-costs'] });
      void qc.invalidateQueries({ queryKey: ['cost-entries'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={`Lançar ${COST_KIND[kind].toLowerCase()}`} description="O valor é calculado pelo banco; lançamentos não podem ser editados."
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="cost-form" loading={save.isPending}>Lançar {formatCurrency(preview)}</Button></>}>
      <form id="cost-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Ordem de produção" error={errors.production_order_id?.message} required className="sm:col-span-2">
          <Select {...register('production_order_id')}>
            <option value="">Selecione…</option>
            {orders.data?.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.title}</option>)}
          </Select>
        </Field>
        {kind === 'MAO_DE_OBRA' && (
          <>
            <Field label="Funcionário" error={errors.employee_id?.message} required className="sm:col-span-2">
              <Select {...register('employee_id')}>
                <option value="">Selecione…</option>
                {employees.data?.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
              </Select>
            </Field>
            <Field label="Horas" error={errors.hours?.message} required><Input type="number" min={0} step="0.25" {...register('hours')} /></Field>
            <Field label="Custo por hora (R$)" error={errors.rate?.message} required><Input type="number" min={0} step="0.01" {...register('rate')} /></Field>
          </>
        )}
        {kind === 'ENERGIA' && (
          <>
            <Field label="Equipamento" className="sm:col-span-2">
              <Select {...register('equipment_id')}>
                <option value="">Não informado</option>
                {equipment.data?.map((e) => <option key={e.id} value={e.id}>{e.tag} · {e.name}</option>)}
              </Select>
            </Field>
            <Field label="Consumo (kWh)" error={errors.consumption_kwh?.message} required><Input type="number" min={0} step="0.001" {...register('consumption_kwh')} /></Field>
            <Field label="Tarifa (R$/kWh)" error={errors.rate?.message} required><Input type="number" min={0} step="0.0001" {...register('rate')} /></Field>
            <Field label="Horas de operação" hint="Informativo."><Input type="number" min={0} step="0.25" {...register('hours')} /></Field>
          </>
        )}
        {kind === 'OUTROS' && (
          <Field label="Valor (R$)" error={errors.amount?.message} required><Input type="number" min={0} step="0.01" {...register('amount')} /></Field>
        )}
        <Field label="Descrição" error={errors.description?.message} required={kind === 'OUTROS'} className="sm:col-span-2"><Input {...register('description')} /></Field>
      </form>
    </Modal>
  );
}

function EntriesModal({ row, onClose }: { row: ProductionCostRow; onClose: () => void }) {
  const entries = useQuery({
    queryKey: ['cost-entries', row.production_order_id],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('production_cost_entries')
          .select('*, employee:profiles!production_cost_entries_employee_id_fkey(full_name), equipment(tag, name)')
          .eq('production_order_id', row.production_order_id)
          .order('created_at', { ascending: false }),
      ) as CostEntry[],
  });
  const sel = useSelection(entries.data);
  return (
    <Modal open onClose={onClose} size="lg" title={`Lançamentos · ${row.code}`} description={`Materiais e gastos vinculados são somados automaticamente: ${formatCurrency(Number(row.materials_total))} em materiais.`}>
      <QueryState isLoading={entries.isLoading} error={entries.error} isEmpty={!entries.data?.length} emptyTitle="Sem lançamentos manuais">
        <AdminBar rows={entries.data} selection={sel} filename="lancamentos-custo" itemLabel="lançamento(s)" table="production_cost_entries" invalidate={[['cost-entries'], ['production-costs']]} />
          <Table caption="Lançamentos" head={<>{sel.head}<th className="th">Data</th><th className="th">Tipo</th><th className="th">Detalhe</th><th className="th text-right">Valor</th></>}>
          {entries.data?.map((e) => (
            <tr key={e.id}>{sel.cell(e.id)}
              <td className="td whitespace-nowrap text-xs">{formatDateTime(e.created_at)}</td>
              <td className="td"><Badge tone={e.kind === 'MAO_DE_OBRA' ? 'accent' : e.kind === 'ENERGIA' ? 'warning' : 'neutral'}>{COST_KIND[e.kind]}</Badge></td>
              <td className="td text-sm">
                {e.kind === 'MAO_DE_OBRA' && `${e.employee?.full_name ?? '—'} · ${formatNumber(e.hours, 2)} h × ${formatCurrency(e.rate)}`}
                {e.kind === 'ENERGIA' && `${e.equipment ? `${e.equipment.tag} · ` : ''}${formatNumber(e.consumption_kwh, 1)} kWh × ${formatCurrency(e.rate)}`}
                {e.description && <p className="text-xs text-steel-500">{e.description}</p>}
              </td>
              <td className="td text-right tabular-nums">{formatCurrency(Number(e.amount))}</td>
            </tr>
          ))}
        </Table>
      </QueryState>
    </Modal>
  );
}
