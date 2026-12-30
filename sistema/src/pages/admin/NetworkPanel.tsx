import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Download, Eye, EyeOff, Globe, Lock, LogIn, Power, RefreshCw, Smartphone, Wifi } from 'lucide-react';
import { aparelhoAtual, useInstalarApp } from '@/lib/instalarApp';
import { PLATAFORMAS } from '@/components/ui/BaixarApp';
import { noEndereco } from '@/lib/reserva';
import { supabase } from '@/lib/supabase';
import { Badge, Card, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';

interface Rede {
  porta: number;
  enderecos: { url: string; rede: string; hotspot: boolean }[];
  recomendado: string | null;
  hotspot: { disponivel: boolean; estado?: string; ssid?: string; senha?: string; aparelhos?: number; maximo?: number };
  autostart: { disponivel: boolean; ativo: boolean };
  internet: { instalado: boolean; estado?: string; loginUrl?: string | null; conta?: string | null; privado?: string | null; publico?: string | null; dns?: string | null };
  acessos: { ip: string; aparelho: string; em: string }[];
  /** Algum totem de ponto usou o link da internet nos últimos 15 minutos. */
  totem_pela_internet?: boolean;
}

const offline = import.meta.env.MODE === 'offline';

/** Chama as rotas de administração do servidor local (offline.mjs), com a sessão do usuário. */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(noEndereco(`/__vc/${path}`), {   // o login vale no servidor em uso
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      authorization: `Bearer ${data.session?.access_token ?? ''}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json: { error?: string } & T;
  try { json = await res.json(); } catch { throw new Error('O servidor deste computador não respondeu.'); }
  if (!res.ok) throw new Error(json.error ?? 'Não foi possível concluir a operação.');
  return json;
}

/** QR do Wi-Fi do hotspot (carregado com a sessão do admin, pois contém a senha). */
function WifiQr({ chave }: { chave: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let vivo = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const r = await fetch(noEndereco('/__vc/wifi-qr.svg'), {
          headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, authorization: `Bearer ${data.session?.access_token ?? ''}` },
        });
        if (!r.ok) throw new Error();
        url = URL.createObjectURL(await r.blob());
        if (vivo) { setSrc(url); setErro(false); }
      } catch { if (vivo) setErro(true); }
    })();
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [chave]);
  if (erro) return <p className="text-sm text-slate-500">Não foi possível gerar o QR code do Wi-Fi.</p>;
  if (!src) return <div className="mx-auto h-52 w-52 animate-pulse rounded bg-slate-100" />;
  return <img src={src} alt="QR code para conectar no Wi-Fi do hotspot" className="mx-auto h-52 w-52 rounded-lg bg-white" />;
}

const qr = (url: string) => `/__vc/qr.svg?url=${encodeURIComponent(url)}`;

function Passo({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-left text-sm">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-heat-500 text-xs font-bold text-white">{n}</span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}

/** Baixar o app: instala neste aparelho e mostra como instalar nos outros. */
function BaixarApp({ publico, copiar }: { publico: string | null; copiar: (t: string) => void }) {
  const app = useInstalarApp();
  const toast = useToast();
  const atual = aparelhoAtual();
  return (
    <Card bodyClassName="p-4 sm:p-5" className="lg:col-span-2" title={<span className="inline-flex items-center gap-2"><Download className="h-4 w-4" /> Baixar o aplicativo</span>}>
      <div className="mb-5 flex flex-col gap-3 rounded-xl bg-steel-50 p-4 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm text-steel-700">
          O app vem direto do sistema, sem loja: fica com ícone na tela inicial, abre em tela cheia, funciona sem internet e se atualiza sozinho.
        </p>
        {app.instalado ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Já instalado neste aparelho</span>
        ) : app.disponivel ? (
          <Button icon={<Download className="h-4 w-4" />} onClick={async () => { if (await app.instalar()) toast.success('App instalado neste aparelho.'); }}>Baixar neste aparelho</Button>
        ) : null}
      </div>
      <div className="grid items-start gap-6 md:grid-cols-[auto,1fr]">
        <div className="text-center">
          {publico ? (
            <>
              <img src={qr(publico)} alt="QR code para baixar o app" className="mx-auto h-48 w-48 rounded-xl border border-steel-200 bg-white p-2" />
              <p className="mt-2 text-sm font-medium">Leia com a câmera para baixar no celular</p>
              <div className="mt-2 flex justify-center gap-2">
                <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(publico)}>Copiar link</Button>
                <a href={publico} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg px-3 py-1.5 text-sm font-medium text-heat-600 hover:bg-heat-50">Abrir</a>
              </div>
            </>
          ) : (
            <p className="max-w-[14rem] text-sm text-slate-500">Para baixar no celular, ative o <b>link público</b> no quadro “Acesso de qualquer lugar”.</p>
          )}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {PLATAFORMAS.map((p) => (
            <li key={p.id} className={`rounded-xl border p-3 text-sm ${atual === p.id ? 'border-heat-400 bg-heat-50/60' : 'border-steel-200'}`}>
              <p className="mb-1 flex items-center gap-2 font-semibold text-steel-900">
                <p.icone className="h-4 w-4" /> {p.nome}
                {atual === p.id && <Badge tone="info">Este aparelho</Badge>}
              </p>
              <p className="text-slate-600">{p.passos}</p>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 text-xs text-slate-500">A instalação exige endereço seguro (https): use o link da internet nos celulares. Neste computador também dá para instalar pelo endereço local.</p>
    </Card>
  );
}

export function NetworkPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const [verSenha, setVerSenha] = useState(false);
  const [linkTs, setLinkTs] = useState<string | null>(null);
  const [modo, setModo] = useState<'internet' | 'local' | null>(null);
  const q = useQuery({ queryKey: ['rede-local'], queryFn: () => api<Rede>('rede'), enabled: offline, refetchInterval: 10000 });

  const hotspot = useMutation({
    mutationFn: (acao: 'ligar' | 'desligar') => api<{ message: string }>('hotspot', { acao }),
    onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries({ queryKey: ['rede-local'] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const internet = useMutation({
    mutationFn: (acao: 'instalar' | 'entrar' | 'ligar' | 'desligar') => api<{ message?: string; link?: string }>('internet', { acao }),
    onSuccess: (r) => {
      // O navegador costuma bloquear a janela aberta depois da espera: o link também fica na tela.
      setLinkTs(r.link ?? null);
      if (r.link) window.open(r.link, '_blank', 'noopener');
      if (r.message) toast.success(r.message);
      qc.invalidateQueries({ queryKey: ['rede-local'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const autostart = useMutation({
    mutationFn: (ativo: boolean) => api<{ message: string }>('autostart', { ativo }),
    onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries({ queryKey: ['rede-local'] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!offline) {
    return <Alert tone="info" title="Disponível só na versão local">Esta aba controla o computador que guarda o banco de dados (rede local e hotspot).</Alert>;
  }

  const copiar = (t: string) => navigator.clipboard?.writeText(t).then(() => toast.success('Copiado.'), () => toast.error('Não foi possível copiar.'));
  const neste = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  return (
    <QueryState isLoading={q.isLoading} error={q.error}>
      {q.data && (() => {
        const d = q.data;
        const ligado = d.hotspot.estado === 'On';
        return (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card bodyClassName="p-4 sm:p-5" className="lg:col-span-2" title={<span className="inline-flex items-center gap-2"><Smartphone className="h-4 w-4" /> Conectar um celular ou tablet</span>}
              actions={<Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={() => q.refetch()}>Atualizar</Button>}>
              {(() => {
                const publico = d.internet.publico ?? null;
                const m = modo ?? (publico ? 'internet' : 'local');
                const local = d.recomendado;
                return (
                  <>
                    <div role="tablist" className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-steel-100 p-1 text-sm font-medium">
                      <button type="button" role="tab" aria-selected={m === 'internet'} onClick={() => setModo('internet')}
                        className={`rounded-lg px-3 py-2.5 ${m === 'internet' ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-500'}`}>
                        <Globe className="mr-1.5 inline h-4 w-4" />Pela internet {publico && <span className="hidden sm:inline">(recomendado)</span>}
                      </button>
                      <button type="button" role="tab" aria-selected={m === 'local'} onClick={() => setModo('local')}
                        className={`rounded-lg px-3 py-2.5 ${m === 'local' ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-500'}`}>
                        <Wifi className="mr-1.5 inline h-4 w-4" />Pela rede local
                      </button>
                    </div>

                    {m === 'internet' ? (
                      publico ? (
                        <div className="grid items-center gap-6 md:grid-cols-[auto,1fr]">
                          <div className="text-center">
                            <img src={qr(publico)} alt={`QR code de ${publico}`} className="mx-auto h-64 w-64 rounded-xl border border-steel-200 bg-white p-2" />
                            <p className="mt-2 break-all font-semibold text-steel-700">{publico}</p>
                            <Button className="mt-2" size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(publico)}>Copiar link</Button>
                          </div>
                          <div>
                            <ol className="space-y-3">
                              <Passo n={1}>Abra a <b>câmera</b> do celular (iPhone ou Android) e aponte para o QR code.</Passo>
                              <Passo n={2}>Toque no link que aparecer. Funciona em <b>qualquer Wi-Fi ou no 4G/5G</b>, sem precisar entrar em rede nenhuma.</Passo>
                              <Passo n={3}>Entre com seu e-mail e senha.</Passo>
                              <Passo n={4}>Instale como app: no <b>Android</b>, toque em <b>Instalar</b> na faixa do topo; no <b>iPhone</b>, toque em <b>Compartilhar</b> › <b>Adicionar à Tela de Início</b>.</Passo>
                            </ol>
                            <p className="mt-4 text-xs text-slate-500">Só este link instala o app e permite usar sem internet (exige endereço seguro https). Quem tem o link vê só a tela de login.</p>
                          </div>
                        </div>
                      ) : (
                        <Alert tone="info" title="Link da internet desligado">
                          Ative o <b>link público</b> no quadro “Acesso de qualquer lugar” abaixo. Com ele, o celular conecta por qualquer rede e pode instalar o app.
                        </Alert>
                      )
                    ) : local ? (
                      <div className="grid gap-6 md:grid-cols-2">
                        {ligado && (
                          <div className="rounded-xl border border-steel-200 p-4 text-center">
                            <p className="mb-2 font-medium">1. Entrar no Wi-Fi “{d.hotspot.ssid}”</p>
                            <WifiQr chave={`${d.hotspot.ssid}|${d.hotspot.senha}`} />
                            <p className="mt-2 text-xs text-slate-500">Aponte a câmera e toque em <b>Conectar</b>. No iPhone, se não aparecer, entre em Ajustes › Wi-Fi e escolha a rede.</p>
                          </div>
                        )}
                        <div className="rounded-xl border border-steel-200 p-4 text-center">
                          <p className="mb-2 font-medium">{ligado ? '2. Abrir o sistema' : 'Abrir o sistema'}</p>
                          <img src={qr(local)} alt={`QR code de ${local}`} className="mx-auto h-52 w-52 rounded-lg bg-white" />
                          <p className="mt-2 break-all font-semibold text-steel-700">{local}</p>
                          <Button className="mt-2" size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(local)}>Copiar endereço</Button>
                          <p className="mt-2 text-xs text-slate-500">
                            {ligado ? 'Depois de entrar no Wi-Fi, leia este QR.' : 'O celular precisa estar no mesmo Wi-Fi deste computador.'} Pela rede local o sistema abre no navegador, mas não instala como app.
                          </p>
                        </div>
                        {d.enderecos.length > 1 && (
                          <ul className="space-y-1 text-sm text-slate-600 md:col-span-2">
                            {d.enderecos.map((e) => (
                              <li key={e.url}><span className="font-mono">{e.url}</span> — {e.hotspot ? 'hotspot deste PC' : e.rede}</li>
                            ))}
                            <li className="text-xs text-slate-500">Redes de empresa ou de visitantes costumam bloquear um aparelho de falar com outro: nesse caso use o hotspot ou o link da internet.</li>
                          </ul>
                        )}
                      </div>
                    ) : (
                      <Alert tone="warning" title="Nenhuma rede encontrada">Ligue o hotspot ou conecte este computador a um Wi-Fi.</Alert>
                    )}
                  </>
                );
              })()}
            </Card>

            <BaixarApp publico={d.internet.publico ?? null} copiar={copiar} />

            <Card bodyClassName="p-4 sm:p-5"
              title={<span className="inline-flex items-center gap-2"><Wifi className="h-4 w-4" /> Hotspot deste computador</span>}
              actions={d.hotspot.disponivel ? <Badge tone={ligado ? 'success' : 'neutral'}>{ligado ? 'Ligado' : 'Desligado'}</Badge> : undefined}
            >
              {!d.hotspot.disponivel ? (
                <Alert tone="info">O controle do hotspot não está instalado neste computador.</Alert>
              ) : (
                <>
                  <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
                    <dt className="text-slate-500">Rede Wi-Fi</dt><dd className="font-medium">{d.hotspot.ssid}</dd>
                    <dt className="text-slate-500">Senha</dt>
                    <dd className="flex items-center gap-2">
                      <span className="font-mono">{verSenha ? d.hotspot.senha : '••••••••'}</span>
                      <button type="button" className="text-slate-500 hover:text-slate-800" onClick={() => setVerSenha((v) => !v)} aria-label={verSenha ? 'Ocultar senha' : 'Mostrar senha'}>
                        {verSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </dd>
                    <dt className="text-slate-500">Aparelhos</dt><dd>{d.hotspot.aparelhos ?? 0} de {d.hotspot.maximo ?? 8}</dd>
                  </dl>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {ligado ? (
                      <Button variant="danger" icon={<Power className="h-4 w-4" />} loading={hotspot.isPending}
                        onClick={() => { if (window.confirm('Desligar o hotspot? Os celulares conectados nele perdem o acesso' + (neste ? '.' : ', inclusive este aparelho.'))) hotspot.mutate('desligar'); }}>
                        Desligar hotspot
                      </Button>
                    ) : (
                      <Button icon={<Power className="h-4 w-4" />} loading={hotspot.isPending} onClick={() => hotspot.mutate('ligar')}>Ligar hotspot</Button>
                    )}
                  </div>
                  <p className="mt-3 text-sm text-slate-500">O QR do Wi-Fi fica no quadro “Conectar um celular”, em <b>Pela rede local</b>. Para trocar o nome, a senha ou a banda (use 2,4 GHz), ou para o hotspot <b>não desligar sozinho</b> (desative “Economia de energia”), vá em Configurações do Windows → Rede e Internet → Hotspot móvel.</p>
                </>
              )}
            </Card>

            <Card bodyClassName="p-4 sm:p-5" className="lg:col-span-2" title={<span className="inline-flex items-center gap-2"><Globe className="h-4 w-4" /> Acesso de qualquer lugar (internet)</span>}
              actions={d.internet.instalado ? <Badge tone={d.internet.estado === 'Running' ? 'success' : 'warning'}>{d.internet.estado === 'Running' ? 'Tailscale conectado' : 'Tailscale desconectado'}</Badge> : <Badge tone="neutral">Não instalado</Badge>}>
              {linkTs && !d.internet.publico && (
                <Alert tone="warning" title="Falta um passo na sua conta do Tailscale">
                  Abra <a className="break-all font-mono underline" href={linkTs} target="_blank" rel="noreferrer">{linkTs}</a>, confirme e volte aqui.
                </Alert>
              )}
              {!d.internet.instalado ? (
                <Alert tone="info" title="Instale o Tailscale neste computador">
                  Com o Tailscale (gratuito, tailscale.com), este computador vira a “nuvem” da empresa: celulares, tablets e outros computadores
                  acessam o sistema de qualquer internet. O botão abre a instalação na tela do computador do sistema.
                  <div className="mt-3"><Button icon={<Download className="h-4 w-4" />} loading={internet.isPending} onClick={() => internet.mutate('instalar')}>Instalar o Tailscale</Button></div>
                </Alert>
              ) : d.internet.estado !== 'Running' ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600">O Tailscale está instalado, mas este computador ainda não entrou na sua conta.</p>
                  <Button icon={<LogIn className="h-4 w-4" />} loading={internet.isPending} onClick={() => internet.mutate('entrar')}>Entrar na conta Tailscale</Button>
                </div>
              ) : (
                <div className="grid gap-6 md:grid-cols-2">
                  <div>
                    <p className="mb-1 flex items-center gap-2 font-medium"><Globe className="h-4 w-4" /> Link público (qualquer aparelho, sem instalar nada)</p>
                    {d.internet.publico ? (
                      <div className="text-center">
                        <img src={qr(d.internet.publico)} alt="QR code do link público" className="mx-auto h-48 w-48" />
                        <p className="break-all text-lg font-semibold text-steel-700">{d.internet.publico}</p>
                        <div className="mt-2 flex justify-center gap-2">
                          <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.internet.publico!)}>Copiar link</Button>
                          <Button size="sm" variant="danger" loading={internet.isPending}
                            onClick={() => {
                              const aviso = d.totem_pela_internet
                                ? 'ATENÇÃO: um totem de ponto está usando este link agora. Se desativar, ele mostra "Sem conexão" e ninguém consegue bater o ponto nele.\n\nDesativar o link público mesmo assim?'
                                : 'Desativar o link público? Quem estiver fora da rede perde o acesso (a rede privada continua).';
                              if (window.confirm(aviso)) internet.mutate('desligar');
                            }}>
                            Desativar
                          </Button>
                        </div>
                        <p className="mt-2 text-xs text-slate-500">Qualquer pessoa com o link vê a tela de login; os dados continuam protegidos por usuário e senha.</p>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm text-slate-600">Gera um endereço https fixo que abre em qualquer celular, tablet ou computador, em qualquer internet.</p>
                        <Button className="mt-3" icon={<Globe className="h-4 w-4" />} loading={internet.isPending} onClick={() => internet.mutate('ligar')}>Ativar link público</Button>
                      </>
                    )}
                  </div>
                  <div>
                    <p className="mb-1 flex items-center gap-2 font-medium"><Lock className="h-4 w-4" /> Rede privada (só aparelhos autorizados)</p>
                    <p className="text-sm text-slate-600">Instale o app <b>Tailscale</b> no aparelho e entre na mesma conta{d.internet.conta ? <> (<b>{d.internet.conta}</b>)</> : null}. Depois abra:</p>
                    {d.internet.privado && (
                      <div className="mt-2 text-center">
                        <img src={qr(d.internet.privado)} alt="QR code da rede privada" className="mx-auto h-40 w-40" />
                        <p className="font-mono text-steel-700">{d.internet.privado}</p>
                        <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.internet.privado!)}>Copiar</Button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>

            <Card bodyClassName="p-4 sm:p-5" title="Ligar sozinho com o Windows">
              {!d.autostart.disponivel ? (
                <Alert tone="info">O inicializador automático não está instalado neste computador.</Alert>
              ) : (
                <label className="flex items-start gap-3">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={d.autostart.ativo} disabled={autostart.isPending}
                    onChange={(e) => autostart.mutate(e.target.checked)} />
                  <span>
                    <span className="font-medium">Ao entrar no Windows, ligar Docker, hotspot e servidor</span>
                    <span className="block text-sm text-slate-500">Sem janela de comandos. Um aviso aparece perto do relógio quando o sistema estiver pronto.</span>
                  </span>
                </label>
              )}
            </Card>

            <Card bodyClassName="p-4 sm:p-5" title={<span className="inline-flex items-center gap-2"><Smartphone className="h-4 w-4" /> Aparelhos que acessaram</span>}>
              {d.acessos.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhum acesso desde que o servidor ligou.</p>
              ) : (
                <Table head={<><th className="th">Aparelho</th><th className="th">Endereço</th><th className="th">Primeiro acesso</th></>}>
                  {d.acessos.map((a) => (
                    <tr key={a.ip}><td className="td">{a.aparelho}</td><td className="td font-mono">{a.ip}</td><td className="td">{new Date(a.em).toLocaleTimeString('pt-BR')}</td></tr>
                  ))}
                </Table>
              )}
              <p className="mt-3 text-xs text-slate-500">Lista desde a última vez que o servidor foi ligado.</p>
            </Card>
          </div>
        );
      })()}
    </QueryState>
  );
}
