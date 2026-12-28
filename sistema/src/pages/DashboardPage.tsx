import Showcase from '../../portable/Showcase';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Boxes, Calculator, CalendarClock, ClipboardList, Factory, Gauge, Receipt, ShoppingCart, Users } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { formatCurrency, formatDate } from '@/lib/format';
import { EQUIPMENT_STATUS, PRODUCTION_STATUS } from '@/lib/labels';
import type { EquipmentStatus, ProductionOrderRow } from '@/types/domain';
import { Card, PageHeader, ProgressBar, StatCard, StatusBadge, Table } from '@/components/ui/Data';
import { QueryState } from '@/components/ui/Feedback';
import { BaixarAppPainel } from '@/components/ui/BaixarApp';
import { RelevoFabrica, type Area } from '@/components/visual/RelevoFabrica';
import { AtalhosMobile } from '@/components/layout/MobileNav';

interface Summary {
  production?: { open: number; in_progress: number; paused: number; late: number; done_30d: number };
  equipment?: Partial<Record<EquipmentStatus, number>>;
  inventory?: { critical: number; low: number };
  orders?: { open: number; draft: number; ready: number; value_open: number };
  maintenance?: { next_7d: number; overdue: number; preventive_due: number };
  users?: { pending: number; active: number; open_invites: number };
  requests?: { pending: number; in_flow: number; attention: number };
  finance?: { expenses_month: number; expenses_prev_month: number };
  costs?: { open_orders_cost: number };
  employees?: { department: string; count: number }[];
}

export function DashboardPage() {
  const { access, can } = useAuth();
  const navigate = useNavigate();
  const summary = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => unwrap(await supabase.rpc('dashboard_summary')) as Summary,
    refetchInterval: 60_000,
  });
  const orders = useQuery({
    queryKey: ['production-orders', 'open'],
    enabled: can('production.read'),
    queryFn: async () =>
      unwrap(await supabase.rpc('list_production_orders', { p_status: ['PLANEJADA', 'EM_ANDAMENTO', 'PAUSADA'] })) as ProductionOrderRow[],
  });

  const s = summary.data;
  const areas = useMemo<Area[]>(() => {
    if (!s) return [];
    const ou = (n: number, um: string, varios: string, nada: string) => (n ? `${n} ${n === 1 ? um : varios}` : nada);
    const l: Area[] = [];
    if (s.production) l.push({ nome: 'Produção', valor: s.production.open, atencao: s.production.late, aviso: ou(s.production.late, 'atrasada', 'atrasadas', 'nada atrasado'), to: '/producao' });
    if (s.inventory) l.push({ nome: 'Estoque baixo', valor: s.inventory.critical + s.inventory.low, atencao: s.inventory.critical, aviso: ou(s.inventory.critical, 'crítico', 'críticos', 'nada crítico'), to: '/estoque/alertas' });
    if (s.requests) l.push({ nome: 'Requisições', valor: s.requests.pending + s.requests.in_flow, atencao: s.requests.attention, aviso: ou(s.requests.attention, 'sem saldo', 'sem saldo', 'saldo suficiente'), to: '/estoque/requisicoes' });
    if (s.orders) l.push({ nome: 'Pedidos', valor: s.orders.open, atencao: 0, aviso: ou(s.orders.ready, 'pronto', 'prontos', 'nenhum pronto'), to: '/pedidos' });
    if (s.maintenance) l.push({ nome: 'Manutenção', valor: s.maintenance.next_7d + s.maintenance.overdue, atencao: s.maintenance.overdue, aviso: ou(s.maintenance.overdue, 'atrasada', 'atrasadas', 'nada atrasado'), to: '/manutencao/cronograma' });
    return l;
  }, [s]);
  const firstName = access?.profile.full_name.split(' ')[0] ?? 'equipe';

  return (
    <div className="flex flex-col lg:block">
      <PageHeader eyebrow="Painel de gestão" title={`Olá, ${firstName}.`} />
      {areas.length > 1 && <RelevoFabrica areas={areas} />}
      <AtalhosMobile />
      {/* No celular, o "baixar o app" vai para o fim; a vitrine de máquinas fecha o Painel */}
      <div className="order-last mt-6 lg:mt-0"><BaixarAppPainel /></div>
      <QueryState isLoading={summary.isLoading} error={summary.error}>
        <div className="dash-stats grid grid-flow-row-dense grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {s?.production && (
            <>
              <StatCard label="OPs em aberto" to="/producao" value={s.production.open} hint={`${s.production.in_progress} em andamento`} tone="info" icon={<Factory className="h-4 w-4" />} />
              <StatCard label="OPs atrasadas" to="/producao" value={s.production.late} hint={`${s.production.paused} pausadas`} tone={s.production.late ? 'danger' : 'success'} icon={<AlertTriangle className="h-4 w-4" />} />
            </>
          )}
          {s?.equipment && (
            <StatCard
              label="Equipamentos operando"
              to="/producao/equipamentos"
              value={`${s.equipment.OPERANDO ?? 0} / ${Object.values(s.equipment).reduce((a, b) => a + (b ?? 0), 0)}`}
              hint={`${s.equipment.PARADA ?? 0} parados · ${s.equipment.MANUTENCAO ?? 0} em manutenção`}
              tone={(s.equipment.PARADA ?? 0) > 0 ? 'warning' : 'success'}
              icon={<Gauge className="h-4 w-4" />}
            />
          )}
          {s?.inventory && (
            <StatCard label="Itens em nível crítico" to="/estoque/alertas" value={s.inventory.critical} hint={`${s.inventory.low} abaixo do mínimo`} tone={s.inventory.critical ? 'danger' : 'success'} icon={<Boxes className="h-4 w-4" />} />
          )}
          {s?.orders && (
            <>
              <StatCard label="Pedidos em carteira" to="/pedidos" value={s.orders.open} hint={`${s.orders.ready} prontos para entrega`} tone="accent" icon={<ShoppingCart className="h-4 w-4" />} />
              <StatCard label="Valor em carteira" to="/pedidos" className="col-span-2 sm:col-span-1" value={formatCurrency(s.orders.value_open)} hint={`${s.orders.draft} rascunhos`} tone="neutral" />
            </>
          )}
          {s?.maintenance && (
            <StatCard label="Manutenções em 7 dias" to="/manutencao/cronograma" value={s.maintenance.next_7d} hint={`${s.maintenance.overdue} atrasadas · ${s.maintenance.preventive_due} preventivas a agendar`} tone={s.maintenance.overdue ? 'warning' : 'info'} icon={<CalendarClock className="h-4 w-4" />} />
          )}
          {s?.users && (
            <StatCard label="Cadastros pendentes" to="/admin/usuarios?status=PENDING" value={s.users.pending} hint={`${s.users.active} ativos · ${s.users.open_invites} convites abertos`} tone={s.users.pending ? 'warning' : 'neutral'} icon={<Users className="h-4 w-4" />} />
          )}
          {s?.requests && (
            <StatCard label="Requisições pendentes" to="/estoque/requisicoes" value={s.requests.pending} hint={`${s.requests.in_flow} em separação · ${s.requests.attention} com saldo insuficiente`} tone={s.requests.attention ? 'danger' : s.requests.pending ? 'warning' : 'success'} icon={<ClipboardList className="h-4 w-4" />} />
          )}
          {s?.finance && (
            <StatCard label="Gastos do mês" to="/gastos" className="col-span-2 sm:col-span-1" value={formatCurrency(s.finance.expenses_month)} hint={`Mês anterior: ${formatCurrency(s.finance.expenses_prev_month)}`} tone="accent" icon={<Receipt className="h-4 w-4" />} />
          )}
          {s?.costs && (
            <StatCard label="Custo das OPs abertas" to="/custos" className="col-span-2 sm:col-span-1" value={formatCurrency(s.costs.open_orders_cost)} hint="Materiais, mão de obra, energia e outros" tone="info" icon={<Calculator className="h-4 w-4" />} />
          )}
        </div>
      </QueryState>

      {s?.employees && s.employees.length > 0 && (
        <Card className="mt-8" title="Equipe ativa por setor" actions={<Link to="/funcionarios/setores" className="inline-flex items-center gap-1 text-sm font-medium text-steel-700 hover:underline">Setores <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}>
          <ul className="space-y-3 p-4">
            {s.employees.map((d) => (
              <li key={d.department}>
                <Link to="/funcionarios" className="-mx-2 block rounded-lg px-2 py-1 hover:bg-steel-50 active:bg-steel-100">
                  <p className="mb-1 text-sm">{d.department} · {d.count}</p><ProgressBar value={d.count} max={Math.max(...s.employees!.map((x) => x.count))} label={`${d.department}: ${d.count}`} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {can('production.read') && (
        <Card
          className="mt-8"
          title="Ordens de produção em aberto"
          actions={
            <Link to="/producao" className="inline-flex items-center gap-1 text-sm font-medium text-steel-700 hover:underline">
              Ver todas <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          }
        >
          <QueryState isLoading={orders.isLoading} error={orders.error} isEmpty={!orders.data?.length} emptyTitle="Nenhuma OP em aberto">
            <Table
              caption="Ordens de produção em aberto"
              head={
                <>
                  <th className="th">OP</th>
                  <th className="th">Item</th>
                  <th className="th">Etapa atual</th>
                  <th className="th w-48">Progresso</th>
                  <th className="th">Prazo</th>
                  <th className="th">Status</th>
                </>
              }
            >
              {orders.data?.slice(0, 8).map((o) => (
                <tr key={o.id} className="cursor-pointer hover:bg-steel-50/60" onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) navigate(`/producao/ordens/${o.id}`); }}>
                  <td className="td">
                    <Link to={`/producao/ordens/${o.id}`} className="code font-medium text-steel-900 hover:underline">
                      {o.code}
                    </Link>
                  </td>
                  <td className="td">
                    <p className="font-medium">{o.title}</p>
                    <p className="text-xs text-steel-500">{o.customer_name ?? 'Estoque próprio'}</p>
                  </td>
                  <td className="td">{o.current_stage ?? '—'}</td>
                  <td className="td">
                    <ProgressBar value={o.stages_done} max={o.stages_total} label={`Progresso da ${o.code}`} />
                  </td>
                  <td className={`td ${o.is_late ? 'font-medium text-red-700' : ''}`}>{formatDate(o.due_date)}</td>
                  <td className="td">
                    <StatusBadge map={PRODUCTION_STATUS} value={o.status} />
                  </td>
                </tr>
              ))}
            </Table>
          </QueryState>
        </Card>
      )}



      {s?.equipment && can('equipment.read') && (
        <p className="mt-6 flex flex-wrap gap-2 text-xs text-steel-500">
          {Object.entries(s.equipment).map(([k, v]) => (
            <Link key={k} to="/producao/equipamentos" className="inline-flex items-center gap-1 rounded-full hover:opacity-80">
              <StatusBadge map={EQUIPMENT_STATUS} value={k as EquipmentStatus} /> {v}
            </Link>
          ))}
        </p>
      )}
      <div className="order-last mb-6 mt-8"><QuandoVisivel><Showcase /></QuandoVisivel></div>
    </div>
  );
}

/** Só monta o conteúdo quando ele chega perto da tela (no celular a vitrine fica no fim do Painel). */
function QuandoVisivel({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ver, setVer] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) { setVer(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setVer(true); io.disconnect(); } }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} style={ver ? undefined : { minHeight: 320 }}>{ver ? children : null}</div>;
}
