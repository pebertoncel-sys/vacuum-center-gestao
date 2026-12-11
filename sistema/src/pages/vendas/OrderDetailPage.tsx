import { useConfirmar } from '@/components/ui/Confirmar';
import { useState } from 'react';
import { ShareButton } from '@/components/ui/Mobile';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { ArrowLeft, Factory, Plus, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDate, lerNumeroBr } from '@/lib/format';
import { PRODUCTION_STATUS, SALES_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import type { MachineModel, OrderProgress, SalesOrder, SalesOrderItem, SalesOrderStatus } from '@/types/domain';
import { Card, DescriptionList, PageHeader, ProgressBar, StatusBadge, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

const TRANSITIONS: Partial<Record<SalesOrderStatus, { to: SalesOrderStatus; label: string; danger?: boolean }[]>> = {
  RASCUNHO: [{ to: 'CONFIRMADO', label: 'Confirmar pedido' }, { to: 'CANCELADO', label: 'Cancelar', danger: true }],
  CONFIRMADO: [{ to: 'CANCELADO', label: 'Cancelar', danger: true }],
  PRONTO: [{ to: 'ENTREGUE', label: 'Registrar entrega' }],
};

export function OrderDetailPage() {
  const confirmar = useConfirmar();
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canWrite = can('orders.write');
  const [addOpen, setAddOpen] = useState(false);

  const data = useQuery({
    queryKey: ['sales-order', id],
    queryFn: async () => {
      const [order, items, progress] = await Promise.all([
        supabase.from('sales_orders').select('*, customers(name)').eq('id', id).single(),
        supabase.from('sales_order_items').select('*').eq('sales_order_id', id).order('created_at'),
        supabase.rpc('order_progress', { p_order_id: id }),
      ]);
      return {
        order: unwrap(order) as unknown as SalesOrder,
        items: unwrap(items) as SalesOrderItem[],
        progress: unwrap(progress) as OrderProgress,
      };
    },
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['sales-order', id] });
    void qc.invalidateQueries({ queryKey: ['sales-orders'] });
  };

  const setStatus = useMutation({
    mutationFn: async (to: SalesOrderStatus) => {
      if (to === 'CONFIRMADO' && !data.data?.items.length) throw new Error('Adicione ao menos um item antes de confirmar.');
      unwrap(await supabase.from('sales_orders').update({ status: to }).eq('id', id).select('id'));
    },
    onSuccess: (_d, to) => { toast.success(`Pedido: ${SALES_STATUS[to].label}.`); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const release = useMutation({
    mutationFn: async (itemId: string) => unwrap(await supabase.rpc('release_item_to_production', { p_item_id: itemId })) as { code: string },
    onSuccess: (po) => { toast.success(`Ordem de produção ${po.code} criada e vinculada.`); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeItem = useMutation({
    mutationFn: async (itemId: string) => unwrap(await supabase.from('sales_order_items').delete().eq('id', itemId).select('id')),
    onSuccess: () => { toast.success('Item removido.'); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeDraft = useMutation({
    mutationFn: async () => unwrap(await supabase.from('sales_orders').delete().eq('id', id).select('id')),
    onSuccess: () => { toast.success('Rascunho excluído.'); navigate('/pedidos'); },
    onError: (e: Error) => toast.error(e.message),
  });

  const order = data.data?.order;
  const editable = order && ['RASCUNHO', 'CONFIRMADO'].includes(order.status);
  const progressByItem = new Map(data.data?.progress.items.map((i) => [i.id, i.production]));

  return (
    <>
      <Link to="/pedidos" className="mb-4 hidden items-center gap-1 text-sm text-steel-600 lg:inline-flex hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> Pedidos</Link>
      <QueryState isLoading={data.isLoading} error={data.error}>
        {order && (
          <>
            <PageHeader
              eyebrow={order.code}
              title={order.customers?.name ?? 'Pedido'}
              actions={
                <>
                  <StatusBadge map={SALES_STATUS} value={order.status} />
                  <ShareButton title={`Pedido ${order.code}`}
                    text={`Pedido ${order.code} — ${order.customers?.name ?? ''}\nSituação: ${SALES_STATUS[order.status]?.label ?? order.status}\nEntrega prevista: ${formatDate(order.expected_delivery)}\nValor: ${formatCurrency(order.total_value)}`} />
                  {canWrite && TRANSITIONS[order.status]?.map((t) => (
                    <Button key={t.to} size="sm" variant={t.danger ? 'ghost' : 'primary'} loading={setStatus.isPending && setStatus.variables === t.to} onClick={async () => { if (!t.danger || await confirmar({ titulo: 'Cancelar este pedido?', mensagem: `O pedido ${order.code} fica como cancelado. Essa ação não pode ser desfeita.`, botao: 'Cancelar pedido' })) setStatus.mutate(t.to); }}>{t.label}</Button>
                  ))}
                  {canWrite && order.status === 'RASCUNHO' && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={async () => { if (await confirmar({ titulo: 'Excluir este rascunho?', mensagem: `O rascunho ${order.code} e os itens dele serão apagados.`, botao: 'Excluir rascunho' })) removeDraft.mutate(); }}>Excluir rascunho</Button>
                  )}
                  <Link to={`/portal/pedido/${order.id}`} className="text-sm text-steel-600 underline-offset-4 hover:underline">Ver como cliente</Link>
                </>
              }
            />
            <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
              <Card
                title="Itens e produção"
                actions={canWrite && editable && <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => setAddOpen(true)}>Adicionar item</Button>}
              >
                <QueryState isLoading={false} error={null} isEmpty={!data.data?.items.length} emptyTitle="Pedido sem itens" emptyDescription="Adicione as máquinas, moldes ou serviços do pedido.">
                  <Table caption="Itens do pedido" head={<><th className="th">Item</th><th className="th text-right">Qtd.</th><th className="th text-right">Unitário</th><th className="th">Produção</th><th className="th" /></>}>
                    {data.data?.items.map((i) => {
                      const prod = progressByItem.get(i.id);
                      const stages = prod?.stages ?? [];
                      return (
                        <tr key={i.id}>
                          <td className="td font-medium">{i.description}</td>
                          <td className="td text-right tabular-nums">{i.quantity}</td>
                          <td className="td text-right tabular-nums">{formatCurrency(i.unit_price)}</td>
                          <td className="td min-w-52">
                            {prod ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-2"><span className="code text-xs">{prod.code}</span><StatusBadge map={PRODUCTION_STATUS} value={prod.status} /></div>
                                <ProgressBar value={stages.filter((s) => s.status === 'CONCLUIDA').length} max={stages.length} />
                              </div>
                            ) : canWrite && ['CONFIRMADO', 'EM_PRODUCAO'].includes(order.status) ? (
                              <Button size="sm" variant="accent" icon={<Factory className="h-3.5 w-3.5" aria-hidden />} loading={release.isPending && release.variables === i.id} onClick={() => release.mutate(i.id)}>Liberar para produção</Button>
                            ) : (
                              <span className="text-xs text-steel-500">{order.status === 'RASCUNHO' ? 'Confirme o pedido para liberar' : '—'}</span>
                            )}
                          </td>
                          <td className="td text-right">
                            {canWrite && editable && !prod && (
                              <Button size="sm" variant="ghost" aria-label={`Remover ${i.description}`} icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={async () => { if (await confirmar({ titulo: 'Remover item?', mensagem: `“${i.description}” sai do pedido.`, botao: 'Remover' })) removeItem.mutate(i.id); }} />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Table>
                </QueryState>
              </Card>
              <Card title="Resumo" bodyClassName="p-4">
                <DescriptionList
                  items={[
                    { label: 'Data do pedido', value: formatDate(order.order_date) },
                    { label: 'Entrega prevista', value: formatDate(order.expected_delivery) },
                    { label: 'Valor total', value: <strong>{formatCurrency(order.total_value)}</strong> },
                  ]}
                />
                {order.notes && (
                  <div className="mt-4 border-t border-steel-100 pt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-steel-500">Observações internas</p>
                    <p className="mt-1 text-sm text-steel-700">{order.notes}</p>
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </QueryState>
      {addOpen && <AddItemModal orderId={id} onClose={() => setAddOpen(false)} onDone={invalidate} />}
    </>
  );
}

type ItemForm = { machine_model_id: string; description: string; quantity: string; unit_price: string };

function AddItemModal({ orderId, onClose, onDone }: { orderId: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<ItemForm>({ defaultValues: { quantity: '1', unit_price: '0' } });
  const models = useQuery({
    queryKey: ['machine-models', 'options'],
    queryFn: async () => unwrap(await supabase.from('machine_models').select('id, name, code').eq('active', true).order('name')) as Pick<MachineModel, 'id' | 'name' | 'code'>[],
  });
  const save = useMutation({
    mutationFn: async (f: ItemForm) => {
      const quantity = Number(f.quantity);
      const unit_price = lerNumeroBr(f.unit_price);
      if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Quantidade deve ser um inteiro maior que zero.');
      if (!Number.isFinite(unit_price) || unit_price < 0) throw new Error('Preço unitário inválido.');
      unwrap(await supabase.from('sales_order_items').insert({ sales_order_id: orderId, machine_model_id: f.machine_model_id || null, description: f.description.trim(), quantity, unit_price }));
    },
    onSuccess: () => { toast.success('Item adicionado.'); onDone(); onClose(); },
  });

  return (
    <Modal open onClose={onClose} title="Adicionar item" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="item-form" loading={save.isPending}>Adicionar</Button></>}>
      <form id="item-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((f) => save.mutate(f))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Modelo de máquina" className="sm:col-span-2" hint="Deixe em branco para moldes, ferramental ou serviços.">
          <Select
            {...register('machine_model_id', {
              onChange: (e) => {
                const m = models.data?.find((x) => x.id === e.target.value);
                if (m) setValue('description', m.name);
              },
            })}
          >
            <option value="">—</option>
            {models.data?.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}
          </Select>
        </Field>
        <Field label="Descrição" error={errors.description?.message} required className="sm:col-span-2"><Input {...register('description', { required: 'Informe a descrição.' })} /></Field>
        <Field label="Quantidade" required><Input type="number" min={1} {...register('quantity')} /></Field>
        <Field label="Preço unitário (R$)" required><Input inputMode="decimal" {...register('unit_price')} /></Field>
      </form>
    </Modal>
  );
}
