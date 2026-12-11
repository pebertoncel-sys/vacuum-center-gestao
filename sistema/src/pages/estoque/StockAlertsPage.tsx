import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { formatNumber } from '@/lib/format';
import { MATERIAL_CATEGORY } from '@/lib/labels';
import type { StockAlert } from '@/types/domain';
import { Badge, Card, PageHeader, StatCard, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { QueryState } from '@/components/ui/Feedback';

export function StockAlertsPage() {
  const alerts = useQuery({
    queryKey: ['stock-alerts'],
    queryFn: async () =>
      unwrap(await supabase.from('stock_alerts').select('*').order('severity').order('current_stock')) as StockAlert[],
    refetchInterval: 60_000,
  });
  const critical = alerts.data?.filter((a) => a.severity === 'CRITICO') ?? [];
  const spare = alerts.data?.filter((a) => a.category === 'PECA_REPOSICAO') ?? [];

  const [filtro, setFiltro] = useState<'' | 'critico' | 'peca'>('');
  const lista = filtro === 'critico' ? critical : filtro === 'peca' ? spare : alerts.data;
  const alternar = (f: typeof filtro) => setFiltro((x) => (x === f ? '' : f));
  const sel = useSelection(lista, false);
  return (
    <>
      <PageHeader eyebrow="Estoque e Ferramental" title="Alertas de reposição" description="Itens no ou abaixo do estoque mínimo. Crítico: saldo zerado ou até 50% do mínimo." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Itens em alerta" value={alerts.data?.length ?? '—'} tone="warning" onClick={() => setFiltro('')} ativo={filtro === ''} hint="Mostrar todos" />
        <StatCard label="Críticos" value={critical.length} tone={critical.length ? 'danger' : 'success'} onClick={() => alternar('critico')} ativo={filtro === 'critico'} hint="Mostrar só os críticos" />
        <StatCard label="Peças de reposição" value={spare.length} hint="Impactam o suporte técnico aos clientes" tone="accent" onClick={() => alternar('peca')} ativo={filtro === 'peca'} />
      </div>
      <Card>
        <QueryState isLoading={alerts.isLoading} error={alerts.error} isEmpty={!alerts.data?.length} emptyTitle="Nenhum item abaixo do mínimo" emptyDescription="Todos os materiais ativos estão com saldo adequado.">
          <AdminBar rows={lista} selection={sel} filename="alertas-reposicao" itemLabel="alerta(s)" />
          <Table
            caption="Alertas de reposição"
            head={<>{sel.head}<th className="th">Severidade</th><th className="th">SKU</th><th className="th">Descrição</th><th className="th">Categoria</th><th className="th text-right">Saldo / mínimo</th><th className="th text-right">Sugestão de compra</th><th className="th">Fornecedor</th></>}
          >
            {lista?.map((a) => (
              <tr key={a.id} data-href={`/estoque/materiais?busca=${encodeURIComponent(a.sku)}`} title="Abrir em Materiais">{sel.cell(a.id)}
                <td className="td"><Badge tone={a.severity === 'CRITICO' ? 'danger' : 'warning'}>{a.severity === 'CRITICO' ? 'Crítico' : 'Baixo'}</Badge></td>
                <td className="td code">{a.sku}</td>
                <td className="td font-medium">{a.name}</td>
                <td className="td text-steel-600">{MATERIAL_CATEGORY[a.category]}</td>
                <td className="td text-right tabular-nums">{formatNumber(a.current_stock, 1)} / {formatNumber(a.min_stock)} {a.unit}</td>
                <td className="td text-right font-medium tabular-nums">{formatNumber(a.suggested_purchase, 1)} {a.unit}</td>
                <td className="td text-steel-600">{a.supplier ?? '—'}</td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      <p className="mt-3 text-xs text-steel-500">
        Sugestão = 2 × mínimo − saldo. Registre o recebimento em <Link className="underline" to="/estoque/materiais">Materiais</Link>.
      </p>
    </>
  );
}
