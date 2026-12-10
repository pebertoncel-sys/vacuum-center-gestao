import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { WorkReportRow } from '@/types/domain';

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
