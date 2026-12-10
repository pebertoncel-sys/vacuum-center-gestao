import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, EyeOff, Globe, Lock, LogIn, Power, RefreshCw, Smartphone, Wifi } from 'lucide-react';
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
}

const offline = import.meta.env.MODE === 'offline';

/** Chama as rotas de administração do servidor local (offline.mjs), com a sessão do usuário. */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`/__vc/${path}`, {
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
        const r = await fetch('/__vc/wifi-qr.png', {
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
  if (!src) return <div className="mx-auto h-48 w-48 animate-pulse rounded bg-slate-100" />;
  return <img src={src} alt="QR code para conectar no Wi-Fi do hotspot" className="mx-auto h-48 w-48" />;
}

export function NetworkPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const [verSenha, setVerSenha] = useState(false);
  const q = useQuery({ queryKey: ['rede-local'], queryFn: () => api<Rede>('rede'), enabled: offline, refetchInterval: 10000 });

  const hotspot = useMutation({
    mutationFn: (acao: 'ligar' | 'desligar') => api<{ message: string }>('hotspot', { acao }),
    onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries({ queryKey: ['rede-local'] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const internet = useMutation({
    mutationFn: (acao: 'entrar' | 'ligar' | 'desligar') => api<{ message?: string; link?: string }>('internet', { acao }),
    onSuccess: (r) => {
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
            <Card title="Acesso pelo celular, tablet e outros computadores">
              {d.recomendado ? (
                <div className="text-center">
                  <img src={`/__vc/qr.png?url=${encodeURIComponent(d.recomendado)}`} alt={`QR code de ${d.recomendado}`} className="mx-auto h-56 w-56" />
                  <p className="mt-2 text-lg font-semibold text-steel-700 break-all">{d.recomendado}</p>
                  <div className="mt-2 flex justify-center gap-2">
                    <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.recomendado!)}>Copiar endereço</Button>
                    <Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={() => q.refetch()}>Atualizar</Button>
                  </div>
                  <p className="mt-3 text-sm text-slate-500">Leia o QR code com a câmera ou digite o endereço no navegador. O aparelho precisa estar na rede deste computador.</p>
                </div>
              ) : (
                <Alert tone="warning" title="Nenhuma rede encontrada">Ligue o hotspot ou conecte este computador a um Wi-Fi.</Alert>
              )}
              {d.enderecos.length > 1 && (
                <ul className="mt-4 space-y-1 text-sm text-slate-600">
                  {d.enderecos.map((e) => (
                    <li key={e.url}><span className="font-mono">{e.url}</span> — {e.hotspot ? 'hotspot deste PC' : e.rede}</li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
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
                  {ligado && (
                    <div className="mt-4 rounded-lg border border-slate-200 p-3 text-center">
                      <p className="text-sm font-medium">Passo 1: conectar no Wi-Fi</p>
                      <WifiQr chave={`${d.hotspot.ssid}|${d.hotspot.senha}`} />
                      <p className="text-xs text-slate-500">Aponte a câmera do celular (iPhone ou Android) e toque em “Conectar”. Depois leia o QR do endereço.</p>
                    </div>
                  )}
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
                  <p className="mt-3 text-sm text-slate-500">Para trocar o nome, a senha ou a banda (use 2,4 GHz), vá em Configurações do Windows → Rede e Internet → Hotspot móvel.</p>
                </>
              )}
            </Card>

            <Card className="lg:col-span-2" title={<span className="inline-flex items-center gap-2"><Globe className="h-4 w-4" /> Acesso de qualquer lugar (internet)</span>}
              actions={d.internet.instalado ? <Badge tone={d.internet.estado === 'Running' ? 'success' : 'warning'}>{d.internet.estado === 'Running' ? 'Tailscale conectado' : 'Tailscale desconectado'}</Badge> : <Badge tone="neutral">Não instalado</Badge>}>
              {!d.internet.instalado ? (
                <Alert tone="info" title="Instale o Tailscale neste computador">
                  Com o Tailscale (gratuito, tailscale.com), este computador vira a “nuvem” da empresa: celulares, tablets e outros computadores
                  acessam o sistema de qualquer internet. Depois de instalar, volte aqui.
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
                        <img src={`/__vc/qr.png?url=${encodeURIComponent(d.internet.publico)}`} alt="QR code do link público" className="mx-auto h-48 w-48" />
                        <p className="break-all text-lg font-semibold text-steel-700">{d.internet.publico}</p>
                        <div className="mt-2 flex justify-center gap-2">
                          <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.internet.publico!)}>Copiar link</Button>
                          <Button size="sm" variant="danger" loading={internet.isPending}
                            onClick={() => { if (window.confirm('Desativar o link público? Quem estiver fora da rede perde o acesso (a rede privada continua).')) internet.mutate('desligar'); }}>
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
                        <img src={`/__vc/qr.png?url=${encodeURIComponent(d.internet.privado)}`} alt="QR code da rede privada" className="mx-auto h-40 w-40" />
                        <p className="font-mono text-steel-700">{d.internet.privado}</p>
                        <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => copiar(d.internet.privado!)}>Copiar</Button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>

            <Card title="Ligar sozinho com o Windows">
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

            <Card title={<span className="inline-flex items-center gap-2"><Smartphone className="h-4 w-4" /> Aparelhos que acessaram</span>}>
              {d.acessos.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhum acesso desde que o servidor ligou.</p>
              ) : (
                <Table head={<tr><th>Aparelho</th><th>Endereço</th><th>Primeiro acesso</th></tr>}>
                  {d.acessos.map((a) => (
                    <tr key={a.ip}><td>{a.aparelho}</td><td className="font-mono">{a.ip}</td><td>{new Date(a.em).toLocaleTimeString('pt-BR')}</td></tr>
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
