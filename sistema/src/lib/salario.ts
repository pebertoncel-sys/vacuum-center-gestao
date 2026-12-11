// Cálculo do valor da hora (o mesmo que o banco faz em list_employee_compensation).
//   CLT  : horas no mês = horas na semana × 5        (44 h/semana → 220 h/mês)
//   CNPJ : horas no mês = horas na semana × 52 ÷ 12  (≈ 4,33 semanas)

export type TipoContrato = 'CLT' | 'CNPJ';
export type BasePagamento = 'MENSAL' | 'HORA';

export interface Remuneracao {
  employee_id: string;
  contract_type: TipoContrato;
  cnpj: string | null;
  pay_basis: BasePagamento;
  monthly_salary: number | null;
  hourly_value: number | null;
  start_time: string;
  end_time: string;
  break_minutes: number;
  work_days: number[];
  daily_hours: number;
  weekly_hours: number;
  monthly_hours: number;
  hourly_rate: number | null;
  monthly_estimate: number | null;
  updated_at: string;
}

export const DIAS_SEMANA = [
  { n: 1, curto: 'Seg' }, { n: 2, curto: 'Ter' }, { n: 3, curto: 'Qua' }, { n: 4, curto: 'Qui' },
  { n: 5, curto: 'Sex' }, { n: 6, curto: 'Sáb' }, { n: 0, curto: 'Dom' },
] as const;

const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Horas por dia: saída − entrada − intervalo (turno que passa da meia-noite também conta). */
export function horasPorDia(entrada: string, saida: string, intervaloMin: number): number {
  if (!entrada || !saida) return 0;
  let d = minutos(saida) - minutos(entrada);
  if (d <= 0) d += 1440;
  return Math.max(0, (d - (intervaloMin || 0)) / 60);
}

export function calcularHora(p: {
  tipo: TipoContrato; base: BasePagamento; mensal?: number | null; porHora?: number | null;
  entrada: string; saida: string; intervalo: number; dias: number[];
}) {
  const dia = horasPorDia(p.entrada, p.saida, p.intervalo);
  const semana = dia * p.dias.length;
  const mes = semana * (p.tipo === 'CLT' ? 5 : 52 / 12);
  const base = p.tipo === 'CLT' ? 'MENSAL' : p.base;
  const valorHora = base === 'HORA' ? (p.porHora ?? null) : (p.mensal != null && mes > 0 ? p.mensal / mes : null);
  const valorMes = base === 'HORA' ? (p.porHora != null ? p.porHora * mes : null) : (p.mensal ?? null);
  return { dia, semana, mes, valorHora, valorMes };
}

/** "2 anos e 3 meses" desde a data de entrada. */
export function tempoDeCasa(entrada: string | null | undefined, hoje = new Date()): string | null {
  if (!entrada) return null;
  const [a, m, d] = entrada.slice(0, 10).split('-').map(Number);
  let meses = (hoje.getFullYear() - a) * 12 + (hoje.getMonth() + 1 - m);
  if (hoje.getDate() < d) meses -= 1;
  if (meses < 0) return null;
  if (meses === 0) return 'menos de 1 mês';
  const anos = Math.floor(meses / 12), resto = meses % 12;
  const pa = anos ? `${anos} ${anos === 1 ? 'ano' : 'anos'}` : '';
  const pm = resto ? `${resto} ${resto === 1 ? 'mês' : 'meses'}` : '';
  return [pa, pm].filter(Boolean).join(' e ');
}

export const formatarHoras = (h: number) => {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60), mm = total % 60;
  return mm ? `${hh}h${String(mm).padStart(2, '0')}` : `${hh}h`;
};

export const formatarCnpj = (v: string | null | undefined) => {
  const n = (v ?? '').replace(/\D/g, '');
  return n.length === 14 ? n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : n;
};
