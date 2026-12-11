import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDateTime, toIsoDate } from '@/lib/format';
import { downloadCsv, toCsv } from '@/lib/report';
import { Can } from '@/auth/guards';
import { useAuth } from '@/auth/AuthProvider';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import type { AuditLog } from '@/types/domain';
import { Badge, Card, PageHeader, Table } from '@/components/ui/Data';
import { Field, Input, Select } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';

const PAGE = 50;

const RESOURCE_LABELS: Record<string, string> = {
  profiles: 'Usuários', invitations: 'Convites', role_permissions: 'Regras de acesso', system_settings: 'Configurações',
  customers: 'Clientes', machine_models: 'Modelos de máquina', sales_orders: 'Pedidos', sales_order_items: 'Itens de pedido',
  production_orders: 'Ordens de produção', production_stages: 'Etapas', equipment: 'Equipamentos', equipment_devices: 'Dispositivos',
  materials: 'Materiais', stock_movements: 'Mov. de estoque', tooling: 'Ferramental', customer_machines: 'Parque instalado',
  maintenance_orders: 'Ordens de manutenção', audit_logs: 'Auditoria',
};

function actionTone(a: string) {
  if (a === 'DELETE' || a === 'audit_purge' || a.includes('suspend') || a.includes('archive') || a.includes('revoke')) return 'danger' as const;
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
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirm, setConfirm] = useState<'selected' | 'filter' | null>(null);
  const [exporting, setExporting] = useState(false);
  const isAdmin = useAuth().can('records.manage');
  const toast = useToast();
  const qc = useQueryClient();

  const fromIso = from ? new Date(`${from}T00:00:00`).toISOString() : null;
  const toIso = to ? new Date(`${to}T23:59:59.999`).toISOString() : null;
  const hasFilter = !!(resource || actor.trim() || fromIso || toIso);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (q: any) => {
    if (resource) q = q.eq('resource_type', resource);
    if (actor.trim()) q = q.ilike('actor_email', `%${actor.trim()}%`);
    if (fromIso) q = q.gte('occurred_at', fromIso);
    if (toIso) q = q.lte('occurred_at', toIso);
    return q;
  };
  const resetPage = () => { setPage(0); setSelected(new Set()); };

  const logs = useQuery({
    queryKey: ['audit', resource, actor, from, to, page],
    queryFn: async () => {
      const q = applyFilters(
        supabase.from('audit_logs').select('*', { count: 'exact' })
          .order('occurred_at', { ascending: false }).order('id', { ascending: false }),
      ).range(page * PAGE, page * PAGE + PAGE - 1);
      const res = await q;
      return { rows: unwrap(res) as AuditLog[], count: (res.count as number | null) ?? 0 };
    },
  });

  const total = logs.data?.count ?? 0;
  const rows = logs.data?.rows ?? [];
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const toggle = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const togglePage = () => setSelected((s) => {
    const n = new Set(s);
    rows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id)));
    return n;
  });

  const purge = useMutation({
    mutationFn: async (mode: 'selected' | 'filter') => {
      const args = mode === 'selected'
        ? { p_ids: [...selected] }
        : { p_resource: resource || null, p_actor: actor.trim() || null, p_from: fromIso, p_to: toIso };
      return unwrap(await supabase.rpc('purge_audit_logs', args)) as number;
    },
    onSuccess: (n) => {
      toast.success(`${n} registro(s) excluído(s) da auditoria.`);
      setConfirm(null);
      setSelected(new Set());
      setPage(0);
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: AuditLog[] = [];
      for (let i = 0; ; i += 1000) {
        const res = await applyFilters(
          supabase.from('audit_logs').select('*').order('occurred_at', { ascending: false }).order('id', { ascending: false }),
        ).range(i, i + 999);
        const chunk = unwrap(res) as AuditLog[];
        all.push(...chunk);
        if (chunk.length < 1000) break;
      }
      const columns = [
        { key: 'id', label: 'Nº' },
        { key: 'occurred_at', label: 'Data/hora', kind: 'datetime' as const },
        { key: 'ator', label: 'Ator' },
        { key: 'actor_role', label: 'Papel' },
        { key: 'action', label: 'Ação' },
        { key: 'recurso', label: 'Recurso' },
        { key: 'resource_id', label: 'ID do recurso' },
        { key: 'dados', label: 'Dados' },
      ];
      const data = all.map((l) => ({
        ...l,
        ator: l.actor_email ?? 'Sistema',
        recurso: RESOURCE_LABELS[l.resource_type] ?? l.resource_type,
        dados: JSON.stringify(diff(l.old_data, l.new_data) ?? l.new_data ?? l.old_data ?? l.metadata),
      }));
      downloadCsv(`auditoria-${toIsoDate(new Date())}.csv`, toCsv(columns, data));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao exportar.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Administração" title="Auditoria do sistema" description="Registro de quem fez o quê, quando e em qual recurso. Administradores podem exportar e excluir registros; cada exclusão deixa um aviso na própria auditoria." />

      <Card>
        <div className="grid gap-4 border-b border-steel-100 p-4 sm:grid-cols-4">
          <Field label="Recurso">
            <Select value={resource} onChange={(e) => { setResource(e.target.value); resetPage(); }}>
              <option value="">Todos</option>
              {Object.entries(RESOURCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Ator (e-mail)">
            <Input value={actor} onChange={(e) => { setActor(e.target.value); resetPage(); }} placeholder="parte do e-mail" />
          </Field>
          <Field label="De">
            <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); resetPage(); }} />
          </Field>
          <Field label="Até">
            <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); resetPage(); }} />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-steel-100 px-4 py-3">
          <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" aria-hidden />} loading={exporting} disabled={!total} onClick={() => void exportCsv()}>
            Exportar planilha ({total})
          </Button>
          <Can permission="records.manage">
            {selected.size > 0 && (
              <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => { purge.reset(); setConfirm('selected'); }}>
                Excluir selecionados ({selected.size})
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={<Trash2 className="h-4 w-4 text-red-600" aria-hidden />} disabled={!hasFilter || !total} onClick={() => { purge.reset(); setConfirm('filter'); }}
              title={hasFilter ? undefined : 'Aplique um filtro (recurso, ator ou datas) para excluir em lote.'}>
              Excluir todos do filtro ({hasFilter ? total : 0})
            </Button>
            {selected.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Limpar seleção</Button>}
          </Can>
        </div>

        <QueryState isLoading={logs.isLoading} error={logs.error} isEmpty={!logs.data?.rows.length} emptyTitle="Nenhum evento no filtro">
          <Table
            caption="Eventos de auditoria"
            head={
              <>
                {isAdmin && (
                  <th className="th w-8">
                    <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Selecionar todos desta página" className="h-4 w-4" />
                  </th>
                )}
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
                  <tr className={selected.has(l.id) ? 'bg-red-50/60' : 'hover:bg-steel-50/60'}>
                    {isAdmin && (
                      <td className="td">
                        <input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l.id)} aria-label={`Selecionar registro ${l.id}`} className="h-4 w-4" />
                      </td>
                    )}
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
                      <td colSpan={isAdmin ? 2 : 1} />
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

      {confirm && (
        <Modal open onClose={() => setConfirm(null)} title="Excluir registros da auditoria"
          footer={<>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancelar</Button>
            <Button variant="danger" loading={purge.isPending} onClick={() => purge.mutate(confirm)}>Excluir definitivamente</Button>
          </>}>
          <div className="space-y-3 text-sm text-steel-700">
            {purge.error && <Alert tone="error">{purge.error.message}</Alert>}
            <p>
              {confirm === 'selected'
                ? <>Vai excluir <strong>{selected.size}</strong> registro(s) selecionado(s).</>
                : <>Vai excluir <strong>todos os {total}</strong> registro(s) do filtro atual
                    {resource && <> · recurso <strong>{RESOURCE_LABELS[resource] ?? resource}</strong></>}
                    {actor.trim() && <> · ator contendo <strong>{actor.trim()}</strong></>}
                    {from && <> · de <strong>{from.split('-').reverse().join('/')}</strong></>}
                    {to && <> · até <strong>{to.split('-').reverse().join('/')}</strong></>}.</>}
            </p>
            <p>Não dá para desfazer. Se quiser guardar uma cópia, use <strong>Exportar planilha</strong> antes.</p>
            <p className="text-xs text-steel-500">Fica um aviso na auditoria dizendo quem excluiu, quando e quantos registros.</p>
          </div>
        </Modal>
      )}
    </>
  );
}
