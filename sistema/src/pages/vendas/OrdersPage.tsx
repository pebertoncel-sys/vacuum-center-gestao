import { useBuscaDaUrl } from '@/lib/useBuscaDaUrl';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Search } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/format';
import { SALES_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { Customer, SalesOrder, SalesOrderStatus } from '@/types/domain';
import { Card, PageHeader, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function OrdersPage() {
  const [status, setStatus] = useState<SalesOrderStatus | ''>('');
  const [search, setSearch] = useBuscaDaUrl();
  const [creating, setCreating] = useState(false);

  const orders = useQuery({
    queryKey: ['sales-orders'],
    queryFn: async () =>
      unwrap(await supabase.from('sales_orders').select('id, code, customer_id, status, order_date, expected_delivery, total_value, notes, created_at, customers(name)').order('order_date', { ascending: false })) as unknown as SalesOrder[],
  });

  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (orders.data ?? []).filter((o) => (!status || o.status === status) && (!t || o.code.toLowerCase().includes(t) || o.customers?.name.toLowerCase().includes(t)));
  }, [orders.data, status, search]);

  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Pedidos e Vendas"
        title="Pedidos de clientes"
        description="Do cadastro à entrega, com vínculo direto às ordens de produção."
        actions={<Can permission="orders.write"><Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>Novo pedido</Button></Can>}
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-steel-100 p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
            <Input type="search" className="pl-9" placeholder="Número do pedido ou cliente" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar pedidos" />
          </div>
          <Select className="w-52" value={status} onChange={(e) => setStatus(e.target.value as SalesOrderStatus | '')} aria-label="Status">
            <option value="">Todos os status</option>
            {(Object.keys(SALES_STATUS) as SalesOrderStatus[]).map((s) => <option key={s} value={s}>{SALES_STATUS[s].label}</option>)}
          </Select>
        </div>
        <QueryState isLoading={orders.isLoading} error={orders.error} isEmpty={!rows.length} emptyTitle="Nenhum pedido encontrado">
          <AdminBar rows={rows} selection={sel} filename="pedidos" itemLabel="pedido(s)" table="sales_orders" invalidate={[['sales-orders']]} />
          <Table caption="Pedidos" head={<>{sel.head}<th className="th">Pedido</th><th className="th">Cliente</th><th className="th">Data</th><th className="th">Entrega prevista</th><th className="th text-right">Valor</th><th className="th">Status</th></>}>
            {rows.map((o) => (
              <tr key={o.id} className="hover:bg-steel-50/60">{sel.cell(o.id)}
                <td className="td"><Link to={`/pedidos/${o.id}`} className="code font-medium text-steel-900 hover:underline">{o.code}</Link></td>
                <td className="td font-medium">{o.customers?.name}</td>
                <td className="td">{formatDate(o.order_date)}</td>
                <td className="td">{formatDate(o.expected_delivery)}</td>
                <td className="td text-right tabular-nums">{formatCurrency(o.total_value)}</td>
                <td className="td"><StatusBadge map={SALES_STATUS} value={o.status} /></td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {creating && <CreateOrderModal onClose={() => setCreating(false)} />}
    </>
  );
}

type Form = { customer_id: string; expected_delivery: string; notes: string };

function CreateOrderModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { access } = useAuth();
  const { register, handleSubmit, formState: { errors } } = useForm<Form>();
  const customers = useQuery({
    queryKey: ['customers', 'options'],
    queryFn: async () => unwrap(await supabase.from('customers').select('id, name').order('name')) as Pick<Customer, 'id' | 'name'>[],
  });
  const save = useMutation({
    mutationFn: async (f: Form) =>
      unwrap(
        await supabase
          .from('sales_orders')
          .insert({ customer_id: f.customer_id, expected_delivery: f.expected_delivery || null, notes: f.notes.trim() || null, created_by: access!.profile.id })
          .select('id, code')
          .single(),
      ) as { id: string; code: string },
    onSuccess: (o) => {
      toast.success(`Pedido ${o.code} criado como rascunho. Adicione os itens.`);
      navigate(`/pedidos/${o.id}`);
    },
  });

  return (
    <Modal open onClose={onClose} title="Novo pedido" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="so-form" loading={save.isPending}>Criar pedido</Button></>}>
      <form id="so-form" className="space-y-4" noValidate onSubmit={handleSubmit((f) => save.mutate(f))}>
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Field label="Cliente" error={errors.customer_id?.message} required hint={<>Não encontrou? Cadastre em <Link to="/clientes" className="underline">Clientes</Link>.</>}>
          <Select {...register('customer_id', { required: 'Selecione o cliente.' })}>
            <option value="">Selecione…</option>
            {customers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Entrega prevista"><Input type="date" {...register('expected_delivery')} /></Field>
        <Field label="Observações internas" hint="Não aparecem para o cliente no portal."><Textarea {...register('notes')} /></Field>
      </form>
    </Modal>
  );
}
