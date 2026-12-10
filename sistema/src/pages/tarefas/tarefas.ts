import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { AppRole } from '@/types/domain';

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

export interface Anexo { id: string; path: string; name: string; mime: string | null; size: number | null; by: string; created_at: string }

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

export function useTarefas() {
  return useQuery({
    queryKey: ['tarefas'],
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

/** Envia os arquivos para o Storage (pasta = id da tarefa) e registra na tarefa. */
export async function enviarAnexos(taskId: string, arquivos: File[]) {
  const falhas: string[] = [];
  for (const f of arquivos) {
    const limpo = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-120) || 'arquivo';
    const path = `${taskId}/${crypto.randomUUID()}-${limpo}`;
    const up = await supabase.storage.from('tarefas').upload(path, f, { contentType: f.type || undefined, upsert: false });
    if (up.error) { falhas.push(f.name); continue; }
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

export function tamanho(b: number | null) {
  if (!b) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export const MAX_ARQUIVO = 25 * 1024 * 1024;
