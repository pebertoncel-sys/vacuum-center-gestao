import { useConfirmar } from '@/components/ui/Confirmar';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Archive, Ban, CheckCircle2, Copy, MailPlus, Send, RotateCcw, RefreshCw, Search, ShieldCheck, Undo2, XCircle } from 'lucide-react';
import { callFunction, supabase, unwrap } from '@/lib/supabase';
import { inviteSchema } from '@/lib/validation';
import { ALL_ROLES, INVITE_STATUS, ROLE_LABELS, USER_STATUS } from '@/lib/labels';
import { formatDateTime, relativeFromNow } from '@/lib/format';
import { useAuth } from '@/auth/AuthProvider';
import { Can } from '@/auth/guards';
import type { AppRole, Customer, Invitation, Profile, UserStatus } from '@/types/domain';
import { Card, PageHeader, StatusBadge, Table, Tabs } from '@/components/ui/Data';
import { AdminBar, useSelection } from '@/components/ui/AdminBar';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useLinkApp } from '@/components/ui/BaixarApp';

const INVITE_COLUMNS =
  'id, email, full_name, role, customer_id, status, expires_at, sent_at, send_error, accepted_at, revoked_at, created_at';

type UserAction = 'approve' | 'suspend' | 'reactivate' | 'archive' | 'restore' | 'change_role';
const ACTION_COPY: Record<UserAction, { title: string; confirm: string; needsReason?: boolean; danger?: boolean }> = {
  approve: { title: 'Aprovar cadastro', confirm: 'Aprovar' },
  suspend: { title: 'Suspender acesso', confirm: 'Suspender', needsReason: true, danger: true },
  reactivate: { title: 'Reativar acesso', confirm: 'Reativar' },
  archive: { title: 'Arquivar usuário', confirm: 'Arquivar', needsReason: true, danger: true },
  restore: { title: 'Restaurar usuário', confirm: 'Restaurar' },
  change_role: { title: 'Alterar setor/papel', confirm: 'Salvar' },
};

function actionsFor(status: UserStatus): UserAction[] {
  switch (status) {
    case 'PENDING':
      return ['approve', 'archive'];
    case 'ACTIVE':
      return ['change_role', 'suspend', 'archive'];
    case 'SUSPENDED':
      return ['reactivate', 'change_role', 'archive'];
    case 'ARCHIVED':
      return ['restore'];
  }
}

const ACTION_ICON: Record<UserAction, JSX.Element> = {
  approve: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />,
  suspend: <Ban className="h-3.5 w-3.5" aria-hidden />,
  reactivate: <Undo2 className="h-3.5 w-3.5" aria-hidden />,
  archive: <Archive className="h-3.5 w-3.5" aria-hidden />,
  restore: <RotateCcw className="h-3.5 w-3.5" aria-hidden />,
  change_role: <ShieldCheck className="h-3.5 w-3.5" aria-hidden />,
};

export function UsersPage() {
  const confirmar = useConfirmar();
  const [tab, setTab] = useState<'users' | 'invites'>('users');
  // O Painel pode abrir esta tela já filtrada (ex.: ?status=PENDING para cadastros pendentes)
  const [statusFilter, setStatusFilter] = useState<UserStatus | 'ALL'>(() => {
    const v = new URLSearchParams(window.location.search).get('status');
    return v === 'PENDING' || v === 'ACTIVE' || v === 'SUSPENDED' || v === 'ARCHIVED' ? v : 'ALL';
  });
  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [pending, setPending] = useState<{ user: Profile; action: UserAction } | null>(null);
  const { access } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  const users = useQuery({
    queryKey: ['profiles'],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('profiles')
          .select('id, email, full_name, role, status, job_title, phone, customer_id, approved_at, archived_at, status_reason, status_changed_at, created_at, is_sector_lead')
          .order('full_name'),
      ) as Profile[],
  });
  const invites = useQuery({
    queryKey: ['invitations'],
    queryFn: async () =>
      unwrap(await supabase.from('invitations').select(INVITE_COLUMNS).order('created_at', { ascending: false }).limit(200)) as Invitation[],
  });

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (users.data ?? []).filter(
      (u) =>
        (statusFilter === 'ALL' || u.status === statusFilter) &&
        (!term || u.full_name.toLowerCase().includes(term) || u.email.includes(term)),
    );
  }, [users.data, statusFilter, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    users.data?.forEach((u) => (c[u.status] = (c[u.status] ?? 0) + 1));
    return c;
  }, [users.data]);

  const [linkConvite, setLinkConvite] = useState<ConvitePorLink | null>(null);
  const inviteAction = useMutation({
    mutationFn: (body: { action: 'resend' | 'revoke'; invitation_id: string }) => callFunction<RespostaConvite>('invitations', body),
    onSuccess: (res, v) => {
      if (res.status === 'FAILED') {
        const i = invites.data?.find((x) => x.id === v.invitation_id);
        if (res.link && i) setLinkConvite({ link: res.link, nome: i.full_name, email: i.email, motivo: res.message }); else toast.error(res.message);
      } else toast.success(res.message);
      void qc.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const selU = useSelection(filtered, false);
  const selI = useSelection(invites.data);
  return (
    <>
      <PageHeader
        eyebrow="Administração"
        title="Usuários e acessos"
        description="Diretório de funcionários, convites e status de acesso. Toda alteração fica registrada na auditoria."
        actions={
          <Can permission="users.manage">
            <Button icon={<MailPlus className="h-4 w-4" aria-hidden />} onClick={() => setInviteOpen(true)}>
              Convidar usuário
            </Button>
          </Can>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'users', label: 'Diretório', count: users.data?.length },
          { id: 'invites', label: 'Convites', count: invites.data?.filter((i) => ['PENDING', 'SENT', 'FAILED'].includes(i.status)).length },
        ]}
      />

      {tab === 'users' && (
        <Card className="mt-4">
          <div className="flex flex-wrap items-center gap-3 border-b border-steel-100 p-4">
            <div className="relative min-w-60 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" aria-hidden />
              <Input type="search" placeholder="Buscar por nome ou e-mail" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" aria-label="Buscar usuários" />
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por status">
              {(['ALL', 'PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={statusFilter === s}
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${statusFilter === s ? 'bg-steel-800 text-white' : 'bg-steel-100 text-steel-700 hover:bg-steel-200'}`}
                >
                  {s === 'ALL' ? 'Todos' : USER_STATUS[s].label}
                  {s !== 'ALL' && counts[s] ? ` (${counts[s]})` : ''}
                </button>
              ))}
            </div>
          </div>
          <QueryState isLoading={users.isLoading} error={users.error} isEmpty={!filtered.length} emptyTitle="Nenhum usuário encontrado">
            <AdminBar rows={filtered} selection={selU} filename="usuarios" itemLabel="usuário(s)" />
          <Table
              caption="Diretório de usuários"
              head={
                <>{selU.head}
                  <th className="th">Nome</th>
                  <th className="th">Setor</th>
                  <th className="th">Status</th>
                  <th className="th">Desde</th>
                  <th className="th text-right">Ações</th>
                </>
              }
            >
              {filtered.map((u) => (
                <tr key={u.id} className={u.status === 'ARCHIVED' ? 'bg-steel-50/60 text-steel-500' : ''}>{selU.cell(u.id)}
                  <td className="td">
                    <p className="font-medium">{u.full_name}</p>
                    <p className="text-xs text-steel-500">{u.email}</p>
                  </td>
                  <td className="td">{ROLE_LABELS[u.role]}{u.is_sector_lead && ' (chefe)'}</td>
                  <td className="td">
                    <StatusBadge map={USER_STATUS} value={u.status} />
                    {u.status_reason && u.status !== 'ACTIVE' && <p className="mt-1 max-w-56 truncate text-xs text-steel-500" title={u.status_reason}>{u.status_reason}</p>}
                  </td>
                  <td className="td text-xs text-steel-500">{formatDateTime(u.status_changed_at)}</td>
                  <td className="td">
                    <Can permission="users.manage">
                      {u.id === access?.profile.id ? (
                        <p className="text-right text-xs text-steel-400">Você</p>
                      ) : (
                        <div className="flex flex-wrap justify-end gap-1">
                          {actionsFor(u.status).map((a) => (
                            <Button key={a} size="sm" variant={ACTION_COPY[a].danger ? 'ghost' : 'secondary'} icon={ACTION_ICON[a]} onClick={() => setPending({ user: u, action: a })}>
                              {ACTION_COPY[a].confirm === 'Salvar' ? 'Papel' : ACTION_COPY[a].confirm}
                            </Button>
                          ))}
                        </div>
                      )}
                    </Can>
                  </td>
                </tr>
              ))}
            </Table>
          </QueryState>
        </Card>
      )}

      {tab === 'invites' && (
        <Card className="mt-4">
          <QueryState isLoading={invites.isLoading} error={invites.error} isEmpty={!invites.data?.length} emptyTitle="Nenhum convite enviado">
            <AdminBar rows={invites.data} selection={selI} filename="convites" itemLabel="convite(s)" table="invitations" invalidate={[['invitations']]} />
          <Table
              caption="Convites"
              head={
                <>{selI.head}
                  <th className="th">Convidado</th>
                  <th className="th">Setor</th>
                  <th className="th">Status</th>
                  <th className="th">Expira</th>
                  <th className="th text-right">Ações</th>
                </>
              }
            >
              {invites.data?.map((i) => {
                const open = ['PENDING', 'SENT', 'FAILED'].includes(i.status);
                const expired = open && new Date(i.expires_at) < new Date();
                return (
                  <tr key={i.id}>{selI.cell(i.id)}
                    <td className="td">
                      <p className="font-medium">{i.full_name}</p>
                      <p className="text-xs text-steel-500">{i.email}</p>
                    </td>
                    <td className="td">{ROLE_LABELS[i.role]}</td>
                    <td className="td">
                      <StatusBadge map={INVITE_STATUS} value={expired ? 'EXPIRED' : i.status} />
                      {i.send_error && <p className="mt-1 max-w-64 truncate text-xs text-red-700" title={i.send_error}>{i.send_error}</p>}
                    </td>
                    <td className="td text-xs text-steel-500">{open ? relativeFromNow(i.expires_at) : '—'}</td>
                    <td className="td">
                      <Can permission="users.manage">
                        <div className="flex justify-end gap-1">
                          {(open || i.status === 'EXPIRED') && (
                            <Button size="sm" variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />} loading={inviteAction.isPending && inviteAction.variables?.invitation_id === i.id && inviteAction.variables.action === 'resend'} onClick={() => inviteAction.mutate({ action: 'resend', invitation_id: i.id })}>
                              Reenviar
                            </Button>
                          )}
                          {open && (
                            <Button size="sm" variant="ghost" icon={<XCircle className="h-3.5 w-3.5" aria-hidden />} onClick={async () => { if (await confirmar({ titulo: 'Revogar convite?', mensagem: `O link enviado para ${i.email} deixa de funcionar.`, botao: 'Revogar' })) inviteAction.mutate({ action: 'revoke', invitation_id: i.id }); }}>
                              Revogar
                            </Button>
                          )}
                        </div>
                      </Can>
                    </td>
                  </tr>
                );
              })}
            </Table>
          </QueryState>
        </Card>
      )}

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} onLink={setLinkConvite} />
      {linkConvite && <LinkConviteModal convite={linkConvite} onClose={() => setLinkConvite(null)} />}
      {pending && <UserActionModal user={pending.user} action={pending.action} onClose={() => setPending(null)} />}
    </>
  );
}

type InviteForm = z.infer<typeof inviteSchema>;

interface RespostaConvite { status?: string; message: string; link?: string }
interface ConvitePorLink { link: string; nome: string; email: string; motivo: string }

/** O e-mail do convite não saiu: entrega o link por outro meio (o convite já está valendo). */
function LinkConviteModal({ convite, onClose }: { convite: ConvitePorLink; onClose: () => void }) {
  const toast = useToast();
  const seguro = useLinkApp();
  const u = new URL(convite.link);
  // O link seguro abre de qualquer lugar; o endereço da rede só abre dentro da empresa.
  const link = seguro ? new URL(u.pathname + u.search, seguro).href : convite.link;
  const texto = `Olá, ${convite.nome}. Este é o seu convite para o sistema da Vacuum Center. Abra o link e conclua o cadastro (uso único):\n${link}`;
  const copiar = async () => {
    try { await navigator.clipboard.writeText(link); toast.success('Link copiado.'); } catch { toast.error('Não foi possível copiar. Selecione o link e copie.'); }
  };
  return (
    <Modal open onClose={onClose} title="Envie o convite pelo link" description={`${convite.nome} · ${convite.email}`}
      footer={<>
        <Button variant="secondary" icon={<Copy className="h-4 w-4" aria-hidden />} onClick={() => void copiar()}>Copiar link</Button>
        <Button icon={<Send className="h-4 w-4" aria-hidden />} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')}>Enviar pelo WhatsApp</Button>
      </>}>
      <div className="space-y-4">
        <Alert tone="warning">{convite.motivo}</Alert>
        <p className="text-sm text-steel-700">O convite está valendo. Mande este link só para {convite.nome}: quem abrir primeiro faz o cadastro com o e-mail {convite.email}.</p>
        <Input readOnly value={link} aria-label="Link do convite" onFocus={(e) => e.target.select()} />
        {!seguro && <p className="text-sm text-steel-600">Este endereço só abre na rede da empresa. Para abrir de fora, ative o link público em Configurações e use Reenviar.</p>}
      </div>
    </Modal>
  );
}

function InviteModal({ open, onClose, onLink }: { open: boolean; onClose: () => void; onLink: (c: ConvitePorLink) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteForm>({ resolver: zodResolver(inviteSchema), defaultValues: { role: 'producao' } });
  const role = watch('role');

  const customers = useQuery({
    queryKey: ['customers', 'options'],
    enabled: open && role === 'cliente',
    queryFn: async () => unwrap(await supabase.from('customers').select('id, name').order('name')) as Pick<Customer, 'id' | 'name'>[],
  });

  const onSubmit = async (data: InviteForm) => {
    setError(null);
    try {
      const res = await callFunction<RespostaConvite>('invitations', { action: 'create', ...data });
      if (res.status === 'SENT') toast.success(res.message);
      else if (res.link) onLink({ link: res.link, nome: data.full_name, email: data.email.toLowerCase(), motivo: res.message });
      else toast.error(res.message);
      void qc.invalidateQueries({ queryKey: ['invitations'] });
      reset();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao criar convite');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Convidar usuário"
      description="Um link de cadastro de uso único será enviado ao e-mail informado."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="invite-form" loading={isSubmitting}>
            Enviar convite
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Nome completo" error={errors.full_name?.message} required>
          <Input autoComplete="off" {...register('full_name')} />
        </Field>
        <Field label="E-mail" error={errors.email?.message} hint="Qualquer e-mail: Gmail, Outlook, Hotmail, Yahoo ou do domínio da empresa." required>
          <Input type="email" autoComplete="off" {...register('email')} />
        </Field>
        <Field label="Setor (papel de acesso)" error={errors.role?.message} required>
          <Select {...register('role')}>
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </Select>
        </Field>
        {role === 'cliente' && (
          <Field label="Cliente vinculado" error={errors.customer_id?.message} hint="O usuário verá apenas os pedidos deste cliente." required>
            <Select {...register('customer_id')}>
              <option value="">Selecione…</option>
              {customers.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {role !== 'cliente' && (
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-steel-300 text-steel-800" {...register('is_sector_lead')} />
            <span className="text-sm">
              <span className="font-medium text-steel-800">Chefe do setor</span>
              <span className="block text-xs text-steel-500">Marca este usuário como chefe do setor dele.</span>
            </span>
          </label>
        )}
        {role === 'admin' && (
          <Alert tone="warning">O papel TI concede acesso total, inclusive à parte técnica (regras de acesso, rede, atualizações).</Alert>
        )}
        {role === 'administracao' && (
          <Alert tone="warning">O papel Administração vê toda a empresa, menos a parte técnica.</Alert>
        )}
      </form>
    </Modal>
  );
}

function UserActionModal({ user, action, onClose }: { user: Profile; action: UserAction; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const copy = ACTION_COPY[action];
  const [reason, setReason] = useState('');
  const [role, setRole] = useState<AppRole>(user.role);
  const [lead, setLead] = useState<boolean>(user.is_sector_lead);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      callFunction('admin-users', {
        action,
        user_id: user.id,
        reason: reason || null,
        role: action === 'change_role' ? role : null,
        ...(action === 'change_role' ? { is_sector_lead: role !== 'cliente' && lead } : {}),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      void qc.invalidateQueries({ queryKey: ['profiles'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const reasonInvalid = copy.needsReason && reason.trim().length < 5;

  return (
    <Modal
      open
      onClose={onClose}
      title={copy.title}
      description={`${user.full_name} · ${user.email}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant={copy.danger ? 'danger' : 'primary'}
            loading={mutation.isPending}
            disabled={reasonInvalid || (action === 'change_role' && role === user.role && lead === user.is_sector_lead)}
            onClick={() => mutation.mutate()}
          >
            {copy.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {action === 'archive' && (
          <Alert tone="info">O login será bloqueado, mas todo o histórico (pedidos, etapas, auditoria) é preservado. A ação pode ser revertida com “Restaurar”.</Alert>
        )}
        {action === 'suspend' && <Alert tone="warning">O usuário perde o acesso imediatamente, inclusive em sessões abertas.</Alert>}
        {action === 'change_role' && (
          <Field label="Novo setor" hint="Usuários do portal (cliente) precisam ser convidados já vinculados a um cliente.">
            <Select value={role} onChange={(e) => setRole(e.target.value as AppRole)}>
              {ALL_ROLES
                .filter((r) => r !== 'cliente' || user.customer_id)
                .map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        {action === 'change_role' && role !== 'cliente' && (
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-steel-300 text-steel-800" checked={lead} onChange={(e) => setLead(e.target.checked)} />
            <span className="text-sm">
              <span className="font-medium text-steel-800">Chefe do setor</span>
              <span className="block text-xs text-steel-500">Marca este usuário como chefe do setor dele.</span>
            </span>
          </label>
        )}
        {(copy.needsReason || action !== 'change_role') && (
          <Field label={copy.needsReason ? 'Motivo' : 'Observação (opcional)'} error={reason && reasonInvalid ? 'Mínimo de 5 caracteres.' : undefined} required={copy.needsReason}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
