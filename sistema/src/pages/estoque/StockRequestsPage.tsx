import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { AlertTriangle, CheckCircle2, ClipboardCheck, PackageCheck, Plus, Trash2, XCircle } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDateTime, formatNumber } from '@/lib/format';
import { STOCK_REQUEST_STATUS } from '@/lib/labels';
import { cancelReasonSchema, mergeRequestItems, stockRequestSchema } from '@/lib/validation';
import { orNull, useMaterialPicker, useOpenOrders } from '@/lib/pickers';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { StockRequestAction, StockRequestRow, StockRequestStatus } from '@/types/domain';
import { Badge, Card, PageHeader, StatusBadge, Table, Tabs } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

type TabId = 'open' | 'done' | 'all';
const OPEN: StockRequestStatus[] = ['PENDENTE', 'APROVADA', 'EM_SEPARACAO'];

const ACTION_COPY: Record<Exclude<StockRequestAction, 'cancel'>, string> = {
  approve: 'Requisição aprovada.',
  separate: 'Separação iniciada.',
  complete: 'Requisição concluída: saldo baixado do estoque.',
};

export function StockRequestsPage() {
  const { access, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>('open');
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<StockRequestRow | null>(null);
  const [detail, setDetail] = useState<StockRequestRow | null>(null);

  const requests = useQuery({
    queryKey: ['stock-requests'],
    queryFn: async () => unwrap(await supabase.rpc('list_stock_requests')) as StockRequestRow[],
  });
  const all = requests.data ?? [];
  const rows = useMemo(
    () => all.filter((r) => tab === 'all' || (tab === 'open' ? OPEN.includes(r.status) : !OPEN.includes(r.status))),
    [all, tab],
  );

  const transition = useMutation({
    mutationFn: async ({ r, action }: { r: StockRequestRow; action: Exclude<StockRequestAction, 'cancel'> }) => {
      unwrap(await supabase.rpc('transition_stock_request', { p_request_id: r.id, p_action: action }));
      return action;
    },
    onSuccess: (action) => {
      toast.success(ACTION_COPY[action]);
      void qc.invalidateQueries({ queryKey: ['stock-requests'] });
      void qc.invalidateQueries({ queryKey: ['materials'] });
      void qc.invalidateQueries({ queryKey: ['stock-alerts'] });
      void qc.invalidateQueries({ queryKey: ['material-picker'] });
      setDetail(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const canProcess = can('requests.process');
  const canCancel = (r: StockRequestRow) =>
    OPEN.includes(r.status) && (canProcess || (r.status === 'PENDENTE' && r.requested_by === access?.profile.id));

  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Estoque e Ferramental"
        title="Requisições de materiais"
        description="Solicite materiais para uma OP ou setor. O saldo só é descontado quando a retirada for concluída pelo estoque."
        actions={
          <Can permission="requests.create">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>Nova requisição</Button>
          </Can>
        }
      />
      <Card>
        <div className="border-b border-steel-100 px-4 pt-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'open', label: 'Em aberto', count: all.filter((r) => OPEN.includes(r.status)).length },
              { id: 'done', label: 'Encerradas' },
              { id: 'all', label: 'Todas' },
            ]}
          />
        </div>
        <QueryState isLoading={requests.isLoading} error={requests.error} isEmpty={!rows.length} emptyTitle="Nenhuma requisição encontrada">
          <AdminBar rows={rows} selection={sel} filename="requisicoes" itemLabel="requisição(ões)" table="stock_requests" invalidate={[['stock-requests']]} />
          <Table caption="Requisições" head={<>{sel.head}<th className="th">Requisição</th><th className="th">Status</th><th className="th">Solicitante</th><th className="th">OP</th><th className="th">Itens</th><th className="th">Data</th><th className="th text-right">Ações</th></>}>
            {rows.map((r) => (
              <tr key={r.id}>{sel.cell(r.id)}
                <td className="td">
                  <button type="button" className="code font-medium text-steel-800 underline-offset-2 hover:underline" onClick={() => setDetail(r)} data-principal>{r.code}</button>
                  {r.requires_attention && OPEN.includes(r.status) && (
                    <span className="ml-2"><Badge tone="danger"><AlertTriangle className="h-3 w-3" aria-hidden />Saldo insuficiente</Badge></span>
                  )}
                </td>
                <td className="td"><StatusBadge map={STOCK_REQUEST_STATUS} value={r.status} /></td>
                <td className="td">{r.requester_name}</td>
                <td className="td code">{r.production_order_code ?? '—'}</td>
                <td className="td text-steel-600">{r.items.length} {r.items.length === 1 ? 'item' : 'itens'}</td>
                <td className="td whitespace-nowrap text-xs">{formatDateTime(r.created_at)}</td>
                <td className="td">
                  <div className="flex justify-end gap-1">
                    {canProcess && r.status === 'PENDENTE' && (
                      <Button size="sm" variant="secondary" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />} loading={transition.isPending} onClick={() => transition.mutate({ r, action: 'approve' })}>Aprovar</Button>
                    )}
                    {canProcess && r.status === 'APROVADA' && (
                      <Button size="sm" variant="secondary" icon={<ClipboardCheck className="h-3.5 w-3.5" aria-hidden />} loading={transition.isPending} onClick={() => transition.mutate({ r, action: 'separate' })}>Separar</Button>
                    )}
                    {canProcess && (r.status === 'APROVADA' || r.status === 'EM_SEPARACAO') && (
                      <Button size="sm" icon={<PackageCheck className="h-3.5 w-3.5" aria-hidden />} loading={transition.isPending} onClick={() => transition.mutate({ r, action: 'complete' })}>Concluir retirada</Button>
                    )}
                    {canCancel(r) && (
                      <Button size="sm" variant="ghost" icon={<XCircle className="h-3.5 w-3.5" aria-hidden />} onClick={() => setCancelling(r)} aria-label={`Cancelar ${r.code}`} />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>

      {creating && <RequestModal onClose={() => setCreating(false)} />}
      {cancelling && <CancelModal request={cancelling} onClose={() => setCancelling(null)} />}
      {detail && <DetailModal request={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

type RequestForm = z.input<typeof stockRequestSchema>;

function RequestModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const materials = useMaterialPicker();
  const orders = useOpenOrders();
  const { register, control, handleSubmit, watch, formState: { errors } } = useForm<RequestForm>({
    resolver: zodResolver(stockRequestSchema),
    defaultValues: { items: [{ material_id: '', quantity: '' as unknown as number }] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const byId = useMemo(() => new Map((materials.data ?? []).map((m) => [m.id, m])), [materials.data]);
  const items = watch('items');

  const save = useMutation({
    mutationFn: async (d: RequestForm) => {
      const v = stockRequestSchema.parse(d);
      return unwrap(
        await supabase.rpc('create_stock_request', {
          p_items: mergeRequestItems(v.items),
          p_notes: orNull(v.notes),
          p_production_order_id: orNull(v.production_order_id),
        }),
      ) as { code: string };
    },
    onSuccess: (r) => {
      toast.success(`Requisição ${r.code} enviada ao estoque.`);
      void qc.invalidateQueries({ queryKey: ['stock-requests'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} size="lg" title="Nova requisição de materiais"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="req-form" loading={save.isPending}>Enviar requisição</Button></>}>
      <form id="req-form" className="space-y-4" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Field label="OP relacionada" hint="Opcional. O consumo entra no centro de custos da OP.">
          <Select {...register('production_order_id')}>
            <option value="">Nenhuma (uso do setor)</option>
            {orders.data?.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.title}</option>)}
          </Select>
        </Field>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-steel-800">Itens</legend>
          {errors.items?.message && <Alert tone="error">{errors.items.message}</Alert>}
          {fields.map((f, i) => {
            const m = byId.get(items?.[i]?.material_id ?? '');
            const qty = Number(items?.[i]?.quantity ?? 0);
            return (
              <div key={f.id} className="grid grid-cols-[1fr_9rem_auto] items-start gap-2">
                <Field label={`Material ${i + 1}`} error={errors.items?.[i]?.material_id?.message}>
                  <Select {...register(`items.${i}.material_id`)}>
                    <option value="">Selecione…</option>
                    {materials.data?.map((mt) => <option key={mt.id} value={mt.id}>{mt.sku} · {mt.name}</option>)}
                  </Select>
                </Field>
                <Field
                  label={m ? `Qtd. (${m.unit})` : 'Quantidade'}
                  error={errors.items?.[i]?.quantity?.message}
                  hint={m ? `Disponível: ${formatNumber(m.current_stock, 1)}${qty > m.current_stock ? ' ⚠' : ''}` : undefined}
                >
                  <Input type="number" min={0} step="any" {...register(`items.${i}.quantity`)} />
                </Field>
                <Button size="sm" variant="ghost" className="mt-7" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => remove(i)} disabled={fields.length === 1} aria-label={`Remover item ${i + 1}`} />
              </div>
            );
          })}
          {fields.length < 30 && (
            <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => append({ material_id: '', quantity: '' as unknown as number })}>Adicionar item</Button>
          )}
        </fieldset>

        <Field label="Observações"><Textarea rows={2} {...register('notes')} /></Field>
      </form>
    </Modal>
  );
}

type CancelForm = z.input<typeof cancelReasonSchema>;

function CancelModal({ request, onClose }: { request: StockRequestRow; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<CancelForm>({ resolver: zodResolver(cancelReasonSchema) });
  const save = useMutation({
    mutationFn: async (d: CancelForm) =>
      unwrap(await supabase.rpc('transition_stock_request', { p_request_id: request.id, p_action: 'cancel', p_reason: d.reason.trim() })),
    onSuccess: () => {
      toast.success('Requisição cancelada.');
      void qc.invalidateQueries({ queryKey: ['stock-requests'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={`Cancelar ${request.code}`} description="O motivo fica registrado na requisição e na auditoria."
      footer={<><Button variant="secondary" onClick={onClose}>Voltar</Button><Button variant="danger" type="submit" form="cancel-form" loading={save.isPending}>Cancelar requisição</Button></>}>
      <form id="cancel-form" className="space-y-4" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Field label="Motivo" error={errors.reason?.message} required><Textarea rows={3} {...register('reason')} /></Field>
      </form>
    </Modal>
  );
}

function DetailModal({ request, onClose }: { request: StockRequestRow; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} size="lg" title={`Requisição ${request.code}`} description={`${request.requester_name} · ${formatDateTime(request.created_at)}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge map={STOCK_REQUEST_STATUS} value={request.status} />
          {request.production_order_code && <Badge tone="info">OP {request.production_order_code}</Badge>}
        </div>
        {request.notes && <p className="text-sm text-steel-700">{request.notes}</p>}
        {request.cancellation_reason && <Alert tone="warning" title="Motivo do cancelamento">{request.cancellation_reason}</Alert>}
        <Table caption="Itens" head={<><th className="th">SKU</th><th className="th">Material</th><th className="th text-right">Solicitado</th><th className="th text-right">Disponível</th></>}>
          {request.items.map((i) => (
            <tr key={i.material_id}>
              <td className="td code">{i.sku}</td>
              <td className="td">{i.name}</td>
              <td className="td text-right tabular-nums">{formatNumber(i.quantity, 1)} {i.unit}</td>
              <td className={`td text-right tabular-nums ${i.quantity > i.available && OPEN.includes(request.status) ? 'font-semibold text-red-700' : ''}`}>
                {formatNumber(i.available, 1)} {i.unit}
              </td>
            </tr>
          ))}
        </Table>
      </div>
    </Modal>
  );
}
