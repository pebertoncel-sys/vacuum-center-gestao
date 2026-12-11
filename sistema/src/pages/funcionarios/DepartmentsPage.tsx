import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Pencil, Plus, Power } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { DEPARTMENT_KIND } from '@/lib/labels';
import { departmentSchema } from '@/lib/validation';
import { orNull, useDepartments, useEmployees } from '@/lib/pickers';
import { Can } from '@/auth/guards';
import type { Department } from '@/types/domain';
import { Badge, Card, PageHeader, StatCard, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function DepartmentsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const departments = useDepartments();
  const employees = useEmployees();
  const [editing, setEditing] = useState<Department | 'new' | null>(null);

  const stats = useMemo(() => {
    const map = new Map<string, { total: number; active: number }>();
    for (const e of employees.data ?? []) {
      const k = e.department_id ?? '__none__';
      const s = map.get(k) ?? { total: 0, active: 0 };
      s.total += 1;
      if (e.status === 'ACTIVE') s.active += 1;
      map.set(k, s);
    }
    return map;
  }, [employees.data]);

  const names = useMemo(() => new Map((departments.data ?? []).map((d) => [d.id, d.name])), [departments.data]);
  const people = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e.full_name])), [employees.data]);
  // Equipe de cada setor/área (chefes primeiro) para mostrar na tabela
  const equipe = useMemo(() => {
    const map = new Map<string, { id: string; nome: string; chefe: boolean; ativo: boolean }[]>();
    for (const e of employees.data ?? []) {
      if (!e.department_id) continue;
      const l = map.get(e.department_id) ?? [];
      l.push({ id: e.id, nome: e.full_name, chefe: !!e.is_sector_lead, ativo: e.status === 'ACTIVE' });
      map.set(e.department_id, l);
    }
    for (const l of map.values()) l.sort((a, b) => Number(b.chefe) - Number(a.chefe) || a.nome.localeCompare(b.nome));
    return map;
  }, [employees.data]);
  const unassigned = stats.get('__none__')?.total ?? 0;

  const toggle = useMutation({
    mutationFn: async (d: Department) => unwrap(await supabase.from('departments').update({ active: !d.active }).eq('id', d.id)),
    onSuccess: () => {
      toast.success('Situação do setor atualizada.');
      void qc.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sel = useSelection(departments.data);
  return (
    <>
      <PageHeader
        eyebrow="Funcionários"
        title="Setores e áreas de trabalho"
        description="Estrutura organizacional e distribuição da equipe. Setores não são excluídos — desative para preservar o histórico."
        actions={
          <Can permission="employees.manage">
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditing('new')}>Novo setor ou área</Button>
          </Can>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Setores ativos" value={(departments.data ?? []).filter((d) => d.active).length} tone="info" />
        <StatCard to="/funcionarios" label="Funcionários vinculados" value={(employees.data?.length ?? 0) - unassigned} tone="success" />
        <StatCard to="/funcionarios?setor=__none__" label="Sem setor" value={unassigned} tone={unassigned ? 'warning' : 'success'} hint="Defina em Funcionários › Equipe" />
      </div>
      <Card>
        <QueryState isLoading={departments.isLoading} error={departments.error} isEmpty={!departments.data?.length} emptyTitle="Nenhum setor cadastrado">
          <AdminBar rows={departments.data} selection={sel} filename="setores" itemLabel="setor(es)" table="departments" invalidate={[['departments']]} />
          <Table
            caption="Setores"
            head={
              <>{sel.head}
                <th className="th">Código</th>
                <th className="th">Setor / área</th>
                <th className="th">Tipo</th>
                <th className="th">Setor superior</th>
                <th className="th">Responsável / chefe</th>
                <th className="th">Equipe</th>
                <th className="th text-right">Funcionários</th>
                <th className="th text-right">Ativos</th>
                <th className="th">Status</th>
                <th className="th text-right">Ações</th>
              </>
            }
          >
            {departments.data?.map((d) => (
              <tr key={d.id} className={!d.active ? 'text-steel-400' : ''}>{sel.cell(d.id)}
                <td className="td code">{d.code}</td>
                <td className="td">
                  <p className="font-medium">{d.name}</p>
                  {d.description && <p className="text-xs text-steel-500">{d.description}</p>}
                </td>
                <td className="td">{DEPARTMENT_KIND[d.kind]}</td>
                <td className="td">{d.parent_id ? names.get(d.parent_id) : '—'}</td>
                <td className="td">
                  {(() => {
                    const chefes = (equipe.get(d.id) ?? []).filter((m) => m.chefe && m.id !== d.manager_id);
                    const resp = d.manager_id ? people.get(d.manager_id) : null;
                    if (!resp && !chefes.length) return <span className="text-steel-400">—</span>;
                    return (
                      <div className="space-y-1">
                        {resp && <p>{resp}{equipe.get(d.id)?.some((m) => m.id === d.manager_id && m.chefe) && <> <Badge tone="accent">Chefe</Badge></>}</p>}
                        {chefes.map((c) => <p key={c.id}>{c.nome} <Badge tone="accent">Chefe</Badge></p>)}
                      </div>
                    );
                  })()}
                </td>
                <td className="td">
                  {equipe.get(d.id)?.length ? (
                    <ul className="flex max-w-xs flex-wrap gap-1">
                      {equipe.get(d.id)!.map((m) => (
                        <li key={m.id} className={`rounded-full px-2 py-0.5 text-xs ${m.chefe ? 'bg-heat-50 font-medium text-heat-800 ring-1 ring-heat-200' : 'bg-steel-100 text-steel-700'} ${m.ativo ? '' : 'opacity-60'}`}>
                          {m.nome}{m.chefe ? ' · chefe' : ''}
                        </li>
                      ))}
                    </ul>
                  ) : <span className="text-steel-400">Ninguém vinculado</span>}
                </td>
                <td className="td text-right tabular-nums">{stats.get(d.id)?.total ?? 0}</td>
                <td className="td text-right tabular-nums">{stats.get(d.id)?.active ?? 0}</td>
                <td className="td"><Badge tone={d.active ? 'success' : 'neutral'}>{d.active ? 'Ativo' : 'Inativo'}</Badge></td>
                <td className="td">
                  <Can permission="employees.manage">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(d)} aria-label={`Editar ${d.name}`} data-principal />
                      <Button size="sm" variant="ghost" icon={<Power className="h-3.5 w-3.5" aria-hidden />} onClick={() => toggle.mutate(d)} aria-label={d.active ? `Desativar ${d.name}` : `Reativar ${d.name}`} />
                    </div>
                  </Can>
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {editing && <DepartmentModal department={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

type DepartmentForm = z.input<typeof departmentSchema>;

function DepartmentModal({ department, onClose }: { department: Department | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const departments = useDepartments();
  const employees = useEmployees();
  const { register, handleSubmit, formState: { errors } } = useForm<DepartmentForm>({
    resolver: zodResolver(departmentSchema),
    defaultValues: department
      ? { code: department.code, name: department.name, description: department.description ?? '', kind: department.kind, parent_id: department.parent_id ?? '', manager_id: department.manager_id ?? '' }
      : { kind: 'SETOR' },
  });
  const save = useMutation({
    mutationFn: async (d: DepartmentForm) => {
      const v = departmentSchema.parse(d);
      const row = { ...v, description: orNull(v.description), parent_id: orNull(v.parent_id), manager_id: orNull(v.manager_id) };
      if (department) unwrap(await supabase.from('departments').update(row).eq('id', department.id));
      else unwrap(await supabase.from('departments').insert(row));
    },
    onSuccess: () => {
      toast.success(department ? 'Setor atualizado.' : 'Setor criado.');
      void qc.invalidateQueries({ queryKey: ['departments'] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={department ? 'Editar setor ou área' : 'Novo setor ou área'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="dep-form" loading={save.isPending}>Salvar</Button></>}>
      <form id="dep-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Código" error={errors.code?.message} required><Input className="uppercase" placeholder="PROD" {...register('code')} /></Field>
        <Field label="Tipo" required>
          <Select {...register('kind')}>
            <option value="SETOR">Setor</option>
            <option value="AREA">Área de trabalho</option>
          </Select>
        </Field>
        <Field label="Nome" error={errors.name?.message} required className="sm:col-span-2"><Input {...register('name')} /></Field>
        <Field label="Setor superior">
          <Select {...register('parent_id')}>
            <option value="">Nenhum</option>
            {departments.data?.filter((d) => d.id !== department?.id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Responsável">
          <Select {...register('manager_id')}>
            <option value="">Nenhum</option>
            {employees.data?.filter((e) => e.status === 'ACTIVE').map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </Select>
        </Field>
        <Field label="Descrição" className="sm:col-span-2"><Textarea rows={2} {...register('description')} /></Field>
      </form>
    </Modal>
  );
}
