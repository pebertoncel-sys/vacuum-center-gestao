import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { WorkReportRow } from '@/types/domain';
import { subirArquivo, type NovoAnexo } from '@/components/ui/Anexos';

/** Relatórios do próprio usuário + os que ele pode aprovar (cada tela filtra o que mostra). */
export function useWorkReports() {
  return useQuery({
    queryKey: ['work-reports'],
    queryFn: async () => unwrap(await supabase.rpc('list_work_reports')) as WorkReportRow[],
  });
}

/** Texto curto do que o relatório está ligado. */
export function targetLabel(r: WorkReportRow) {
  return r.stage_label ?? r.maintenance_label ?? '—';
}

/** Para onde o vínculo do relatório leva (etapa da OP ou manutenção). */
export function targetHref(r: WorkReportRow): string | null {
  if (r.maintenance_order_id) return '/manutencao/cronograma';
  if (r.production_stage_id) return '/producao';
  return null;
}

/** Envia arquivos (balde "relatorios", pasta = id do relatório) e links para o relatório. */
export async function enviarAnexosRelatorio(reportId: string, anexos: NovoAnexo[]) {
  const falhas: string[] = [];
  for (const a of anexos) {
    if (a.tipo === 'link') {
      const { error } = await supabase.rpc('add_work_report_attachment', { p_id: reportId, p_kind: 'link', p_url: a.url, p_name: a.nome || null });
      if (error) falhas.push(a.nome || a.url);
      continue;
    }
    const path = await subirArquivo('relatorios', reportId, a.file);
    if (!path) { falhas.push(a.file.name); continue; }
    const { error } = await supabase.rpc('add_work_report_attachment', {
      p_id: reportId, p_kind: 'file', p_path: path, p_name: a.file.name, p_mime: a.file.type || null, p_size: a.file.size,
    });
    if (error) falhas.push(a.file.name);
  }
  return falhas;
}
