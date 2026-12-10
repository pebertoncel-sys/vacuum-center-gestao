import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircle, CheckCircle2, CloudDownload, KeyRound, RefreshCw } from 'lucide-react';
import { Badge, Card } from '@/components/ui/Data';
import { Field, Input, Select } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { api } from './NetworkPanel';

interface Atualizacao {
  repositorio: string | null; ramo: string; desenvolvimento: boolean;
  instalada: { sha: string | null; data: string | null; mensagem?: string | null; atualizado_em?: string | null };
  ultima: {
    em: string; sha?: string; data?: string | null; mensagem?: string; nova?: boolean; erro: string | null;
    atras?: number | null; pendentes?: { sha: string; data: string | null; mensagem: string }[];
  } | null;
  verificando: boolean; automatico: boolean; horario: 'sempre' | 'madrugada'; tem_chave: boolean;
  estado: { etapa: string; situacao: 'andamento' | 'concluida' | 'erro'; erro?: string | null; versao?: string; em: string } | null;
}

const offline = import.meta.env.MODE === 'offline';
const curto = (sha?: string | null) => (sha ? sha.slice(0, 7) : '—');
const quando = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR') : '—');

export function UpdatesPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const [token, setToken] = useState('');
  const [esperando, setEsperando] = useState(false);
  const q = useQuery({
    queryKey: ['atualizacao'], queryFn: () => api<Atualizacao>('atualizacao'), enabled: offline,
    refetchInterval: (query) => (esperando || query.state.data?.estado?.situacao === 'andamento' ? 4000 : 30000),
    retry: esperando ? 30 : 1, retryDelay: 4000,
  });
  const done = (r: { message?: string }) => { if (r.message) toast.success(r.message); qc.invalidateQueries({ queryKey: ['atualizacao'] }); };
  const fail = (e: Error) => toast.error(e.message);
  const config = useMutation({ mutationFn: (b: Record<string, unknown>) => api<{ message: string }>('atualizacao/config', b), onSuccess: (r) => { setToken(''); done(r); }, onError: fail });
  const verificar = useMutation({
    mutationFn: () => api<{ message: string; atualizando?: boolean }>('atualizacao/verificar', {}),
    onSuccess: (r) => { if (r.atualizando) { setEsperando(true); setTimeout(() => setEsperando(false), 10 * 60_000); } done(r); }, onError: fail,
  });
  const aplicar = useMutation({
    mutationFn: () => api<{ message: string }>('atualizacao/aplicar', {}),
    onSuccess: (r) => { setEsperando(true); setTimeout(() => setEsperando(false), 10 * 60_000); done(r); }, onError: fail,
  });

  if (!offline) return <Alert tone="info">As atualizações automáticas valem para o sistema instalado no computador da empresa.</Alert>;

  const d = q.data;
  const andamento = d?.estado?.situacao === 'andamento' || (esperando && !d);
  return (
    <QueryState isLoading={q.isLoading} error={esperando ? null : q.error}>
      {andamento || (esperando && q.isError) ? (
        <Alert tone="info" title="Atualizando o sistema…">
          {d?.estado?.etapa ?? 'Reiniciando o servidor'}. O sistema fica fora do ar por 1 ou 2 minutos e volta sozinho. Não desligue o computador.
        </Alert>
      ) : null}
      {d && (
        <div className="grid gap-4">
          {d.estado?.situacao === 'erro' && (
            <Alert tone="error" title="A última atualização não foi concluída">{d.estado.erro}</Alert>
          )}
          {d.estado?.situacao === 'concluida' && d.estado.versao === d.instalada.sha && (
            <Alert tone="success" title="Sistema atualizado">Versão {curto(d.instalada.sha)} instalada em {quando(d.estado.em)}.</Alert>
          )}
          {d.desenvolvimento && (
            <Alert tone="warning" title="Computador de desenvolvimento">
              Este computador roda o sistema direto da pasta do repositório (git). Aqui a atualização é feita com <code>git pull</code>; nos computadores instalados pelo INSTALAR ela é automática.
            </Alert>
          )}

          <Card title={<span className="inline-flex items-center gap-2"><CloudDownload className="h-4 w-4" /> Versão do sistema</span>}
            actions={<Button size="sm" variant="secondary" icon={<RefreshCw className="h-4 w-4" />} loading={verificar.isPending} onClick={() => verificar.mutate()}>Verificar agora</Button>}>
            {d.ultima?.sha && !d.ultima.erro && (
              d.ultima.nova ? (
                <div className="mb-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <ArrowUpCircle className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-semibold text-amber-900">
                      Há versão nova no GitHub{d.ultima.atras ? ` — ${d.ultima.atras} ${d.ultima.atras === 1 ? 'atualização' : 'atualizações'} para instalar` : ''}
                    </p>
                    <p className="text-sm text-amber-900/80">
                      {d.desenvolvimento ? 'Neste computador de desenvolvimento, traga com "git pull".'
                        : andamento ? 'Atualizando agora…'
                        : d.automatico ? (d.horario === 'madrugada' ? 'Vai atualizar sozinho de madrugada (entre 0h e 6h).' : 'Vai atualizar sozinho na próxima verificação (ou clique em "Atualizar agora").')
                        : 'Vai atualizar quando você clicar em "Atualizar agora" (ou ligue a atualização automática abaixo).'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mb-4 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-semibold text-emerald-900">Atualizado</p>
                    <p className="text-sm text-emerald-900/80">Este computador já tem a última versão publicada no GitHub.</p>
                  </div>
                </div>
              )
            )}
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3">
                <dt className="text-slate-500">Versão deste computador</dt>
                <dd className="font-medium">{d.instalada.sha ? `${curto(d.instalada.sha)} — ${quando(d.instalada.data)}` : 'Desconhecida (instalada pelo ZIP; a primeira atualização registra a versão)'}</dd>
                {(d.instalada.mensagem || (d.ultima?.sha && d.ultima.sha === d.instalada.sha && d.ultima.mensagem)) && (
                  <dd className="text-slate-500">{d.instalada.mensagem || d.ultima?.mensagem}</dd>
                )}
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <dt className="text-slate-500">Última atualização no GitHub</dt>
                <dd className="font-medium">
                  {d.ultima?.sha ? <>{curto(d.ultima.sha)} — {quando(d.ultima.data)} {d.ultima.nova ? <Badge tone="warning">nova</Badge> : <Badge tone="success">igual</Badge>}</> : 'Ainda não verificado — clique em "Verificar agora"'}
                </dd>
                {d.ultima?.mensagem && <dd className="text-slate-500">{d.ultima.mensagem}</dd>}
              </div>
            </dl>
            {d.ultima?.nova && (d.ultima.pendentes?.length ?? 0) > 0 && (
              <div className="mt-3 text-sm">
                <p className="font-medium">O que vai chegar:</p>
                <ul className="mt-1 space-y-1">
                  {d.ultima.pendentes!.map((p) => (
                    <li key={p.sha} className="flex gap-2"><code className="text-slate-500">{curto(p.sha)}</code><span>{p.mensagem}</span><span className="ml-auto whitespace-nowrap text-slate-400">{quando(p.data)}</span></li>
                  ))}
                </ul>
              </div>
            )}
            {d.ultima?.erro && <Alert tone="warning" className="mt-3">{d.ultima.erro}</Alert>}
            <p className="mt-3 text-xs text-slate-500">Última verificação: {quando(d.ultima?.em)}. Com internet, o sistema confere sozinho a cada hora. Repositório: {d.repositorio ?? '—'}.</p>
            {d.ultima?.nova && !d.desenvolvimento && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-sm">Antes de atualizar, o sistema faz uma cópia de segurança dos dados. Se algo der errado, ele volta sozinho para a versão atual.</p>
                <Button className="mt-3" variant="accent" loading={aplicar.isPending} disabled={andamento}
                  onClick={() => { if (confirm('Atualizar agora? O sistema fica fora do ar por 1 ou 2 minutos para todos os usuários.')) aplicar.mutate(); }}>
                  Atualizar agora
                </Button>
              </div>
            )}
          </Card>

          <Card title="Atualizar automaticamente">
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={d.automatico} disabled={config.isPending || d.desenvolvimento}
                onChange={(e) => config.mutate({ automatico: e.target.checked })} />
              <span>
                <span className="font-medium">Quando houver versão nova no GitHub, instalar sozinho</span>
                <span className="block text-sm text-slate-500">Faz cópia de segurança dos dados, aplica as mudanças e religa o sistema. Os dados não se perdem.</span>
              </span>
            </label>
            <Field label="Quando instalar" className="mt-4 max-w-sm">
              <Select value={d.horario} disabled={config.isPending || !d.automatico} onChange={(e) => config.mutate({ horario: e.target.value })}>
                <option value="sempre">Assim que encontrar (fica fora do ar 1 ou 2 minutos)</option>
                <option value="madrugada">Só de madrugada (entre 0h e 6h)</option>
              </Select>
            </Field>
          </Card>

          <Card title={<span className="inline-flex items-center gap-2"><KeyRound className="h-4 w-4" /> Chave de acesso ao GitHub (opcional)</span>}>
            <p className="text-sm">
              {d.tem_chave ? <Badge tone="success">Chave cadastrada</Badge> : <Badge tone="success">Não precisa</Badge>}{' '}
              O repositório é <b>público</b>, então as atualizações funcionam sem chave. Só cadastre uma se um dia o repositório voltar a ser privado. Ela fica guardada só aqui e nunca aparece na tela.
            </p>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium">Como criar a chave (feito uma vez, pelo dono do repositório)</summary>
              <ol className="ml-5 mt-2 list-decimal space-y-1 text-slate-600">
                <li>Entre no GitHub e abra <a className="text-steel-700 underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">github.com/settings/personal-access-tokens/new</a>.</li>
                <li>Nome: <b>Vacuum Center</b>. Validade: a maior possível (ou sem validade).</li>
                <li>Em <b>Repository access</b>, escolha <b>Only select repositories</b> e marque <b>{d.repositorio?.split('/')[1] ?? 'vacuum-center-gestao'}</b>.</li>
                <li>Em <b>Permissions › Repository permissions</b>, coloque <b>Contents</b> em <b>Read-only</b>. Nada mais.</li>
                <li>Clique em <b>Generate token</b>, copie a chave (começa com <code>github_pat_</code>) e cole abaixo.</li>
              </ol>
            </details>
            <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); config.mutate({ token }); }}>
              <Field label={d.tem_chave ? 'Trocar a chave' : 'Colar a chave'} className="min-w-[18rem] flex-1">
                <Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_..." />
              </Field>
              <Button type="submit" disabled={!token.trim()} loading={config.isPending}>Salvar chave</Button>
              {d.tem_chave && <Button variant="ghost" onClick={() => { if (confirm('Remover a chave deste computador? As atualizações param.')) config.mutate({ remover_chave: true }); }}>Remover</Button>}
            </form>
          </Card>
        </div>
      )}
    </QueryState>
  );
}
