import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ListPlus, Pencil, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { NovaTarefaModal } from '@/pages/tarefas/NovaTarefa';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { ROLE_LABELS, USER_STATUS } from '@/lib/labels';
import { assignmentSchema } from '@/lib/validation';
import { orNull, useDepartments, useEmployees, useJobFunctions } from '@/lib/pickers';
import { Can } from '@/auth/guards';
import type { EmployeeRow } from '@/types/domain';
import { Badge, Card, PageHeader, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function EmployeesPage() {
  const employees = useEmployees();
  const departments = useDepartments();
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [tarefaPara, setTarefaPara] = useState<string | null>(null);
  const { access, can } = useAuth();
  const meuSetor = access?.profile.role;
  const podeTarefa = (e: EmployeeRow) =>
    can('tasks.assign') && e.status === 'ACTIVE' && (meuSetor === 'admin' || meuSetor === 'administracao' || e.role === meuSetor);

  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (employees.data ?? []).filter(
      (e) =>
        (!department || (department === '__none__' ? !e.department_id : e.department_id === department)) &&
        (!t || e.full_name.toLowerCase().includes(t) || e.email.toLowerCase().includes(t)),
    );
  }, [employees.data, search, department]);

  const sel = useSelection(rows, false);
  return (
    <>
      <PageHeader
        eyebrow="Funcionários"
        title="Equipe"
        description="Vínculo de cada funcionário com setor, função operacional e data de entrada. Convites e mudança de papel continuam em Administração › Usuários."
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-steel-100 p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
            <Input type="search" className="pl-9" placeholder="Buscar por nome ou e-mail" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar funcionários" />
          </div>
          <Select className="w-56" value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="Setor">
            <option value="">Todos os setores</option>
            <option value="__none__">Sem setor</option>
            {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </div>
        <QueryState isLoading={employees.isLoading} error={employees.error} isEmpty={!rows.length} emptyTitle="Nenhum funcionário encontrado">
          <AdminBar rows={rows} selection={sel} filename="funcionarios" itemLabel="funcionário(s)" />
          <Table
            caption="Funcionários"
            head={
              <>{sel.head}
                <th className="th">Nome</th>
                <th className="th">Perfil de acesso</th>
                <th className="th">Setor</th>
                <th className="th">Função</th>
                <th className="th">Entrada</th>
                <th className="th">Situação</th>
                <th className="th text-right">Ações</th>
              </>
            }
          >
            {rows.map((e) => (
              <tr key={e.id}>{sel.cell(e.id)}
                <td className="td">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{e.full_name}{e.is_sector_lead && <Badge tone="accent">Chefe do setor</Badge>}</p>
                  <p className="text-xs text-steel-500">{e.email}{e.job_title ? ` · ${e.job_title}` : ''}</p>
                </td>
                <td className="td text-steel-600">{ROLE_LABELS[e.role]}{e.is_sector_lead && <span className="block text-xs font-medium text-heat-700">Chefe</span>}</td>
                <td className="td">{e.department_name ?? <span className="text-steel-400">—</span>}</td>
                <td className="td">{e.job_function_name ?? <span className="text-steel-400">—</span>}</td>
                <td className="td whitespace-nowrap">{formatDate(e.hire_date)}</td>
                <td className="td"><StatusBadge map={USER_STATUS} value={e.status} /></td>
                <td className="td text-right">
                  <div className="flex flex-wrap justify-end gap-1">
                    {podeTarefa(e) && (
                      <Button size="sm" icon={<ListPlus className="h-3.5 w-3.5" aria-hidden />} onClick={() => setTarefaPara(e.id)}>Tarefa</Button>
                    )}
                    <Can permission="employees.manage">
                      <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(e)}>Vínculo</Button>
                    </Can>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {editing && <AssignmentModal employee={editing} onClose={() => setEditing(null)} />}
      {tarefaPara && <NovaTarefaModal para={tarefaPara} onClose={() => setTarefaPara(null)} />}
    </>
  );
}

type AssignmentForm = z.input<typeof assignmentSchema>;

function AssignmentModal({ employee, onClose }: { employee: EmployeeRow; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const departments = useDepartments();
  const functions = useJobFunctions();
  const { register, handleSubmit } = useForm<AssignmentForm>({
    resolver: zodResolver(assignmentSchema),
    defaultValues: {
      department_id: employee.department_id ?? '',
      job_function_id: employee.job_function_id ?? '',
      hire_date: employee.hire_date ?? '',
    },
  });
  const save = useMutation({
    mutationFn: async (d: AssignmentForm) => {
      const v = assignmentSchema.parse(d);
      unwrap(
        await supabase.rpc('set_employee_assignment', {
          p_employee_id: employee.id,
          p_department_id: orNull(v.department_id),
          p_job_function_id: orNull(v.job_function_id),
          p_hire_date: orNull(v.hire_date),
        }),
      );
    },
    onSuccess: () => {
      toast.success('Vínculo atualizado e registrado na auditoria.');
      void qc.invalidateQueries({ queryKey: ['employees'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title="Vínculo do funcionário" description={employee.full_name}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="assign-form" loading={save.isPending}>Salvar</Button></>}>
      <form id="assign-form" className="space-y-4" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error">{save.error.message}</Alert>}
        <Field label="Setor / área">
          <Select {...register('department_id')}>
            <option value="">Sem setor</option>
            {departments.data?.filter((d) => d.active || d.id === employee.department_id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Função operacional">
          <Select {...register('job_function_id')}>
            <option value="">Sem função</option>
            {functions.data?.filter((f) => f.active || f.id === employee.job_function_id).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </Field>
        <Field label="Data de entrada"><Input type="date" {...register('hire_date')} /></Field>
      </form>
    </Modal>
  );
}
