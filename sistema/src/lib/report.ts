// Catálogo de relatórios e exportação CSV (sem dependências externas).
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format';
import type { Permission, ReportColumn, ReportKey } from '@/types/domain';

export const REPORTS: { key: ReportKey; label: string; permission: Permission; description: string }[] = [
  { key: 'inventory', label: 'Estoque', permission: 'inventory.read', description: 'Saldo, mínimo e valor em estoque por material.' },
  { key: 'consumption', label: 'Consumo de materiais', permission: 'inventory.read', description: 'Entradas, saídas e ajustes no período.' },
  { key: 'requests', label: 'Requisições', permission: 'requests.read', description: 'Requisições abertas no período e seu andamento.' },
  { key: 'production', label: 'Produção', permission: 'production.read', description: 'OPs ativas no período, etapas e atrasos.' },
  { key: 'time', label: 'Tempo de produção', permission: 'production.read', description: 'Minutos gastos por etapa iniciada no período.' },
  { key: 'orders', label: 'Pedidos', permission: 'orders.read', description: 'Pedidos de venda no período.' },
  { key: 'costs', label: 'Custos', permission: 'costs.read', description: 'Composição do custo de fabricação por OP.' },
  { key: 'expenses', label: 'Gastos', permission: 'expenses.read', description: 'Gastos por categoria e setor no período.' },
  { key: 'employees', label: 'Funcionários', permission: 'employees.read', description: 'Distribuição da equipe por setor.' },
];

/** Valor formatado para exibição. */
export function formatCell(value: unknown, kind?: ReportColumn['kind']): string {
  if (value === null || value === undefined || value === '') return '—';
  switch (kind) {
    case 'currency':
      return formatCurrency(Number(value));
    case 'number':
      return formatNumber(Number(value), Number.isInteger(Number(value)) ? 0 : 2);
    case 'date':
      return formatDate(String(value));
    case 'datetime':
      return formatDateTime(String(value));
    default:
      return String(value);
  }
}

/** Valor bruto para CSV: números sem formatação de moeda, para abrir no Excel. */
function csvValue(value: unknown, kind?: ReportColumn['kind']): string {
  if (value === null || value === undefined) return '';
  if (kind === 'currency' || kind === 'number') return String(value).replace('.', ',');
  if (kind === 'date' || kind === 'datetime') return formatCell(value, kind);
  return String(value);
}

/** Gera CSV com ';' (padrão do Excel em pt-BR) e proteção contra injeção de fórmulas. */
export function toCsv(columns: ReportColumn[], rows: Record<string, unknown>[]): string {
  const escape = (s: string) => {
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s) ? `'${s}` : s;
    return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = columns.map((c) => escape(c.label)).join(';');
  const body = rows.map((r) => columns.map((c) => escape(csvValue(r[c.key], c.kind))).join(';'));
  return [head, ...body].join('\r\n');
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
