import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { AppRole } from '@/types/domain';
import { subirArquivo, type NovoAnexo } from '@/components/ui/Anexos';
export { MAX_ARQUIVO, tamanho } from '@/components/ui/Anexos';

export type TaskStatus = 'PENDENTE' | 'FEITA' | 'CANCELADA';

export interface Pessoa {
  id: string;
  name: string;
  role: AppRole;
  job_title: string | null;
  department: string | null;
  job_function: string | null;
  is_sector_lead: boolean;
}

export interface Anexo { id: string; kind: 'file' | 'link'; path: string | null; url: string | null; name: string; mime: string | null; size: number | null; by: string; created_at: string }

export interface Tarefa {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  due_at: string | null;
  created_at: string;
  done_at: string | null;
  done_note: string | null;
  updated_at: string;
  to: Pessoa;
  from: Pessoa;
  attachments: Anexo[];
}

export interface Destinatario { id: string; full_name: string; role: AppRole; job_title: string | null; department_name: string | null; is_sector_lead: boolean }

export function useTarefas(enabled = true) {
  return useQuery({
    queryKey: ['tarefas'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('list_tasks')) as unknown as Tarefa[],
    refetchInterval: 30_000,
  });
}

export function useDestinatarios(enabled: boolean) {
  return useQuery({
    queryKey: ['tarefas-destinatarios'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('list_task_assignees')) as Destinatario[],
  });
}

/** Envia arquivos (Storage, pasta = id da tarefa) e links, e registra na tarefa. */
export async function enviarAnexos(taskId: string, anexos: NovoAnexo[]) {
  const falhas: string[] = [];
  for (const a of anexos) {
    if (a.tipo === 'link') {
      const { error } = await supabase.rpc('add_task_link', { p_task: taskId, p_url: a.url, p_name: a.nome || null });
      if (error) falhas.push(a.nome || a.url);
      continue;
    }
    const f = a.file;
    const path = await subirArquivo('tarefas', taskId, f);
    if (!path) { falhas.push(f.name); continue; }
    const { error } = await supabase.rpc('add_task_attachment', {
      p_task: taskId, p_path: path, p_file_name: f.name, p_mime: f.type || null, p_size: f.size,
    });
    if (error) falhas.push(f.name);
  }
  return falhas;
}

/** Soma anos/meses/dias/horas/minutos a partir de agora. */
export function somarPrazo(p: { anos: number; meses: number; dias: number; horas: number; minutos: number }, base = new Date()) {
  const d = new Date(base);
  if (p.anos) d.setFullYear(d.getFullYear() + p.anos);
  if (p.meses) d.setMonth(d.getMonth() + p.meses);
  if (p.dias) d.setDate(d.getDate() + p.dias);
  if (p.horas) d.setHours(d.getHours() + p.horas);
  if (p.minutos) d.setMinutes(d.getMinutes() + p.minutos);
  return d;
}

/** "faltam 2 dias e 3 h" / "atrasada há 5 min" */
export function tempoAte(iso: string, agora = Date.now()) {
  const ms = new Date(iso).getTime() - agora;
  const abs = Math.abs(ms);
  const min = Math.round(abs / 60_000);
  const h = Math.floor(min / 60);
  const dias = Math.floor(h / 24);
  let txt: string;
  if (dias >= 1) txt = `${dias} ${dias === 1 ? 'dia' : 'dias'}${h % 24 ? ` e ${h % 24} h` : ''}`;
  else if (h >= 1) txt = `${h} h${min % 60 ? ` e ${min % 60} min` : ''}`;
  else txt = `${Math.max(min, 1)} min`;
  return ms >= 0 ? { atrasada: false, texto: `faltam ${txt}` } : { atrasada: true, texto: `atrasada há ${txt}` };
}

