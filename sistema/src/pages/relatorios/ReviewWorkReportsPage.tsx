import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Undo2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import { ROLE_LABELS, WORK_REPORT_RESULT, WORK_REPORT_STATUS } from '@/lib/labels';
import { reviewSchema } from '@/lib/validation';
import { useAuth } from '@/auth/AuthProvider';
import type { WorkReportRow } from '@/types/domain';
import { Card, PageHeader, StatusBadge, Table, Tabs } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { targetHref, targetLabel, useWorkReports } from './useWorkReports';
import { ListaAnexos } from '@/components/ui/Anexos';

type TabId = 'pending' | 'APROVADO' | 'DEVOLVIDO';
type Action = 'APROVAR' | 'DEVOLVER';

export function ReviewWorkReportsPage() {
  const { access } = useAuth();
  const reports = useWorkReports();
  const [tab, setTab] = useState<TabId>('pending');
  const [reviewing, setReviewing] = useState<{ r: WorkReportRow; action: Action } | null>(null);
  // Relatórios dos outros (os próprios ficam em "Meus relatórios")
  const others = useMemo(() => (reports.data ?? []).filter((r) => r.author_id !== access?.profile.id), [reports.data, access]);
  const pending = others.filter((r) => r.status === 'ENVIADO');
  const rows = tab === 'pending' ? pending : others.filter((r) => r.status === tab);

  return (
    <>
      <PageHeader
        eyebrow="Relatórios de trabalho"
        title="Aprovar relatórios"
        description="Confira pessoalmente e aprove ou devolva com uma observação."
      />
      <Card>
        <div className="border-b border-steel-100 px-4 pt-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'pending', label: 'Pendentes', count: pending.length },
              { id: 'APROVADO', label: 'Aprovados' },
              { id: 'DEVOLVIDO', label: 'Devolvidos' },
            ]}
          />
        </div>
        <QueryState isLoading={reports.isLoading} error={reports.error} isEmpty={!rows.length} emptyTitle={tab === 'pending' ? 'Nenhum relatório esperando aprovação' : 'Nenhum relatório aqui'}>
          <Table caption="Relatórios" head={<><th className="th">Funcionário</th><th className="th">Data</th><th className="th">Resultado</th><th className="th">O que foi feito</th><th className="th">Ligado a</th><th className="th">{tab === 'pending' ? 'Situação' : 'Observação do chefe'}</th><th className="th text-right">Ações</th></>}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="td">
                  <p className="font-medium">{r.author_name}</p>
                  <p className="text-xs text-steel-500">{ROLE_LABELS[r.sector]}</p>
                </td>
                <td className="td whitespace-nowrap text-xs">{formatDateTime(r.submitted_at)}</td>
                <td className="td"><StatusBadge map={WORK_REPORT_RESULT} value={r.result} /></td>
                <td className="td"><p className="max-w-md whitespace-pre-line">{r.description}</p><ListaAnexos bucket="relatorios" itens={r.attachments ?? []} /></td>
                <td className="td code text-xs">{targetHref(r) ? <Link to={targetHref(r)!} className="hover:underline">{targetLabel(r)}</Link> : targetLabel(r)}</td>
                <td className="td">
                  {tab === 'pending' ? (
                    <StatusBadge map={WORK_REPORT_STATUS} value={r.status} />
                  ) : (
                    <div className="text-xs">
                      <p>{r.review_note ?? '—'}</p>
                      <p className="mt-1 text-steel-500">{r.reviewer_name}{r.reviewed_at && ` · ${formatDateTime(r.reviewed_at)}`}{r.applied_to_target && ' · concluiu a etapa/manutenção'}</p>
                    </div>
                  )}
                </td>
                <td className="td">
                  <div className="flex justify-end gap-1">
                    {r.can_review && (
                      <>
                        <Button size="sm" variant="secondary" icon={<Undo2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => setReviewing({ r, action: 'DEVOLVER' })}>Devolver</Button>
                        <Button size="sm" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => setReviewing({ r, action: 'APROVAR' })}>Aprovar</Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {reviewing && <ReviewModal report={reviewing.r} action={reviewing.action} onClose={() => setReviewing(null)} />}
    </>
  );
}

function ReviewModal({ report, action, onClose }: { report: WorkReportRow; action: Action; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const linked = !!(report.production_stage_id || report.maintenance_order_id);
  const [note, setNote] = useState('');
  const [apply, setApply] = useState(report.result === 'DEU_CERTO');
  const check = reviewSchema.safeParse({ action, note, apply });
  const noteError = !check.success ? check.error.issues.find((i) => i.path[0] === 'note')?.message : undefined;

  const save = useMutation({
    mutationFn: async () =>
      unwrap(await supabase.rpc('review_work_report', { p_id: report.id, p_action: action, p_note: note.trim() || null, p_apply: linked && apply })),
    onSuccess: () => {
      toast.success(action === 'APROVAR' ? 'Relatório aprovado.' : 'Relatório devolvido ao funcionário.');
      void qc.invalidateQueries({ queryKey: ['work-reports'] });
      void qc.invalidateQueries({ queryKey: ['work-report-targets'] });
      void qc.invalidateQueries({ queryKey: ['production-orders'] });
      void qc.invalidateQueries({ queryKey: ['maintenance-orders'] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={action === 'APROVAR' ? 'Aprovar relatório' : 'Devolver relatório'}
      description={`${report.author_name} · ${formatDateTime(report.submitted_at)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button disabled={!check.success} loading={save.isPending} onClick={() => save.mutate()}>{action === 'APROVAR' ? 'Aprovar' : 'Devolver'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <div className="rounded-md bg-steel-50 p-3 text-sm">
          <StatusBadge map={WORK_REPORT_RESULT} value={report.result} />
          <p className="mt-2 whitespace-pre-line">{report.description}</p>
          <ListaAnexos bucket="relatorios" itens={report.attachments ?? []} />
          {linked && <p className="code mt-2 text-xs text-steel-500">{targetLabel(report)}</p>}
        </div>
        <Field label="Observação do chefe" required={action === 'DEVOLVER'} error={note && noteError ? noteError : undefined}>
          <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {action === 'APROVAR' && linked && (
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-steel-300 text-steel-800" checked={apply} onChange={(e) => setApply(e.target.checked)} />
            <span className="text-sm font-medium text-steel-800">Concluir a etapa/manutenção ao aprovar</span>
          </label>
        )}
      </div>
    </Modal>
  );
}
