import { useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Pencil, Plus } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import { WORK_REPORT_RESULT, WORK_REPORT_STATUS } from '@/lib/labels';
import { workReportSchema } from '@/lib/validation';
import { useAuth } from '@/auth/AuthProvider';
import type { WorkReportRow, WorkReportTarget } from '@/types/domain';
import { Card, PageHeader, StatusBadge, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { enviarAnexosRelatorio, targetHref, targetLabel, useWorkReports } from './useWorkReports';
import { ListaAnexos, SeletorAnexos, type NovoAnexo } from '@/components/ui/Anexos';

export function MyWorkReportsPage() {
  const { access } = useAuth();
  const reports = useWorkReports();
  const [params] = useSearchParams();
  const [editing, setEditing] = useState<WorkReportRow | 'new' | null>(() => (params.get('novo') === '1' ? 'new' : null));
  const mine = useMemo(() => (reports.data ?? []).filter((r) => r.author_id === access?.profile.id), [reports.data, access]);

  return (
    <>
      <PageHeader
        eyebrow="Relatórios de trabalho"
        title="Meus relatórios"
        description="Registre o que você fez. O chefe do setor confere e aprova."
        actions={<Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditing('new')}>Novo relatório</Button>}
      />
      <Card>
        <QueryState isLoading={reports.isLoading} error={reports.error} isEmpty={!mine.length} emptyTitle="Você ainda não enviou relatórios">
          <Table caption="Meus relatórios" head={<><th className="th">Data</th><th className="th">Resultado</th><th className="th">O que foi feito</th><th className="th">Ligado a</th><th className="th">Situação</th><th className="th text-right">Ações</th></>}>
            {mine.map((r) => (
              <tr key={r.id}>
                <td className="td whitespace-nowrap text-xs">{formatDateTime(r.submitted_at)}</td>
                <td className="td"><StatusBadge map={WORK_REPORT_RESULT} value={r.result} /></td>
                <td className="td">
                  <div className="max-w-md">
                    <p className="whitespace-pre-line">{r.description}</p>
                    <ListaAnexos bucket="relatorios" itens={r.attachments ?? []} />
                    {r.review_note && (
                      <p className="mt-1 text-xs text-steel-500">
                        {r.status === 'DEVOLVIDO' ? 'Chefe' : 'Observação'}: “{r.review_note}”
                      </p>
                    )}
                  </div>
                </td>
                <td className="td code text-xs">{targetHref(r) ? <Link to={targetHref(r)!} className="hover:underline">{targetLabel(r)}</Link> : targetLabel(r)}</td>
                <td className="td"><StatusBadge map={WORK_REPORT_STATUS} value={r.status} /></td>
                <td className="td">
                  <div className="flex justify-end">
                    {r.status === 'DEVOLVIDO' && (
                      <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(r)} data-principal>Corrigir</Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {editing && <ReportModal report={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

type ReportForm = z.input<typeof workReportSchema>;

function ReportModal({ report, onClose }: { report: WorkReportRow | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const targets = useQuery({
    queryKey: ['work-report-targets'],
    queryFn: async () => unwrap(await supabase.rpc('work_report_targets')) as WorkReportTarget[],
  });
  const kinds = new Set((targets.data ?? []).map((t) => t.kind));
  const { register, handleSubmit, watch, formState: { errors } } = useForm<ReportForm>({
    resolver: zodResolver(workReportSchema),
    defaultValues: {
      result: report?.result ?? 'DEU_CERTO',
      description: report?.description ?? '',
      link: report?.production_stage_id ? 'ETAPA' : report?.maintenance_order_id ? 'MANUTENCAO' : 'NADA',
      target_id: report?.production_stage_id ?? report?.maintenance_order_id ?? '',
    },
  });
  const [anexos, setAnexos] = useState<NovoAnexo[]>([]);
  const link = watch('link');
  const kind = link === 'ETAPA' ? 'ETAPA' : 'MANUTENCAO';
  const options = (targets.data ?? []).filter((t) => t.kind === kind);
  // Ao corrigir, mantém na lista o item que o relatório já tinha (mesmo que não apareça mais entre os abertos).
  const currentId = kind === 'ETAPA' ? report?.production_stage_id : report?.maintenance_order_id;
  if (report && currentId && !options.some((t) => t.id === currentId)) options.unshift({ kind, id: currentId, label: targetLabel(report) });

  const save = useMutation({
    mutationFn: async (d: ReportForm) => {
      const v = workReportSchema.parse(d);
      const args = {
        p_result: v.result,
        p_description: v.description,
        p_stage_id: v.link === 'ETAPA' ? v.target_id : null,
        p_maintenance_id: v.link === 'MANUTENCAO' ? v.target_id : null,
      };
      const salvo = report
        ? (unwrap(await supabase.rpc('resubmit_work_report', { p_id: report.id, ...args })) as unknown as { id: string })
        : (unwrap(await supabase.rpc('submit_work_report', args)) as unknown as { id: string });
      return anexos.length ? enviarAnexosRelatorio(salvo?.id ?? report!.id, anexos) : [];
    },
    onSuccess: (falhas) => {
      toast.success(report ? 'Relatório corrigido e reenviado ao chefe.' : 'Relatório enviado ao chefe do setor.');
      if (falhas.length) toast.error(`Não foi possível anexar: ${falhas.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['work-reports'] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={report ? 'Corrigir relatório' : 'Novo relatório'}
      description="O chefe do setor confere e aprova."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="work-report-form" loading={save.isPending}>{report ? 'Reenviar' : 'Enviar'}</Button>
        </>
      }
    >
      <form id="work-report-form" onSubmit={handleSubmit((d) => save.mutate(d))} noValidate className="space-y-4">
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        {report?.review_note && <Alert tone="warning" title="Observação do chefe">{report.review_note}</Alert>}
        <Field label="Resultado" error={errors.result?.message} required>
          <div className="flex flex-wrap gap-4 pt-1 text-sm">
            <label className="flex items-center gap-2"><input type="radio" value="DEU_CERTO" {...register('result')} /> ✅ Deu certo</label>
            <label className="flex items-center gap-2"><input type="radio" value="PROBLEMA" {...register('result')} /> ⚠️ Teve problema</label>
          </div>
        </Field>
        <Field label="O que foi feito" error={errors.description?.message} required>
          <Textarea rows={4} maxLength={4000} {...register('description')} />
        </Field>
        <Field label="Ligar a (opcional)" hint="Ao aprovar, o chefe pode concluir a etapa ou a manutenção de uma vez.">
          <Select {...register('link')}>
            <option value="NADA">Nada</option>
            {(kinds.has('ETAPA') || link === 'ETAPA') && <option value="ETAPA">Etapa de OP</option>}
            {(kinds.has('MANUTENCAO') || link === 'MANUTENCAO') && <option value="MANUTENCAO">Manutenção</option>}
          </Select>
        </Field>
        <Field label="Anexos (fotos, arquivos, documentos e links)" hint="Opcional. Ajuda o chefe a conferir o que foi feito.">
          <div>
            {report?.attachments?.length ? <div className="mb-2"><p className="text-xs text-steel-500">Já anexados:</p><ListaAnexos bucket="relatorios" itens={report.attachments} /></div> : null}
            <SeletorAnexos value={anexos} onChange={setAnexos} />
          </div>
        </Field>
        {link !== 'NADA' && !targets.isLoading && (
          <Field label={link === 'ETAPA' ? 'Etapa' : 'Manutenção'} error={errors.target_id?.message} required>
            <Select {...register('target_id')}>
              <option value="">Selecione…</option>
              {options.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Select>
          </Field>
        )}
      </form>
    </Modal>
  );
}
