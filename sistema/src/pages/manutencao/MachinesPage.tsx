import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { codeSchema } from '@/lib/validation';
import { formatDate, formatNumber, lerNumeroBr } from '@/lib/format';
import { MACHINE_CATEGORY, MAINTENANCE_STATUS } from '@/lib/labels';
import { Can } from '@/auth/guards';
import { useAuth } from '@/auth/AuthProvider';
import type { Customer, CustomerMachine, MachineCategory, MachineModel, MaintenanceOrder } from '@/types/domain';
import { Badge, Card, DescriptionList, PageHeader, StatusBadge, Table, Tabs } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function MachinesPage() {
  const [tab, setTab] = useState<'models' | 'installed'>(() => (new URLSearchParams(window.location.search).get('aba') === 'instaladas' ? 'installed' : 'models'));
  return (
    <>
      <PageHeader eyebrow="Manutenção e Suporte" title="Fichas técnicas" description="Catálogo de modelos (automáticas, semiautomáticas e seladoras) e o histórico de cada máquina instalada em cliente." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'models', label: 'Modelos' }, { id: 'installed', label: 'Parque instalado' }]} />
      <div className="mt-4">{tab === 'models' ? <ModelsTab /> : <InstalledTab />}</div>
    </>
  );
}

function ModelsTab() {
  const [category, setCategory] = useState<MachineCategory | ''>('');
  const [open, setOpen] = useState<MachineModel | 'new' | null>(null);
  const models = useQuery({
    queryKey: ['machine-models'],
    queryFn: async () => unwrap(await supabase.from('machine_models').select('*').order('category').order('code')) as MachineModel[],
  });
  const rows = (models.data ?? []).filter((m) => !category || m.category === category);
  const selM = useSelection(rows);

  return (
    <Card
      title={
        <div className="flex gap-1" role="group" aria-label="Categoria">
          {(['', 'AUTOMATICA', 'SEMIAUTOMATICA', 'SELADORA'] as const).map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`rounded px-2.5 py-1 text-xs font-medium ${category === c ? 'bg-steel-800 text-white' : 'bg-steel-100 text-steel-700'}`}>
              {c ? MACHINE_CATEGORY[c] : 'Todas'}
            </button>
          ))}
        </div>
      }
      actions={<Can permission="machines.write"><Button size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => setOpen('new')}>Novo modelo</Button></Can>}
    >
      <AdminBar rows={rows} selection={selM} filename="modelos-maquina" itemLabel="modelo(s)" table="machine_models" invalidate={[['machine-models']]} />
      <QueryState isLoading={models.isLoading} error={models.error} isEmpty={!rows.length} emptyTitle="Nenhum modelo cadastrado">
        <div className="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((m) => (
            <div key={m.id} className="relative">
            {selM.enabled && (
              <input type="checkbox" className="absolute bottom-3 right-3 z-10 h-4 w-4" checked={selM.isSelected(m.id)}
                onChange={() => selM.toggle(m.id)} aria-label={`Selecionar ${m.code}`} />
            )}
            <button type="button" onClick={() => setOpen(m)} className={`w-full rounded-lg border p-4 text-left transition hover:border-steel-400 hover:shadow-sm ${selM.isSelected(m.id) ? 'border-red-300 bg-red-50/50' : 'border-steel-200'}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="code text-xs text-steel-500">{m.code}</p>
                <Badge tone={m.category === 'SELADORA' ? 'accent' : m.category === 'AUTOMATICA' ? 'info' : 'neutral'}>{MACHINE_CATEGORY[m.category]}</Badge>
              </div>
              <p className="mt-1 font-semibold text-steel-900">{m.name}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div><dt className="text-steel-500">Área de formação</dt><dd className="font-medium">{m.forming_area_mm ?? '—'} mm</dd></div>
                <div><dt className="text-steel-500">Espessura máx.</dt><dd className="font-medium">{m.max_sheet_thickness_mm ? `${formatNumber(m.max_sheet_thickness_mm, 2)} mm` : '—'}</dd></div>
                <div><dt className="text-steel-500">Ciclos nominais</dt><dd className="font-medium">{m.nominal_cycles_per_min ?? '—'}/min</dd></div>
                <div><dt className="text-steel-500">Potência</dt><dd className="font-medium">{m.power_kw ? `${m.power_kw} kW` : '—'}</dd></div>
              </dl>
              {!m.active && <p className="mt-2 text-xs font-medium text-steel-400">Fora de linha</p>}
            </button>
            </div>
          ))}
        </div>
      </QueryState>
      {open && <ModelModal model={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

type ModelForm = { code: string; name: string; category: MachineCategory; forming_area_mm: string; max_sheet_thickness_mm: string; nominal_cycles_per_min: string; power_kw: string; voltage: string; description: string; active: boolean };

function ModelModal({ model, onClose }: { model: MachineModel | null; onClose: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const { register, handleSubmit, setError, formState: { errors } } = useForm<ModelForm>({
    defaultValues: model
      ? { code: model.code, name: model.name, category: model.category, forming_area_mm: s(model.forming_area_mm), max_sheet_thickness_mm: s(model.max_sheet_thickness_mm), nominal_cycles_per_min: s(model.nominal_cycles_per_min), power_kw: s(model.power_kw), voltage: s(model.voltage), description: s(model.description), active: model.active }
      : { category: 'AUTOMATICA', active: true },
  });
  const n = (v: string) => (v.trim() === '' ? null : lerNumeroBr(v));
  const save = useMutation({
    mutationFn: async (f: ModelForm) => {
      const payload = {
        code: codeSchema.parse(f.code), name: f.name.trim(), category: f.category, forming_area_mm: f.forming_area_mm.trim() || null,
        max_sheet_thickness_mm: n(f.max_sheet_thickness_mm), nominal_cycles_per_min: n(f.nominal_cycles_per_min), power_kw: n(f.power_kw),
        voltage: f.voltage.trim() || null, description: f.description.trim() || null, active: f.active,
      };
      if (model) unwrap(await supabase.from('machine_models').update(payload).eq('id', model.id).select('id'));
      else unwrap(await supabase.from('machine_models').insert(payload));
    },
    onSuccess: () => { toast.success('Ficha técnica salva.'); void qc.invalidateQueries({ queryKey: ['machine-models'] }); onClose(); },
  });
  const submit = (f: ModelForm) => {
    const c = codeSchema.safeParse(f.code);
    if (!c.success) return setError('code', { message: c.error.issues[0].message });
    if (f.name.trim().length < 3) return setError('name', { message: 'Informe o nome do modelo.' });
    save.mutate(f);
  };

  return (
    <Modal open onClose={onClose} size="lg" title={model ? `${model.code} — ${model.name}` : 'Novo modelo'}
      footer={<><Button variant="secondary" onClick={onClose}>Fechar</Button><Can permission="machines.write"><Button type="submit" form="model-form" loading={save.isPending}>Salvar</Button></Can></>}>
      <form id="model-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit(submit)}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <fieldset className="contents" disabled={!can('machines.write')}>
          <Field label="Código" error={errors.code?.message} required><Input className="uppercase" {...register('code')} /></Field>
          <Field label="Categoria"><Select {...register('category')}>{(Object.keys(MACHINE_CATEGORY) as MachineCategory[]).map((c) => <option key={c} value={c}>{MACHINE_CATEGORY[c]}</option>)}</Select></Field>
          <Field label="Nome" error={errors.name?.message} required className="sm:col-span-2"><Input {...register('name')} /></Field>
          <Field label="Área de formação (mm)"><Input placeholder="650 x 450" {...register('forming_area_mm')} /></Field>
          <Field label="Espessura máx. de chapa (mm)"><Input inputMode="decimal" {...register('max_sheet_thickness_mm')} /></Field>
          <Field label="Ciclos nominais/min"><Input inputMode="decimal" {...register('nominal_cycles_per_min')} /></Field>
          <Field label="Potência (kW)"><Input inputMode="decimal" {...register('power_kw')} /></Field>
          <Field label="Tensão"><Input placeholder="380 V trifásico" {...register('voltage')} /></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="h-4 w-4 rounded" {...register('active')} /> Em linha</label>
          <Field label="Descrição técnica" className="sm:col-span-2"><Textarea rows={3} {...register('description')} /></Field>
        </fieldset>
      </form>
    </Modal>
  );
}

function InstalledTab() {
  const [selected, setSelected] = useState<CustomerMachine | null>(null);
  const [creating, setCreating] = useState(false);
  const machines = useQuery({
    queryKey: ['customer-machines'],
    queryFn: async () =>
      unwrap(await supabase.from('customer_machines').select('*, customers(name), machine_models(name, code, category)').order('serial_number')) as CustomerMachine[],
  });

  const sel = useSelection(machines.data);
  return (
    <Card title="Máquinas instaladas em clientes" actions={<Can permission="machines.write"><Button size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => setCreating(true)}>Registrar máquina</Button></Can>}>
      <QueryState isLoading={machines.isLoading} error={machines.error} isEmpty={!machines.data?.length} emptyTitle="Nenhuma máquina instalada registrada">
        <AdminBar rows={machines.data} selection={sel} filename="parque-instalado" itemLabel="máquina(s)" table="customer_machines" invalidate={[['customer-machines']]} />
          <Table caption="Parque instalado" head={<>{sel.head}<th className="th">Nº de série</th><th className="th">Modelo</th><th className="th">Cliente</th><th className="th">Instalação</th><th className="th">Garantia</th><th className="th" /></>}>
          {machines.data?.map((m) => {
            const inWarranty = m.warranty_until && new Date(m.warranty_until) >= new Date();
            return (
              <tr key={m.id}>{sel.cell(m.id)}
                <td className="td code font-medium">{m.serial_number}</td>
                <td className="td">{m.machine_models?.name}</td>
                <td className="td">{m.customers?.name}</td>
                <td className="td">{formatDate(m.installed_at)}</td>
                <td className="td">{m.warranty_until ? <Badge tone={inWarranty ? 'success' : 'neutral'}>{inWarranty ? `Até ${formatDate(m.warranty_until)}` : 'Vencida'}</Badge> : '—'}</td>
                <td className="td text-right"><Button size="sm" variant="secondary" onClick={() => setSelected(m)} data-principal>Histórico</Button></td>
              </tr>
            );
          })}
        </Table>
      </QueryState>
      {selected && <MachineHistoryModal machine={selected} onClose={() => setSelected(null)} />}
      {creating && <InstallModal onClose={() => setCreating(false)} />}
    </Card>
  );
}

function MachineHistoryModal({ machine, onClose }: { machine: CustomerMachine; onClose: () => void }) {
  const history = useQuery({
    queryKey: ['machine-history', machine.id],
    queryFn: async () => unwrap(await supabase.from('maintenance_orders').select('*').eq('customer_machine_id', machine.id).order('scheduled_for', { ascending: false })) as MaintenanceOrder[],
  });
  return (
    <Modal open onClose={onClose} size="lg" title={`Máquina ${machine.serial_number}`} description={`${machine.machine_models?.name} · ${machine.customers?.name}`}>
      <div className="space-y-5">
        <DescriptionList items={[
          { label: 'Instalação', value: formatDate(machine.installed_at) },
          { label: 'Garantia até', value: formatDate(machine.warranty_until) },
          { label: 'Intervalo de preventiva', value: `${machine.preventive_interval_days} dias` },
          { label: 'Local no cliente', value: machine.site_location },
        ]} />
        <div>
          <h3 className="mb-2 text-sm font-semibold">Histórico de manutenções</h3>
          <QueryState isLoading={history.isLoading} error={history.error} isEmpty={!history.data?.length} emptyTitle="Sem manutenções registradas">
            <ul className="divide-y divide-steel-100 rounded-md border border-steel-100">
              {history.data?.map((o) => (
                <li key={o.id} className="px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="code text-xs">{o.code}</span>
                    <Badge tone={o.kind === 'PREVENTIVA' ? 'info' : 'warning'}>{o.kind === 'PREVENTIVA' ? 'Preventiva' : 'Corretiva'}</Badge>
                    <StatusBadge map={MAINTENANCE_STATUS} value={o.status} />
                    <span className="text-xs text-steel-500">{formatDate(o.scheduled_for)}</span>
                  </div>
                  <p className="mt-1 text-steel-700">{o.description}</p>
                  {o.report && <p className="mt-1 text-xs text-steel-500">Laudo: {o.report}</p>}
                </li>
              ))}
            </ul>
          </QueryState>
        </div>
      </div>
    </Modal>
  );
}

type InstallForm = { serial_number: string; machine_model_id: string; customer_id: string; installed_at: string; warranty_until: string; preventive_interval_days: string; site_location: string };

function InstallModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<InstallForm>({ defaultValues: { preventive_interval_days: '180' } });
  const options = useQuery({
    queryKey: ['install-options'],
    queryFn: async () => {
      const [c, m] = await Promise.all([supabase.from('customers').select('id, name').order('name'), supabase.from('machine_models').select('id, name, code').order('code')]);
      return { customers: unwrap(c) as Pick<Customer, 'id' | 'name'>[], models: unwrap(m) as Pick<MachineModel, 'id' | 'name' | 'code'>[] };
    },
  });
  const save = useMutation({
    mutationFn: async (f: InstallForm) => {
      unwrap(await supabase.from('customer_machines').insert({
        serial_number: f.serial_number.trim().toUpperCase(), machine_model_id: f.machine_model_id, customer_id: f.customer_id,
        installed_at: f.installed_at || null, warranty_until: f.warranty_until || null,
        preventive_interval_days: Number(f.preventive_interval_days), site_location: f.site_location.trim() || null,
      }));
    },
    onSuccess: () => { toast.success('Máquina registrada no parque instalado.'); void qc.invalidateQueries({ queryKey: ['customer-machines'] }); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="Registrar máquina instalada" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="install-form" loading={save.isPending}>Registrar</Button></>}>
      <form id="install-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((f) => save.mutate(f))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Nº de série" error={errors.serial_number?.message} required className="sm:col-span-2"><Input className="uppercase" {...register('serial_number', { required: 'Informe o número de série.' })} /></Field>
        <Field label="Modelo" error={errors.machine_model_id?.message} required><Select {...register('machine_model_id', { required: 'Selecione o modelo.' })}><option value="">Selecione…</option>{options.data?.models.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}</Select></Field>
        <Field label="Cliente" error={errors.customer_id?.message} required><Select {...register('customer_id', { required: 'Selecione o cliente.' })}><option value="">Selecione…</option>{options.data?.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Data de instalação"><Input type="date" {...register('installed_at')} /></Field>
        <Field label="Garantia até"><Input type="date" {...register('warranty_until')} /></Field>
        <Field label="Intervalo de preventiva (dias)" hint="Entre 15 e 730."><Input type="number" min={15} max={730} {...register('preventive_interval_days')} /></Field>
        <Field label="Local no cliente"><Input {...register('site_location')} /></Field>
      </form>
    </Modal>
  );
}
