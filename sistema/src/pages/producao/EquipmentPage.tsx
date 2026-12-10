import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, ClipboardPen, Info } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatNumber, relativeFromNow } from '@/lib/format';
import { EQUIPMENT_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { EquipmentOverview, EquipmentReading, EquipmentStatus } from '@/types/domain';
import { Card, PageHeader, StatusBadge } from '@/components/ui/Data';
import { AdminBar } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

const WINDOWS = [
  { hours: 8, label: '8 h' },
  { hours: 24, label: '24 h' },
  { hours: 168, label: '7 dias' },
];

export function EquipmentPage() {
  const [hours, setHours] = useState(24);
  const [selected, setSelected] = useState<string | null>(null);
  const [readingFor, setReadingFor] = useState<EquipmentOverview | null>(null);

  const overview = useQuery({
    queryKey: ['equipment-overview', hours],
    queryFn: async () => unwrap(await supabase.rpc('equipment_overview', { p_hours: hours })) as EquipmentOverview[],
    refetchInterval: 30_000,
  });
  const current = overview.data?.find((e) => e.equipment_id === (selected ?? overview.data?.[0]?.equipment_id));

  const readings = useQuery({
    queryKey: ['readings', current?.equipment_id, hours],
    enabled: !!current,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('equipment_readings')
          .select('id, recorded_at, status, cycles_per_min, heater_temp_c, vacuum_kpa, units_produced, units_rejected, source')
          .eq('equipment_id', current!.equipment_id)
          .gte('recorded_at', new Date(Date.now() - hours * 3600_000).toISOString())
          .order('recorded_at'),
      ) as EquipmentReading[],
  });

  const chartData = (readings.data ?? []).map((r) => ({
    t: new Date(r.recorded_at).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: hours > 24 ? '2-digit' : undefined }),
    ciclos: r.cycles_per_min,
    temperatura: r.heater_temp_c,
    produzidas: r.units_produced,
  }));

  return (
    <>
      <PageHeader
        eyebrow="Produção"
        title="Monitoramento de equipamentos"
        description="Termoformadoras e seladoras de blister: status, ritmo e qualidade no período."
        actions={
          <div className="flex rounded-md border border-steel-300 bg-white p-0.5" role="group" aria-label="Janela de tempo">
            {WINDOWS.map((w) => (
              <button key={w.hours} type="button" aria-pressed={hours === w.hours} onClick={() => setHours(w.hours)} className={`rounded px-3 py-1 text-sm ${hours === w.hours ? 'bg-steel-800 text-white' : 'text-steel-600 hover:bg-steel-100'}`}>
                {w.label}
              </button>
            ))}
          </div>
        }
      />

      <Alert tone="info" className="mb-6" title="Origem dos dados">
        As leituras podem ser lançadas manualmente ou recebidas de um gateway pela integração <code className="code">ingest-readings</code>. Quais variáveis
        acompanhar e a forma de coleta nas máquinas ainda precisam ser validadas com a Vacuum Center.
      </Alert>

      <Card className="mb-4"><AdminBar rows={overview.data?.map((e) => ({ ...e, id: e.equipment_id }))} filename="equipamentos" itemLabel="equipamento(s)" /></Card>
      <QueryState isLoading={overview.isLoading} error={overview.error} isEmpty={!overview.data?.length} emptyTitle="Nenhum equipamento cadastrado">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {overview.data?.map((e) => (
            <button
              key={e.equipment_id}
              type="button"
              onClick={() => setSelected(e.equipment_id)}
              aria-pressed={current?.equipment_id === e.equipment_id}
              className={`card p-4 text-left transition hover:border-steel-400 ${current?.equipment_id === e.equipment_id ? 'ring-2 ring-heat-400' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="code text-xs text-steel-500">{e.tag} · {e.kind === 'TERMOFORMADORA' ? 'Termoformadora' : 'Seladora de blister'}</p>
                  <p className="font-semibold text-steel-900">{e.name}</p>
                  <p className="text-xs text-steel-500">{e.location}</p>
                </div>
                <StatusBadge map={EQUIPMENT_STATUS} value={e.status} />
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
                <Metric label="Ciclos/min" value={formatNumber(e.avg_cycles_per_min, 1)} />
                <Metric label="Disponib." value={e.availability_pct === null ? '—' : `${formatNumber(e.availability_pct, 0)}%`} warn={(e.availability_pct ?? 100) < 85} />
                <Metric label="Refugo" value={e.reject_rate_pct === null ? '—' : `${formatNumber(e.reject_rate_pct, 1)}%`} warn={(e.reject_rate_pct ?? 0) > 2} />
              </dl>
              <p className="mt-3 flex items-center gap-1 text-xs text-steel-500">
                <Activity className="h-3 w-3" aria-hidden /> {formatNumber(e.units_produced)} peças · última leitura {relativeFromNow(e.last_reading_at)}
              </p>
            </button>
          ))}
        </div>
      </QueryState>

      {current && (
        <Card
          className="mt-6"
          title={`${current.tag} — ${current.name}`}
          actions={
            <Can permission="equipment.write">
              <Button size="sm" variant="secondary" icon={<ClipboardPen className="h-3.5 w-3.5" aria-hidden />} onClick={() => setReadingFor(current)}>
                Lançar leitura
              </Button>
            </Can>
          }
        >
          <QueryState isLoading={readings.isLoading} error={readings.error} isEmpty={!chartData.length} emptyTitle="Sem leituras no período">
            <div className="h-72 p-4" role="img" aria-label={`Gráfico de ciclos por minuto e temperatura de ${current.name}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#e6eaf0" vertical={false} />
                  <XAxis dataKey="t" tick={{ fontSize: 11, fill: '#536a8a' }} minTickGap={32} />
                  <YAxis yAxisId="l" tick={{ fontSize: 11, fill: '#536a8a' }} width={36} />
                  <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11, fill: '#536a8a' }} width={40} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line yAxisId="l" type="monotone" dataKey="ciclos" name="Ciclos/min" stroke="#1e3a5f" strokeWidth={2} dot={false} />
                  <Line yAxisId="r" type="monotone" dataKey="temperatura" name="Temp. aquecimento (°C)" stroke="#f07a0b" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="flex items-center gap-1 border-t border-steel-100 px-4 py-2 text-xs text-steel-500">
              <Info className="h-3 w-3" aria-hidden /> {readings.data?.length} leituras · fontes: {[...new Set(readings.data?.map((r) => (r.source === 'manual' ? 'manual' : 'integração')))].join(', ')}
            </p>
          </QueryState>
        </Card>
      )}

      {readingFor && <ReadingModal equipment={readingFor} onClose={() => setReadingFor(null)} />}
    </>
  );
}

function Metric({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-md bg-steel-50 px-2 py-2">
      <dt className="text-[11px] uppercase tracking-wide text-steel-500">{label}</dt>
      <dd className={`mt-0.5 text-base font-semibold tabular-nums ${warn ? 'text-heat-700' : 'text-steel-900'}`}>{value}</dd>
    </div>
  );
}

type ReadingForm = { status: EquipmentStatus; cycles_per_min: string; heater_temp_c: string; vacuum_kpa: string; units_produced: string; units_rejected: string };

function ReadingModal({ equipment, onClose }: { equipment: EquipmentOverview; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { access } = useAuth();
  const { register, handleSubmit } = useForm<ReadingForm>({ defaultValues: { status: equipment.status, units_produced: '0', units_rejected: '0' } });
  const num = (v: string) => (v === '' ? null : Number(v.replace(',', '.')));

  const save = useMutation({
    mutationFn: async (f: ReadingForm) => {
      const produced = Number(f.units_produced || 0);
      const rejected = Number(f.units_rejected || 0);
      if (rejected > produced) throw new Error('Peças refugadas não podem exceder as produzidas.');
      unwrap(
        await supabase.from('equipment_readings').insert({
          equipment_id: equipment.equipment_id,
          status: f.status,
          cycles_per_min: num(f.cycles_per_min),
          heater_temp_c: num(f.heater_temp_c),
          vacuum_kpa: num(f.vacuum_kpa),
          units_produced: produced,
          units_rejected: rejected,
          source: 'manual',
          created_by: access!.profile.id,
        }),
      );
    },
    onSuccess: () => {
      toast.success('Leitura registrada.');
      void qc.invalidateQueries({ queryKey: ['equipment-overview'] });
      void qc.invalidateQueries({ queryKey: ['readings'] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Lançar leitura manual"
      description={`${equipment.tag} — ${equipment.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="reading-form" loading={save.isPending}>Registrar</Button>
        </>
      }
    >
      <form id="reading-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((f) => save.mutate(f))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Status" className="sm:col-span-2">
          <Select {...register('status')}>
            {(Object.keys(EQUIPMENT_STATUS) as EquipmentStatus[]).map((s) => <option key={s} value={s}>{EQUIPMENT_STATUS[s].label}</option>)}
          </Select>
        </Field>
        <Field label="Ciclos por minuto"><Input inputMode="decimal" {...register('cycles_per_min')} /></Field>
        <Field label="Temp. aquecimento (°C)"><Input inputMode="decimal" {...register('heater_temp_c')} /></Field>
        <Field label="Vácuo (kPa, manométrico)" hint="Ex.: −85"><Input inputMode="decimal" {...register('vacuum_kpa')} /></Field>
        <div />
        <Field label="Peças produzidas"><Input type="number" min={0} {...register('units_produced')} /></Field>
        <Field label="Peças refugadas"><Input type="number" min={0} {...register('units_rejected')} /></Field>
      </form>
    </Modal>
  );
}
