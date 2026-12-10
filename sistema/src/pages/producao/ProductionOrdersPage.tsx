import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { PRODUCTION_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { MachineModel, ProductionOrderRow, ProductionStatus } from '@/types/domain';
import { Card, PageHeader, ProgressBar, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

const FILTERS: { id: string; label: string; status: ProductionStatus[] | null }[] = [
  { id: 'open', label: 'Em aberto', status: ['PLANEJADA', 'EM_ANDAMENTO', 'PAUSADA'] },
  { id: 'done', label: 'Concluídas', status: ['CONCLUIDA'] },
  { id: 'all', label: 'Todas', status: null },
];
const PRIORITY = { 1: 'Alta', 2: 'Normal', 3: 'Baixa' } as const;

export function ProductionOrdersPage() {
  const [filter, setFilter] = useState('open');
  const [createOpen, setCreateOpen] = useState(false);
  const status = FILTERS.find((f) => f.id === filter)!.status;

  const orders = useQuery({
    queryKey: ['production-orders', filter],
    queryFn: async () => unwrap(await supabase.rpc('list_production_orders', { p_status: status })) as ProductionOrderRow[],
  });

  const sel = useSelection(orders.data);
  return (
    <>
      <PageHeader
        eyebrow="Produção"
        title="Ordens de produção"
        description="Acompanhe cada máquina, molde ou ferramental pelas etapas de fabricação."
        actions={
          <Can permission="production.write">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreateOpen(true)}>
              Nova OP
            </Button>
          </Can>
        }
      />
      <Card>
        <div className="flex gap-1 border-b border-steel-100 p-3" role="group" aria-label="Filtro de status">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${filter === f.id ? 'bg-steel-800 text-white' : 'text-steel-600 hover:bg-steel-100'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <QueryState isLoading={orders.isLoading} error={orders.error} isEmpty={!orders.data?.length} emptyTitle="Nenhuma ordem neste filtro">
          <AdminBar rows={orders.data} selection={sel} filename="ordens-producao" itemLabel="OP(s)" table="production_orders" invalidate={[['production-orders']]} />
          <Table
            caption="Ordens de produção"
            head={
              <>{sel.head}
                <th className="th">OP</th>
                <th className="th">Item / Cliente</th>
                <th className="th">Prioridade</th>
                <th className="th">Etapa atual</th>
                <th className="th w-44">Progresso</th>
                <th className="th">Prazo</th>
                <th className="th">Status</th>
              </>
            }
          >
            {orders.data?.map((o) => (
              <tr key={o.id} className="hover:bg-steel-50/60">{sel.cell(o.id)}
                <td className="td">
                  <Link to={`/producao/ordens/${o.id}`} className="code font-medium text-steel-900 hover:underline">
                    {o.code}
                  </Link>
                  {o.sales_order_code && <p className="code text-xs text-steel-400">{o.sales_order_code}</p>}
                </td>
                <td className="td">
                  <p className="font-medium">{o.title}</p>
                  <p className="text-xs text-steel-500">{o.customer_name ?? 'Estoque próprio'}{o.model_name ? ` · ${o.model_name}` : ''}</p>
                </td>
                <td className="td">
                  <span className={o.priority === 1 ? 'font-semibold text-heat-700' : 'text-steel-600'}>{PRIORITY[o.priority]}</span>
                </td>
                <td className="td">{o.current_stage ?? '—'}</td>
                <td className="td">
                  <ProgressBar value={o.stages_done} max={o.stages_total} label={`Progresso da ${o.code}`} />
                </td>
                <td className={`td whitespace-nowrap ${o.is_late ? 'font-medium text-red-700' : ''}`}>
                  {formatDate(o.due_date)}
                  {o.is_late && <span className="sr-only"> (atrasada)</span>}
                </td>
                <td className="td">
                  <StatusBadge map={PRODUCTION_STATUS} value={o.status} />
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {createOpen && <CreateOrderModal onClose={() => setCreateOpen(false)} />}
    </>
  );
}

type CreateForm = { title: string; machine_model_id: string; priority: string; planned_start: string; due_date: string; notes: string };

function CreateOrderModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { access } = useAuth();
  const { register, handleSubmit, formState: { errors } } = useForm<CreateForm>({ defaultValues: { priority: '2' } });

  const models = useQuery({
    queryKey: ['machine-models', 'options'],
    queryFn: async () => unwrap(await supabase.from('machine_models').select('id, name, code').eq('active', true).order('name')) as Pick<MachineModel, 'id' | 'name' | 'code'>[],
  });

  const create = useMutation({
    mutationFn: async (f: CreateForm) => {
      if (f.planned_start && f.due_date && f.due_date < f.planned_start) throw new Error('O prazo deve ser posterior ao início planejado.');
      return unwrap(
        await supabase
          .from('production_orders')
          .insert({
            title: f.title.trim(),
            machine_model_id: f.machine_model_id || null,
            priority: Number(f.priority),
            planned_start: f.planned_start || null,
            due_date: f.due_date || null,
            notes: f.notes.trim() || null,
            created_by: access!.profile.id,
          })
          .select('id, code')
          .single(),
      ) as { id: string; code: string };
    },
    onSuccess: (po) => {
      toast.success(`${po.code} criada com as etapas padrão.`);
      void qc.invalidateQueries({ queryKey: ['production-orders'] });
      navigate(`/producao/ordens/${po.id}`);
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Nova ordem de produção"
      description="Para itens de pedido, prefira “Liberar para produção” no módulo de Pedidos (mantém o vínculo)."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="po-form" loading={create.isPending}>Criar OP</Button>
        </>
      }
    >
      <form id="po-form" className="space-y-4" noValidate onSubmit={handleSubmit((f) => create.mutate(f))}>
        {create.error && <Alert tone="error">{create.error.message}</Alert>}
        <Field label="Descrição do item" error={errors.title?.message} required>
          <Input {...register('title', { required: 'Informe a descrição.', minLength: { value: 3, message: 'Mínimo de 3 caracteres.' } })} />
        </Field>
        <Field label="Modelo de máquina">
          <Select {...register('machine_model_id')}>
            <option value="">— Não se aplica (molde/ferramental) —</option>
            {models.data?.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Prioridade">
            <Select {...register('priority')}>
              <option value="1">Alta</option>
              <option value="2">Normal</option>
              <option value="3">Baixa</option>
            </Select>
          </Field>
          <Field label="Início planejado"><Input type="date" {...register('planned_start')} /></Field>
          <Field label="Prazo"><Input type="date" {...register('due_date')} /></Field>
        </div>
        <Field label="Observações"><Textarea {...register('notes')} /></Field>
      </form>
    </Modal>
  );
}
