import { useBuscaDaUrl } from '@/lib/useBuscaDaUrl';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { MapPin, Plus, Search } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { codeSchema } from '@/lib/validation';
import { formatDate, formatDateTime, toIsoDate } from '@/lib/format';
import { TOOL_STATUS } from '@/lib/labels';
import { Can } from '@/auth/guards';
import type { Customer, MachineModel, ToolKind, ToolStatus, Tooling } from '@/types/domain';
import { Card, PageHeader, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

const KIND_LABEL: Record<ToolKind, string> = { MOLDE: 'Molde', FERRAMENTA: 'Ferramenta', DISPOSITIVO: 'Dispositivo' };

export function ToolingPage() {
  const [search, setSearch] = useBuscaDaUrl();
  const [status, setStatus] = useState<ToolStatus | ''>('');
  const [creating, setCreating] = useState(false);
  const [moving, setMoving] = useState<Tooling | null>(null);

  const tooling = useQuery({
    queryKey: ['tooling'],
    queryFn: async () => unwrap(await supabase.from('tooling').select('*, customers(name), machine_models(name)').order('code')) as Tooling[],
  });

  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (tooling.data ?? []).filter(
      (x) =>
        (!status || x.status === status) &&
        (!t || x.code.toLowerCase().includes(t) || x.description.toLowerCase().includes(t) || x.customers?.name.toLowerCase().includes(t)),
    );
  }, [tooling.data, search, status]);

  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Estoque e Ferramental"
        title="Moldes e ferramental"
        description="Localização e situação dos moldes e ferramentas fabricados ou mantidos para clientes."
        actions={<Can permission="molds.write"><Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>Novo item</Button></Can>}
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-steel-100 p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
            <Input type="search" className="pl-9" placeholder="Código, descrição ou cliente" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar ferramental" />
          </div>
          <Select className="w-52" value={status} onChange={(e) => setStatus(e.target.value as ToolStatus | '')} aria-label="Status">
            <option value="">Todos os status</option>
            {(Object.keys(TOOL_STATUS) as ToolStatus[]).map((s) => <option key={s} value={s}>{TOOL_STATUS[s].label}</option>)}
          </Select>
        </div>
        <QueryState isLoading={tooling.isLoading} error={tooling.error} isEmpty={!rows.length} emptyTitle="Nenhum item encontrado">
          <AdminBar rows={rows} selection={sel} filename="ferramental" itemLabel="item(ns)" table="tooling" invalidate={[['tooling']]} />
          <Table caption="Moldes e ferramental" head={<>{sel.head}<th className="th">Código</th><th className="th">Descrição</th><th className="th">Cliente</th><th className="th">Localização</th><th className="th">Status</th><th className="th text-right">Ações</th></>}>
            {rows.map((t) => (
              <tr key={t.id}>{sel.cell(t.id)}
                <td className="td code font-medium">{t.code}</td>
                <td className="td">
                  <p className="font-medium">{t.description}</p>
                  <p className="text-xs text-steel-500">{KIND_LABEL[t.kind]}{t.cavities ? ` · ${t.cavities} cavidades` : ''}{t.machine_models ? ` · ${t.machine_models.name}` : ''}</p>
                </td>
                <td className="td text-steel-600">{t.customers?.name ?? 'Próprio'}</td>
                <td className="td"><span className="inline-flex items-center gap-1 text-steel-700"><MapPin className="h-3.5 w-3.5 text-steel-400" aria-hidden />{t.location}</span></td>
                <td className="td"><StatusBadge map={TOOL_STATUS} value={t.status} /></td>
                <td className="td text-right">
                  <Button size="sm" variant="secondary" onClick={() => setMoving(t)} data-principal>Detalhes</Button>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {creating && <ToolingModal onClose={() => setCreating(false)} />}
      {moving && <MoveModal tool={moving} onClose={() => setMoving(null)} />}
    </>
  );
}

type ToolForm = { code: string; description: string; kind: ToolKind; customer_id: string; machine_model_id: string; status: ToolStatus; location: string; material: string; cavities: string; notes: string };

function ToolingModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, setError, formState: { errors } } = useForm<ToolForm>({ defaultValues: { kind: 'MOLDE', status: 'EM_FABRICACAO', location: 'Ferramentaria' } });
  const options = useQuery({
    queryKey: ['tooling-options'],
    queryFn: async () => {
      const [c, m] = await Promise.all([
        supabase.from('customers').select('id, name').order('name'),
        supabase.from('machine_models').select('id, name').order('name'),
      ]);
      return { customers: unwrap(c) as Pick<Customer, 'id' | 'name'>[], models: unwrap(m) as Pick<MachineModel, 'id' | 'name'>[] };
    },
  });
  const save = useMutation({
    mutationFn: async (f: ToolForm) => {
      unwrap(
        await supabase.from('tooling').insert({
          code: codeSchema.parse(f.code),
          description: f.description.trim(),
          kind: f.kind,
          customer_id: f.customer_id || null,
          machine_model_id: f.machine_model_id || null,
          status: f.status,
          location: f.location.trim(),
          material: f.material.trim() || null,
          cavities: f.cavities ? Number(f.cavities) : null,
          notes: f.notes.trim() || null,
        }),
      );
    },
    onSuccess: () => {
      toast.success('Item cadastrado.');
      void qc.invalidateQueries({ queryKey: ['tooling'] });
      onClose();
    },
  });

  const submit = (f: ToolForm) => {
    const code = codeSchema.safeParse(f.code);
    if (!code.success) return setError('code', { message: code.error.issues[0].message });
    if (f.description.trim().length < 3) return setError('description', { message: 'Informe a descrição.' });
    save.mutate(f);
  };

  return (
    <Modal open onClose={onClose} title="Novo molde ou ferramenta" size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="tool-form" loading={save.isPending}>Cadastrar</Button></>}>
      <form id="tool-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit(submit)}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Código" error={errors.code?.message} required><Input className="uppercase" placeholder="MD-0104" {...register('code')} /></Field>
        <Field label="Tipo"><Select {...register('kind')}>{(Object.keys(KIND_LABEL) as ToolKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select></Field>
        <Field label="Descrição" error={errors.description?.message} required className="sm:col-span-2"><Input {...register('description')} /></Field>
        <Field label="Cliente (proprietário)"><Select {...register('customer_id')}><option value="">Próprio</option>{options.data?.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Máquina compatível"><Select {...register('machine_model_id')}><option value="">—</option>{options.data?.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
        <Field label="Status"><Select {...register('status')}>{(Object.keys(TOOL_STATUS) as ToolStatus[]).map((s) => <option key={s} value={s}>{TOOL_STATUS[s].label}</option>)}</Select></Field>
        <Field label="Localização" required><Input {...register('location', { required: true })} /></Field>
        <Field label="Material"><Input placeholder="Alumínio, aço…" {...register('material')} /></Field>
        <Field label="Cavidades"><Input type="number" min={1} {...register('cavities')} /></Field>
        <Field label="Observações" className="sm:col-span-2"><Textarea {...register('notes')} /></Field>
      </form>
    </Modal>
  );
}

function MoveModal({ tool, onClose }: { tool: Tooling; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [location, setLocation] = useState(tool.location);
  const [status, setStatus] = useState<ToolStatus>(tool.status);

  const history = useQuery({
    queryKey: ['tooling-history', tool.id],
    queryFn: async () =>
      unwrap(await supabase.from('tooling_movements').select('*').eq('tooling_id', tool.id).order('created_at', { ascending: false }).limit(30)) as {
        id: number; from_location: string | null; to_location: string | null; from_status: ToolStatus | null; to_status: ToolStatus | null; note: string | null; created_at: string;
      }[],
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!location.trim()) throw new Error('Informe a localização.');
      unwrap(
        await supabase
          .from('tooling')
          .update({ location: location.trim(), status, last_maintenance_at: status === 'DISPONIVEL' && tool.status === 'EM_MANUTENCAO' ? toIsoDate(new Date()) : tool.last_maintenance_at })
          .eq('id', tool.id)
          .select('id'),
      );
    },
    onSuccess: () => {
      toast.success('Localização/status atualizados.');
      void qc.invalidateQueries({ queryKey: ['tooling'] });
      onClose();
    },
  });
  const changed = location.trim() !== tool.location || status !== tool.status;

  return (
    <Modal open onClose={onClose} size="lg" title={`${tool.code} — ${tool.description}`} description={`Última manutenção: ${formatDate(tool.last_maintenance_at)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Fechar</Button><Can permission="molds.write"><Button disabled={!changed} loading={save.isPending} onClick={() => save.mutate()}>Registrar movimentação</Button></Can></>}>
      <div className="space-y-5">
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Can permission="molds.write">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nova localização"><Input value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
            <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value as ToolStatus)}>{(Object.keys(TOOL_STATUS) as ToolStatus[]).map((s) => <option key={s} value={s}>{TOOL_STATUS[s].label}</option>)}</Select></Field>
          </div>
        </Can>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Rastreabilidade</h3>
          <QueryState isLoading={history.isLoading} error={history.error} isEmpty={!history.data?.length} emptyTitle="Sem movimentações">
            <ul className="divide-y divide-steel-100 rounded-md border border-steel-100 text-sm">
              {history.data?.map((h) => (
                <li key={h.id} className="px-3 py-2">
                  <p>
                    {h.from_location && h.from_location !== h.to_location ? `${h.from_location} → ` : ''}<strong>{h.to_location}</strong>
                    {h.to_status && <> · {h.from_status && h.from_status !== h.to_status ? `${TOOL_STATUS[h.from_status].label} → ` : ''}{TOOL_STATUS[h.to_status].label}</>}
                  </p>
                  <p className="text-xs text-steel-500">{formatDateTime(h.created_at)}{h.note ? ` · ${h.note}` : ''}</p>
                </li>
              ))}
            </ul>
          </QueryState>
        </div>
      </div>
    </Modal>
  );
}
