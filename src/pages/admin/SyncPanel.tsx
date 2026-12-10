import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Copy, Link2, Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import { Badge, Card, StatCard, Table } from '@/components/ui/Data';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { api } from './NetworkPanel';

interface Conflito {
  id: number; kind: 'edicao' | 'estoque' | 'erro'; tbl: string | null; detail: string | null;
  kept: Record<string, unknown> | null; discarded: Record<string, unknown> | null;
  kept_origin: string | null; discarded_origin: string | null; created_at: string; resolved_at: string | null;
}
interface Sync {
  enabled: boolean; role: 'central' | 'filial'; node: string; machine_name: string; central_url: string | null; connected: boolean;
  last_ok: string | null; last_error: string | null; last_error_at: string | null;
  received: number; sent: number; pending: number; conflicts_open: number;
  nodes: { node: string; name: string; last_seen: string | null; last_ip: string | null; created_at: string }[];
  conflicts: Conflito[]; sugestao_endereco: string | null; tailscale: string | null;
}

const offline = import.meta.env.MODE === 'offline';

const TABELAS: Record<string, string> = {
  'public.customers': 'Clientes', 'public.customer_machines': 'Máquinas instaladas', 'public.machine_models': 'Modelos',
  'public.sales_orders': 'Pedidos', 'public.sales_order_items': 'Itens de pedido', 'public.production_orders': 'Ordens de produção',
  'public.production_stages': 'Etapas de produção', 'public.stage_events': 'Eventos de etapa', 'public.production_cost_entries': 'Custos',
  'public.materials': 'Materiais', 'public.stock_movements': 'Movimentações de estoque', 'public.stock_requests': 'Requisições',
  'public.stock_request_items': 'Itens de requisição', 'public.tooling': 'Ferramental', 'public.tooling_movements': 'Movimentos de ferramental',
  'public.maintenance_orders': 'Manutenção', 'public.equipment': 'Equipamentos', 'public.equipment_devices': 'Dispositivos',
  'public.equipment_readings': 'Leituras', 'public.departments': 'Setores', 'public.job_functions': 'Funções',
  'public.payroll_payments': 'Pagamentos', 'public.expenses': 'Despesas', 'public.profiles': 'Usuários e funcionários',
  'public.role_permissions': 'Regras de acesso', 'public.audit_logs': 'Auditoria', 'auth.users': 'Contas de acesso', 'auth.identities': 'Contas de acesso',
};

const quando = (d: string | null) => (d ? new Date(d).toLocaleString('pt-BR') : '—');
function resumo(r: Record<string, unknown> | null) {
  if (!r) return '—';
  const v = r.name ?? r.full_name ?? r.code ?? r.sku ?? r.title ?? r.email ?? r.id;
  return String(v ?? '—');
}

export function SyncPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['sync'], queryFn: () => api<Sync>('sync'), enabled: offline, refetchInterval: 10000 });
  const [codigo, setCodigo] = useState('');
  const [nomeMaquina, setNomeMaquina] = useState('');
  const [novoNome, setNovoNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [codigoGerado, setCodigoGerado] = useState<{ code: string; node: string; name: string } | null>(null);

  const done = (r: { message?: string }) => { if (r.message) toast.success(r.message); qc.invalidateQueries({ queryKey: ['sync'] }); };
  const fail = (e: Error) => toast.error(e.message);
  const config = useMutation({ mutationFn: (b: Record<string, unknown>) => api<{ message: string }>('sync/config', b), onSuccess: done, onError: fail });
  const addNode = useMutation({
    mutationFn: () => api<{ code: string; node: string; name: string }>('sync/node-add', { name: novoNome, address: endereco || q.data?.sugestao_endereco }),
    onSuccess: (r) => { setCodigoGerado(r); setNovoNome(''); done({}); }, onError: fail,
  });
  const removeNode = useMutation({ mutationFn: (node: string) => api<{ message: string }>('sync/node-remove', { node }), onSuccess: done, onError: fail });
  const agora = useMutation({ mutationFn: () => api<{ message: string }>('sync/now', {}), onSuccess: done, onError: (e: Error) => { fail(e); qc.invalidateQueries({ queryKey: ['sync'] }); } });
  const resolver = useMutation({ mutationFn: (id: number | null) => api<{ message: string }>('sync/resolve', { id }), onSuccess: done, onError: fail });

  if (!offline) return <Alert tone="info" title="Disponível só na versão local">A sincronização liga as instalações locais da Vacuum Center entre si.</Alert>;
  const copiar = (t: string) => navigator.clipboard?.writeText(t).then(() => toast.success('Código copiado.'), () => toast.error('Não foi possível copiar.'));

  return (
    <QueryState isLoading={q.isLoading} error={q.error}>
      {q.data && (() => {
        const d = q.data;
        const ehFilial = d.role === 'filial';
        return (
          <div className="space-y-4">
            <Card
              title={<span className="inline-flex items-center gap-2"><RefreshCw className="h-4 w-4" /> Sincronizar Dados</span>}
              actions={<Badge tone={d.enabled ? 'success' : 'neutral'}>{d.enabled ? `Ativa — ${ehFilial ? `filial ${d.node}` : 'central'}` : 'Desligada'}</Badge>}
            >
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1 h-5 w-5" checked={d.enabled} disabled={config.isPending}
                  onChange={(e) => {
                    if (e.target.checked || window.confirm('Desativar a sincronização? Esta máquina para de enviar e receber dados (nada é apagado).')) {
                      config.mutate({ enabled: e.target.checked });
                    }
                  }} />
                <span>
                  <span className="font-medium">Ativar sincronização com outras máquinas</span>
                  <span className="block text-sm text-slate-500">
                    Quando ativa, esta máquina <b>recebe</b> tudo que as outras publicaram e <b>envia</b> o que é feito aqui, em qualquer internet ou local.
                    Desativada, funciona só com os dados deste computador.
                  </span>
                </span>
              </label>
              {d.enabled && (
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <StatCard label="Enviados" value={ehFilial ? d.sent : "—"} />
                  <StatCard label="Recebidos" value={d.received} />
                  <StatCard label="Aguardando envio" value={ehFilial ? d.pending : '—'} />
                  <StatCard label="Conflitos abertos" value={d.conflicts_open} tone={d.conflicts_open ? 'warning' : 'neutral'} />
                </div>
              )}
              {d.enabled && ehFilial && (
                <div className="mt-3 text-sm text-slate-600">
                  Última sincronização: <b>{quando(d.last_ok)}</b>
                  {d.last_error && <Alert tone="warning" className="mt-2" title="Sem contato com a central no momento">{d.last_error} Os dados ficam guardados e são enviados quando a conexão voltar.</Alert>}
                </div>
              )}
              {d.enabled && ehFilial && (
                <Button className="mt-3" variant="secondary" icon={<RefreshCw className="h-4 w-4" />} loading={agora.isPending} onClick={() => agora.mutate()}>Sincronizar agora</Button>
              )}
            </Card>

            <Card title={<span className="inline-flex items-center gap-2"><Server className="h-4 w-4" /> Função desta máquina</span>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nome desta máquina" hint="Aparece para as outras máquinas, ex.: Matriz, Filial Campinas.">
                  <div className="flex gap-2">
                    <Input defaultValue={d.machine_name} onChange={(e) => setNomeMaquina(e.target.value)} />
                    <Button variant="secondary" disabled={!nomeMaquina} onClick={() => config.mutate({ machine_name: nomeMaquina })}>Salvar</Button>
                  </div>
                </Field>
                <div className="text-sm">
                  <p className="mb-2 font-medium">Esta máquina é:</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant={!ehFilial ? 'primary' : 'secondary'} disabled={d.enabled || config.isPending} onClick={() => config.mutate({ role: 'central' })}>Central</Button>
                    <span className="self-center text-slate-500">{ehFilial ? `Filial ${d.node}` : ''}</span>
                  </div>
                  <p className="mt-2 text-slate-500">
                    A <b>central</b> recebe e repassa os dados de todas. Para tornar esta máquina uma <b>filial</b>, cole abaixo o código gerado na central.
                    {d.enabled && ' Desative a sincronização para trocar a função.'}
                  </p>
                </div>
              </div>
            </Card>

            {ehFilial || !d.enabled ? (
              <Card title={<span className="inline-flex items-center gap-2"><Link2 className="h-4 w-4" /> Conectar como filial</span>}>
                {ehFilial && d.connected && <p className="mb-3 text-sm">Conectada à central <span className="font-mono">{d.central_url}</span> como filial <b>{d.node}</b>.</p>}
                <Field label="Código de conexão (gerado na central)" hint="Na central: Configurações > Sincronizar Dados > Adicionar máquina.">
                  <Textarea rows={3} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="VC1.eyJ1Ijoi..." disabled={d.enabled} />
                </Field>
                <Button className="mt-2" icon={<Link2 className="h-4 w-4" />} disabled={!codigo.trim() || d.enabled} loading={config.isPending}
                  onClick={() => config.mutate({ role: 'filial', code: codigo, machine_name: nomeMaquina || undefined })}>
                  Conectar à central
                </Button>
              </Card>
            ) : null}

            {!ehFilial && (
              <Card title="Máquinas conectadas a esta central">
                {d.nodes.length === 0 ? (
                  <p className="text-sm text-slate-500">Nenhuma máquina adicionada ainda.</p>
                ) : (
                  <Table head={<tr><th>Letra</th><th>Nome</th><th>Último contato</th><th>Endereço</th><th /></tr>}>
                    {d.nodes.map((n) => (
                      <tr key={n.node}>
                        <td className="font-mono font-semibold">{n.node}</td><td>{n.name}</td><td>{quando(n.last_seen)}</td>
                        <td className="font-mono text-xs">{n.last_ip ?? '—'}</td>
                        <td className="text-right">
                          <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />}
                            onClick={() => { if (window.confirm(`Remover a máquina "${n.name}"? Ela deixa de sincronizar (os dados que já enviou continuam aqui).`)) removeNode.mutate(n.node); }}>
                            Remover
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
                <div className="mt-4 grid gap-3 sm:grid-cols-[1fr,1fr,auto] sm:items-end">
                  <Field label="Nome da nova máquina"><Input value={novoNome} onChange={(e) => setNovoNome(e.target.value)} placeholder="Ex.: Filial Campinas" /></Field>
                  <Field label="Endereço desta central" hint={d.tailscale ? 'Endereço do Tailscale detectado.' : 'Instale o Tailscale para acesso de outros locais.'}>
                    <Input value={endereco || d.sugestao_endereco || ''} onChange={(e) => setEndereco(e.target.value)} />
                  </Field>
                  <Button icon={<Plus className="h-4 w-4" />} disabled={!novoNome.trim()} loading={addNode.isPending} onClick={() => addNode.mutate()}>Adicionar máquina</Button>
                </div>
                {codigoGerado && (
                  <Alert tone="success" className="mt-4" title={`Código da máquina ${codigoGerado.node} — ${codigoGerado.name}`}>
                    <p className="mb-2">Cole este código na outra máquina (Configurações &gt; Sincronizar Dados &gt; Conectar como filial). Ele só aparece agora.</p>
                    <div className="flex gap-2">
                      <code className="block flex-1 break-all rounded bg-white p-2 text-xs">{codigoGerado.code}</code>
                      <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(codigoGerado.code)}>Copiar</Button>
                    </div>
                  </Alert>
                )}
              </Card>
            )}

            <Card title="Conflitos e avisos" actions={d.conflicts_open > 0 ? (
              <Button size="sm" variant="secondary" icon={<CheckCheck className="h-4 w-4" />} onClick={() => resolver.mutate(null)}>Marcar todos como vistos</Button>
            ) : undefined}>
              {d.conflicts.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhum conflito. Quando o mesmo registro for editado em duas máquinas ao mesmo tempo, vale a edição mais recente e a outra versão aparece aqui.</p>
              ) : (
                <Table head={<tr><th>Quando</th><th>Tipo</th><th>Onde</th><th>Ficou</th><th>Descartado</th><th>Detalhe</th><th /></tr>}>
                  {d.conflicts.map((c) => (
                    <tr key={c.id} className={c.resolved_at ? 'opacity-50' : ''}>
                      <td className="whitespace-nowrap">{quando(c.created_at)}</td>
                      <td><Badge tone={c.kind === 'erro' ? 'danger' : 'warning'}>{c.kind === 'edicao' ? 'Edição' : c.kind === 'estoque' ? 'Estoque' : 'Erro'}</Badge></td>
                      <td>{c.tbl ? TABELAS[c.tbl] ?? c.tbl : '—'}</td>
                      <td>{resumo(c.kept)}{c.kept_origin && <span className="text-xs text-slate-500"> (máq. {c.kept_origin})</span>}</td>
                      <td>{resumo(c.discarded)}{c.discarded_origin && <span className="text-xs text-slate-500"> (máq. {c.discarded_origin})</span>}</td>
                      <td className="max-w-xs text-sm">{c.detail}</td>
                      <td>{!c.resolved_at && <Button size="sm" variant="ghost" onClick={() => resolver.mutate(c.id)}>Visto</Button>}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>

            <Alert tone="info" title="Como ligar máquinas em internets e locais diferentes">
              <ol className="ml-4 list-decimal space-y-1">
                <li>Instale o <b>Tailscale</b> (tailscale.com, gratuito) na central e em cada filial, entrando com a mesma conta.</li>
                <li>Na <b>central</b>: ative a sincronização e clique em <b>Adicionar máquina</b> para gerar o código.</li>
                <li>Na <b>filial</b>: cole o código em <b>Conectar como filial</b> e ative a sincronização.</li>
              </ol>
              <p className="mt-2">Só circulam dados da Vacuum Center (cadastros, pedidos, produção, estoque, manutenção, pessoas, financeiro, auditoria e contas de acesso). Configurações locais, hotspot e e-mail ficam em cada máquina.</p>
            </Alert>
          </div>
        );
      })()}
    </QueryState>
  );
}
