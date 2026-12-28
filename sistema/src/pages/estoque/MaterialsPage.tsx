import { useBuscaDaUrl } from '@/lib/useBuscaDaUrl';
import { useMemo, useState } from 'react';
import { ScanButton } from '@/components/ui/Mobile';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ArrowDownToLine, ArrowUpFromLine, Download, History, Pencil, Plus, RotateCcw, Search, SlidersHorizontal, Trash2, Undo2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDateTime, formatNumber, lerNumeroBr, toIsoDate } from '@/lib/format';
import { downloadCsv, toCsv } from '@/lib/report';
import { MATERIAL_CATEGORY } from '@/lib/labels';
import { materialSchema, movementSchema } from '@/lib/validation';
import { Can } from '@/auth/guards';
import type { Material, MaterialCategory, MovementKind, StockMovement } from '@/types/domain';
import { Badge, Card, PageHeader, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function MaterialsPage() {
  const [category, setCategory] = useState<MaterialCategory | ''>('');
  const [search, setSearch] = useBuscaDaUrl();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Material | null>(null);
  const [moving, setMoving] = useState<{ material: Material; kind: MovementKind } | null>(null);
  const [history, setHistory] = useState<Material | null>(null);
  const [removing, setRemoving] = useState<Material | null>(null);
  const toast = useToast();
  const qc = useQueryClient();
  const reactivate = useMutation({
    mutationFn: async (m: Material) => {
      unwrap(await supabase.from('materials').update({ active: true }).eq('id', m.id));
    },
    onSuccess: () => {
      toast.success('Material reativado.');
      void qc.invalidateQueries({ queryKey: ['materials'] });
    },
    onError: (e) => toast.error(e.message),
  });

  const materials = useQuery({
    queryKey: ['materials'],
    queryFn: async () => unwrap(await supabase.from('materials').select('*').order('category').order('name')) as Material[],
  });

  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (materials.data ?? []).filter(
      (m) => (!category || m.category === category) && (!t || m.name.toLowerCase().includes(t) || m.sku.toLowerCase().includes(t)),
    );
  }, [materials.data, category, search]);

  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Estoque e Ferramental"
        title="Matérias-primas e componentes"
        description="Saldo atualizado por movimentações. Lançamentos são imutáveis — corrija com um ajuste."
        actions={
          <Can permission="inventory.write">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>Novo material</Button>
          </Can>
        }
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-steel-100 p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
            <Input type="search" className="pl-9" placeholder="Buscar por SKU ou descrição" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar materiais" />
          </div>
          <ScanButton onRead={(v) => setSearch(v)} label="Ler etiqueta" />
          <Select className="w-56" value={category} onChange={(e) => setCategory(e.target.value as MaterialCategory | '')} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {(Object.keys(MATERIAL_CATEGORY) as MaterialCategory[]).map((c) => <option key={c} value={c}>{MATERIAL_CATEGORY[c]}</option>)}
          </Select>
        </div>
        <AdminBar rows={rows} selection={sel} filename="materiais" itemLabel="material(is)" table="materials"
          invalidate={[['materials'], ['stock-alerts'], ['movements']]} />
        <QueryState isLoading={materials.isLoading} error={materials.error} isEmpty={!rows.length} emptyTitle="Nenhum material encontrado">
          <Table
            caption="Materiais"
            head={
              <>
                {sel.head}
                <th className="th">SKU</th>
                <th className="th">Descrição</th>
                <th className="th">Categoria</th>
                <th className="th text-right">Saldo</th>
                <th className="th text-right">Mínimo</th>
                <th className="th">Local</th>
                <th className="th sticky right-0 bg-white text-right">Ações</th>
              </>
            }
          >
            {rows.map((m) => {
              const low = m.min_stock > 0 && m.current_stock <= m.min_stock;
              const critical = low && (m.current_stock === 0 || m.current_stock <= m.min_stock * 0.5);
              return (
                <tr key={m.id} className={!m.active ? 'text-steel-400' : ''}>
                  {sel.cell(m.id, m.sku)}
                  <td className="td code">{m.sku}</td>
                  <td className="td font-medium">
                    {m.name}
                    {!m.active && <span className="ml-2"><Badge tone="neutral">Desativado</Badge></span>}
                  </td>
                  <td className="td text-steel-600">{MATERIAL_CATEGORY[m.category]}</td>
                  <td className="td text-right tabular-nums">
                    <span className={critical ? 'font-semibold text-red-700' : low ? 'font-semibold text-amber-700' : ''}>
                      {formatNumber(m.current_stock, m.unit === 'un' || m.unit === 'cj' || m.unit === 'pc' ? 0 : 1)} {m.unit}
                    </span>
                    {low && <span className="ml-2"><Badge tone={critical ? 'danger' : 'warning'}>{critical ? 'Crítico' : 'Baixo'}</Badge></span>}
                  </td>
                  <td className="td text-right tabular-nums text-steel-500">{formatNumber(m.min_stock)}</td>
                  <td className="td text-steel-600">{m.location ?? '—'}</td>
                  <td className="td sticky right-0 bg-white">
                    <div className="flex justify-end gap-1">
                      <Can permission="inventory.write">
                        {m.active ? (
                          <>
                            <Button size="sm" variant="secondary" icon={<ArrowDownToLine className="h-3.5 w-3.5" aria-hidden />} onClick={() => setMoving({ material: m, kind: 'ENTRADA' })}>Entrada</Button>
                            <Button size="sm" variant="secondary" icon={<ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden />} onClick={() => setMoving({ material: m, kind: 'SAIDA' })}>Saída</Button>
                            <Button size="sm" variant="ghost" icon={<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />} onClick={() => setMoving({ material: m, kind: 'AJUSTE' })} aria-label={`Ajustar ${m.sku}`} />
                            <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(m)} aria-label={`Editar ${m.sku}`} />
                            <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5 text-red-600" aria-hidden />} onClick={() => setRemoving(m)} aria-label={`Remover ${m.sku}`} />
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="secondary" icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />} loading={reactivate.isPending && reactivate.variables?.id === m.id} onClick={() => reactivate.mutate(m)}>Reativar</Button>
                            <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5 text-red-600" aria-hidden />} onClick={() => setRemoving(m)} aria-label={`Remover ${m.sku}`} />
                          </>
                        )}
                      </Can>
                      <Button size="sm" variant="ghost" icon={<History className="h-3.5 w-3.5" aria-hidden />} onClick={() => setHistory(m)} aria-label={`Histórico de ${m.sku}`} data-principal />
                    </div>
                  </td>
                </tr>
              );
            })}
          </Table>
        </QueryState>
      </Card>

      {creating && <MaterialModal onClose={() => setCreating(false)} />}
      {editing && <MaterialModal material={editing} onClose={() => setEditing(null)} />}
      {moving && <MovementModal material={moving.material} kind={moving.kind} onClose={() => setMoving(null)} />}
      {history && <HistoryModal material={history} onClose={() => setHistory(null)} />}
      {removing && <RemoveModal material={removing} onClose={() => setRemoving(null)} />}
    </>
  );
}

function RemoveModal({ material, onClose }: { material: Material; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: async (modo: 'EXCLUIR' | 'DESATIVAR') =>
      unwrap(await supabase.rpc('remove_material', { p_material_id: material.id, p_modo: modo })) as string,
    onSuccess: (result) => {
      toast.success(result === 'EXCLUIDO'
        ? 'Material excluído definitivamente.'
        : 'Material desativado. Você pode reativá-lo depois.');
      void qc.invalidateQueries({ queryKey: ['materials'] });
      void qc.invalidateQueries({ queryKey: ['stock-alerts'] });
      void qc.invalidateQueries({ queryKey: ['movements', material.id] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title="Remover material" description={`${material.sku} · ${material.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button variant="secondary" loading={remove.isPending && remove.variables === 'DESATIVAR'} disabled={remove.isPending} onClick={() => remove.mutate('DESATIVAR')}>Só desativar</Button>
          <Button variant="danger" loading={remove.isPending && remove.variables === 'EXCLUIR'} disabled={remove.isPending} onClick={() => remove.mutate('EXCLUIR')}>Excluir definitivamente</Button>
        </>
      }>
      <div className="space-y-3 text-sm text-steel-700">
        {remove.error && <Alert tone="error">{remove.error.message}</Alert>}
        <p><strong>Excluir definitivamente</strong> apaga o material da lista junto com todo o histórico dele (entradas, saídas, ajustes e itens de requisição). Não dá para desfazer. A exclusão fica registrada na auditoria.</p>
        <p>Materiais com histórico só podem ser excluídos por administradores, e os custos de ordens de produção que usaram esse material deixam de contá-lo.</p>
        <p><strong>Só desativar</strong> tira o material das operações, mas mantém o histórico. Dá para reativar depois.</p>
        {material.current_stock > 0 && (
          <Alert tone="warning">Saldo atual: {formatNumber(material.current_stock, 1)} {material.unit}. Esse saldo também será apagado.</Alert>
        )}
      </div>
    </Modal>
  );
}

type MaterialForm = z.input<typeof materialSchema>;

function MaterialModal({ material, onClose }: { material?: Material; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const editing = !!material;
  const { register, handleSubmit, formState: { errors } } = useForm<MaterialForm>({
    resolver: zodResolver(materialSchema),
    defaultValues: material
      ? {
          sku: material.sku, name: material.name, category: material.category, unit: material.unit as MaterialForm['unit'],
          min_stock: material.min_stock, unit_cost: material.unit_cost ?? 0,
          location: material.location ?? '', supplier: material.supplier ?? '',
        }
      : { category: 'MATERIA_PRIMA', unit: 'kg', min_stock: 0, unit_cost: 0 },
  });
  const save = useMutation({
    mutationFn: async (data: MaterialForm) => {
      const v = materialSchema.parse(data);
      const fields = { ...v, location: v.location || null, supplier: v.supplier || null };
      if (material) {
        // SKU é fixo; o saldo só muda por movimentação.
        const { sku: _sku, ...rest } = fields;
        unwrap(await supabase.from('materials').update(rest).eq('id', material.id));
      } else {
        unwrap(await supabase.from('materials').insert(fields));
      }
    },
    onSuccess: () => {
      toast.success(editing ? 'Cadastro do material atualizado.' : 'Material cadastrado com saldo zero. Lance a entrada inicial.');
      void qc.invalidateQueries({ queryKey: ['materials'] });
      void qc.invalidateQueries({ queryKey: ['stock-alerts'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar material' : 'Novo material'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="mat-form" loading={save.isPending}>{editing ? 'Salvar' : 'Cadastrar'}</Button></>}>
      <form id="mat-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        {editing && material.current_stock > 0 && (
          <Alert tone="info" className="sm:col-span-2">Saldo atual: {formatNumber(material.current_stock, 1)} {material.unit}. Mudar a unidade não converte o saldo.</Alert>
        )}
        <Field label="SKU" error={errors.sku?.message} required hint={editing ? 'O código não pode ser alterado.' : undefined}>
          <Input className="uppercase" readOnly={editing} {...register('sku')} />
        </Field>
        <Field label="Categoria" required>
          <Select {...register('category')}>
            {(Object.keys(MATERIAL_CATEGORY) as MaterialCategory[]).map((c) => <option key={c} value={c}>{MATERIAL_CATEGORY[c]}</option>)}
          </Select>
        </Field>
        <Field label="Descrição" error={errors.name?.message} required className="sm:col-span-2"><Input {...register('name')} /></Field>
        <Field label="Unidade" required>
          <Select {...register('unit')}>
            {['un', 'kg', 'm', 'm2', 'l', 'cj', 'pc'].map((u) => <option key={u} value={u}>{u}</option>)}
          </Select>
        </Field>
        <Field label="Estoque mínimo" error={errors.min_stock?.message} hint="Abaixo disso, gera alerta de reposição."><Input type="number" min={0} step="any" {...register('min_stock')} /></Field>
        <Field label="Custo unitário (R$)" error={errors.unit_cost?.message} hint="Usado no centro de custos das OPs."><Input type="number" min={0} step="0.0001" {...register('unit_cost')} /></Field>
        <Field label="Localização"><Input placeholder="Almox. 1 / R01" {...register('location')} /></Field>
        <Field label="Fornecedor"><Input {...register('supplier')} /></Field>
      </form>
    </Modal>
  );
}

type MovementForm = z.input<typeof movementSchema>;
const KIND_COPY: Record<MovementKind, { title: string; hint: string }> = {
  ENTRADA: { title: 'Registrar entrada', hint: 'Recebimento de compra, devolução ou produção interna.' },
  SAIDA: { title: 'Registrar saída', hint: 'Consumo em OP, envio para cliente ou descarte.' },
  AJUSTE: { title: 'Ajuste de inventário', hint: 'Use valor positivo para acrescentar e negativo para reduzir o saldo.' },
};

function MovementModal({ material, kind, onClose }: { material: Material; kind: MovementKind; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<MovementForm>({ resolver: zodResolver(movementSchema), defaultValues: { kind } });
  const save = useMutation({
    mutationFn: async (data: MovementForm) => {
      const v = movementSchema.parse(data);
      unwrap(await supabase.from('stock_movements').insert({ material_id: material.id, ...v, reference: v.reference || null }));
    },
    onSuccess: () => {
      toast.success('Movimentação registrada.');
      void qc.invalidateQueries({ queryKey: ['materials'] });
      void qc.invalidateQueries({ queryKey: ['stock-alerts'] });
      void qc.invalidateQueries({ queryKey: ['movements', material.id] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={KIND_COPY[kind].title} description={`${material.sku} · ${material.name} — saldo atual ${formatNumber(material.current_stock, 1)} ${material.unit}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="mov-form" loading={save.isPending}>Confirmar</Button></>}>
      <form id="mov-form" className="space-y-4" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        {kind === 'SAIDA' && material.current_stock <= 0 && (
          <Alert tone="warning">Este material está com saldo zero. Lance uma entrada antes de registrar a saída.</Alert>
        )}
        <input type="hidden" {...register('kind')} />
        <Field label={`Quantidade (${material.unit})`} error={errors.quantity?.message} hint={KIND_COPY[kind].hint} required>
          <Input type="number" step="any" {...register('quantity')} />
        </Field>
        <Field label="Motivo" error={errors.reason?.message} required><Input {...register('reason')} /></Field>
        <Field label="Referência" hint="NF, OP, requisição…"><Input {...register('reference')} /></Field>
      </form>
    </Modal>
  );
}

const KIND_TONE = { ENTRADA: 'success', SAIDA: 'accent', AJUSTE: 'info' } as const;

const KIND_LABEL: Record<MovementKind, string> = { ENTRADA: 'Entrada', SAIDA: 'Saída', AJUSTE: 'Ajuste' };

type HistoryAction =
  | { type: 'reverse'; mv: StockMovement }
  | { type: 'edit'; mv: StockMovement }
  | { type: 'delete'; mv: StockMovement };

function HistoryModal({ material, onClose }: { material: Material; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<MovementKind | ''>('');
  const [action, setAction] = useState<HistoryAction | null>(null);
  const [reason, setReason] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reference, setReference] = useState('');

  const movements = useQuery({
    queryKey: ['movements', material.id],
    queryFn: async () =>
      unwrap(await supabase.from('stock_movements').select('*').eq('material_id', material.id)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1000)) as StockMovement[],
  });

  const reversedIds = useMemo(
    () => new Set((movements.data ?? []).map((m) => m.reverses_id).filter((x): x is number => x != null)),
    [movements.data],
  );

  const rows = useMemo(() => {
    const start = from ? new Date(`${from}T00:00:00`) : null;
    const end = to ? new Date(`${to}T23:59:59.999`) : null;
    return (movements.data ?? []).filter((m) => {
      const d = new Date(m.created_at);
      return (!kind || m.kind === kind) && (!start || d >= start) && (!end || d <= end);
    });
  }, [movements.data, from, to, kind]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['movements', material.id] });
    void qc.invalidateQueries({ queryKey: ['materials'] });
    void qc.invalidateQueries({ queryKey: ['stock-alerts'] });
  };

  const run = useMutation({
    mutationFn: async (a: HistoryAction) => {
      if (a.type === 'reverse') {
        unwrap(await supabase.rpc('reverse_stock_movement', { p_movement_id: a.mv.id, p_reason: reason.trim() || null }));
      } else if (a.type === 'edit') {
        const q = lerNumeroBr(quantity);
        if (!Number.isFinite(q)) throw new Error('Informe uma quantidade válida.');
        unwrap(await supabase.rpc('update_stock_movement', {
          p_movement_id: a.mv.id, p_quantity: q, p_reason: reason, p_reference: reference || null,
        }));
      } else {
        unwrap(await supabase.rpc('delete_stock_movement', { p_movement_id: a.mv.id }));
      }
      return a.type;
    },
    onSuccess: (type) => {
      toast.success(type === 'reverse' ? 'Lançamento estornado.' : type === 'edit' ? 'Lançamento corrigido e saldo recalculado.' : 'Lançamento excluído e saldo recalculado.');
      setAction(null);
      refresh();
    },
  });

  const open = (a: HistoryAction) => {
    run.reset();
    setAction(a);
    setReason(a.type === 'edit' ? a.mv.reason : '');
    setQuantity(a.type === 'edit' ? String(a.mv.quantity) : '');
    setReference(a.type === 'edit' ? a.mv.reference ?? '' : '');
  };

  const exportCsv = () => {
    const columns = [
      { key: 'created_at', label: 'Data', kind: 'datetime' as const },
      { key: 'tipo', label: 'Tipo' },
      { key: 'quantity', label: 'Quantidade', kind: 'number' as const },
      { key: 'balance_after', label: 'Saldo após', kind: 'number' as const },
      { key: 'unit', label: 'Unidade' },
      { key: 'reason', label: 'Motivo' },
      { key: 'reference', label: 'Referência' },
      { key: 'situacao', label: 'Situação' },
    ];
    const data = rows.map((m) => ({
      ...m,
      tipo: KIND_LABEL[m.kind],
      unit: material.unit,
      situacao: m.reverses_id ? `Estorno do #${m.reverses_id}` : reversedIds.has(m.id) ? 'Estornado' : '',
    }));
    downloadCsv(`historico-${material.sku}-${toIsoDate(new Date())}.csv`, toCsv(columns, data));
  };

  const actionTitle = action
    ? action.type === 'reverse' ? 'Estornar lançamento' : action.type === 'edit' ? 'Editar lançamento' : 'Excluir lançamento'
    : '';

  return (
    <Modal open onClose={onClose} size="lg" title="Histórico de movimentações" description={`${material.sku} · ${material.name} — saldo atual ${formatNumber(movements.data ? (movements.data[0]?.balance_after ?? 0) : material.current_stock, 1)} ${material.unit}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="De"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Até"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Tipo">
            <Select value={kind} onChange={(e) => setKind(e.target.value as MovementKind | '')}>
              <option value="">Todos</option>
              <option value="ENTRADA">Entrada</option>
              <option value="SAIDA">Saída</option>
              <option value="AJUSTE">Ajuste</option>
            </Select>
          </Field>
          <Button variant="secondary" icon={<Download className="h-4 w-4" aria-hidden />} disabled={!rows.length} onClick={exportCsv}>Exportar planilha</Button>
          {(from || to || kind) && <Button variant="ghost" onClick={() => { setFrom(''); setTo(''); setKind(''); }}>Limpar filtros</Button>}
        </div>

        {action && (
          <div className="space-y-3 rounded-md border border-steel-200 bg-steel-50 p-4">
            <p className="font-semibold text-steel-800">
              {actionTitle}{action.mv.id < 0 ? ' ainda não enviado' : ` #${action.mv.id}`} · {KIND_LABEL[action.mv.kind]} de {formatNumber(Math.abs(action.mv.quantity), 1)} {material.unit} em {formatDateTime(action.mv.created_at)}
            </p>
            {run.error && <Alert tone="error">{run.error.message}</Alert>}
            {action.type === 'reverse' && (
              <>
                <p className="text-sm text-steel-600">Cria um lançamento contrário que desfaz este. O original continua no histórico, marcado como estornado.</p>
                <Field label="Motivo do estorno" hint="Opcional."><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={action.mv.id < 0 ? 'Desfazer este lançamento' : `Estorno do lançamento #${action.mv.id}`} /></Field>
              </>
            )}
            {action.type === 'edit' && (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={`Quantidade (${material.unit})`} hint={action.mv.kind === 'AJUSTE' ? 'Positivo acrescenta, negativo reduz.' : 'Maior que zero.'}>
                  <Input type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                </Field>
                <Field label="Motivo"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <Field label="Referência"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
                <p className="text-xs text-steel-500 sm:col-span-3">O saldo de todo o histórico é recalculado. A correção fica registrada na auditoria.</p>
              </div>
            )}
            {action.type === 'delete' && (
              <p className="text-sm text-steel-600">Apaga este lançamento do histórico e recalcula o saldo. Não dá para desfazer; a exclusão fica registrada na auditoria.</p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAction(null)}>Cancelar</Button>
              <Button variant={action.type === 'delete' ? 'danger' : 'primary'} loading={run.isPending} onClick={() => run.mutate(action)}>
                {action.type === 'reverse' ? 'Estornar' : action.type === 'edit' ? 'Salvar correção' : 'Excluir lançamento'}
              </Button>
            </div>
          </div>
        )}

        <QueryState isLoading={movements.isLoading} error={movements.error} isEmpty={!rows.length} emptyTitle={movements.data?.length ? 'Nenhum lançamento nesse filtro' : 'Sem movimentações'}>
          <Table caption="Movimentações" head={<><th className="th">Data</th><th className="th">Tipo</th><th className="th text-right">Qtd.</th><th className="th text-right">Saldo</th><th className="th">Motivo / Ref.</th><th className="th text-right">Ações</th></>}>
            {rows.map((mv) => {
              const reversed = reversedIds.has(mv.id);
              return (
                <tr key={mv.id} className={reversed ? 'text-steel-400' : ''}>
                  <td className="td whitespace-nowrap text-xs">{formatDateTime(mv.created_at)}<p className="code text-steel-400">{mv.id < 0 ? 'a enviar' : `#${mv.id}`}</p></td>
                  <td className="td">
                    <Badge tone={KIND_TONE[mv.kind]}>{KIND_LABEL[mv.kind]}</Badge>
                    {mv.reverses_id && <p className="mt-1"><Badge tone="neutral">Estorno do #{mv.reverses_id}</Badge></p>}
                    {reversed && <p className="mt-1"><Badge tone="neutral">Estornado</Badge></p>}
                  </td>
                  <td className="td text-right tabular-nums">{mv.kind === 'SAIDA' ? '−' : mv.quantity > 0 ? '+' : ''}{formatNumber(Math.abs(mv.quantity), 1)}</td>
                  <td className="td text-right tabular-nums">{formatNumber(mv.balance_after, 1)}</td>
                  <td className="td"><p>{mv.reason}</p>{mv.reference && <p className="code text-xs text-steel-400">{mv.reference}</p>}</td>
                  <td className="td">
                    <div className="flex justify-end gap-1">
                      <Can permission="inventory.write">
                        {!mv.reverses_id && !reversed && (
                          <Button size="sm" variant="ghost" icon={<Undo2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => open({ type: 'reverse', mv })} aria-label={`Estornar lançamento ${mv.id}`} />
                        )}
                      </Can>
                      <Can permission="records.manage">
                        <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => open({ type: 'edit', mv })} aria-label={`Editar lançamento ${mv.id}`} />
                        <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5 text-red-600" aria-hidden />} onClick={() => open({ type: 'delete', mv })} aria-label={`Excluir lançamento ${mv.id}`} />
                      </Can>
                    </div>
                  </td>
                </tr>
              );
            })}
          </Table>
        </QueryState>
        <p className="text-xs text-steel-500">{rows.length} de {movements.data?.length ?? 0} lançamentos.</p>
      </div>
    </Modal>
  );
}
