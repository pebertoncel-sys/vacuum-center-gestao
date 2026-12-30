import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCheck, Copy, DatabaseBackup, KeyRound, ListOrdered, Link2, Network, Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Badge, Card, StatCard, Table } from '@/components/ui/Data';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/auth/AuthProvider';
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
  senha_rede: boolean; senha_rede_em: string | null;
  peers: { peer: string; last_ok: string | null; last_error: string | null }[];
  nodes: { node: string; name: string; url: string | null; last_seen: string | null; last_ip: string | null; created_at: string; removido: boolean; eu: boolean }[];
  servidores?: { no: string; nome: string; url: string | null; central: boolean; eu: boolean }[];
  copias?: Record<string, { em: string; tabelas: number; registros: number; dif: { tabela: string; aqui: number; la: number }[] }>;
  versoes?: Record<string, string | null>; versao_github?: string | null;
  limpeza?: { situacao: 'esperando' | 'andamento' | 'feita' | 'erro'; em: string | null; registros: number | null; sobra: number | null; backup: string | null; erro: string | null } | null;
  backup?: { ultimo: { nome: string; em: string; bytes: number } | null; quantidade: number; erro: string | null };
  conflicts: Conflito[]; sugestao_endereco: string | null; tailscale: string | null; link_publico: string | null;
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
  'public.role_permissions': 'Regras de acesso', 'public.employee_compensation': 'Salários e jornadas', 'public.audit_logs': 'Auditoria', 'auth.users': 'Contas de acesso', 'auth.identities': 'Contas de acesso',
  'public.invitations': 'Convites', 'public.notifications': 'Avisos', 'public.conversation_reads': 'Conversas lidas', 'public.system_settings': 'Configurações',
  'public.ponto_totens': 'Totens do ponto', 'public.ponto_totem_chaves': 'Totens do ponto', 'private.ponto_config': 'Segredo do ponto', 'public.time_punches': 'Ponto',
  'public.messages': 'Mensagens', 'public.conversations': 'Conversas', 'public.tasks': 'Tarefas', 'public.work_reports': 'Relatórios de trabalho',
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
  const { signOut } = useAuth();
  const q = useQuery({ queryKey: ['sync'], queryFn: () => api<Sync>('sync'), enabled: offline, refetchInterval: 10000 });
  const [codigo, setCodigo] = useState('');
  const [nomeMaquina, setNomeMaquina] = useState('');
  const [novoNome, setNovoNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [codigoGerado, setCodigoGerado] = useState<{ code: string; node: string; name: string } | null>(null);
  const [senhaRede, setSenhaRede] = useState('');
  const [senhaRede2, setSenhaRede2] = useState('');
  const [entrar, setEntrar] = useState({ endereco: '', senha: '', nome: '', substituir: true });
  const [linkAutorizar, setLinkAutorizar] = useState<string | null>(null);

  const done = (r: { message?: string }) => { if (r.message) toast.success(r.message); qc.invalidateQueries({ queryKey: ['sync'] }); };
  const fail = (e: Error) => toast.error(e.message);
  const config = useMutation({ mutationFn: (b: Record<string, unknown>) => api<{ message: string }>('sync/config', b), onSuccess: done, onError: fail });
  const addNode = useMutation({
    mutationFn: () => api<{ code: string; node: string; name: string }>('sync/node-add', { name: novoNome, address: endereco || q.data?.sugestao_endereco }),
    onSuccess: (r) => { setCodigoGerado(r); setNovoNome(''); done({}); }, onError: fail,
  });
  const removeNode = useMutation({ mutationFn: (node: string) => api<{ message: string }>('sync/node-remove', { node }), onSuccess: done, onError: fail });
  const agora = useMutation({ mutationFn: () => api<{ message: string }>('sync/now', {}), onSuccess: done, onError: (e: Error) => { fail(e); qc.invalidateQueries({ queryKey: ['sync'] }); } });
  const salvarSenhaRede = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('sync_rede_definir_senha', { p_senha: senhaRede })),
    onSuccess: () => { setSenhaRede(''); setSenhaRede2(''); done({ message: 'Senha da rede salva. Passe para quem for instalar novas máquinas.' }); }, onError: fail,
  });
  const entrarRede = useMutation({
    mutationFn: () => api<{ message: string; trocou?: boolean }>('sync/entrar-rede', entrar),
    onSuccess: (r) => {
      setEntrar({ endereco: '', senha: '', nome: '', substituir: true });
      // As contas agora são as do central: a sessão antiga desta máquina não vale mais.
      if (r.trocou) void signOut(r.message); else done(r);
    }, onError: fail,
  });
  const abrirPorta = useMutation({
    mutationFn: () => api<{ message?: string; link?: string }>('sync/porta', {}),
    onSuccess: (r) => { setLinkAutorizar(r.link ?? null); done(r); }, onError: fail,
  });
  const ordenar = useMutation({
    mutationFn: async (ordem: string[]) => unwrap(await supabase.rpc('rede_definir_prioridade', { p_ordem: ordem })),
    onSuccess: () => done({ message: 'Ordem salva. Vale para todos os aparelhos.' }), onError: fail,
  });
  const recopiar = useMutation({ mutationFn: (node: string) => api<{ message: string }>('sync/recopiar', { node }), onSuccess: done, onError: fail });
  const atualizar = useMutation({ mutationFn: (node: string) => api<{ message: string }>('sync/atualizar', { node }), onSuccess: done, onError: fail });
  const backup = useMutation({ mutationFn: () => api<{ message: string }>('sync/backup', {}), onSuccess: done, onError: fail });
  const resolver = useMutation({ mutationFn: (id: number | null) => api<{ message: string }>('sync/resolve', { id }), onSuccess: done, onError: fail });

  if (!offline) return <Alert tone="info" title="Disponível só na versão local">A sincronização liga as instalações locais da Vacuum Center entre si.</Alert>;
  const copiar = (t: string) => navigator.clipboard?.writeText(t).then(() => toast.success('Código copiado.'), () => toast.error('Não foi possível copiar.'));

  return (
    <QueryState isLoading={q.isLoading} error={q.error}>
      {q.data && (() => {
        const d = q.data;
        const ehFilial = d.role === 'filial';
        const outras = d.nodes.filter((n) => !n.eu && !n.removido);
        const naRede = d.enabled && outras.length > 0;
        const peer = (node: string) => d.peers.find((p) => p.peer === node);
        return (
          <div className="space-y-4">
            <Card
              title={<span className="inline-flex items-center gap-2"><RefreshCw className="h-4 w-4" /> Sincronizar Dados</span>}
              actions={<Badge tone={d.enabled ? 'success' : 'neutral'}>{d.enabled ? (naRede ? `Ativa — máquina ${d.node} da rede` : `Ativa — ${ehFilial ? `filial ${d.node}` : 'central'}`) : 'Desligada'}</Badge>}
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
                  <StatCard label="Enviados" value={naRede || ehFilial ? d.sent : '—'} />
                  <StatCard label="Recebidos" value={d.received} />
                  <StatCard label="Aguardando envio" value={naRede || ehFilial ? d.pending : '—'} />
                  <StatCard label="Conflitos abertos" value={d.conflicts_open} tone={d.conflicts_open ? 'warning' : 'neutral'} />
                </div>
              )}
              {(naRede || (d.enabled && ehFilial)) && (
                <div className="mt-3 text-sm text-slate-600">
                  Última sincronização: <b>{quando(d.last_ok)}</b>
                  {d.last_error && (d.last_error.startsWith('Fora do ar agora')
                    ? <Alert tone="info" className="mt-2" title="Algumas máquinas fora do ar: a rede segue funcionando">{d.last_error} Quando elas voltarem, recebem tudo sozinhas.</Alert>
                    : <Alert tone="warning" className="mt-2" title="Sem contato com as outras máquinas no momento">{d.last_error} Os dados ficam guardados e são enviados quando a conexão voltar.</Alert>)}
                </div>
              )}
              {(naRede || (d.enabled && ehFilial)) && (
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

            {d.enabled && (
              <Card title={<span className="inline-flex items-center gap-2"><Network className="h-4 w-4" /> Porta desta máquina na rede</span>}
                actions={<Badge tone={d.link_publico ? 'success' : 'warning'}>{d.link_publico ? 'Aberta' : 'Fechada'}</Badge>}>
                <p className="mb-3 text-sm text-slate-600">
                  Com a porta aberta (link pela internet do Tailscale), as outras máquinas da rede chegam nesta, <b>mesmo usando outra conta do Tailscale</b>,
                  e conseguem enviar e buscar dados aqui. Fechada, esta máquina ainda envia e busca dados nas outras, mas ninguém consegue chamar ela.
                </p>
                {d.link_publico
                  ? <p className="text-sm">Endereço desta máquina para a rede: <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">{d.link_publico}</code>
                      <Button size="sm" variant="ghost" className="ml-1" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.link_publico!)}>Copiar</Button></p>
                  : <Button icon={<Network className="h-4 w-4" />} loading={abrirPorta.isPending} onClick={() => abrirPorta.mutate()}>Abrir a porta desta máquina</Button>}
                {linkAutorizar && !d.link_publico && (
                  <Alert tone="warning" className="mt-3" title="Falta autorizar na conta do Tailscale desta máquina">
                    Abra <a className="break-all font-mono underline" href={linkAutorizar} target="_blank" rel="noreferrer">{linkAutorizar}</a>, autorize o link pela internet e clique de novo em <b>Abrir a porta desta máquina</b>.
                  </Alert>
                )}
              </Card>
            )}

            {d.enabled && (
              <Card title={<span className="inline-flex items-center gap-2"><KeyRound className="h-4 w-4" /> Senha da rede</span>}
                actions={<Badge tone={d.senha_rede ? 'success' : 'warning'}>{d.senha_rede ? 'Definida' : 'Sem senha'}</Badge>}>
                <p className="mb-3 text-sm text-slate-600">
                  Quem instalar o sistema numa máquina nova digita o <b>endereço de qualquer máquina da rede</b> e esta <b>senha</b> para virar mais um banco de dados da rede.
                  A senha fica guardada protegida (ninguém consegue ver, só trocar), vale em todas as máquinas da rede e nunca vai para o GitHub.
                  {d.senha_rede_em && <> Definida em {quando(d.senha_rede_em)}.</>}
                </p>
                {d.sugestao_endereco && (
                  <p className="mb-3 text-sm">Endereço desta máquina: <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">{d.sugestao_endereco}</code>
                    <Button size="sm" variant="ghost" className="ml-1" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.sugestao_endereco!)}>Copiar</Button></p>
                )}
                <form className="grid gap-3 sm:grid-cols-[1fr,1fr,auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (senhaRede.length >= 10 && senhaRede === senhaRede2) salvarSenhaRede.mutate(); }}>
                  <Field label={d.senha_rede ? 'Nova senha da rede' : 'Senha da rede'} hint="Pelo menos 10 caracteres.">
                    <PasswordInput autoComplete="new-password" value={senhaRede} onChange={(e) => setSenhaRede(e.target.value)} showStrength strengthValue={senhaRede} />
                  </Field>
                  <Field label="Repita a senha" error={senhaRede2 && senhaRede !== senhaRede2 ? 'As senhas não são iguais.' : undefined}>
                    <PasswordInput autoComplete="new-password" value={senhaRede2} onChange={(e) => setSenhaRede2(e.target.value)} />
                  </Field>
                  <Button type="submit" icon={<KeyRound className="h-4 w-4" />} disabled={senhaRede.length < 10 || senhaRede !== senhaRede2} loading={salvarSenhaRede.isPending}>Salvar senha</Button>
                </form>
                {d.senha_rede && <p className="mt-2 text-xs text-slate-500">Trocar a senha não tira as máquinas que já entraram; só vale para as próximas.</p>}
              </Card>
            )}

            {outras.length === 0 && !d.senha_rede && (
              <Card title={<span className="inline-flex items-center gap-2"><Network className="h-4 w-4" /> Tornar esta máquina um banco reserva</span>}>
                <p className="mb-3 text-sm text-slate-600">
                  Use nesta máquina se o <b>banco central é outro computador</b>. Ela passa a guardar a cópia completa do central, atualizada o tempo todo,
                  e segura o sistema sozinha quando o central cair. Não use no próprio central.
                </p>
                <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); if (entrar.endereco && entrar.senha) entrarRede.mutate(); }}>
                  <Field label="Endereço do banco central" hint="No central: Configurações › Sincronizar Dados › Senha da rede. Ex.: https://nome.ts.net">
                    <Input value={entrar.endereco} onChange={(e) => setEntrar({ ...entrar, endereco: e.target.value })} placeholder="https://" />
                  </Field>
                  <Field label="Senha da rede">
                    <PasswordInput autoComplete="off" value={entrar.senha} onChange={(e) => setEntrar({ ...entrar, senha: e.target.value })} />
                  </Field>
                  <Field label="Nome desta máquina" hint="Ex.: Reserva">
                    <Input value={entrar.nome} maxLength={60} onChange={(e) => setEntrar({ ...entrar, nome: e.target.value })} />
                  </Field>
                  <label className="flex items-start gap-3 text-sm sm:col-span-3">
                    <input type="checkbox" className="mt-0.5 h-5 w-5" checked={entrar.substituir} onChange={(e) => setEntrar({ ...entrar, substituir: e.target.checked })} />
                    <span><b>Trocar os dados desta máquina pelos do central</b> (recomendado)
                      <span className="block text-steel-500">Um backup dos dados daqui é feito antes, na pasta backups do sistema. Desmarque só se esta máquina tem dados que precisam ir para o central.</span></span>
                  </label>
                  <div className="sm:col-span-3">
                    <Button type="submit" icon={<Network className="h-4 w-4" />} disabled={!entrar.endereco.trim() || !entrar.senha} loading={entrarRede.isPending}
                      onClick={(e) => { if (!window.confirm(entrar.substituir ? 'Trocar os dados desta máquina pelos do banco central? As contas e os cadastros feitos só aqui saem (fica um backup). Depois, entre com a conta do central.' : 'Entrar na rede sem trocar os dados? O que existe nesta máquina será enviado para o central e misturado com os dados dele.')) e.preventDefault(); }}>
                      Tornar banco reserva
                    </Button>
                  </div>
                </form>
              </Card>
            )}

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

            {naRede && !!d.servidores?.length && (
              <Card title={<span className="inline-flex items-center gap-2"><ListOrdered className="h-4 w-4" /> Prioridade dos servidores</span>}>
                <p className="mb-3 text-sm text-slate-600">
                  Os aparelhos usam sempre o primeiro que estiver no ar. O <b>central é sempre o primeiro</b>: se ele cair, passam para o 2º; se esse também cair, para o 3º, e assim por diante.
                  Quando um da frente volta, retornam sozinhos.
                </p>
                <ol className="space-y-2">
                  {d.servidores.map((s, i, l) => {
                    const mover = (passo: number) => { const o = l.map((x) => x.no); [o[i], o[i + passo]] = [o[i + passo], o[i]]; ordenar.mutate(o); };
                    const p = peer(s.no), copia = d.copias?.[s.no], versao = d.versoes?.[s.no];
                    // Sem versão informada, a máquina já trocou dados mas é de antes desta tela.
                    const antiga = !s.eu && !p?.last_error && !!d.versoes && s.no in d.versoes && (!versao || (!!d.versao_github && versao !== d.versao_github));
                    return (
                      <li key={s.no} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                        <span className="font-semibold">{i + 1}º</span>
                        <span className="min-w-0 flex-1">
                          <b>{s.nome}</b>{s.central && ' (central)'}{s.eu && ' — em uso agora'}
                          <span className="block break-all font-mono text-xs text-slate-500">{s.url ?? 'sem endereço: abra a porta desta máquina'}</span>
                          {copia && <span className="block text-xs text-slate-500">
                            {copia.dif.length === 0
                              ? `Cópia completa: ${copia.registros} registros iguais em ${copia.tabelas} tabelas (conferido às ${new Date(copia.em).toLocaleTimeString('pt-BR')}).`
                              : `Copiando: ${copia.dif.slice(0, 4).map((x) => `${TABELAS[x.tabela] ?? x.tabela} (aqui ${x.aqui}, lá ${x.la})`).join(', ')}${copia.dif.length > 4 ? ` e mais ${copia.dif.length - 4}` : ''}.`}
                          </span>}
                          {(versao || antiga) && <span className={`block text-xs ${antiga ? 'text-amber-700' : 'text-slate-500'}`}>Versão do sistema: {versao ? versao.slice(0, 7) : 'antiga'}{antiga ? ' — precisa atualizar para copiar tudo e assumir a rede direito.' : ''}</span>}
                          {s.url && !s.url.startsWith('https:') && <span className="block text-xs text-amber-700">Sem link https: os celulares não conseguem usar esta máquina. Abra a porta dela.</span>}
                        </span>
                        {!s.eu && (p?.last_error ? <Badge tone="warning">Fora do ar</Badge> : p?.last_ok ? <Badge tone="success">No ar</Badge> : <Badge tone="neutral">Aguardando</Badge>)}
                        {antiga && <Button size="sm" variant="secondary" loading={atualizar.isPending && atualizar.variables === s.no}
                          onClick={() => { if (window.confirm(`Atualizar "${s.nome}" agora? Ela fica fora do ar por 1 ou 2 minutos.`)) atualizar.mutate(s.no); }}>Atualizar esta máquina</Button>}
                        {!s.eu && <Button size="sm" variant="ghost" loading={recopiar.isPending && recopiar.variables === s.no} onClick={() => recopiar.mutate(s.no)}>Copiar tudo de novo</Button>}
                        {s.url && <Button size="sm" variant="ghost" icon={<Copy className="h-4 w-4" />} aria-label={`Copiar o endereço de ${s.nome}`} onClick={() => copiar(s.url!)} />}
                        {!s.central && l.length > 2 && <>
                          <Button size="sm" variant="ghost" icon={<ArrowUp className="h-4 w-4" />} aria-label={`Subir ${s.nome}`} disabled={i <= 1 || ordenar.isPending} onClick={() => mover(-1)} />
                          <Button size="sm" variant="ghost" icon={<ArrowDown className="h-4 w-4" />} aria-label={`Descer ${s.nome}`} disabled={i === l.length - 1 || ordenar.isPending} onClick={() => mover(1)} />
                        </>}
                      </li>
                    );
                  })}
                </ol>
                <Alert tone="info" className="mt-3" title="Aparelho que nunca abriu o app">
                  Com o central desligado, o endereço dele não abre num navegador novo. Nesse caso, abra o endereço do próximo da lista (botão de copiar). Aparelhos com o app instalado trocam sozinhos.
                </Alert>
              </Card>
            )}

            {d.limpeza && (
              <Card title={<span className="inline-flex items-center gap-2"><RefreshCw className="h-4 w-4" /> Igual ao central</span>}
                actions={<Badge tone={{ feita: 'success', erro: 'warning', andamento: 'info', esperando: 'neutral' }[d.limpeza.situacao] as 'success'}>
                  {{ feita: 'Feito', erro: 'Adiado', andamento: 'Copiando…', esperando: 'Esperando o central' }[d.limpeza.situacao]}</Badge>}>
                <p className="text-sm text-slate-600">
                  Toda vez que esta máquina liga e o central está no ar, os dados dela são apagados e dão lugar aos do central. O que foi gravado aqui com o central desligado é enviado a ele antes.
                  Enquanto o central não responde, nada é apagado e ela funciona como ponto de acesso.
                  {d.limpeza.em && <> Última vez: <b>{quando(d.limpeza.em)}</b>, {d.limpeza.registros} registros copiados{d.limpeza.sobra ? ` e ${d.limpeza.sobra} que só existiam aqui apagados` : ''}.</>}
                  {d.limpeza.backup && <> Backup de antes: <span className="break-all font-mono text-xs">{d.limpeza.backup}</span>.</>}
                </p>
                {d.limpeza.erro && <Alert tone="warning" className="mt-2" title="Ainda não foi feito; nada foi apagado">{d.limpeza.erro}</Alert>}
              </Card>
            )}

            {d.backup && (
              <Card title={<span className="inline-flex items-center gap-2"><DatabaseBackup className="h-4 w-4" /> Backup desta máquina</span>}
                actions={<Badge tone={d.backup.erro ? 'danger' : d.backup.ultimo ? 'success' : 'neutral'}>{d.backup.erro ? 'Falhou' : d.backup.ultimo ? 'Em dia' : 'Ainda não feito'}</Badge>}>
                <p className="text-sm text-slate-600">
                  Cada máquina guarda sozinha um backup do banco a cada 12 horas, na pasta <b>backups</b> do sistema (ficam os 10 últimos).
                  {d.backup.ultimo && <> Último: <b>{quando(d.backup.ultimo.em)}</b> ({(d.backup.ultimo.bytes / 1e6).toFixed(1)} MB); guardados: {d.backup.quantidade}.</>}
                </p>
                {d.backup.erro && <Alert tone="warning" className="mt-2" title="O último backup falhou">{d.backup.erro}</Alert>}
                <Button className="mt-3" variant="secondary" icon={<DatabaseBackup className="h-4 w-4" />} loading={backup.isPending} onClick={() => backup.mutate()}>Fazer backup agora</Button>
              </Card>
            )}

            {d.enabled && outras.length > 0 && (
              <Card title="Máquinas da rede (malha)">
                <Table head={<tr><th>Letra</th><th>Nome</th><th>Situação</th><th>Última troca com esta</th><th>Endereço</th><th /></tr>}>
                  {d.nodes.map((n) => {
                    const p = peer(n.node);
                    return (
                      <tr key={n.node} className={n.removido ? 'opacity-50' : ''}>
                        <td className="font-mono font-semibold">{n.node}</td><td>{n.name}</td>
                        <td>{n.eu ? <Badge tone="info">Esta máquina</Badge> : n.removido ? <Badge tone="neutral">Removida</Badge>
                          : p?.last_error ? <Badge tone="warning">Fora do ar</Badge> : p?.last_ok ? <Badge tone="success">No ar</Badge> : <Badge tone="neutral">Aguardando</Badge>}</td>
                        <td>{n.eu ? '—' : quando(p?.last_ok ?? n.last_seen)}</td>
                        <td className="break-all font-mono text-xs">{n.url ?? '—'}</td>
                        <td className="text-right">
                          {!n.eu && !n.removido && (
                            <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />}
                              onClick={() => { if (window.confirm(`Remover a máquina "${n.name}" da rede? Todas as máquinas deixam de trocar dados com ela (os dados que ela já enviou continuam).`)) removeNode.mutate(n.node); }}>
                              Remover
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Table>
              </Card>
            )}

            {!ehFilial && !naRede && (
              <Card title="Adicionar máquina por código (modo antigo)">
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

            <Alert tone="info" title="Como colocar uma máquina nova na rede de bancos">
              <ol className="ml-4 list-decimal space-y-1">
                <li>No <b>banco central</b>: ative a sincronização, clique em <b>Abrir a porta desta máquina</b> e defina a <b>senha da rede</b> acima.</li>
                <li>Na <b>máquina nova</b> (pode ser de outra conta do Tailscale): rode o instalador, escolha <b>1 (banco reserva)</b> e digite o endereço de uma máquina da rede e a senha da rede.
                  Ou, numa máquina já instalada, use <b>Tornar esta máquina um banco reserva</b> aqui. Depois, abra a porta dela também.</li>
                <li>Pronto: ela recebe tudo e as contas de acesso passam a valer nela também. <b>Se o central cair, os aparelhos passam sozinhos para ela</b> e voltam quando ele voltar.
                  Para isso a porta dela precisa estar aberta, e cada aparelho precisa ter aberto o app uma vez depois que ela entrou.</li>
              </ol>
              <p className="mt-2">A rede é em <b>malha</b>: cada máquina guarda a cópia completa e troca dados com todas as outras que estiverem no ar. Se quase todas caírem, as que sobrarem seguem com todos os dados e entregam tudo às outras quando voltarem.
                Circulam os dados da Vacuum Center (cadastros, pedidos, produção, estoque, manutenção, pessoas, salários, financeiro, ponto, auditoria e contas de acesso). Os totens, o segredo do ponto, os convites, os avisos e as configurações também. Só o endereço, o hotspot e a conta de e-mail dos convites ficam em cada máquina.</p>
            </Alert>
          </div>
        );
      })()}
    </QueryState>
  );
}
