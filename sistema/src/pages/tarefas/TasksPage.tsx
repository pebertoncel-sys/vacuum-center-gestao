import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Check, Clock, FileText, Paperclip, Plus, RotateCcw, Send, User, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { formatDateTime } from '@/lib/format';
import { ROLE_LABELS } from '@/lib/labels';
import { Badge, PageHeader, Tabs } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Textarea } from '@/components/ui/Form';
import { QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { CampoPrazo, NovaTarefaModal, SeletorArquivos } from './NovaTarefa';
import { enviarAnexos, tamanho, tempoAte, useTarefas, type Pessoa, type Tarefa } from './tarefas';

type Aba = 'minhas' | 'enviadas' | 'equipe';
type Filtro = 'pendentes' | 'feitas' | 'todas';

function QuemBloco({ rotulo, p }: { rotulo: string; p: Pessoa }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-steel-500">{rotulo}</p>
      <p className="flex flex-wrap items-center gap-1.5 font-medium text-steel-900">
        {p.name}{p.is_sector_lead && <Badge tone="accent">Chefe</Badge>}
      </p>
      <p className="text-xs text-steel-600">
        {[p.job_title || p.job_function, ROLE_LABELS[p.role], p.department].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}

function Anexos({ tarefa }: { tarefa: Tarefa }) {
  const paths = tarefa.attachments.map((a) => a.path);
  const urls = useQuery({
    queryKey: ['tarefa-anexos', tarefa.id, paths.join('|')],
    enabled: paths.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('tarefas').createSignedUrls(paths, 3600);
      if (error) throw error;
      return new Map((data ?? []).map((d) => [d.path ?? '', d.signedUrl]));
    },
  });
  if (!tarefa.attachments.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {tarefa.attachments.map((a) => {
        const url = urls.data?.get(a.path);
        const imagem = a.mime?.startsWith('image/');
        return (
          <li key={a.id}>
            <a href={url} target="_blank" rel="noopener noreferrer" title={`${a.name} · enviado por ${a.by}`}
              className="flex items-center gap-2 rounded-lg border border-steel-200 bg-white p-1.5 pr-3 text-sm hover:bg-steel-50">
              {imagem && url
                ? <img src={url} alt={a.name} className="h-12 w-12 rounded object-cover" />
                : <span className="flex h-12 w-12 items-center justify-center rounded bg-steel-100"><FileText className="h-5 w-5 text-steel-500" /></span>}
              <span className="max-w-[10rem]">
                <span className="block truncate font-medium">{a.name}</span>
                <span className="block text-xs text-steel-500">{tamanho(a.size)} · {a.by}</span>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

const STATUS: Record<Tarefa['status'], { label: string; tone: 'warning' | 'success' | 'neutral' }> = {
  PENDENTE: { label: 'Pendente', tone: 'warning' },
  FEITA: { label: 'Feita', tone: 'success' },
  CANCELADA: { label: 'Cancelada', tone: 'neutral' },
};

function CartaoTarefa({ t, eu, destaque, onFeito, onPrazo, onAnexar }: {
  t: Tarefa; eu: string; destaque: boolean;
  onFeito: () => void; onPrazo: () => void; onAnexar: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const souDestino = t.to.id === eu;
  const souAutor = t.from.id === eu;
  const prazo = t.due_at && t.status === 'PENDENTE' ? tempoAte(t.due_at) : null;
  const acao = useMutation({
    mutationFn: async (a: 'reabrir' | 'cancelar') => {
      const { error } = await supabase.rpc('update_task', { p_task: t.id, p_action: a, p_due_at: null });
      if (error) throw new Error(error.message);
      return a;
    },
    onSuccess: (a) => { toast.success(a === 'reabrir' ? 'Tarefa reaberta.' : 'Tarefa cancelada.'); void qc.invalidateQueries({ queryKey: ['tarefas'] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <article id={`tarefa-${t.id}`}
      className={`card p-4 sm:p-5 ${destaque ? 'ring-2 ring-heat-400' : ''} ${t.status === 'CANCELADA' ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-start gap-2">
        <h3 className={`min-w-0 flex-1 text-base font-semibold text-steel-900 ${t.status !== 'PENDENTE' ? 'line-through decoration-steel-300' : ''}`}>{t.title}</h3>
        {prazo?.atrasada ? <Badge tone="danger">Atrasada</Badge> : <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>}
      </div>
      {t.description && <p className="mt-2 whitespace-pre-wrap text-sm text-steel-700">{t.description}</p>}

      <div className="mt-4 grid gap-3 rounded-xl bg-steel-50 p-3 text-sm sm:grid-cols-2">
        <QuemBloco rotulo="Enviada por" p={t.from} />
        <QuemBloco rotulo="Para" p={t.to} />
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-steel-500">Enviada em</p>
          <p className="flex items-center gap-1.5"><Send className="h-3.5 w-3.5 text-steel-400" />{formatDateTime(t.created_at)}</p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-steel-500">Prazo</p>
          {t.due_at ? (
            <p className="flex flex-wrap items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5 text-steel-400" />{formatDateTime(t.due_at)}
              {prazo && <span className={`text-xs font-medium ${prazo.atrasada ? 'text-red-700' : 'text-steel-500'}`}>({prazo.texto})</span>}
            </p>
          ) : <p className="text-steel-500">Sem prazo</p>}
        </div>
        {t.done_at && (
          <div className="sm:col-span-2">
            <p className="text-xs font-medium uppercase tracking-wide text-steel-500">Feita em</p>
            <p className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{formatDateTime(t.done_at)}
              {t.done_note && <span className="text-steel-600">— “{t.done_note}”</span>}</p>
          </div>
        )}
      </div>

      <Anexos tarefa={t} />

      <div className="mt-4 flex flex-wrap gap-2">
        {souDestino && t.status === 'PENDENTE' && (
          <Button icon={<Check className="h-4 w-4" />} onClick={onFeito}>Feito</Button>
        )}
        {t.status !== 'CANCELADA' && (
          <Button variant="secondary" icon={<Paperclip className="h-4 w-4" />} onClick={onAnexar}>Anexar</Button>
        )}
        {!souDestino || souAutor ? (
          <>
            {t.status === 'PENDENTE' && <Button variant="secondary" icon={<Clock className="h-4 w-4" />} onClick={onPrazo}>Prazo</Button>}
            {t.status === 'FEITA' && <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} loading={acao.isPending} onClick={() => acao.mutate('reabrir')}>Reabrir</Button>}
            {t.status === 'PENDENTE' && (
              <Button variant="ghost" icon={<XCircle className="h-4 w-4" />} loading={acao.isPending}
                onClick={() => { if (window.confirm('Cancelar esta tarefa? A pessoa será avisada.')) acao.mutate('cancelar'); }}>Cancelar</Button>
            )}
          </>
        ) : null}
      </div>
    </article>
  );
}

function FeitoModal({ t, onClose }: { t: Tarefa; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [nota, setNota] = useState('');
  const [arquivos, setArquivos] = useState<File[]>([]);
  const m = useMutation({
    mutationFn: async () => {
      const falhas = arquivos.length ? await enviarAnexos(t.id, arquivos) : [];
      const { error } = await supabase.rpc('complete_task', { p_task: t.id, p_note: nota.trim() || null });
      if (error) throw new Error(error.message);
      return falhas;
    },
    onSuccess: (falhas) => {
      toast.success(`Tarefa concluída. ${t.from.name} foi avisado(a).`);
      if (falhas.length) toast.error(`Não foi possível anexar: ${falhas.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['tarefas'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal open onClose={onClose} title="Marcar como feita" description={t.title}
      footer={<><Button variant="ghost" onClick={onClose}>Voltar</Button><Button icon={<Check className="h-4 w-4" />} loading={m.isPending} onClick={() => m.mutate()}>Feito</Button></>}>
      <div className="space-y-4">
        <Field label="Observação (opcional)">
          <Textarea rows={3} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ex.: Contei 120 bobinas, 3 com avaria." />
        </Field>
        <Field label="Fotos ou arquivos do que foi feito (opcional)">
          <SeletorArquivos arquivos={arquivos} onChange={setArquivos} />
        </Field>
      </div>
    </Modal>
  );
}

function PrazoModal({ t, onClose }: { t: Tarefa; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [prazo, setPrazo] = useState<Date | null>(t.due_at ? new Date(t.due_at) : null);
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('update_task', { p_task: t.id, p_action: 'prazo', p_due_at: prazo ? prazo.toISOString() : null });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success('Prazo atualizado. A pessoa foi avisada.'); void qc.invalidateQueries({ queryKey: ['tarefas'] }); onClose(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal open onClose={onClose} title="Prazo da tarefa" description={t.title}
      footer={<><Button variant="ghost" onClick={onClose}>Voltar</Button>
        <Button loading={m.isPending} disabled={prazo !== null && prazo.getTime() <= Date.now()} onClick={() => m.mutate()}>Salvar prazo</Button></>}>
      <CampoPrazo value={prazo} onChange={setPrazo} />
      {t.due_at && <p className="mt-3 text-xs text-steel-500">Prazo atual: {formatDateTime(t.due_at)}. Escolha “Sem prazo” para retirar.</p>}
    </Modal>
  );
}

function AnexarModal({ t, onClose }: { t: Tarefa; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [arquivos, setArquivos] = useState<File[]>([]);
  const m = useMutation({
    mutationFn: () => enviarAnexos(t.id, arquivos),
    onSuccess: (falhas) => {
      if (falhas.length) toast.error(`Não foi possível anexar: ${falhas.join(', ')}`);
      else toast.success('Anexos enviados.');
      void qc.invalidateQueries({ queryKey: ['tarefas'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal open onClose={onClose} title="Anexar à tarefa" description={t.title}
      footer={<><Button variant="ghost" onClick={onClose}>Voltar</Button><Button disabled={!arquivos.length} loading={m.isPending} onClick={() => m.mutate()}>Enviar anexos</Button></>}>
      <SeletorArquivos arquivos={arquivos} onChange={setArquivos} />
    </Modal>
  );
}

export function TasksPage() {
  const { access, can } = useAuth();
  const eu = access?.profile.id ?? '';
  const podeAtribuir = can('tasks.assign');
  const tarefas = useTarefas();
  const [params, setParams] = useSearchParams();
  const alvo = params.get('t');
  const [aba, setAba] = useState<Aba>('minhas');
  const [filtro, setFiltro] = useState<Filtro>('pendentes');
  const [nova, setNova] = useState(false);
  const [feito, setFeito] = useState<Tarefa | null>(null);
  const [prazo, setPrazo] = useState<Tarefa | null>(null);
  const [anexar, setAnexar] = useState<Tarefa | null>(null);

  const grupos = useMemo(() => {
    const l = tarefas.data ?? [];
    return {
      minhas: l.filter((t) => t.to.id === eu),
      enviadas: l.filter((t) => t.from.id === eu && t.to.id !== eu),
      equipe: l.filter((t) => t.to.id !== eu && t.from.id !== eu),
    };
  }, [tarefas.data, eu]);

  // Aviso aberto: vai para a aba certa, mostra todas e rola até a tarefa
  useEffect(() => {
    if (!alvo || !tarefas.data) return;
    const t = tarefas.data.find((x) => x.id === alvo);
    if (!t) return;
    setAba(t.to.id === eu ? 'minhas' : t.from.id === eu ? 'enviadas' : 'equipe');
    setFiltro('todas');
    window.setTimeout(() => document.getElementById(`tarefa-${alvo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150);
  }, [alvo, tarefas.data, eu]);

  const lista = grupos[aba].filter((t) => filtro === 'todas' || (filtro === 'pendentes' ? t.status === 'PENDENTE' : t.status !== 'PENDENTE'));
  const pend = (l: Tarefa[]) => l.filter((t) => t.status === 'PENDENTE').length;
  const abas: { id: Aba; label: string; count?: number }[] = [{ id: 'minhas', label: 'Para mim', count: pend(grupos.minhas) }];
  if (podeAtribuir || grupos.enviadas.length) abas.push({ id: 'enviadas', label: 'Enviadas por mim', count: pend(grupos.enviadas) });
  if (grupos.equipe.length) abas.push({ id: 'equipe', label: 'Da equipe', count: pend(grupos.equipe) });

  return (
    <>
      <PageHeader eyebrow="Equipe" title="Tarefas"
        description="Tarefas enviadas pelo chefe do setor. Quem recebe é avisado no aplicativo e marca “Feito” ao terminar."
        actions={podeAtribuir ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setNova(true)}>Nova tarefa</Button> : undefined} />

      <Tabs tabs={abas} value={aba} onChange={(v) => { setAba(v); if (alvo) setParams({}, { replace: true }); }} />
      <div className="my-4 flex flex-wrap gap-2">
        {(['pendentes', 'feitas', 'todas'] as Filtro[]).map((f) => (
          <button key={f} type="button" onClick={() => setFiltro(f)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${filtro === f ? 'bg-steel-900 text-white' : 'bg-steel-100 text-steel-700 hover:bg-steel-200'}`}>
            {f === 'pendentes' ? 'Pendentes' : f === 'feitas' ? 'Feitas e canceladas' : 'Todas'}
          </button>
        ))}
      </div>

      <QueryState isLoading={tarefas.isLoading} error={tarefas.error} isEmpty={!lista.length}
        emptyTitle={aba === 'minhas' ? (filtro === 'pendentes' ? 'Nenhuma tarefa pendente para você' : 'Nenhuma tarefa aqui') : 'Nenhuma tarefa aqui'}>
        <div className="grid gap-4 xl:grid-cols-2">
          {lista.map((t) => (
            <CartaoTarefa key={t.id} t={t} eu={eu} destaque={t.id === alvo}
              onFeito={() => setFeito(t)} onPrazo={() => setPrazo(t)} onAnexar={() => setAnexar(t)} />
          ))}
        </div>
      </QueryState>

      {!podeAtribuir && aba === 'minhas' && (
        <p className="mt-6 flex items-center gap-2 text-xs text-steel-500"><User className="h-3.5 w-3.5" /> Só o chefe do setor envia tarefas.</p>
      )}

      {nova && <NovaTarefaModal onClose={() => setNova(false)} />}
      {feito && <FeitoModal t={feito} onClose={() => setFeito(null)} />}
      {prazo && <PrazoModal t={prazo} onClose={() => setPrazo(null)} />}
      {anexar && <AnexarModal t={anexar} onClose={() => setAnexar(null)} />}
    </>
  );
}
