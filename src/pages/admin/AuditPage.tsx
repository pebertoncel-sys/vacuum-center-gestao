import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import type { AuditLog } from '@/types/domain';
import { Badge, Card, PageHeader, Table } from '@/components/ui/Data';
import { Field, Input, Select } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/Feedback';

const PAGE = 50;

const RESOURCE_LABELS: Record<string, string> = {
  profiles: 'Usuários', invitations: 'Convites', role_permissions: 'Regras de acesso', system_settings: 'Configurações',
  customers: 'Clientes', machine_models: 'Modelos de máquina', sales_orders: 'Pedidos', sales_order_items: 'Itens de pedido',
  production_orders: 'Ordens de produção', production_stages: 'Etapas', equipment: 'Equipamentos', equipment_devices: 'Dispositivos',
  materials: 'Materiais', stock_movements: 'Mov. de estoque', tooling: 'Ferramental', customer_machines: 'Parque instalado',
  maintenance_orders: 'Ordens de manutenção',
};

function actionTone(a: string) {
  if (a === 'DELETE' || a.includes('suspend') || a.includes('archive') || a.includes('revoke')) return 'danger' as const;
  if (a === 'INSERT' || a.includes('approve') || a.includes('create') || a.includes('restore')) return 'success' as const;
  if (a === 'UPDATE') return 'info' as const;
  return 'accent' as const;
}

/** Mostra só os campos que mudaram em um UPDATE. */
function diff(oldData: Record<string, unknown> | null, newData: Record<string, unknown> | null) {
  if (!oldData || !newData) return null;
  return Object.keys(newData)
    .filter((k) => k !== 'updated_at' && JSON.stringify(oldData[k]) !== JSON.stringify(newData[k]))
    .map((k) => ({ field: k, from: oldData[k], to: newData[k] }));
}

export function AuditPage() {
  const [resource, setResource] = useState('');
  const [actor, setActor] = useState('');
  const [from, setFrom] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);

  const logs = useQuery({
    queryKey: ['audit', resource, actor, from, page],
    queryFn: async () => {
      let q = supabase
        .from('audit_logs')
        .select('*', { count: 'exact' })
        .order('occurred_at', { ascending: false })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (resource) q = q.eq('resource_type', resource);
      if (actor.trim()) q = q.ilike('actor_email', `%${actor.trim()}%`);
      if (from) q = q.gte('occurred_at', new Date(`${from}T00:00:00`).toISOString());
      const res = await q;
      return { rows: unwrap(res) as AuditLog[], count: res.count ?? 0 };
    },
  });

  const total = logs.data?.count ?? 0;

  return (
    <>
      <PageHeader eyebrow="Administração" title="Auditoria do sistema" description="Registro imutável de quem fez o quê, quando e em qual recurso." />

      <Card>
        <div className="grid gap-4 border-b border-steel-100 p-4 sm:grid-cols-3">
          <Field label="Recurso">
            <Select value={resource} onChange={(e) => { setResource(e.target.value); setPage(0); }}>
              <option value="">Todos</option>
              {Object.entries(RESOURCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Ator (e-mail)">
            <Input value={actor} onChange={(e) => { setActor(e.target.value); setPage(0); }} placeholder="parte do e-mail" />
          </Field>
          <Field label="A partir de">
            <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
          </Field>
        </div>

        <QueryState isLoading={logs.isLoading} error={logs.error} isEmpty={!logs.data?.rows.length} emptyTitle="Nenhum evento no filtro">
          <Table
            caption="Eventos de auditoria"
            head={
              <>
                <th className="th w-8"><span className="sr-only">Detalhes</span></th>
                <th className="th">Data/hora</th>
                <th className="th">Ator</th>
                <th className="th">Ação</th>
                <th className="th">Recurso</th>
              </>
            }
          >
            {logs.data?.rows.map((l) => {
              const changes = diff(l.old_data, l.new_data);
              const open = expanded === l.id;
              return (
                <Fragment key={l.id}>
                  <tr className="hover:bg-steel-50/60">
                    <td className="td">
                      <button type="button" onClick={() => setExpanded(open ? null : l.id)} aria-expanded={open} aria-label="Ver detalhes" className="rounded p-1 hover:bg-steel-100">
                        {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                      </button>
                    </td>
                    <td className="td whitespace-nowrap text-xs">{formatDateTime(l.occurred_at)}</td>
                    <td className="td">
                      <p className="text-sm">{l.actor_email ?? <span className="text-steel-400">Sistema</span>}</p>
                      {l.actor_role && <p className="text-xs text-steel-500">{l.actor_role}</p>}
                    </td>
                    <td className="td"><Badge tone={actionTone(l.action)}>{l.action}</Badge></td>
                    <td className="td">
                      <p>{RESOURCE_LABELS[l.resource_type] ?? l.resource_type}</p>
                      <p className="code text-xs text-steel-400">{l.resource_id}</p>
                    </td>
                  </tr>
                  {open && (
                    <tr className="bg-steel-50/70">
                      <td />
                      <td colSpan={4} className="px-4 py-3">
                        {changes?.length ? (
                          <ul className="space-y-1 text-xs">
                            {changes.map((c) => (
                              <li key={c.field} className="code">
                                <strong>{c.field}</strong>: {JSON.stringify(c.from)} → {JSON.stringify(c.to)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <pre className="code max-h-64 overflow-auto whitespace-pre-wrap text-xs">
                            {JSON.stringify({ ...(l.new_data ?? l.old_data ?? {}), ...(Object.keys(l.metadata).length ? { metadata: l.metadata } : {}) }, null, 2)}
                          </pre>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </Table>
        </QueryState>

        <div className="flex items-center justify-between border-t border-steel-100 px-4 py-3 text-sm text-steel-500">
          <span>{total} eventos</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
            <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
          </div>
        </div>
      </Card>
    </>
  );
}
