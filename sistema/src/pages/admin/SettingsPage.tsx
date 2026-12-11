import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Mail, Save, Send } from 'lucide-react';
import { callFunction, supabase, unwrap } from '@/lib/supabase';
import { ALL_ROLES, ROLE_LABELS } from '@/lib/labels';
import type { AppRole, SystemSetting } from '@/types/domain';
import { Card, PageHeader, Tabs } from '@/components/ui/Data';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { NetworkPanel } from './NetworkPanel';
import { SyncPanel } from './SyncPanel';
import { UpdatesPanel } from './UpdatesPanel';
import { StoragePanel } from './StoragePanel';
import { useAuth } from '@/auth/AuthProvider';
import { PontoTotens } from '@/pages/funcionarios/ponto/PontoTotens';

type Values = Record<string, unknown>;

/** Campos editáveis com tipo e validação simples. */
const FIELDS: { key: string; label: string; type: 'number' | 'bool' | 'text' | 'list' | 'lines'; min?: number; max?: number; hint?: string; group: 'security' | 'smtp' | 'general' }[] = [
  { key: 'security.password_min_length', label: 'Tamanho mínimo de senha', type: 'number', min: 8, max: 64, group: 'security', hint: 'NIST recomenda priorizar comprimento. Mantenha a mesma regra no Supabase Auth.' },
  { key: 'security.invite_ttl_hours', label: 'Validade do convite (horas)', type: 'number', min: 1, max: 336, group: 'security' },
  { key: 'security.require_manual_approval', label: 'Exigir aprovação manual após o cadastro', type: 'bool', group: 'security' },
  { key: 'security.allowed_email_domains', label: 'Domínios de e-mail aceitos', type: 'list', group: 'security', hint: 'Deixe vazio para aceitar qualquer e-mail (Gmail, Outlook, Hotmail, Yahoo, domínio próprio). Para restringir, separe os domínios por vírgula.' },
  { key: 'security.session_idle_minutes', label: 'Encerrar sessão após inatividade (min)', type: 'number', min: 5, max: 480, group: 'security' },
  { key: 'smtp.host', label: 'Servidor SMTP', type: 'text', group: 'smtp', hint: 'Edge Functions do Supabase bloqueiam as portas 25 e 587: use 465 (SMTPS).' },
  { key: 'smtp.port', label: 'Porta', type: 'number', min: 1, max: 65535, group: 'smtp' },
  { key: 'smtp.username', label: 'Usuário', type: 'text', group: 'smtp' },
  { key: 'smtp.from_email', label: 'E-mail do remetente', type: 'text', group: 'smtp' },
  { key: 'smtp.from_name', label: 'Nome do remetente', type: 'text', group: 'smtp' },
  { key: 'app.public_url', label: 'URL pública do sistema', type: 'text', group: 'general', hint: 'Usada nos links dos e-mails. Deve começar com https:// em produção.' },
  { key: 'production.default_stages', label: 'Etapas padrão de fabricação', type: 'lines', group: 'general', hint: 'Uma etapa por linha, na ordem de execução. Vale para novas OPs.' },
];

function toForm(type: string, v: unknown): string | boolean {
  if (type === 'bool') return Boolean(v);
  if (type === 'list') return (v as string[] | null)?.join(', ') ?? '';
  if (type === 'lines') return (v as string[] | null)?.join('\n') ?? '';
  return v === null || v === undefined ? '' : String(v);
}

function fromForm(type: string, v: string | boolean, min?: number, max?: number): unknown {
  if (type === 'bool') return Boolean(v);
  if (type === 'number') {
    const n = Number(v);
    if (!Number.isInteger(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
      throw new Error(`Valor fora do intervalo permitido (${min}–${max}).`);
    }
    return n;
  }
  if (type === 'list') return String(v).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (type === 'lines') return String(v).split('\n').map((s) => s.trim()).filter(Boolean);
  return String(v).trim();
}

export function SettingsPage() {
  const { access, can } = useAuth();
  // Armazenamento: só o TI (perfil administrador com storage.manage)
  const ti = access?.profile.role === 'admin' && !!access?.permissions.includes('storage.manage');
  const [tab, setTab] = useState<'security' | 'smtp' | 'general' | 'access' | 'network' | 'sync' | 'updates' | 'storage'>('security');
  return (
    <>
      <PageHeader eyebrow="Administração" title="Configurações gerais" description="Políticas de segurança, e-mail e regras de acesso por setor. Todas as alterações são auditadas." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'security', label: 'Segurança' },
          { id: 'smtp', label: 'E-mail (SMTP)' },
          { id: 'general', label: 'Geral' },
          { id: 'access', label: 'Regras de acesso' },
          { id: 'network', label: 'Rede e celulares' },
          ...(ti ? [{ id: 'sync' as const, label: 'Sincronizar Dados' }] : []),
          { id: 'updates', label: 'Atualizações' },
          ...(ti ? [{ id: 'storage' as const, label: 'Armazenamento' }] : []),
        ]}
      />
      <div className="mt-4">{tab === 'access' ? <AccessMatrix /> : tab === 'network' ? <NetworkPanel /> : tab === 'sync' ? (ti ? <SyncPanel /> : null) : tab === 'updates' ? <UpdatesPanel /> : tab === 'storage' ? (ti ? <StoragePanel /> : null) : <SettingsForm group={tab} />}
        {tab === 'security' && can('timeclock.manage') && <div className="mt-6"><PontoTotens emSeguranca /></div>}</div>
    </>
  );
}

function SettingsForm({ group }: { group: 'security' | 'smtp' | 'general' }) {
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: async () => unwrap(await supabase.from('system_settings').select('*').order('key')) as SystemSetting[],
  });
  const fields = FIELDS.filter((f) => f.group === group);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const original = useMemo(() => {
    const map: Values = {};
    settings.data?.forEach((s) => (map[s.key] = s.value));
    return map;
  }, [settings.data]);

  useEffect(() => {
    const v: Record<string, string | boolean> = {};
    FIELDS.forEach((f) => (v[f.key] = toForm(f.type, original[f.key])));
    setValues(v);
  }, [original]);

  const save = useMutation({
    mutationFn: async () => {
      setError(null);
      const changed = fields
        .map((f) => ({ f, value: fromForm(f.type, values[f.key], f.min, f.max) }))
        .filter(({ f, value }) => JSON.stringify(value) !== JSON.stringify(original[f.key]));
      for (const { f, value } of changed) {
        unwrap(await supabase.from('system_settings').update({ value }).eq('key', f.key).select('key'));
      }
      return changed.length;
    },
    onSuccess: (n) => {
      toast.success(n ? `${n} configuração(ões) salva(s).` : 'Nenhuma alteração para salvar.');
      void qc.invalidateQueries({ queryKey: ['settings'] });
      void qc.invalidateQueries({ queryKey: ['access'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const test = useMutation({
    mutationFn: () => callFunction('smtp-test', {}),
    onSuccess: (r) => toast.success(r.message),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Card
      title={group === 'security' ? 'Políticas de segurança' : group === 'smtp' ? 'Servidor de e-mail' : 'Parâmetros gerais'}
      actions={
        group === 'smtp' && (
          <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" aria-hidden />} loading={test.isPending} onClick={() => test.mutate()}>
            Enviar e-mail de teste
          </Button>
        )
      }
    >
      <QueryState isLoading={settings.isLoading} error={settings.error}>
        <form
          className="space-y-5 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {error && <Alert tone="error">{error}</Alert>}
          {group === 'smtp' && (
            <Alert tone="info" title="Senha do SMTP">
              <span className="inline-flex items-center gap-1"><Lock className="h-3.5 w-3.5" aria-hidden /> A senha nunca é armazenada no banco.</span> Defina-a como
              secret <code className="code">SMTP_PASSWORD</code> das Edge Functions (<code className="code">supabase secrets set</code>). Para os e-mails de recuperação de
              senha, configure o mesmo servidor em Authentication › SMTP no painel do Supabase.
            </Alert>
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            {fields.map((f) =>
              f.type === 'bool' ? (
                <label key={f.key} className="flex items-start gap-3 sm:col-span-2">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-steel-300 text-steel-800"
                    checked={Boolean(values[f.key])}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.checked }))}
                  />
                  <span className="text-sm">
                    <span className="font-medium text-steel-800">{f.label}</span>
                    <span className="block text-xs text-steel-500">Quando ativo, contas criadas por convite ficam “Aguardando aprovação” até um administrador aprovar.</span>
                  </span>
                </label>
              ) : f.type === 'lines' ? (
                <Field key={f.key} label={f.label} hint={f.hint} className="sm:col-span-2">
                  <Textarea rows={8} value={String(values[f.key] ?? '')} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                </Field>
              ) : (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <Input
                    type={f.type === 'number' ? 'number' : 'text'}
                    min={f.min}
                    max={f.max}
                    value={String(values[f.key] ?? '')}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                </Field>
              ),
            )}
          </div>
          <div className="flex justify-end">
            <Button type="submit" icon={group === 'smtp' ? <Mail className="h-4 w-4" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} loading={save.isPending}>
              Salvar alterações
            </Button>
          </div>
        </form>
      </QueryState>
    </Card>
  );
}

const ROLES: AppRole[] = ALL_ROLES;
const LOCKED = new Set(['admin:users.manage', 'admin:users.read', 'admin:settings.manage']);

function AccessMatrix() {
  const toast = useToast();
  const qc = useQueryClient();
  const [filterRole, setFilterRole] = useState<AppRole | ''>('');
  const [chefe, setChefe] = useState(false);

  const data = useQuery({
    queryKey: ['access-matrix'],
    queryFn: async () => {
      const [perms, grants, lead] = await Promise.all([
        supabase.from('permissions').select('key, module, description').order('module').order('key'),
        supabase.from('role_permissions').select('role, permission'),
        supabase.from('role_lead_permissions').select('role, permission'),
      ]);
      const chaves = (r: { role: string; permission: string }[]) => new Set(r.map((g) => `${g.role}:${g.permission}`));
      return {
        permissions: unwrap(perms) as { key: string; module: string; description: string }[],
        grants: chaves(unwrap(grants) as { role: string; permission: string }[]),
        lead: chaves(unwrap(lead) as { role: string; permission: string }[]),
      };
    },
  });

  const toggle = useMutation({
    mutationFn: async ({ role, permission, grant, lead }: { role: AppRole; permission: string; grant: boolean; lead: boolean }) => {
      const tabela = lead ? 'role_lead_permissions' : 'role_permissions';
      if (grant) unwrap(await supabase.from(tabela).insert({ role, permission }).select('role'));
      else unwrap(await supabase.from(tabela).delete().eq('role', role).eq('permission', permission).select('role'));
    },
    onSuccess: (_d, v) => {
      toast.success(`${v.grant ? 'Permissão concedida' : 'Permissão removida'}: ${v.lead ? 'chefe de ' : ''}${ROLE_LABELS[v.role]} · ${v.permission}`);
      void qc.invalidateQueries({ queryKey: ['access-matrix'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const roles = (filterRole ? [filterRole] : ROLES).filter((r) => !chefe || r !== 'cliente');

  return (
    <Card
      title="Matriz de permissões por setor"
      actions={
        <Select aria-label="Filtrar setor" className="h-8 w-48 py-1" value={filterRole} onChange={(e) => setFilterRole(e.target.value as AppRole | '')}>
          <option value="">Todos os setores</option>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </Select>
      }
    >
      <div className="space-y-3 p-4">
        <div role="tablist" className="inline-grid grid-cols-2 gap-1 rounded-xl bg-steel-100 p-1 text-sm font-medium">
          <button type="button" role="tab" aria-selected={!chefe} onClick={() => setChefe(false)}
            className={`rounded-lg px-3 py-1.5 ${!chefe ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-500'}`}>Setor inteiro</button>
          <button type="button" role="tab" aria-selected={chefe} onClick={() => setChefe(true)}
            className={`rounded-lg px-3 py-1.5 ${chefe ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-500'}`}>Só o chefe do setor</button>
        </div>
        {chefe && (
          <Alert tone="info">
            Extras que só o <b>chefe do setor</b> recebe, além do que o setor inteiro já tem. Marque quem é chefe em Usuários › Alterar setor/papel.
          </Alert>
        )}
        <Alert tone="warning">
          Princípio do menor privilégio: conceda apenas o necessário. A mudança vale imediatamente — o banco (RLS) passa a aplicar a nova regra na próxima requisição.
        </Alert>
      </div>
      <QueryState isLoading={data.isLoading} error={data.error}>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <caption className="sr-only">Permissões por setor</caption>
            <thead className="bg-steel-50/60">
              <tr>
                <th className="th">Permissão</th>
                {roles.map((r) => <th key={r} className="th text-center">{ROLE_LABELS[r]}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-100">
              {data.data?.permissions.map((p) => (
                <tr key={p.key}>
                  <td className="td">
                    <p className="code font-medium">{p.key}</p>
                    <p className="text-xs text-steel-500">{p.module} · {p.description}</p>
                  </td>
                  {roles.map((r) => {
                    const id = `${r}:${p.key}`;
                    const doSetor = !!data.data?.grants.has(id);
                    const checked = chefe ? doSetor || !!data.data?.lead.has(id) : doSetor;
                    const locked = chefe ? doSetor : LOCKED.has(id);
                    return (
                      <td key={r} className="td text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-steel-300 disabled:opacity-50"
                          checked={checked}
                          disabled={locked || toggle.isPending}
                          title={locked ? (chefe ? 'O setor inteiro já tem esta permissão' : 'Protegido: evita perder o acesso administrativo') : undefined}
                          aria-label={`${chefe ? 'Chefe de ' : ''}${ROLE_LABELS[r]}: ${p.key}`}
                          onChange={(e) => toggle.mutate({ role: r, permission: p.key, grant: e.target.checked, lead: chefe })}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </QueryState>
    </Card>
  );
}
