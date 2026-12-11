// Salário, tipo de contrato (CLT / CNPJ), jornada e o cálculo do valor da hora.
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency } from '@/lib/format';
import { calcularHora, DIAS_SEMANA, formatarCnpj, formatarHoras, type BasePagamento, type Remuneracao, type TipoContrato } from '@/lib/salario';
import { Field, Input } from '@/components/ui/Form';

export function useRemuneracoes(enabled: boolean) {
  return useQuery({
    queryKey: ['employee-compensation'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('list_employee_compensation')) as Remuneracao[],
  });
}

export interface JornadaForm {
  tipo: TipoContrato;
  base: BasePagamento;
  mensal: string;
  porHora: string;
  cnpj: string;
  entrada: string;
  saida: string;
  intervalo: string;
  dias: number[];
}

const valorTexto = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
/** Aceita "2.200,50", "2200,5" ou "2200.50". */
export const lerValor = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

export function jornadaInicial(r?: Remuneracao): JornadaForm {
  return {
    tipo: r?.contract_type ?? 'CLT',
    base: r?.pay_basis ?? 'MENSAL',
    mensal: valorTexto(r?.monthly_salary),
    porHora: valorTexto(r?.hourly_value),
    cnpj: formatarCnpj(r?.cnpj),
    entrada: r?.start_time?.slice(0, 5) ?? '08:00',
    saida: r?.end_time?.slice(0, 5) ?? '17:48',
    intervalo: String(r?.break_minutes ?? 60),
    dias: r?.work_days ?? [1, 2, 3, 4, 5],
  };
}

export async function salvarJornada(employeeId: string, f: JornadaForm) {
  unwrap(await supabase.rpc('set_employee_compensation', {
    p_employee_id: employeeId,
    p_contract_type: f.tipo,
    p_pay_basis: f.tipo === 'CLT' ? 'MENSAL' : f.base,
    p_monthly_salary: lerValor(f.mensal),
    p_hourly_value: lerValor(f.porHora),
    p_cnpj: f.tipo === 'CNPJ' ? f.cnpj || null : null,
    p_start_time: f.entrada,
    p_end_time: f.saida,
    p_break_minutes: Number(f.intervalo) || 0,
    p_work_days: f.dias,
  }));
}

/** Botões de escolha lado a lado (CLT / CNPJ, Mensal / Por hora). */
function Opcoes<T extends string>({ value, onChange, opcoes, rotulo }: { value: T; onChange: (v: T) => void; opcoes: { v: T; l: string }[]; rotulo: string }) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="grid grid-flow-col gap-1 rounded-lg bg-steel-100 p-1">
      {opcoes.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)}
          className={clsx('rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            value === o.v ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-600 hover:text-steel-900')}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export function SalarioJornadaCampos({ f, set }: { f: JornadaForm; set: (f: JornadaForm) => void }) {
  const up = <K extends keyof JornadaForm>(k: K, v: JornadaForm[K]) => set({ ...f, [k]: v });
  const base = f.tipo === 'CLT' ? 'MENSAL' : f.base;
  const c = calcularHora({
    tipo: f.tipo, base, mensal: lerValor(f.mensal), porHora: lerValor(f.porHora),
    entrada: f.entrada, saida: f.saida, intervalo: Number(f.intervalo) || 0, dias: f.dias,
  });
  const alternarDia = (n: number) =>
    up('dias', f.dias.includes(n) ? f.dias.filter((d) => d !== n) : [...f.dias, n].sort());

  return (
    <fieldset className="space-y-4 rounded-xl border border-steel-200 p-4">
      <legend className="px-1 text-sm font-semibold text-steel-900">Salário e jornada</legend>

      <div>
        <p className="label mb-1.5">Tipo de contrato</p>
        <Opcoes rotulo="Tipo de contrato" value={f.tipo} onChange={(v) => up('tipo', v)}
          opcoes={[{ v: 'CLT', l: 'CLT' }, { v: 'CNPJ', l: 'CNPJ (PJ)' }]} />
      </div>

      {f.tipo === 'CNPJ' && (
        <>
          <Field label="CNPJ" hint="Opcional. Só números ou no formato 00.000.000/0000-00.">
            <Input inputMode="numeric" value={f.cnpj} maxLength={18} placeholder="00.000.000/0000-00"
              onChange={(e) => up('cnpj', e.target.value)} onBlur={() => up('cnpj', formatarCnpj(f.cnpj))} />
          </Field>
          <div>
            <p className="label mb-1.5">Forma de pagamento</p>
            <Opcoes rotulo="Forma de pagamento" value={f.base} onChange={(v) => up('base', v)}
              opcoes={[{ v: 'MENSAL', l: 'Valor mensal' }, { v: 'HORA', l: 'Valor por hora' }]} />
          </div>
        </>
      )}

      {base === 'MENSAL'
        ? <Field label={f.tipo === 'CLT' ? 'Salário mensal (R$)' : 'Valor mensal do contrato (R$)'}>
            <Input inputMode="decimal" placeholder="Ex.: 2.500,00" value={f.mensal} onChange={(e) => up('mensal', e.target.value)} />
          </Field>
        : <Field label="Valor por hora (R$)">
            <Input inputMode="decimal" placeholder="Ex.: 45,00" value={f.porHora} onChange={(e) => up('porHora', e.target.value)} />
          </Field>}

      <div className="grid grid-cols-3 gap-3">
        <Field label="Entrada"><Input type="time" value={f.entrada} onChange={(e) => up('entrada', e.target.value)} /></Field>
        <Field label="Saída"><Input type="time" value={f.saida} onChange={(e) => up('saida', e.target.value)} /></Field>
        <Field label="Intervalo (min)"><Input type="number" min={0} max={600} step={5} value={f.intervalo} onChange={(e) => up('intervalo', e.target.value)} /></Field>
      </div>

      <div>
        <p className="label mb-1.5">Dias da semana</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana trabalhados">
          {DIAS_SEMANA.map((d) => {
            const on = f.dias.includes(d.n);
            return (
              <button key={d.n} type="button" aria-pressed={on} onClick={() => alternarDia(d.n)}
                className={clsx('h-9 min-w-12 rounded-full border px-3 text-sm font-medium transition-colors',
                  on ? 'border-steel-800 bg-steel-800 text-white' : 'border-steel-200 bg-white text-steel-600 hover:border-steel-300')}>
                {d.curto}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-lg bg-heat-50 p-3 text-sm sm:grid-cols-4" aria-live="polite">
        <Resumo r="Horas por dia" v={formatarHoras(c.dia)} />
        <Resumo r="Horas na semana" v={formatarHoras(c.semana)} />
        <Resumo r="Horas no mês" v={formatarHoras(c.mes)} />
        <Resumo r="Valor da hora" v={c.valorHora != null ? formatCurrency(c.valorHora) : '—'} forte />
        {base === 'HORA' && <p className="col-span-2 text-xs text-steel-600 sm:col-span-4">Estimativa no mês: <b>{c.valorMes != null ? formatCurrency(c.valorMes) : '—'}</b></p>}
        <p className="col-span-2 text-xs text-steel-500 sm:col-span-4">
          {f.tipo === 'CLT' ? 'CLT: horas no mês = horas na semana × 5 (44 h → 220 h).' : 'CNPJ: horas no mês = horas na semana × 4,33 semanas.'}
        </p>
      </div>
    </fieldset>
  );
}

function Resumo({ r, v, forte }: { r: string; v: string; forte?: boolean }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-steel-500">{r}</p>
      <p className={clsx('tabular-nums', forte ? 'text-base font-semibold text-heat-700' : 'font-medium text-steel-900')}>{v}</p>
    </div>
  );
}
