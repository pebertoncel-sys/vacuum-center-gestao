import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowLeft, Check } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { PRODUCTION_STATUS, SALES_STATUS } from '@/lib/labels';
import { useAuth } from '@/auth/AuthProvider';
import type { OrderProgress } from '@/types/domain';
import { Card, PageHeader, ProgressBar, StatusBadge } from '@/components/ui/Data';
import { QueryState } from '@/components/ui/Feedback';

const MILESTONES = ['CONFIRMADO', 'EM_PRODUCAO', 'PRONTO', 'ENTREGUE'] as const;

/** /portal/pedido/:id — acompanhamento do status das máquinas encomendadas. */
export function PortalOrderPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const progress = useQuery({
    queryKey: ['order-progress', id],
    queryFn: async () => unwrap(await supabase.rpc('order_progress', { p_order_id: id })) as OrderProgress,
    refetchInterval: 120_000,
  });
  const p = progress.data;
  const milestoneIdx = p ? MILESTONES.indexOf(p.status as (typeof MILESTONES)[number]) : -1;

  return (
    <>
      <Link to={can('portal.read') ? '/portal' : `/pedidos/${id}`} className="mb-4 hidden items-center gap-1 text-sm text-steel-600 lg:inline-flex hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {can('portal.read') ? 'Meus pedidos' : 'Voltar ao pedido'}
      </Link>
      <QueryState isLoading={progress.isLoading} error={progress.error}>
        {p && (
          <>
            <PageHeader eyebrow={`Pedido ${p.code}`} title={p.customer_name} description={`Pedido em ${formatDate(p.order_date)} · entrega prevista ${formatDate(p.expected_delivery)}`} actions={<StatusBadge map={SALES_STATUS} value={p.status} />} />

            {p.status !== 'CANCELADO' && (
              <Card className="mb-6" bodyClassName="px-4 py-6">
                <ol className="grid grid-cols-4 gap-2" aria-label="Etapas do pedido">
                  {MILESTONES.map((m, i) => {
                    const reached = i <= milestoneIdx;
                    return (
                      <li key={m} className="flex flex-col items-center text-center" aria-current={i === milestoneIdx ? 'step' : undefined}>
                        <span className={clsx('flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm font-bold', reached ? 'border-heat-500 bg-heat-500 text-white' : 'border-steel-200 bg-white text-steel-400')}>
                          {reached ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                        </span>
                        <span className={clsx('mt-2 text-xs font-medium', reached ? 'text-steel-900' : 'text-steel-400')}>{SALES_STATUS[m].label}</span>
                      </li>
                    );
                  })}
                </ol>
              </Card>
            )}

            <div className="space-y-4">
              {p.items.map((item) => {
                const stages = item.production?.stages ?? [];
                const done = stages.filter((s) => s.status === 'CONCLUIDA').length;
                const current = stages.find((s) => s.status !== 'CONCLUIDA');
                return (
                  <Card key={item.id} title={`${item.quantity}× ${item.description}`} actions={item.production && <StatusBadge map={PRODUCTION_STATUS} value={item.production.status} />}>
                    <div className="p-4">
                      {!item.production ? (
                        <p className="text-sm text-steel-500">Aguardando início da fabricação.</p>
                      ) : (
                        <>
                          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                            <p className="text-steel-600">Etapa atual: <strong className="text-steel-900">{current?.name ?? 'Fabricação concluída'}</strong></p>
                            <div className="w-56"><ProgressBar value={done} max={stages.length} label={`Progresso de ${item.description}`} /></div>
                          </div>
                          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                            {stages.map((s) => (
                              <li key={s.sequence} className={clsx('flex items-center gap-2 rounded-md border px-3 py-2 text-sm', s.status === 'CONCLUIDA' ? 'border-emerald-200 bg-emerald-50/50' : s.status === 'EM_ANDAMENTO' ? 'border-sky-200 bg-sky-50/50' : 'border-steel-100')}>
                                <span className={clsx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold', s.status === 'CONCLUIDA' ? 'bg-emerald-600 text-white' : s.status === 'EM_ANDAMENTO' ? 'bg-sky-600 text-white' : 'bg-steel-100 text-steel-500')} aria-hidden>
                                  {s.status === 'CONCLUIDA' ? <Check className="h-3 w-3" /> : s.sequence}
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate">{s.name}</span>
                                  {s.completed_at && <span className="block text-[11px] text-steel-500">{formatDate(s.completed_at)}</span>}
                                </span>
                                <span className="sr-only">— {s.status === 'CONCLUIDA' ? 'concluída' : s.status === 'EM_ANDAMENTO' ? 'em andamento' : 'pendente'}</span>
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </QueryState>
    </>
  );
}
