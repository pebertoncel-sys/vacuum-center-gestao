import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Paperclip, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import { ROLE_LABELS } from '@/lib/labels';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { MAX_ARQUIVO, enviarAnexos, somarPrazo, tamanho, useDestinatarios } from './tarefas';

/** Escolha de arquivos e fotos (com câmera no celular). */
export function SeletorArquivos({ arquivos, onChange }: { arquivos: File[]; onChange: (f: File[]) => void }) {
  const toast = useToast();
  const add = (lista: FileList | null) => {
    const novos = Array.from(lista ?? []);
    const grandes = novos.filter((f) => f.size > MAX_ARQUIVO);
    if (grandes.length) toast.error(`Arquivo acima de 25 MB não é aceito: ${grandes.map((f) => f.name).join(', ')}`);
    onChange([...arquivos, ...novos.filter((f) => f.size <= MAX_ARQUIVO)]);
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-steel-300 bg-white px-3 py-2 text-sm font-medium text-steel-700 hover:bg-steel-50">
          <Paperclip className="h-4 w-4" aria-hidden /> Anexar arquivos
          <input type="file" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-steel-300 bg-white px-3 py-2 text-sm font-medium text-steel-700 hover:bg-steel-50">
          <Camera className="h-4 w-4" aria-hidden /> Tirar foto
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </label>
      </div>
      {arquivos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {arquivos.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded bg-steel-50 px-2 py-1 text-sm">
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-steel-500">{tamanho(f.size)}</span>
              <button type="button" aria-label={`Remover ${f.name}`} className="p-1 text-steel-500 hover:text-red-600" onClick={() => onChange(arquivos.filter((_, j) => j !== i))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-steel-500">Fotos, PDF, planilhas, documentos etc. Até 25 MB por arquivo.</p>
    </div>
  );
}

type Unid = 'anos' | 'meses' | 'dias' | 'horas' | 'minutos';
const UNIDADES: { id: Unid; label: string; max: number }[] = [
  { id: 'anos', label: 'Anos', max: 10 }, { id: 'meses', label: 'Meses', max: 120 }, { id: 'dias', label: 'Dias', max: 3650 },
  { id: 'horas', label: 'Horas', max: 10000 }, { id: 'minutos', label: 'Minutos', max: 100000 },
];
const zero = { anos: 0, meses: 0, dias: 0, horas: 0, minutos: 0 };

/** Prazo por quantidade de tempo (anos, meses, dias, horas e minutos) ou data e hora exata. */
export function CampoPrazo({ value, onChange }: { value: Date | null; onChange: (d: Date | null) => void }) {
  const [modo, setModo] = useState<'sem' | 'tempo' | 'data'>(value ? 'data' : 'sem');
  const [q, setQ] = useState(zero);
  const [data, setData] = useState('');
  const mudarQ = (k: Unid, v: string) => {
    const n = { ...q, [k]: Math.max(0, Math.floor(Number(v) || 0)) };
    setQ(n);
    onChange(Object.values(n).some(Boolean) ? somarPrazo(n) : null);
  };
  return (
    <div className="space-y-3">
      <div role="tablist" className="inline-grid grid-cols-3 gap-1 rounded-xl bg-steel-100 p-1 text-sm font-medium">
        {([['sem', 'Sem prazo'], ['tempo', 'Daqui a…'], ['data', 'Data e hora']] as const).map(([id, l]) => (
          <button key={id} type="button" role="tab" aria-selected={modo === id}
            onClick={() => { setModo(id); onChange(id === 'tempo' && Object.values(q).some(Boolean) ? somarPrazo(q) : id === 'data' && data ? new Date(data) : null); }}
            className={`rounded-lg px-3 py-1.5 ${modo === id ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-500'}`}>{l}</button>
        ))}
      </div>
      {modo === 'tempo' && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {UNIDADES.map((u) => (
            <label key={u.id} className="text-xs font-medium text-steel-600">
              {u.label}
              <Input type="number" inputMode="numeric" min={0} max={u.max} value={q[u.id] || ''} placeholder="0"
                onChange={(e) => mudarQ(u.id, e.target.value)} aria-label={`Prazo em ${u.label.toLowerCase()}`} />
            </label>
          ))}
        </div>
      )}
      {modo === 'data' && (
        <Input type="datetime-local" value={data} aria-label="Data e hora do prazo"
          onChange={(e) => { setData(e.target.value); onChange(e.target.value ? new Date(e.target.value) : null); }} />
      )}
      {modo !== 'sem' && (
        <p className={`text-sm ${value && value.getTime() <= Date.now() ? 'text-red-700' : 'text-steel-600'}`}>
          {value ? <>Prazo: <b>{formatDateTime(value.toISOString())}</b>{value.getTime() <= Date.now() && ' (precisa ser no futuro)'}</> : 'Preencha o prazo.'}
        </p>
      )}
    </div>
  );
}

export function NovaTarefaModal({ para, onClose }: { para?: string; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const pessoas = useDestinatarios(true);
  const [destino, setDestino] = useState(para ?? '');
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [prazo, setPrazo] = useState<Date | null>(null);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const escolhido = useMemo(() => pessoas.data?.find((p) => p.id === destino), [pessoas.data, destino]);

  const criar = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('create_task', {
        p_assigned_to: destino, p_title: titulo.trim(), p_description: descricao.trim(), p_due_at: prazo ? prazo.toISOString() : null,
      });
      if (error) throw new Error(error.message);
      const falhas = arquivos.length ? await enviarAnexos(data as string, arquivos) : [];
      return falhas;
    },
    onSuccess: (falhas) => {
      toast.success(`Tarefa enviada para ${escolhido?.full_name ?? 'a pessoa'}. Ela recebeu um aviso.`);
      if (falhas.length) toast.error(`Não foi possível anexar: ${falhas.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['tarefas'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const invalido = !destino || titulo.trim().length < 2 || (prazo !== null && prazo.getTime() <= Date.now());
  return (
    <Modal open onClose={onClose} title="Nova tarefa" description="A pessoa recebe um aviso no aplicativo e marca “Feito” quando terminar." size="lg"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button onClick={() => criar.mutate()} disabled={invalido} loading={criar.isPending}>Enviar tarefa</Button>
      </>}>
      <div className="space-y-4">
        {pessoas.data && pessoas.data.length === 0 && <Alert tone="info">Ninguém da sua equipe está ativo para receber tarefas.</Alert>}
        <Field label="Para quem" required>
          <Select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="Para quem">
            <option value="">Escolha da equipe…</option>
            {pessoas.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} — {ROLE_LABELS[p.role]}{p.job_title ? ` · ${p.job_title}` : ''}{p.is_sector_lead ? ' (chefe)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="O que deve ser feito" required>
          <Input value={titulo} maxLength={160} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Conferir estoque de bobinas" />
        </Field>
        <Field label="Descrição" hint="Explique o passo a passo, local, materiais etc.">
          <Textarea rows={4} value={descricao} maxLength={5000} onChange={(e) => setDescricao(e.target.value)} />
        </Field>
        <Field label="Prazo">
          <CampoPrazo value={prazo} onChange={setPrazo} />
        </Field>
        <Field label="Anexos">
          <SeletorArquivos arquivos={arquivos} onChange={setArquivos} />
        </Field>
      </div>
    </Modal>
  );
}
