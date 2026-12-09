import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { toIsoDate } from '@/lib/format';
import { REPORTS, downloadCsv, formatCell, toCsv } from '@/lib/report';
import { useAuth } from '@/auth/AuthProvider';
import type { ReportDataset, ReportKey } from '@/types/domain';
import { Card, PageHeader, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { EmptyState, QueryState } from '@/components/ui/Feedback';
import clsx from 'clsx';

const PERIODLESS: ReportKey[] = ['inventory', 'costs', 'employees'];

export function ReportsPage() {
  const { can } = useAuth();
  const available = REPORTS.filter((r) => can(r.permission));
  const [key, setKey] = useState<ReportKey | undefined>(available[0]?.key);
  const [from, setFrom] = useState(toIsoDate(new Date(Date.now() - 90 * 86_400_000)));
  const [to, setTo] = useState(toIsoDate(new Date()));
  const current = available.find((r) => r.key === key);

  const data = useQuery({
    queryKey: ['report', key, from, to],
    enabled: !!key,
    queryFn: async () => unwrap(await supabase.rpc('report_dataset', { p_key: key, p_from: from, p_to: to })) as ReportDataset,
  });

  const totals = useMemo(() => {
    const d = data.data;
    if (!d) return null;
    const out: Record<string, number> = {};
    for (const c of d.columns) if (c.kind === 'currency') out[c.key] = d.rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0);
    return Object.keys(out).length ? out : null;
  }, [data.data]);

  return (
    <>
      <PageHeader eyebrow="Financeiro · análise" title="Relatórios" description="Indicadores reais de estoque, produção, pedidos, custos e equipe. Você só vê os relatórios dos módulos liberados para o seu perfil." />
      {!available.length ? (
        <Card><EmptyState title="Nenhum relatório disponível" description="Seu perfil não tem acesso a módulos com relatório." /></Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
          <Card bodyClassName="p-2">
            <nav aria-label="Relatórios" className="space-y-0.5">
              {available.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setKey(r.key)}
                  aria-current={r.key === key ? 'page' : undefined}
                  className={clsx('w-full rounded-md px-3 py-2 text-left text-sm', r.key === key ? 'bg-steel-800 text-white' : 'text-steel-700 hover:bg-steel-100')}
                >
                  {r.label}
                </button>
              ))}
            </nav>
          </Card>
          <Card
            title={current?.label}
            actions={
              <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" aria-hidden />} disabled={!data.data?.rows.length}
                onClick={() => data.data && downloadCsv(`relatorio-${key}-${toIsoDate(new Date())}.csv`, toCsv(data.data.columns, data.data.rows))}>
                Exportar CSV
              </Button>
            }
          >
            <div className="flex flex-wrap items-end gap-3 border-b border-steel-100 p-4">
              <p className="mr-auto max-w-md text-sm text-steel-600">{current?.description}</p>
              {key && !PERIODLESS.includes(key) && (
                <>
                  <Field label="De"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
                  <Field label="Até"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
                </>
              )}
            </div>
            <QueryState isLoading={data.isLoading} error={data.error} isEmpty={!data.data?.rows.length} emptyTitle="Nenhum dado para este relatório">
              {data.data && (
                <Table
                  caption={current?.label}
                  head={data.data.columns.map((c) => (
                    <th key={c.key} className={clsx('th', (c.kind === 'currency' || c.kind === 'number') && 'text-right')}>{c.label}</th>
                  ))}
                >
                  {data.data.rows.map((r, i) => (
                    <tr key={i}>
                      {data.data.columns.map((c) => (
                        <td key={c.key} className={clsx('td', (c.kind === 'currency' || c.kind === 'number') && 'text-right tabular-nums')}>{formatCell(r[c.key], c.kind)}</td>
                      ))}
                    </tr>
                  ))}
                  {totals && (
                    <tr className="bg-steel-50 font-semibold">
                      {data.data.columns.map((c, i) => (
                        <td key={c.key} className={clsx('td', c.kind === 'currency' && 'text-right tabular-nums')}>
                          {c.key in totals ? formatCell(totals[c.key], 'currency') : i === 0 ? 'Total' : ''}
                        </td>
                      ))}
                    </tr>
                  )}
                </Table>
              )}
            </QueryState>
          </Card>
        </div>
      )}
    </>
  );
}
