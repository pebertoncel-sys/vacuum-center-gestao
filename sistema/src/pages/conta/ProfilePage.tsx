import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Share2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase, unwrap } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/format';
import { PAYMENT_STATUS, ROLE_LABELS, USER_STATUS } from '@/lib/labels';
import { orNull } from '@/lib/pickers';
import { useAuth } from '@/auth/AuthProvider';
import type { AppRole, PayrollPayment, UserStatus } from '@/types/domain';
import { Badge, Card, DescriptionList, PageHeader, StatusBadge, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { aparelhoMovel, CartaoContaSalva } from '@/components/layout/ContaSalva';
import { CartaoCopiaOffline } from '@/components/layout/CopiaOffline';
import { CartaoEmailConvites } from './CartaoEmailConvites';
import { MeuPonto } from '@/pages/funcionarios/ponto/MeuPonto';

interface MyProfile {
  id: string;
  email: string;
  full_name: string;
  role: AppRole;
  status: UserStatus;
  job_title: string | null;
  phone: string | null;
  hire_date: string | null;
  created_at: string;
  department_name: string | null;
  department_manager: string | null;
  job_function_name: string | null;
  is_sector_lead?: boolean;
}

const profileSchema = z.object({
  full_name: z.string().trim().min(2, 'Informe o nome completo.').max(120),
  phone: z.string().trim().max(30).optional(),
  job_title: z.string().trim().max(80).optional(),
});
type ProfileForm = z.input<typeof profileSchema>;

export function ProfilePage() {
  const { access, refreshAccess } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const isCustomer = access?.profile.role === 'cliente';

  const profile = useQuery({
    queryKey: ['my-profile'],
    queryFn: async () => unwrap(await supabase.rpc('my_profile')) as MyProfile,
  });
  const payments = useQuery({
    queryKey: ['my-payments'],
    enabled: !isCustomer && !!access,
    queryFn: async () =>
      unwrap(
        await supabase.from('payroll_payments').select('*').eq('employee_id', access!.profile.id).order('period_start', { ascending: false }).limit(24),
      ) as PayrollPayment[],
  });

  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    values: profile.data ? { full_name: profile.data.full_name, phone: profile.data.phone ?? '', job_title: profile.data.job_title ?? '' } : undefined,
  });
  const save = useMutation({
    mutationFn: async (d: ProfileForm) => {
      const v = profileSchema.parse(d);
      unwrap(await supabase.from('profiles').update({ full_name: v.full_name, phone: orNull(v.phone), job_title: orNull(v.job_title) }).eq('id', access!.profile.id));
    },
    onSuccess: async () => {
      toast.success('Perfil atualizado.');
      await qc.invalidateQueries({ queryKey: ['my-profile'] });
      await refreshAccess();
    },
  });

  const p = profile.data;
  const sel = useSelection(payments.data, false);
  return (
    <>
      <PageHeader eyebrow="Conta" title="Meu perfil" description="Seus dados, setor de atuação e histórico de pagamentos. Alterações de setor, papel ou e-mail são feitas pela administração." />
      <QueryState isLoading={profile.isLoading} error={profile.error}>
        {p && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Dados da conta">
              <DescriptionList
                items={[
                  { label: 'E-mail', value: p.email },
                  { label: 'Perfil de acesso', value: p.is_sector_lead ? <span className="inline-flex flex-wrap items-center gap-2">{ROLE_LABELS[p.role]} <Badge tone="accent">Chefe do setor</Badge></span> : ROLE_LABELS[p.role] },
                  { label: 'Situação', value: <StatusBadge map={USER_STATUS} value={p.status} /> },
                  ...(isCustomer
                    ? []
                    : [
                        { label: 'Setor / área', value: p.department_name ?? '—' },
                        { label: 'Responsável do setor', value: p.department_manager ?? '—' },
                        { label: 'Função operacional', value: p.job_function_name ?? '—' },
                        { label: 'Entrada', value: formatDate(p.hire_date) },
                      ]),
                  { label: 'Cadastro', value: formatDate(p.created_at) },
                ]}
              />
            </Card>
            <Card title="Editar dados">
              <form className="space-y-4 p-4" noValidate onSubmit={handleSubmit((d) => save.mutate(d))}>
                {save.error && <Alert tone="error">{save.error.message}</Alert>}
                <Field label="Nome completo" error={errors.full_name?.message} required><Input autoComplete="name" {...register('full_name')} /></Field>
                <Field label="Telefone"><Input type="tel" autoComplete="tel" {...register('phone')} /></Field>
                {!isCustomer && <Field label="Cargo"><Input {...register('job_title')} /></Field>}
                <Button type="submit" loading={save.isPending} disabled={!isDirty}>Salvar alterações</Button>
              </form>
            </Card>
          </div>
        )}
      </QueryState>

      {access?.permissions.includes('users.manage') && <div className="mt-6 grid gap-6 lg:grid-cols-2"><CartaoEmailConvites /></div>}

      {(aparelhoMovel() || access?.permissions.includes('inventory.read')) && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {aparelhoMovel() && <CartaoContaSalva />}
          <CartaoCopiaOffline />
          {access?.permissions.includes('inventory.read') && (
            <Card title="Compartilhar dados sem internet">
              <div className="space-y-4 p-4">
                <p className="text-sm text-steel-600">Passe o estoque atualizado para um colega por perto: Quick Share, Bluetooth, mesma rede ou QR code.</p>
                <Link to="/perfil/compartilhar" className="vc-button inline-flex h-10 items-center gap-2 rounded-md border border-steel-300 bg-white px-4 text-sm font-medium text-steel-800 hover:bg-steel-50"><Share2 className="h-4 w-4" aria-hidden /> Abrir</Link>
              </div>
            </Card>
          )}
        </div>
      )}

      {!isCustomer && access?.permissions.includes('timeclock.punch') && (
        <div className="mt-6"><MeuPonto compacto /></div>
      )}

      {!isCustomer && (
        <Card title="Meus pagamentos" className="mt-6">
          <QueryState isLoading={payments.isLoading} error={payments.error} isEmpty={!payments.data?.length} emptyTitle="Nenhum pagamento registrado">
            <AdminBar rows={payments.data} selection={sel} filename="meus-pagamentos" itemLabel="pagamento(s)" />
          <Table caption="Meus pagamentos" head={<>{sel.head}<th className="th">Período</th><th className="th text-right">Valor</th><th className="th">Status</th><th className="th">Pago em</th></>}>
              {payments.data?.map((pay) => (
                <tr key={pay.id}>{sel.cell(pay.id)}
                  <td className="td">{formatDate(pay.period_start)} – {formatDate(pay.period_end)}</td>
                  <td className="td text-right tabular-nums">{formatCurrency(Number(pay.amount))}</td>
                  <td className="td"><StatusBadge map={PAYMENT_STATUS} value={pay.status} /></td>
                  <td className="td">{formatDate(pay.payment_date)}</td>
                </tr>
              ))}
            </Table>
          </QueryState>
        </Card>
      )}
    </>
  );
}
