import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Hash, MessageSquarePlus, Search, Send, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { ROLE_LABELS } from '@/lib/labels';
import type { AppRole } from '@/types/domain';
import { Badge, PageHeader } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Form';
import { QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/auth/AuthProvider';
import { ListaAnexos, SeletorAnexos, subirArquivo, type AnexoSalvo, type NovoAnexo } from '@/components/ui/Anexos';

const GERAL = '00000000-0000-4000-8000-000000000001';

interface Conversa {
  id: string;
  kind: 'GERAL' | 'DIRETA';
  title: string;
  other: { id: string; name: string; role: AppRole; job_title: string | null; is_sector_lead: boolean; active: boolean } | null;
  last_message_at: string;
  last: { body: string; sender: string; mine: boolean; created_at: string; attachments: number } | null;
  unread: number;
}
interface Mensagem {
  id: string;
  body: string;
  created_at: string;
  mine: boolean;
  sender: { id: string; name: string; role: AppRole; job_title: string | null; is_sector_lead: boolean };
  attachments: AnexoSalvo[];
}
interface Contato { id: string; full_name: string; role: AppRole; job_title: string | null; department_name: string | null; is_sector_lead: boolean }

const hora = (iso: string) => {
  const d = new Date(iso);
  const hoje = new Date();
  return d.toDateString() === hoje.toDateString()
    ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};
const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

function Avatar({ nome, geral }: { nome: string; geral?: boolean }) {
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${geral ? 'bg-heat-500 text-white' : 'bg-steel-200 text-steel-700'}`}>
      {geral ? <Hash className="h-5 w-5" /> : iniciais(nome)}
    </span>
  );
}

function NovaConversa({ onAbrir, onClose }: { onAbrir: (id: string) => void; onClose: () => void }) {
  const toast = useToast();
  const [busca, setBusca] = useState('');
  const contatos = useQuery({
    queryKey: ['mensagens-contatos'],
    queryFn: async () => unwrap(await supabase.rpc('list_message_contacts')) as Contato[],
  });
  const abrir = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.rpc('open_direct_conversation', { p_user: id })) as unknown as string,
    onSuccess: (id) => { onAbrir(id); onClose(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const t = busca.trim().toLowerCase();
  const lista = (contatos.data ?? []).filter((c) => !t || c.full_name.toLowerCase().includes(t) || ROLE_LABELS[c.role].toLowerCase().includes(t));
  return (
    <Modal open onClose={onClose} title="Nova conversa" description="Escolha com quem você quer falar.">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" />
        <Input className="pl-9" placeholder="Buscar por nome ou setor" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar pessoa" autoFocus />
      </div>
      <QueryState isLoading={contatos.isLoading} error={contatos.error} isEmpty={!lista.length} emptyTitle="Ninguém encontrado">
        <ul className="max-h-[50vh] divide-y divide-steel-100 overflow-y-auto">
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" disabled={abrir.isPending} onClick={() => abrir.mutate(c.id)}
                className="flex w-full items-center gap-3 px-2 py-2.5 text-left hover:bg-steel-50">
                <Avatar nome={c.full_name} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium">{c.full_name}{c.is_sector_lead && <Badge tone="accent">Chefe</Badge>}</span>
                  <span className="block truncate text-xs text-steel-500">{[c.job_title, ROLE_LABELS[c.role], c.department_name].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </QueryState>
    </Modal>
  );
}

type MsgTela = Mensagem & { enviando?: boolean };
const PAGINA = 50;

function rotuloDia(iso: string) {
  const d = new Date(iso); const hoje = new Date(); const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
}
const juntar = (a: MsgTela[], b: MsgTela[]) => {
  const m = new Map<string, MsgTela>();
  [...a, ...b].forEach((x) => m.set(x.id, x));
  return [...m.values()].sort((x, y) => x.created_at.localeCompare(y.created_at));
};

function Conversa({ conversa, onVoltar }: { conversa: Conversa; onVoltar: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { access, can } = useAuth();
  const souTI = access?.profile.role === 'admin' && can('storage.manage');
  const [apagar, setApagar] = useState<MsgTela | null>(null);
  const [tocada, setTocada] = useState<string | null>(null);   // celular: mensagem tocada mostra "Apagar"
  const [texto, setTexto] = useState('');
  const [anexos, setAnexos] = useState<NovoAnexo[]>([]);
  const [msgs, setMsgs] = useState<MsgTela[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [buscandoAntigas, setBuscandoAntigas] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  const colado = useRef(true);   // está vendo o fim da conversa?
  const ultimaHora = useRef<string | null>(null);

  const buscar = async (args: { p_after?: string; p_before?: string }) =>
    unwrap(await supabase.rpc('list_messages', { p_conv: conversa.id, p_limit: PAGINA, ...args })) as unknown as Mensagem[];
  const marcarLida = () => {
    void supabase.rpc('mark_conversation_read', { p_conv: conversa.id }).then(() => {
      void qc.invalidateQueries({ queryKey: ['conversas'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    });
  };
  const rolarFim = () => requestAnimationFrame(() => { const el = lista.current; if (el) el.scrollTop = el.scrollHeight; });

  // Primeira carga: só as últimas 50
  useEffect(() => {
    let vivo = true;
    buscar({}).then((r) => {
      if (!vivo) return;
      setMsgs(r); setTemMais(r.length >= PAGINA); setCarregando(false);
      ultimaHora.current = r[r.length - 1]?.created_at ?? null;
      rolarFim(); marcarLida();
    }).catch((e: Error) => { if (vivo) { setErro(e.message); setCarregando(false); } });
    return () => { vivo = false; };
  }, [conversa.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Depois: a cada 3 s pede só as mensagens novas (pausa com a tela escondida)
  const novas = async () => {
    if (document.hidden || carregando) return;
    try {
      const r = await buscar(ultimaHora.current ? { p_after: ultimaHora.current } : {});
      if (!r.length) return;
      ultimaHora.current = r[r.length - 1].created_at;
      setMsgs((a) => juntar(a.filter((m) => !m.enviando || !r.some((n) => n.mine && n.body === m.body)), r));
      if (colado.current) rolarFim();
      if (r.some((m) => !m.mine)) marcarLida();
    } catch { /* tenta de novo no próximo ciclo */ }
  };
  // A cada ~10 s confere se alguma mensagem da tela foi apagada (por quem mandou ou pelo TI)
  const ciclo = useRef(0);
  const conferirApagadas = async () => {
    const ids = msgs.filter((m) => !m.enviando).map((m) => m.id);
    if (!ids.length) return;
    const { data, error } = await supabase.rpc('existing_message_ids', { p_conv: conversa.id, p_ids: ids });
    if (error || !Array.isArray(data)) return;
    const vivas = new Set(data as string[]);
    if (vivas.size < ids.length) setMsgs((a) => a.filter((m) => m.enviando || vivas.has(m.id)));
  };
  const conferirRef = useRef(conferirApagadas); conferirRef.current = conferirApagadas;
  useEffect(() => {
    const t = window.setInterval(() => { void novas(); if (++ciclo.current % 3 === 0 && !document.hidden) void conferirRef.current(); }, 3000);
    const v = () => { if (!document.hidden) void novas(); };
    document.addEventListener('visibilitychange', v);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [conversa.id, carregando]); // eslint-disable-line react-hooks/exhaustive-deps

  const antigas = async () => {
    const el = lista.current; const alturaAntes = el?.scrollHeight ?? 0;
    setBuscandoAntigas(true);
    try {
      const r = await buscar({ p_before: msgs.find((m) => !m.enviando)?.created_at });
      setMsgs((a) => juntar(r, a)); setTemMais(r.length >= PAGINA);
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - alturaAntes; });
    } catch (e) { toast.error((e as Error).message); }
    setBuscandoAntigas(false);
  };

  const enviar = useMutation({
    mutationFn: async ({ corpo, itens }: { corpo: string; itens: NovoAnexo[] }) => {
      const links = itens.flatMap((a) => (a.tipo === 'link' ? [{ url: a.url, name: a.nome }] : []));
      const arquivos = itens.flatMap((a) => (a.tipo === 'arquivo' ? [a.file] : []));
      const id = unwrap(await supabase.rpc('send_message', { p_conv: conversa.id, p_body: corpo, p_links: links, p_files: arquivos.length })) as unknown as string;
      // Arquivos sobem em paralelo
      const falhas = (await Promise.all(arquivos.map(async (f) => {
        const path = await subirArquivo('mensagens', conversa.id, f);
        if (!path) return f.name;
        const { error } = await supabase.rpc('add_message_attachment', { p_message: id, p_path: path, p_name: f.name, p_mime: f.type || null, p_size: f.size });
        return error ? f.name : null;
      }))).filter(Boolean) as string[];
      return { falhas, temArquivo: arquivos.length > 0 };
    },
    onMutate: ({ corpo, itens }) => {
      // Mostra na hora, antes de o servidor responder
      const tmp: MsgTela = {
        id: `tmp-${Date.now()}`, body: corpo, created_at: new Date().toISOString(), mine: true, enviando: true,
        sender: { id: access?.profile.id ?? '', name: access?.profile.full_name ?? '', role: (access?.profile.role ?? 'admin') as AppRole, job_title: null, is_sector_lead: false },
        attachments: itens.map((a, i) => (a.tipo === 'link'
          ? { id: `tmp-l${i}`, kind: 'link' as const, url: a.url, name: a.nome || a.url }
          : { id: `tmp-a${i}`, kind: 'link' as const, url: null, name: `📎 ${a.file.name} (enviando…)` })),
      };
      setMsgs((a) => [...a, tmp]); setTexto(''); setAnexos([]); colado.current = true; rolarFim();
      return { tmp: tmp.id };
    },
    onSuccess: async ({ falhas, temArquivo }, _v, ctx) => {
      if (falhas.length) toast.error(`Não foi possível anexar: ${falhas.join(', ')}`);
      // Arquivos chegam depois da mensagem: recarrega o fim para trazer tudo junto
      const r = await buscar({}).catch(() => null);
      if (r) {
        ultimaHora.current = r[r.length - 1]?.created_at ?? ultimaHora.current;
        setMsgs((a) => juntar(a.filter((m) => m.id !== ctx?.tmp && !(temArquivo && r.some((n) => n.id === m.id))), r));
        rolarFim();
      }
      void qc.invalidateQueries({ queryKey: ['conversas'] });
    },
    onError: (e: Error, v, ctx) => {
      setMsgs((a) => a.filter((m) => m.id !== ctx?.tmp));
      setTexto(v.corpo); setAnexos(v.itens);
      toast.error(e.message);
    },
  });
  const apagarMsg = useMutation({
    mutationFn: async (m: MsgTela) => {
      const paths = (unwrap(await supabase.rpc('delete_message', { p_id: m.id })) ?? []) as unknown as string[];
      if (paths.length) await supabase.storage.from('mensagens').remove(paths);   // arquivos somem de vez
      return m.id;
    },
    onSuccess: (id) => {
      setMsgs((a) => a.filter((x) => x.id !== id)); setApagar(null); setTocada(null);
      toast.success('Mensagem apagada para todos.');
      void qc.invalidateQueries({ queryKey: ['conversas'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const ativo = conversa.kind === 'GERAL' || conversa.other?.active !== false;
  const pode = (texto.trim().length > 0 || anexos.length > 0) && ativo;
  const mandar = () => { if (pode) enviar.mutate({ corpo: texto.trim(), itens: anexos }); };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-steel-100 px-3 py-2.5">
        <button type="button" className="rounded p-1.5 hover:bg-steel-100 lg:hidden" onClick={onVoltar} aria-label="Voltar para as conversas"><ArrowLeft className="h-5 w-5" /></button>
        <Avatar nome={conversa.title} geral={conversa.kind === 'GERAL'} />
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate font-semibold text-steel-900">{conversa.title}{conversa.other?.is_sector_lead && <Badge tone="accent">Chefe</Badge>}</p>
          <p className="truncate text-xs text-steel-500">
            {conversa.kind === 'GERAL' ? 'Canal de todos os funcionários' : [conversa.other?.job_title, conversa.other && ROLE_LABELS[conversa.other.role]].filter(Boolean).join(' · ')}
          </p>
        </div>
      </header>

      <div ref={lista} className="min-h-0 flex-1 overflow-y-auto bg-steel-50/60 px-3 py-4"
        onScroll={(e) => { const el = e.currentTarget; colado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        <QueryState isLoading={carregando} error={erro ? new Error(erro) : null} isEmpty={!msgs.length} emptyTitle="Nenhuma mensagem ainda. Diga olá!">
          {temMais && (
            <div className="mb-3 text-center">
              <Button size="sm" variant="secondary" loading={buscandoAntigas} onClick={() => void antigas()}>Ver mensagens anteriores</Button>
            </div>
          )}
          <div className="space-y-2">
            {msgs.map((m, i) => {
              const novoDia = i === 0 || new Date(msgs[i - 1].created_at).toDateString() !== new Date(m.created_at).toDateString();
              const mesmoAutor = !novoDia && i > 0 && msgs[i - 1].sender.id === m.sender.id;
              return (
                <div key={m.id}>
                  {novoDia && (
                    <p className="my-3 text-center"><span className="rounded-full bg-white px-3 py-1 text-xs font-medium capitalize text-steel-500 shadow-sm">{rotuloDia(m.created_at)}</span></p>
                  )}
                  <div className={`group flex items-center gap-1 ${m.mine ? 'justify-end' : 'justify-start'} ${mesmoAutor ? '' : 'pt-1'}`}>
                    {(m.mine || souTI) && !m.enviando && (
                      <button type="button" onClick={() => setApagar(m)} aria-label="Apagar mensagem" title="Apagar mensagem"
                        className={`${m.mine ? 'order-first' : 'order-last'} ${tocada === m.id ? 'flex' : 'hidden'} h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-red-600 shadow-sm lg:group-hover:flex`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                    <div onClick={() => { if ((m.mine || souTI) && !m.enviando) setTocada((t) => (t === m.id ? null : m.id)); }}
                      className={`max-w-[80%] rounded-2xl px-3 py-2 shadow-sm sm:max-w-[70%] ${m.mine ? 'rounded-br-sm bg-steel-800 text-white' : 'rounded-bl-sm bg-white text-steel-900'} ${m.enviando ? 'opacity-70' : ''}`}>
                      {!m.mine && conversa.kind === 'GERAL' && !mesmoAutor && (
                        <p className="mb-0.5 text-xs font-semibold text-heat-700">{m.sender.name}<span className="font-normal text-steel-500"> · {ROLE_LABELS[m.sender.role]}</span></p>
                      )}
                      {m.body && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
                      <ListaAnexos bucket="mensagens" itens={m.attachments} claro={m.mine} />
                      <p className={`mt-1 text-right text-[11px] ${m.mine ? 'text-white/60' : 'text-steel-400'}`}>
                        {m.enviando ? 'enviando…' : new Date(m.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </QueryState>
      </div>

      {apagar && (
        <Modal open onClose={() => setApagar(null)} title="Apagar mensagem?" description="Ela some para todos, junto com os anexos. Não dá para desfazer.">
          <div className="rounded-xl bg-steel-50 p-3 text-sm text-steel-700">
            {apagar.body ? <p className="line-clamp-4 whitespace-pre-wrap break-words">{apagar.body}</p> : <p className="italic text-steel-500">(só anexos)</p>}
            {apagar.attachments.length > 0 && <p className="mt-1 text-xs text-steel-500">{apagar.attachments.length} anexo(s)</p>}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setApagar(null)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} loading={apagarMsg.isPending} onClick={() => apagarMsg.mutate(apagar)}>Apagar para todos</Button>
          </div>
        </Modal>
      )}

      <form className="border-t border-steel-100 p-2 sm:p-3" onSubmit={(e) => { e.preventDefault(); mandar(); }}>
        {!ativo && <p className="mb-2 text-xs text-steel-500">Esta pessoa não está mais ativa no sistema.</p>}
        <SeletorAnexos value={anexos} onChange={setAnexos} compacto />
        <div className="mt-2 flex items-end gap-2">
          <Textarea rows={1} value={texto} maxLength={4000} placeholder="Escreva uma mensagem…" aria-label="Mensagem"
            className="max-h-40 min-h-[2.75rem] flex-1 resize-none"
            onChange={(e) => { setTexto(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); mandar(); } }} />
          <Button type="submit" icon={<Send className="h-4 w-4" />} disabled={!pode} aria-label="Enviar">
            <span className="hidden sm:inline">Enviar</span>
          </Button>
        </div>
      </form>
    </div>
  );
}

export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const aberta = params.get('c');
  const [nova, setNova] = useState(() => params.get('nova') === '1');
  const [busca, setBusca] = useState('');
  const conversas = useQuery({
    queryKey: ['conversas'],
    queryFn: async () => unwrap(await supabase.rpc('list_conversations')) as unknown as Conversa[],
    refetchInterval: 8_000,
  });
  const abrir = (id: string | null) => setParams(id ? { c: id } : {}, { replace: false });
  const atual = useMemo(() => conversas.data?.find((c) => c.id === aberta) ?? null, [conversas.data, aberta]);
  const t = busca.trim().toLowerCase();
  const lista = (conversas.data ?? []).filter((c) => !t || c.title.toLowerCase().includes(t));

  // No computador, abre o Geral se nada estiver escolhido
  useEffect(() => {
    if (!aberta && conversas.data?.length && window.matchMedia('(min-width: 1024px)').matches) {
      const g = conversas.data.find((c) => c.id === GERAL) ?? conversas.data[0];
      setParams({ c: g.id }, { replace: true });
    }
  }, [aberta, conversas.data, setParams]);

  return (
    <>
      <div className={aberta ? 'hidden lg:block' : ''}>
        <PageHeader eyebrow="Comunicação" title="Mensagens"
          description="Converse com qualquer pessoa da empresa ou com todos no canal Geral. Dá para anexar fotos, arquivos, documentos e links."
          actions={<Button icon={<MessageSquarePlus className="h-4 w-4" />} onClick={() => setNova(true)}>Nova conversa</Button>} />
      </div>
      <div className="card grid h-[calc(100dvh-13rem)] min-h-[28rem] overflow-hidden lg:h-[calc(100dvh-14rem)] lg:grid-cols-[20rem,1fr]">
        <aside className={`min-h-0 flex-col border-r border-steel-100 ${aberta ? 'hidden lg:flex' : 'flex'}`}>
          <div className="border-b border-steel-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" />
              <Input className="pl-9" placeholder="Buscar conversa" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar conversa" />
            </div>
          </div>
          <QueryState isLoading={conversas.isLoading} error={conversas.error} isEmpty={!lista.length} emptyTitle="Nenhuma conversa">
            <ul className="min-h-0 flex-1 divide-y divide-steel-100 overflow-y-auto">
              {lista.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => abrir(c.id)}
                    className={`flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-steel-50 ${c.id === aberta ? 'bg-steel-100' : ''}`}>
                    <Avatar nome={c.title} geral={c.kind === 'GERAL'} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={`min-w-0 flex-1 truncate ${c.unread ? 'font-bold text-steel-900' : 'font-medium text-steel-800'}`}>{c.title}</span>
                        {c.last && <span className="shrink-0 text-[11px] text-steel-400">{hora(c.last.created_at)}</span>}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={`min-w-0 flex-1 truncate text-xs ${c.unread ? 'font-medium text-steel-700' : 'text-steel-500'}`}>
                          {c.last
                            ? `${c.last.mine ? 'Você: ' : c.kind === 'GERAL' ? `${c.last.sender.split(' ')[0]}: ` : ''}${c.last.body || (c.last.attachments ? '📎 anexo' : '')}`
                            : c.kind === 'GERAL' ? 'Canal de todos os funcionários' : 'Sem mensagens'}
                        </span>
                        {c.unread > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-heat-500 px-1.5 text-[11px] font-bold text-white">{c.unread > 99 ? '99+' : c.unread}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </QueryState>
        </aside>
        <section className={`min-h-0 ${aberta ? 'mobile-chat flex flex-col' : 'hidden lg:flex lg:flex-col'}`}>
          {atual ? <Conversa key={atual.id} conversa={atual} onVoltar={() => abrir(null)} /> : (
            <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-steel-500">
              {aberta && conversas.isLoading ? 'Carregando…' : 'Escolha uma conversa ou comece uma nova.'}
            </div>
          )}
        </section>
      </div>
      {nova && <NovaConversa onAbrir={(id) => { void conversas.refetch(); abrir(id); }} onClose={() => setNova(false)} />}
    </>
  );
}
