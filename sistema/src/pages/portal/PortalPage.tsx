import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { SALES_STATUS } from '@/lib/labels';
import type { SalesOrderStatus } from '@/types/domain';
import { Card, PageHeader, StatusBadge } from '@/components/ui/Data';
import { QueryState } from '@/components/ui/Feedback';

type PortalOrder = { id: string; code: string; status: SalesOrderStatus; order_date: string; expected_delivery: string | null; items: number };

export function PortalPage() {
  const orders = useQuery({
    queryKey: ['portal-orders'],
    queryFn: async () => unwrap(await supabase.rpc('portal_list_orders')) as PortalOrder[],
  });
  return (
    <>
      <PageHeader eyebrow="Portal do Pedido" title="Meus pedidos" description="Acompanhe a fabricação das máquinas encomendadas à Vacuum Center." />
      <Card>
        <QueryState isLoading={orders.isLoading} error={orders.error} isEmpty={!orders.data?.length} emptyTitle="Nenhum pedido encontrado" emptyDescription="Quando um pedido for confirmado, ele aparecerá aqui.">
          <ul className="divide-y divide-steel-100">
            {orders.data?.map((o) => (
              <li key={o.id}>
                <Link to={`/portal/pedido/${o.id}`} className="flex items-center gap-4 px-4 py-4 hover:bg-steel-50">
                  <div className="flex-1">
                    <p className="code font-medium text-steel-900">{o.code}</p>
                    <p className="text-xs text-steel-500">
                      {o.items} {o.items === 1 ? 'item' : 'itens'} · pedido em {formatDate(o.order_date)} · entrega prevista {formatDate(o.expected_delivery)}
                    </p>
                  </div>
                  <StatusBadge map={SALES_STATUS} value={o.status} />
                  <ChevronRight className="h-4 w-4 text-steel-400" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </QueryState>
      </Card>
    </>
  );
}
