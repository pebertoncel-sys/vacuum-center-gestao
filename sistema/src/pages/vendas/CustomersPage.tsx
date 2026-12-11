import { useState } from 'react';
import { ContactLinks } from '@/components/ui/Mobile';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Pencil, Plus, Search } from 'lucide-react';
import { useBuscaDaUrl } from '@/lib/useBuscaDaUrl';
import { supabase, unwrap } from '@/lib/supabase';
import { customerSchema } from '@/lib/validation';
import { formatCnpj } from '@/lib/format';
import { Can } from '@/auth/guards';
import type { Customer } from '@/types/domain';
import { Card, PageHeader, Table } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export function CustomersPage() {
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const customers = useQuery({
    queryKey: ['customers'],
    queryFn: async () => unwrap(await supabase.from('customers').select('*').order('name')) as Customer[],
  });

  const [search, setSearch] = useBuscaDaUrl();
  const norm = (v: string | null | undefined) => (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const termo = norm(search.trim());
  const digitos = search.replace(/\D/g, '');
  const rows = (customers.data ?? []).filter((c) => !termo
    || norm(`${c.name} ${c.trade_name} ${c.email} ${c.city}`).includes(termo)
    || (digitos.length >= 3 && (c.cnpj ?? '').includes(digitos)));
  const sel = useSelection(rows);
  return (
    <>
      <PageHeader
        eyebrow="Pedidos e Vendas"
        title="Clientes"
        actions={<Can permission="orders.write"><Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditing('new')}>Novo cliente</Button></Can>}
      />
      <Card>
        {(customers.data?.length ?? 0) > 0 && (
          <div className="border-b border-steel-100 p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
              <Input type="search" className="pl-9" placeholder="Nome, CNPJ, e-mail ou cidade" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar clientes" />
            </div>
          </div>
        )}
        <QueryState isLoading={customers.isLoading} error={customers.error} isEmpty={!rows.length} emptyTitle={customers.data?.length ? 'Nenhum cliente encontrado' : 'Nenhum cliente cadastrado'}>
          <AdminBar rows={rows} selection={sel} filename="clientes" itemLabel="cliente(s)" table="customers" invalidate={[['customers']]} />
          <Table caption="Clientes" head={<>{sel.head}<th className="th">Razão social</th><th className="th">CNPJ</th><th className="th">Contato</th><th className="th">Cidade</th><th className="th" /></>}>
            {rows.map((c) => (
              <tr key={c.id}>{sel.cell(c.id)}
                <td className="td"><p className="font-medium">{c.name}</p>{c.trade_name && <p className="text-xs text-steel-500">{c.trade_name}</p>}</td>
                <td className="td code">{formatCnpj(c.cnpj)}</td>
                <td className="td text-steel-600"><div className="flex flex-wrap items-center justify-end gap-3 sm:justify-start"><div><p>{c.email ?? '—'}</p><p className="text-xs">{c.phone}</p></div><ContactLinks phone={c.phone} email={c.email} nome={c.name} /></div></td>
                <td className="td text-steel-600">{c.city ? `${c.city}/${c.state ?? ''}` : '—'}</td>
                <td className="td text-right"><Can permission="orders.write"><Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditing(c)} data-principal>Editar</Button></Can></td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {editing && <CustomerModal customer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

type Form = z.input<typeof customerSchema>;

function CustomerModal({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: customer?.name ?? '', trade_name: customer?.trade_name ?? '', cnpj: customer?.cnpj ?? '', email: customer?.email ?? '',
      phone: customer?.phone ?? '', city: customer?.city ?? '', state: customer?.state ?? '',
    },
  });
  const save = useMutation({
    mutationFn: async (f: Form) => {
      const v = customerSchema.parse(f);
      const payload = {
        name: v.name, trade_name: v.trade_name || null, cnpj: v.cnpj || null, email: v.email || null,
        phone: v.phone || null, city: v.city || null, state: v.state ? v.state.toUpperCase() : null,
      };
      if (customer) unwrap(await supabase.from('customers').update(payload).eq('id', customer.id).select('id'));
      else unwrap(await supabase.from('customers').insert(payload));
    },
    onSuccess: () => { toast.success(customer ? 'Cliente atualizado.' : 'Cliente cadastrado.'); void qc.invalidateQueries({ queryKey: ['customers'] }); onClose(); },
  });

  return (
    <Modal open onClose={onClose} title={customer ? 'Editar cliente' : 'Novo cliente'} footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="cust-form" loading={save.isPending}>Salvar</Button></>}>
      <form id="cust-form" className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit((f) => save.mutate(f))}>
        {save.error && <Alert tone="error" className="sm:col-span-2">{save.error.message}</Alert>}
        <Field label="Razão social" error={errors.name?.message} required className="sm:col-span-2"><Input {...register('name')} /></Field>
        <Field label="Nome fantasia"><Input {...register('trade_name')} /></Field>
        <Field label="CNPJ" error={errors.cnpj?.message}><Input inputMode="numeric" placeholder="00.000.000/0000-00" {...register('cnpj')} /></Field>
        <Field label="E-mail" error={errors.email?.message}><Input type="email" {...register('email')} /></Field>
        <Field label="Telefone"><Input type="tel" {...register('phone')} /></Field>
        <Field label="Cidade"><Input {...register('city')} /></Field>
        <Field label="UF" error={errors.state?.message}><Input maxLength={2} className="uppercase" {...register('state')} /></Field>
      </form>
    </Modal>
  );
}
