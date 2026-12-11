import { useBuscaDaUrl } from '@/lib/useBuscaDaUrl';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Link } from 'react-router-dom';
import { Clock, ListPlus, Pencil, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { NovaTarefaModal } from '@/pages/tarefas/NovaTarefa';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/format';
import { formatarHoras, tempoDeCasa, DIAS_SEMANA, type Remuneracao } from '@/lib/salario';
import { jornadaInicial, SalarioJornadaCampos, salvarJornada, useRemuneracoes, type JornadaForm } from './SalarioJornada';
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
  const [search, setSearch] = useBuscaDaUrl();
  const [department, setDepartment] = useState(() => new URLSearchParams(window.location.search).get('setor') ?? '');
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [tarefaPara, setTarefaPara] = useState<string | null>(null);
  const { access, can } = useAuth();
  const verSalario = can('payroll.read');
  const remuneracoes = useRemuneracoes(verSalario);
  const remPor = useMemo(() => new Map((remuneracoes.data ?? []).map((r) => [r.employee_id, r])), [remuneracoes.data]);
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
                {verSalario && <th className="th">Contrato e jornada</th>}
                {verSalario && <th className="th">Salário · hora</th>}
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
                <td className="td whitespace-nowrap">{formatDate(e.hire_date)}{tempoDeCasa(e.hire_date) && <span className="block text-xs text-steel-500">{tempoDeCasa(e.hire_date)}</span>}</td>
                {verSalario && <td className="td"><ContratoCelula r={remPor.get(e.id)} /></td>}
                {verSalario && <td className="td whitespace-nowrap"><SalarioCelula r={remPor.get(e.id)} /></td>}
                <td className="td"><StatusBadge map={USER_STATUS} value={e.status} /></td>
                <td className="td text-right">
                  <div className="flex flex-wrap justify-end gap-1">
                    {podeTarefa(e) && (
                      <Button size="sm" icon={<ListPlus className="h-3.5 w-3.5" aria-hidden />} onClick={() => setTarefaPara(e.id)}>Tarefa</Button>
                    )}
                    {can('timeclock.manage') && (
                      <Link to={`/funcionarios/ponto?funcionario=${e.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-steel-300 bg-white px-3 text-sm font-medium text-steel-800 hover:bg-steel-50">
                        <Clock className="h-3.5 w-3.5" aria-hidden />Ponto
                      </Link>
                    )}
                    <Can permission="employees.manage">
                      <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(e)} data-principal>Editar</Button>
                    </Can>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {editing && <AssignmentModal employee={editing} remuneracao={remPor.get(editing.id)} onClose={() => setEditing(null)} />}
      {tarefaPara && <NovaTarefaModal para={tarefaPara} onClose={() => setTarefaPara(null)} />}
    </>
  );
}

type AssignmentForm = z.input<typeof assignmentSchema>;

function AssignmentModal({ employee, remuneracao, onClose }: { employee: EmployeeRow; remuneracao?: Remuneracao; onClose: () => void }) {
  const toast = useToast();
  const { can } = useAuth();
  const podeSalario = can('payroll.manage');
  const [jornada, setJornada] = useState<JornadaForm>(() => jornadaInicial(remuneracao));
  // Só grava salário/jornada se já existia ou se alguém preencheu um valor
  const temValor = !!remuneracao || !!(jornada.tipo === 'CNPJ' && jornada.base === 'HORA' ? jornada.porHora : jornada.mensal).trim();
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
      if (podeSalario && temValor) await salvarJornada(employee.id, jornada);
    },
    onSuccess: () => {
      toast.success('Cadastro atualizado e registrado na auditoria.');
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['employee-compensation'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title="Cadastro do funcionário" description={employee.full_name}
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
        {podeSalario && <SalarioJornadaCampos f={jornada} set={setJornada} />}
      </form>
    </Modal>
  );
}

const diasTexto = (dias: number[]) => {
  const k = [...dias].sort().join(',');
  if (k === '1,2,3,4,5') return 'Seg a Sex';
  if (k === '1,2,3,4,5,6') return 'Seg a Sáb';
  if (k === '0,1,2,3,4,5,6') return 'Todos os dias';
  return DIAS_SEMANA.filter((d) => dias.includes(d.n)).map((d) => d.curto).join(', ');
};

function ContratoCelula({ r }: { r?: Remuneracao }) {
  if (!r) return <span className="text-steel-400">—</span>;
  return (
    <>
      <Badge tone={r.contract_type === 'CLT' ? 'info' : 'accent'}>{r.contract_type === 'CLT' ? 'CLT' : 'CNPJ'}</Badge>
      <span className="mt-1 block text-xs text-steel-500">{diasTexto(r.work_days)} · {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}</span>
      <span className="block text-xs text-steel-500">{formatarHoras(Number(r.weekly_hours))}/semana</span>
    </>
  );
}

function SalarioCelula({ r }: { r?: Remuneracao }) {
  if (!r) return <span className="text-steel-400">Não informado</span>;
  return (
    <>
      <span className="font-medium tabular-nums">{r.hourly_rate != null ? `${formatCurrency(Number(r.hourly_rate))}/h` : '—'}</span>
      <span className="block text-xs text-steel-500 tabular-nums">
        {r.monthly_estimate != null ? `${formatCurrency(Number(r.monthly_estimate))}/mês${r.pay_basis === 'HORA' ? ' (estimado)' : ''}` : ''}
      </span>
    </>
  );
}
