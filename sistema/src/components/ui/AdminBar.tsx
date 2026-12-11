// Barra comum das listas: exportar planilha (todos) e selecionar/excluir (administrador).
import { toIsoDate } from '@/lib/format';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { Download, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { downloadCsv, toCsv } from '@/lib/report';
import { useAuth } from '@/auth/AuthProvider';
import type { ReportColumn } from '@/types/domain';
import { Button } from './Button';
import { Alert } from './Feedback';
import { Modal } from './Modal';
import { useToast } from './Toast';

type Row = { id: string | number };

/** Seleção de linhas. Só administradores veem as caixas de seleção. */
export function useSelection<T extends { id: string | number }>(rows: T[] | undefined, deletable = true) {
  const { can } = useAuth();
  const enabled = deletable && can('records.manage');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const list = rows ?? [];
  const ids = useMemo(() => new Set(list.map((r) => String(r.id))), [list]);
  // Descarta seleções de linhas que sumiram (filtro, exclusão).
  const current = useMemo(() => new Set([...selected].filter((id) => ids.has(id))), [selected, ids]);
  const allOn = list.length > 0 && list.every((r) => current.has(String(r.id)));

  const toggle = (id: string | number) => setSelected((s) => {
    const n = new Set(s);
    const k = String(id);
    if (n.has(k)) n.delete(k); else n.add(k);
    return n;
  });
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(list.map((r) => String(r.id))));

  return {
    enabled,
    selected: current,
    clear: () => setSelected(new Set()),
    toggle,
    isSelected: (id: string | number) => current.has(String(id)),
    /** Coloque no começo do cabeçalho da tabela. */
    head: enabled ? (
      <th className="th w-8">
        <label className="alvo-caixa"><input type="checkbox" className="h-4 w-4" checked={allOn} onChange={toggleAll} aria-label="Selecionar todos" /></label>
      </th>
    ) : null,
    /** Coloque no começo de cada linha. */
    cell: (id: string | number, label?: string) => (enabled ? (
      <td className="td w-8">
        <label className="alvo-caixa" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" className="h-4 w-4" checked={current.has(String(id))} onChange={() => toggle(id)}
            onClick={(e) => e.stopPropagation()} aria-label={`Selecionar ${label ?? id}`} />
        </label>
      </td>
    ) : null),
  };
}

export type Selection = ReturnType<typeof useSelection>;

const LABELS: Record<string, string> = {
  code: 'Código', sku: 'SKU', name: 'Nome', full_name: 'Nome', trade_name: 'Nome fantasia', cnpj: 'CNPJ', email: 'E-mail',
  phone: 'Telefone', city: 'Cidade', state: 'UF', status: 'Situação', kind: 'Tipo', category: 'Categoria', description: 'Descrição',
  notes: 'Observações', amount: 'Valor', total: 'Total', total_amount: 'Total', quantity: 'Quantidade', unit: 'Unidade',
  unit_cost: 'Custo unitário', unit_price: 'Preço unitário', created_at: 'Criado em', updated_at: 'Atualizado em',
  due_date: 'Vencimento', paid_at: 'Pago em', expense_date: 'Data', reference_month: 'Competência', scheduled_for: 'Agendado para',
  scheduled_date: 'Data agendada', completed_at: 'Concluído em', started_at: 'Iniciado em', delivery_date: 'Entrega',
  priority: 'Prioridade', active: 'Ativo', location: 'Local', supplier: 'Fornecedor', serial_number: 'Nº de série',
  role: 'Papel', title: 'Título', reason: 'Motivo', reference: 'Referência', min_stock: 'Estoque mínimo',
  current_stock: 'Saldo', order_number: 'Nº do pedido', number: 'Número', cost: 'Custo', hours: 'Horas', minutes: 'Minutos',
};
const HIDDEN = /(^id$|_id$|^metadata$|password|token|^avatar)/;

function label(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const [a, b] = key.split('.');
  if (b) return `${label(a)} – ${label(b)}`;
  return key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** Achata um nível de objetos aninhados (ex.: customer.name) e transforma listas em texto. */
function flatten(row: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
        if (v2 === null || typeof v2 !== 'object') out[`${k}.${k2}`] = v2;
      }
    } else if (Array.isArray(v)) {
      out[k] = v.length && typeof v[0] === 'object' ? `${v.length} item(ns)` : v.join(', ');
    } else if (typeof v === 'boolean') {
      out[k] = v ? 'Sim' : 'Não';
    } else {
      out[k] = v;
    }
  }
  return out;
}

function autoColumns(rows: Record<string, unknown>[]): ReportColumn[] {
  const keys: string[] = [];
  rows.forEach((r) => Object.keys(r).forEach((k) => { if (!keys.includes(k) && !HIDDEN.test(k.split('.').pop() ?? k)) keys.push(k); }));
  return keys.map((k) => ({
    key: k,
    label: label(k),
    kind: /(_at|_date|date|_for)$/.test(k) ? (/_at$/.test(k) ? 'datetime' : 'date') : undefined,
  }));
}

export function AdminBar({
  rows, selection, filename, table, invalidate = [], itemLabel = 'registro(s)', columns, onDeleted,
}: {
  /** Linhas exibidas (já filtradas) — são as exportadas. */
  rows: Row[] | undefined;
  selection?: Selection;
  filename: string;
  /** Tabela do banco para exclusão; sem ela, a barra só exporta. */
  table?: string;
  invalidate?: QueryKey[];
  itemLabel?: string;
  columns?: ReportColumn[];
  onDeleted?: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const list = rows ?? [];
  const count = selection?.selected.size ?? 0;

  const del = useMutation({
    mutationFn: async () =>
      unwrap(await supabase.rpc('admin_delete_records', { p_table: table, p_ids: [...(selection?.selected ?? [])] })) as number,
    onSuccess: (n) => {
      toast.success(`Exclusão concluída: ${n} ${itemLabel}.`);
      setConfirm(false);
      selection?.clear();
      invalidate.forEach((k) => void qc.invalidateQueries({ queryKey: k }));
      onDeleted?.();
    },
  });

  const exportCsv = () => {
    const flat = list.map((r) => flatten(r as unknown as Record<string, unknown>));
    downloadCsv(`${filename}-${toIsoDate(new Date())}.csv`, toCsv(columns ?? autoColumns(flat), flat));
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-steel-100 px-4 py-3">
      <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" aria-hidden />} disabled={!list.length} onClick={exportCsv}>
        Exportar planilha ({list.length})
      </Button>
      {table && selection?.enabled && (
        <>
          {/* Só aparece quando há algo marcado (antes ficava um botão apagado em todas as listas) */}
          {count > 0 && <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" aria-hidden />}
            onClick={() => { del.reset(); setConfirm(true); }}>
            Excluir selecionados ({count})
          </Button>}
          {count > 0 && <Button size="sm" variant="ghost" onClick={selection.clear}>Limpar seleção</Button>}
        </>
      )}
      {confirm && (
        <Modal open onClose={() => setConfirm(false)} title="Excluir registros"
          footer={<>
            <Button variant="secondary" onClick={() => setConfirm(false)}>Cancelar</Button>
            <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>Excluir definitivamente</Button>
          </>}>
          <div className="space-y-3 text-sm text-steel-700">
            {del.error && <Alert tone="error">{del.error.message}</Alert>}
            <p>Itens marcados para excluir: <strong>{count}</strong> {itemLabel}.</p>
            <p>Não dá para desfazer. Se quiser guardar uma cópia, use <strong>Exportar planilha</strong> antes.</p>
            <p className="text-xs text-steel-500">A exclusão fica registrada na Auditoria.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
