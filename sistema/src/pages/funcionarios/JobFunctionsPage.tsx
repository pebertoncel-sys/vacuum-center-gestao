import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Pencil, Plus, Power } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { jobFunctionSchema } from '@/lib/validation';
import { orNull, useEmployees, useJobFunctions } from '@/lib/pickers';
import { Can } from '@/auth/guards';
import type { JobFunction } from '@/types/domain';
import { Badge, Card, PageHeader, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function JobFunctionsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const functions = useJobFunctions();
  const employees = useEmployees();
  const [editing, setEditing] = useState<JobFunction | 'new' | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of employees.data ?? []) if (e.job_function_id) m.set(e.job_function_id, (m.get(e.job_function_id) ?? 0) + 1);
    return m;
  }, [employees.data]);

  const toggle = useMutation({
    mutationFn: async (f: JobFunction) => unwrap(await supabase.from('job_functions').update({ active: !f.active }).eq('id', f.id)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['job-functions'] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const sel = useSelection(functions.data);
  return (
    <>
      <PageHeader
        eyebrow="Funcionários"
        title="Funções operacionais"
        description="Catálogo de funções (operador, ferramenteiro, técnico…). As permissões de acesso continuam definidas pelo perfil em Administração › Configurações."
        actions={
          <Can permission="employees.manage">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditing('new')}>Nova função</Button>
          </Can>
        }
      />
      <Card>
        <QueryState isLoading={functions.isLoading} error={functions.error} isEmpty={!functions.data?.length} emptyTitle="Nenhuma função cadastrada">
          <AdminBar rows={functions.data} selection={sel} filename="funcoes" itemLabel="função(ões)" table="job_functions" invalidate={[['job-functions']]} />
          <Table caption="Funções" head={<>{sel.head}<th className="th">Código</th><th className="th">Função</th><th className="th">Descrição</th><th className="th text-right">Funcionários</th><th className="th">Status</th><th className="th text-right">Ações</th></>}>
            {functions.data?.map((f) => (
              <tr key={f.id} className={!f.active ? 'text-steel-400' : ''}>{sel.cell(f.id)}
                <td className="td code">{f.code}</td>
                <td className="td font-medium">{f.name}</td>
                <td className="td text-steel-600">{f.description ?? '—'}</td>
                <td className="td text-right tabular-nums">{counts.get(f.id) ?? 0}</td>
                <td className="td"><Badge tone={f.active ? 'success' : 'neutral'}>{f.active ? 'Ativa' : 'Inativa'}</Badge></td>
                <td className="td">
                  <Can permission="employees.manage">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(f)} data-principal aria-label={`Editar ${f.name}`} />
                      <Button size="sm" variant="ghost" icon={<Power className="h-3.5 w-3.5" aria-hidden />} onClick={() => toggle.mutate(f)} aria-label={f.active ? `Desativar ${f.name}` : `Reativar ${f.name}`} />
                    </div>
                  </Can>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {editing && <FunctionModal fn={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

type FunctionForm = z.input<typeof jobFunctionSchema>;

function FunctionModal({ fn, onClose }: { fn: JobFunction | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<FunctionForm>({
    resolver: zodResolver(jobFunctionSchema),
    defaultValues: fn ? { code: fn.code, name: fn.name, description: fn.description ?? '' } : {},
  });
  const save = useMutation({
    mutationFn: async (d: FunctionForm) => {
      const v = jobFunctionSchema.parse(d);
      const row = { ...v, description: orNull(v.description) };
      if (fn) unwrap(await supabase.from('job_functions').update(row).eq('id', fn.id));
      else unwrap(await supabase.from('job_functions').insert(row));
    },
    onSuccess: () => {
      toast.success('Função salva.');
      void qc.invalidateQueries({ queryKey: ['job-functions'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={fn ? 'Editar função' : 'Nova função operacional'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="fn-form" loading={save.isPending}>Salvar</Button></>}>
      <form id="fn-form" className="space-y-4" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Field label="Código" error={errors.code?.message} required><Input className="uppercase" placeholder="OPER-TF" {...register('code')} /></Field>
        <Field label="Nome" error={errors.name?.message} required><Input {...register('name')} /></Field>
        <Field label="Descrição"><Textarea rows={3} {...register('description')} /></Field>
      </form>
    </Modal>
  );
}
