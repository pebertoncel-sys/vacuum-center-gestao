import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Hash, MessageSquarePlus, Search, Send } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { ROLE_LABELS } from '@/lib/labels';
import type { AppRole } from '@/types/domain';
import { Badge, PageHeader } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Form';
import { QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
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

function Conversa({ conversa, onVoltar }: { conversa: Conversa; onVoltar: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [texto, setTexto] = useState('');
  const [anexos, setAnexos] = useState<NovoAnexo[]>([]);
  const fim = useRef<HTMLDivElement>(null);
  const msgs = useQuery({
    queryKey: ['mensagens', conversa.id],
    queryFn: async () => unwrap(await supabase.rpc('list_messages', { p_conv: conversa.id, p_limit: 300 })) as unknown as Mensagem[],
    refetchInterval: 4000,
  });
  const ultima = msgs.data?.[msgs.data.length - 1]?.id;

  // Rola para o fim e marca como lida quando chegam mensagens
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' });
    if (!msgs.data) return;
    void supabase.rpc('mark_conversation_read', { p_conv: conversa.id }).then(() => {
      void qc.invalidateQueries({ queryKey: ['conversas'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    });
  }, [ultima, conversa.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const enviar = useMutation({
    mutationFn: async () => {
      const links = anexos.filter((a) => a.tipo === 'link').map((a) => (a.tipo === 'link' ? { url: a.url, name: a.nome } : null));
      const arquivos = anexos.flatMap((a) => (a.tipo === 'arquivo' ? [a.file] : []));
      const id = unwrap(await supabase.rpc('send_message', { p_conv: conversa.id, p_body: texto.trim(), p_links: links, p_files: arquivos.length })) as unknown as string;
      const falhas: string[] = [];
      for (const f of arquivos) {
        const path = await subirArquivo('mensagens', conversa.id, f);
        const { error } = path
          ? await supabase.rpc('add_message_attachment', { p_message: id, p_path: path, p_name: f.name, p_mime: f.type || null, p_size: f.size })
          : { error: new Error('falhou') };
        if (error) falhas.push(f.name);
      }
      return falhas;
    },
    onSuccess: (falhas) => {
      setTexto(''); setAnexos([]);
      if (falhas.length) toast.error(`Não foi possível anexar: ${falhas.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['mensagens', conversa.id] });
      void qc.invalidateQueries({ queryKey: ['conversas'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const pode = (texto.trim().length > 0 || anexos.length > 0) && !enviar.isPending && (conversa.kind === 'GERAL' || conversa.other?.active !== false);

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

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-steel-50/60 px-3 py-4">
        <QueryState isLoading={msgs.isLoading} error={msgs.error} isEmpty={!msgs.data?.length} emptyTitle="Nenhuma mensagem ainda. Diga olá!">
          {msgs.data?.map((m) => (
            <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 shadow-sm sm:max-w-[70%] ${m.mine ? 'rounded-br-sm bg-steel-800 text-white' : 'rounded-bl-sm bg-white text-steel-900'}`}>
                {!m.mine && conversa.kind === 'GERAL' && (
                  <p className="mb-0.5 text-xs font-semibold text-heat-700">{m.sender.name}<span className="font-normal text-steel-500"> · {ROLE_LABELS[m.sender.role]}</span></p>
                )}
                {m.body && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
                <ListaAnexos bucket="mensagens" itens={m.attachments} claro={m.mine} />
                <p className={`mt-1 text-right text-[11px] ${m.mine ? 'text-white/60' : 'text-steel-400'}`}>{hora(m.created_at)}</p>
              </div>
            </div>
          ))}
        </QueryState>
        <div ref={fim} />
      </div>

      <form className="border-t border-steel-100 p-2 sm:p-3" onSubmit={(e) => { e.preventDefault(); if (pode) enviar.mutate(); }}>
        {conversa.kind === 'DIRETA' && conversa.other?.active === false && (
          <p className="mb-2 text-xs text-steel-500">Esta pessoa não está mais ativa no sistema.</p>
        )}
        <SeletorAnexos value={anexos} onChange={setAnexos} compacto />
        <div className="mt-2 flex items-end gap-2">
          <Textarea rows={1} value={texto} maxLength={4000} placeholder="Escreva uma mensagem…" aria-label="Mensagem"
            className="max-h-40 min-h-[2.75rem] flex-1 resize-none"
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); if (pode) enviar.mutate(); } }} />
          <Button type="submit" icon={<Send className="h-4 w-4" />} loading={enviar.isPending} disabled={!pode} aria-label="Enviar">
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
  const [nova, setNova] = useState(false);
  const [busca, setBusca] = useState('');
  const conversas = useQuery({
    queryKey: ['conversas'],
    queryFn: async () => unwrap(await supabase.rpc('list_conversations')) as unknown as Conversa[],
    refetchInterval: 10_000,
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
        <section className={`min-h-0 ${aberta ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'}`}>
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
