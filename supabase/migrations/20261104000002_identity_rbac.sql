-- =============================================================================
-- Migration 0002: identidade, RBAC (papéis × permissões), configurações e
-- trilha de auditoria imutável.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Clientes (necessário antes de profiles, pois usuários do Portal do Pedido
-- são vinculados a um cliente)
-- -----------------------------------------------------------------------------
create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 2 and 200),
  trade_name  text,
  cnpj        text unique check (cnpj is null or cnpj ~ '^\d{14}$'),
  email       text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone       text,
  city        text,
  state       char(2),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_customers_updated before update on public.customers
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Perfis (1:1 com auth.users). Nunca são apagados: o desligamento é feito por
-- arquivamento (status ARCHIVED), preservando o histórico e a auditoria.
-- -----------------------------------------------------------------------------
create table public.profiles (
  id                    uuid primary key references auth.users (id) on delete restrict,
  email                 text not null unique,
  full_name             text not null check (length(trim(full_name)) between 2 and 120),
  role                  public.app_role not null,
  status                public.user_status not null default 'PENDING',
  job_title             text,
  phone                 text,
  customer_id           uuid references public.customers (id),
  approved_by           uuid references public.profiles (id),
  approved_at           timestamptz,
  archived_by           uuid references public.profiles (id),
  archived_at           timestamptz,
  status_reason         text,
  status_changed_at     timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint ck_cliente_has_customer check (role <> 'cliente' or customer_id is not null),
  constraint ck_archived_fields check (
    (status = 'ARCHIVED' and archived_at is not null) or (status <> 'ARCHIVED')
  )
);
create index idx_profiles_role_status on public.profiles (role, status);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Catálogo de permissões e matriz papel × permissão
-- -----------------------------------------------------------------------------
create table public.permissions (
  key          text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module       text not null,
  description  text not null
);

create table public.role_permissions (
  role        public.app_role not null,
  permission  text not null references public.permissions (key) on delete cascade,
  granted_at  timestamptz not null default now(),
  primary key (role, permission)
);

insert into public.permissions (key, module, description) values
  ('dashboard.read',    'Geral',       'Ver o painel inicial'),
  ('users.read',        'Administração','Ver diretório de usuários e convites'),
  ('users.manage',      'Administração','Convidar, aprovar, suspender, arquivar e alterar papéis'),
  ('audit.read',        'Administração','Consultar a trilha de auditoria'),
  ('settings.manage',   'Administração','Alterar políticas de segurança, SMTP e regras de acesso'),
  ('production.read',   'Produção',    'Ver ordens de produção e etapas'),
  ('production.write',  'Produção',    'Criar ordens e registrar avanço de etapas'),
  ('equipment.read',    'Produção',    'Ver monitoramento de termoformadoras e seladoras'),
  ('equipment.write',   'Produção',    'Cadastrar equipamentos e registrar leituras manuais'),
  ('inventory.read',    'Estoque',     'Ver materiais, saldos e alertas'),
  ('inventory.write',   'Estoque',     'Cadastrar materiais e lançar movimentações'),
  ('molds.read',        'Estoque',     'Ver moldes e ferramental'),
  ('molds.write',       'Estoque',     'Cadastrar e movimentar moldes e ferramental'),
  ('orders.read',       'Vendas',      'Ver clientes e pedidos'),
  ('orders.write',      'Vendas',      'Cadastrar clientes/pedidos e liberar para produção'),
  ('portal.read',       'Portal',      'Acompanhar os próprios pedidos (cliente)'),
  ('machines.read',     'Manutenção',  'Ver fichas técnicas e parque instalado'),
  ('machines.write',    'Manutenção',  'Manter fichas técnicas e parque instalado'),
  ('maintenance.read',  'Manutenção',  'Ver cronograma de manutenção'),
  ('maintenance.write', 'Manutenção',  'Agendar e executar manutenções');

-- Matriz padrão (privilégio mínimo). Editável em Administração > Configurações.
insert into public.role_permissions (role, permission)
select 'admin'::public.app_role, key from public.permissions where key <> 'portal.read';

insert into public.role_permissions (role, permission) values
  ('producao',   'dashboard.read'), ('producao',   'production.read'), ('producao', 'production.write'),
  ('producao',   'equipment.read'), ('producao',   'equipment.write'), ('producao', 'molds.read'),
  ('producao',   'machines.read'),
  ('estoque',    'dashboard.read'), ('estoque',    'inventory.read'),  ('estoque',  'inventory.write'),
  ('estoque',    'molds.read'),     ('estoque',    'molds.write'),
  ('vendas',     'dashboard.read'), ('vendas',     'orders.read'),     ('vendas',   'orders.write'),
  ('vendas',     'machines.read'),
  ('manutencao', 'dashboard.read'), ('manutencao', 'machines.read'),   ('manutencao','machines.write'),
  ('manutencao', 'maintenance.read'),('manutencao','maintenance.write'),('manutencao','equipment.read'),
  ('cliente',    'portal.read');

-- -----------------------------------------------------------------------------
-- Funções de autorização (usadas em TODAS as políticas RLS)
-- Somente usuários com status ACTIVE recebem permissões.
-- -----------------------------------------------------------------------------
create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.role_permissions rp on rp.role = p.role
     where p.id = auth.uid()
       and p.status = 'ACTIVE'
       and rp.permission = p_permission
  );
$$;

create or replace function private.current_customer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.customer_id
    from public.profiles p
   where p.id = auth.uid()
     and p.status = 'ACTIVE'
     and p.role = 'cliente';
$$;

grant execute on function private.has_permission(text) to authenticated, service_role;
grant execute on function private.current_customer_id() to authenticated, service_role;

-- Protege contra auto-bloqueio: o papel admin sempre mantém permissões de gestão.
create or replace function private.guard_admin_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'admin' and old.permission in ('users.manage', 'settings.manage', 'users.read') then
    raise exception 'O papel admin não pode perder a permissão %', old.permission
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;
create trigger trg_guard_admin_permissions before delete on public.role_permissions
  for each row execute function private.guard_admin_permissions();

-- -----------------------------------------------------------------------------
-- Configurações gerais (chave/valor). Segredos (senha SMTP, chaves de API)
-- NUNCA ficam aqui: são secrets das Edge Functions.
-- -----------------------------------------------------------------------------
create table public.system_settings (
  key          text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  value        jsonb not null,
  description  text not null,
  is_public    boolean not null default false,  -- pode ser lido sem login (ex.: tamanho mínimo da senha)
  updated_by   uuid references public.profiles (id),
  updated_at   timestamptz not null default now()
);
create trigger trg_settings_updated before update on public.system_settings
  for each row execute function private.set_updated_at();

insert into public.system_settings (key, value, description, is_public) values
  ('security.password_min_length',     '12',                          'Tamanho mínimo de senha', true),
  ('security.invite_ttl_hours',        '72',                          'Validade do link de convite (horas)', false),
  ('security.require_manual_approval', 'true',                        'Cadastro por convite exige aprovação manual do administrador', false),
  ('security.allowed_email_domains',   '["vacuumcenter.com.br"]',     'Domínios de e-mail corporativo aceitos para convites internos', false),
  ('security.session_idle_minutes',    '30',                          'Encerrar sessão após inatividade (minutos)', true),
  ('smtp.host',                        '""',                          'Servidor SMTP (use porta 465/SMTPS)', false),
  ('smtp.port',                        '465',                         'Porta SMTP', false),
  ('smtp.username',                    '""',                          'Usuário SMTP (a senha fica no secret SMTP_PASSWORD)', false),
  ('smtp.from_email',                  '"nao-responda@vacuumcenter.com.br"', 'Remetente dos e-mails', false),
  ('smtp.from_name',                   '"Vacuum Center — Gestão Industrial"', 'Nome do remetente', false),
  ('app.public_url',                   '"https://gestao.vacuumcenter.com.br"', 'URL pública do sistema (usada nos links de e-mail)', false);

create or replace function private.get_setting(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select value from public.system_settings where key = p_key;
$$;
grant execute on function private.get_setting(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Trilha de auditoria: append-only (sem UPDATE/DELETE, nem pelo service_role)
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id             bigint generated always as identity primary key,
  occurred_at    timestamptz not null default now(),
  actor_id       uuid,
  actor_email    text,
  actor_role     text,
  action         text not null,           -- INSERT | UPDATE | DELETE | user.approve | invite.create ...
  resource_type  text not null,           -- nome da tabela ou recurso lógico
  resource_id    text,
  old_data       jsonb,
  new_data       jsonb,
  metadata       jsonb not null default '{}'::jsonb,
  source         text not null default 'db' check (source in ('db', 'edge'))
);
create index idx_audit_occurred on public.audit_logs (occurred_at desc);
create index idx_audit_actor    on public.audit_logs (actor_id, occurred_at desc);
create index idx_audit_resource on public.audit_logs (resource_type, resource_id);

create or replace function private.audit_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A trilha de auditoria é imutável' using errcode = 'P0001';
end;
$$;
create trigger trg_audit_no_update before update or delete on public.audit_logs
  for each row execute function private.audit_immutable();
create trigger trg_audit_no_truncate before truncate on public.audit_logs
  for each statement execute function private.audit_immutable();

-- Registro explícito de evento (usado por RPCs e Edge Functions)
create or replace function private.write_audit(
  p_action text,
  p_resource_type text,
  p_resource_id text,
  p_old jsonb default null,
  p_new jsonb default null,
  p_metadata jsonb default '{}'::jsonb,
  p_source text default 'db'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_actor();
  v_email text;
  v_role  text;
begin
  select email, role::text into v_email, v_role from public.profiles where id = v_actor;
  insert into public.audit_logs (actor_id, actor_email, actor_role, action, resource_type,
                                 resource_id, old_data, new_data, metadata, source)
  values (v_actor, v_email, v_role, p_action, p_resource_type, p_resource_id,
          p_old, p_new, coalesce(p_metadata, '{}'::jsonb), p_source);
end;
$$;

-- Trigger genérico de auditoria por linha. Remove campos sensíveis.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_id  text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old) - 'token_hash' - 'key_hash';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new) - 'token_hash' - 'key_hash';
  end if;

  -- Ignora UPDATE que só mexeu em updated_at
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return new;
  end if;

  v_id := coalesce(v_new ->> 'id', v_old ->> 'id',
                   nullif(concat_ws(':', coalesce(v_new, v_old) ->> 'role',
                                         coalesce(v_new, v_old) ->> 'permission'), ''),
                   coalesce(v_new, v_old) ->> 'key');

  perform private.write_audit(tg_op, tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end;
$$;
