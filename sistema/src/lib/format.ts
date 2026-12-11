const TZ = 'America/Sao_Paulo';

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  // Datas puras (YYYY-MM-DD) não devem sofrer deslocamento de fuso
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return d.toLocaleDateString('pt-BR', { timeZone: TZ });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('pt-BR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });
}

export function formatCurrency(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined) return '—';
  return Number(value).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatCnpj(cnpj: string | null | undefined): string {
  if (!cnpj || cnpj.length !== 14) return cnpj ?? '—';
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

export function relativeFromNow(value: string | null | undefined): string {
  if (!value) return '—';
  const diffMin = Math.round((new Date(value).getTime() - Date.now()) / 60000);
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
  if (Math.abs(diffMin) < 60 * 24) return rtf.format(Math.round(diffMin / 60), 'hour');
  return rtf.format(Math.round(diffMin / 1440), 'day');
}

/** Converte "YYYY-MM-DD" para o início do dia em ISO (fuso local). */
export function toIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Lê números digitados do jeito brasileiro: "1.500,50" → 1500.5, "2,5" → 2.5,
 * "1.500" → 1500, "R$ 30" → 30. Também aceita "1500.50" (campos numéricos do navegador).
 * Devolve NaN se não for número.
 */
export function lerNumeroBr(v: unknown): number {
  if (typeof v === 'number') return v;
  let t = String(v ?? '').replace(/R\$|\s/g, '').trim();
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return Number(t);
}
