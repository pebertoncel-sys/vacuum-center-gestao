-- =============================================================================
-- Migration 0011: módulos adaptados do protótipo vacuum-center.vercel.app
--
--   • Funcionários: setores/áreas (departments), funções operacionais
--     (job_functions), vínculo do funcionário (setor, função, admissão)
--   • Pagamentos da equipe (payroll_payments) — dados financeiros restritos
--   • Gastos (expenses) por categoria, setor e OP relacionada
--   • Centro de custos por OP: mão de obra, energia, materiais e outros
--   • Requisições de materiais com fluxo PENDENTE → APROVADA → EM_SEPARACAO →
--     CONCLUIDA (o saldo só é baixado na conclusão) ou CANCELADA
--   • Central de notificações por usuário, gerada por triggers
--   • Relatórios operacionais (RPC report_dataset) e painel ampliado
--
-- Mesmo princípio das migrations anteriores: toda tabela com RLS, escrita
-- sensível só por RPC SECURITY DEFINER com checagem de permissão, auditoria.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Permissões novas e matriz padrão
-- -----------------------------------------------------------------------------
insert into public.permissions (key, module, description) values
  ('employees.read',    'Funcionários', 'Ver equipe, setores e funções operacionais'),
  ('employees.manage',  'Funcionários', 'Manter setores, funções e vínculo dos funcionários'),
  ('payroll.read',      'Funcionários', 'Ver pagamentos da equipe (dados financeiros restritos)'),
  ('payroll.manage',    'Funcionários', 'Registrar e baixar pagamentos da equipe'),
  ('expenses.read',     'Financeiro',   'Ver gastos por categoria, setor e OP'),
  ('expenses.write',    'Financeiro',   'Registrar gastos'),
  ('costs.read',        'Financeiro',   'Ver o centro de custos de fabricação'),
  ('costs.write',       'Financeiro',   'Lançar mão de obra, energia e outros custos em OPs'),
  ('reports.read',      'Financeiro',   'Consultar e exportar relatórios operacionais'),
  ('requests.read',     'Estoque',      'Ver todas as requisições de materiais'),
  ('requests.create',   'Estoque',      'Solicitar materiais ao estoque'),
  ('requests.process',  'Estoque',      'Aprovar, separar, concluir e cancelar requisições');

insert into public.role_permissions (role, permission)
select 'admin'::public.app_role, key from public.permissions
 where key in ('employees.read','employees.manage','payroll.read','payroll.manage','expenses.read',
               'expenses.write','costs.read','costs.write','reports.read','requests.read',
               'requests.create','requests.process');

insert into public.role_permissions (role, permission) values
  ('estoque',    'requests.read'),  ('estoque',    'requests.create'), ('estoque', 'requests.process'),
  ('producao',   'requests.create'),('producao',   'costs.read'),      ('producao','costs.write'),
  ('manutencao', 'requests.create'),
  ('vendas',     'costs.read');

-- -----------------------------------------------------------------------------
-- Estrutura organizacional
-- -----------------------------------------------------------------------------
create table public.departments (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[A-Z0-9\-]{2,20}$'),
  name         text not null check (length(trim(name)) between 2 and 120),
  description  text,
  kind         text not null default 'SETOR' check (kind in ('SETOR', 'AREA')),
  parent_id    uuid references public.departments (id),
  manager_id   uuid references public.profiles (id),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint ck_department_parent check (parent_id is null or parent_id <> id)
);
create trigger trg_departments_updated before update on public.departments
  for each row execute function private.set_updated_at();

create table public.job_functions (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[A-Z0-9\-]{2,20}$'),
  name         text not null check (length(trim(name)) between 2 and 120),
  description  text,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger trg_job_functions_updated before update on public.job_functions
  for each row execute function private.set_updated_at();

alter table public.profiles
  add column department_id   uuid references public.departments (id),
  add column job_function_id uuid references public.job_functions (id),
  add column hire_date       date;
create index idx_profiles_department on public.profiles (department_id);

-- Custo unitário do material (usado no centro de custos)
alter table public.materials
  add column unit_cost numeric(14,4) not null default 0 check (unit_cost >= 0);

-- -----------------------------------------------------------------------------
-- Pagamentos da equipe
-- -----------------------------------------------------------------------------
create table public.payroll_payments (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.profiles (id),
  amount        numeric(14,2) not null check (amount > 0),
  period_start  date not null,
  period_end    date not null,
  status        text not null default 'PENDENTE' check (status in ('PENDENTE', 'PAGO', 'CANCELADO')),
  payment_date  date,
  notes         text,
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ck_payroll_period check (period_end >= period_start),
  constraint ck_payroll_paid check (status <> 'PAGO' or payment_date is not null)
);
create index idx_payroll_employee on public.payroll_payments (employee_id, period_start desc);
create trigger trg_payroll_updated before update on public.payroll_payments
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Gastos
-- -----------------------------------------------------------------------------
create table public.expenses (
  id                   uuid primary key default gen_random_uuid(),
  category             text not null check (category in
                         ('MATERIAL','ENERGIA','MANUTENCAO','LOGISTICA','SERVICOS','ADMINISTRATIVO','OUTROS')),
  description          text not null check (length(trim(description)) >= 3),
  amount               numeric(14,2) not null check (amount > 0),
  expense_date         date not null default current_date,
  department_id        uuid references public.departments (id),
  production_order_id  uuid references public.production_orders (id),
  notes                text,
  created_by           uuid references public.profiles (id),
  created_at           timestamptz not null default now()
);
create index idx_expenses_date on public.expenses (expense_date desc);
create index idx_expenses_po   on public.expenses (production_order_id);

-- -----------------------------------------------------------------------------
-- Centro de custos: lançamentos imutáveis por OP
-- -----------------------------------------------------------------------------
create table public.production_cost_entries (
  id                   bigint generated always as identity primary key,
  production_order_id  uuid not null references public.production_orders (id),
  kind                 text not null check (kind in ('MAO_DE_OBRA', 'ENERGIA', 'OUTROS')),
  description          text,
  employee_id          uuid references public.profiles (id),   -- mão de obra
  equipment_id         uuid references public.equipment (id),  -- energia
  hours                numeric(10,2) check (hours is null or hours > 0),
  rate                 numeric(14,4) check (rate is null or rate >= 0),  -- R$/h ou R$/kWh
  consumption_kwh      numeric(14,3) check (consumption_kwh is null or consumption_kwh > 0),
  amount               numeric(14,2) not null default 0 check (amount >= 0),
  created_by           uuid references public.profiles (id),
  created_at           timestamptz not null default now(),
  constraint ck_cost_labor  check (kind <> 'MAO_DE_OBRA' or (employee_id is not null and hours is not null and rate is not null)),
  constraint ck_cost_energy check (kind <> 'ENERGIA' or (consumption_kwh is not null and rate is not null))
);
create index idx_cost_entries_po on public.production_cost_entries (production_order_id);

-- O valor é sempre calculado no banco (nunca confia no cliente).
create or replace function private.compute_cost_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'MAO_DE_OBRA' then
    new.amount := round(new.hours * new.rate, 2);
  elsif new.kind = 'ENERGIA' then
    new.amount := round(new.consumption_kwh * new.rate, 2);
  elsif new.amount is null or new.amount <= 0 then
    raise exception 'Informe o valor do custo' using errcode = 'P0001';
  end if;
  new.created_by := private.current_actor();
  return new;
end;
$$;
create trigger trg_compute_cost_entry before insert on public.production_cost_entries
  for each row execute function private.compute_cost_entry();

create or replace function private.cost_entries_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Lançamentos de custo não podem ser alterados; registre um novo lançamento' using errcode = 'P0001';
end;
$$;
create trigger trg_cost_entries_immutable before update or delete on public.production_cost_entries
  for each row execute function private.cost_entries_immutable();

create or replace function private.stamp_created_by()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_by := private.current_actor();
  return new;
end;
$$;
create trigger trg_expenses_created_by before insert on public.expenses
  for each row execute function private.stamp_created_by();
create trigger trg_payroll_created_by before insert on public.payroll_payments
  for each row execute function private.stamp_created_by();

-- -----------------------------------------------------------------------------
-- Requisições de materiais
-- -----------------------------------------------------------------------------
create sequence public.stock_request_seq;

create table public.stock_requests (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique
                         default ('REQ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.stock_request_seq')::text, 5, '0')),
  status               text not null default 'PENDENTE'
                         check (status in ('PENDENTE', 'APROVADA', 'EM_SEPARACAO', 'CONCLUIDA', 'CANCELADA')),
  requested_by         uuid not null references public.profiles (id),
  production_order_id  uuid references public.production_orders (id),
  notes                text,
  requires_attention   boolean not null default false,  -- algum item acima do saldo disponível
  cancellation_reason  text,
  approved_by          uuid references public.profiles (id),
  approved_at          timestamptz,
  separated_at         timestamptz,
  completed_by         uuid references public.profiles (id),
  completed_at         timestamptz,
  cancelled_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint ck_request_cancel check (status <> 'CANCELADA' or length(trim(coalesce(cancellation_reason, ''))) >= 5)
);
create index idx_stock_requests_status on public.stock_requests (status, created_at desc);
create index idx_stock_requests_requester on public.stock_requests (requested_by);
create trigger trg_stock_requests_updated before update on public.stock_requests
  for each row execute function private.set_updated_at();

create table public.stock_request_items (
  id           bigint generated always as identity primary key,
  request_id   uuid not null references public.stock_requests (id) on delete cascade,
  material_id  uuid not null references public.materials (id),
  quantity     numeric(14,3) not null check (quantity > 0),
  unique (request_id, material_id)
);

-- -----------------------------------------------------------------------------
-- Notificações por usuário
-- -----------------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id),
  title       text not null,
  message     text not null,
  category    text not null default 'GERAL'
                check (category in ('GERAL','ESTOQUE','REQUISICAO','PRODUCAO','FINANCEIRO','ADMIN')),
  link        text check (link is null or link ~ '^/'),
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index idx_notifications_user on public.notifications (user_id, created_at desc);
create index idx_notifications_unread on public.notifications (user_id) where read_at is null;

create or replace function private.notify_user(
  p_user uuid, p_title text, p_message text, p_category text default 'GERAL', p_link text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, title, message, category, link)
  select p_user, p_title, p_message, p_category, p_link
   where p_user is not null;
$$;

-- Notifica todos os usuários ATIVOS cujo papel tem a permissão informada.
create or replace function private.notify_permission(
  p_permission text, p_title text, p_message text, p_category text default 'GERAL',
  p_link text default null, p_except uuid default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, title, message, category, link)
  select p.id, p_title, p_message, p_category, p_link
    from public.profiles p
    join public.role_permissions rp on rp.role = p.role and rp.permission = p_permission
   where p.status = 'ACTIVE'
     and p.id is distinct from p_except;
$$;

-- Estoque cruzou o mínimo → avisa quem repõe
create or replace function private.notify_low_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.min_stock > 0 and new.current_stock <= new.min_stock and old.current_stock > old.min_stock then
    perform private.notify_permission(
      'inventory.write',
      'Estoque baixo: ' || new.sku,
      format('%s está com %s %s (mínimo %s).', new.name, new.current_stock, new.unit, new.min_stock),
      'ESTOQUE', '/estoque/alertas');
  end if;
  return null;
end;
$$;
create trigger trg_notify_low_stock after update of current_stock on public.materials
  for each row execute function private.notify_low_stock();

-- Novo cadastro aguardando aprovação → avisa a administração
create or replace function private.notify_pending_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'PENDING' and (tg_op = 'INSERT' or old.status is distinct from 'PENDING') then
    perform private.notify_permission(
      'users.manage', 'Cadastro aguardando aprovação',
      format('%s (%s) concluiu o cadastro e aguarda aprovação.', new.full_name, new.email),
      'ADMIN', '/admin/usuarios');
  end if;
  return null;
end;
$$;
create trigger trg_notify_pending_profile after insert or update of status on public.profiles
  for each row execute function private.notify_pending_profile();

-- Pagamento registrado/baixado → avisa o próprio funcionário
create or replace function private.notify_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_user(new.employee_id, 'Pagamento registrado',
      format('Pagamento referente a %s–%s foi registrado.', to_char(new.period_start, 'DD/MM/YYYY'),
             to_char(new.period_end, 'DD/MM/YYYY')), 'FINANCEIRO', '/perfil');
  elsif new.status = 'PAGO' and old.status <> 'PAGO' then
    perform private.notify_user(new.employee_id, 'Pagamento efetuado',
      format('Pagamento de %s–%s marcado como pago em %s.', to_char(new.period_start, 'DD/MM/YYYY'),
             to_char(new.period_end, 'DD/MM/YYYY'), to_char(new.payment_date, 'DD/MM/YYYY')), 'FINANCEIRO', '/perfil');
  end if;
  return null;
end;
$$;
create trigger trg_notify_payment after insert or update of status on public.payroll_payments
  for each row execute function private.notify_payment();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.departments             enable row level security;
alter table public.job_functions           enable row level security;
alter table public.payroll_payments        enable row level security;
alter table public.expenses                enable row level security;
alter table public.production_cost_entries enable row level security;
alter table public.stock_requests          enable row level security;
alter table public.stock_request_items     enable row level security;
alter table public.notifications           enable row level security;

revoke all on public.departments, public.job_functions, public.payroll_payments, public.expenses,
              public.production_cost_entries, public.stock_requests, public.stock_request_items,
              public.notifications from anon;
revoke all on sequence public.stock_request_seq from anon;

-- Setores e funções: leitura para qualquer usuário interno ativo que precise
-- escolher setor (gastos, equipe); escrita para employees.manage.
create policy departments_select on public.departments for select to authenticated
  using ((select private.has_permission('employees.read')) or (select private.has_permission('expenses.read'))
         or (select private.has_permission('reports.read')));
create policy departments_insert on public.departments for insert to authenticated
  with check ((select private.has_permission('employees.manage')));
create policy departments_update on public.departments for update to authenticated
  using ((select private.has_permission('employees.manage')))
  with check ((select private.has_permission('employees.manage')));
revoke delete, truncate on public.departments from authenticated;   -- desativar em vez de excluir

create policy job_functions_select on public.job_functions for select to authenticated
  using ((select private.has_permission('employees.read')));
create policy job_functions_insert on public.job_functions for insert to authenticated
  with check ((select private.has_permission('employees.manage')));
create policy job_functions_update on public.job_functions for update to authenticated
  using ((select private.has_permission('employees.manage')))
  with check ((select private.has_permission('employees.manage')));
revoke delete, truncate on public.job_functions from authenticated;

-- Diretório da equipe (sem clientes) para quem tem employees.read
create policy profiles_select_staff on public.profiles for select to authenticated
  using ((select private.has_permission('employees.read')) and role <> 'cliente');

-- Pagamentos: o funcionário vê os próprios; payroll.read vê todos
create policy payroll_select on public.payroll_payments for select to authenticated
  using ((select private.has_permission('payroll.read')) or employee_id = (select auth.uid()));
create policy payroll_insert on public.payroll_payments for insert to authenticated
  with check ((select private.has_permission('payroll.manage')));
create policy payroll_update on public.payroll_payments for update to authenticated
  using ((select private.has_permission('payroll.manage')))
  with check ((select private.has_permission('payroll.manage')));
revoke insert, update, delete, truncate on public.payroll_payments from authenticated;
grant insert (employee_id, amount, period_start, period_end, status, payment_date, notes) on public.payroll_payments to authenticated;
grant update (status, payment_date, notes) on public.payroll_payments to authenticated;

create policy expenses_select on public.expenses for select to authenticated
  using ((select private.has_permission('expenses.read')));
create policy expenses_insert on public.expenses for insert to authenticated
  with check ((select private.has_permission('expenses.write')));
revoke insert, update, delete, truncate on public.expenses from authenticated;
grant insert (category, description, amount, expense_date, department_id, production_order_id, notes)
  on public.expenses to authenticated;

create policy cost_entries_select on public.production_cost_entries for select to authenticated
  using ((select private.has_permission('costs.read')));
create policy cost_entries_insert on public.production_cost_entries for insert to authenticated
  with check ((select private.has_permission('costs.write')));
revoke insert, update, delete, truncate on public.production_cost_entries from authenticated;
grant insert (production_order_id, kind, description, employee_id, equipment_id, hours, rate, consumption_kwh, amount)
  on public.production_cost_entries to authenticated;

-- Requisições: leitura de todas (requests.read) ou das próprias; escrita só por RPC
create policy stock_requests_select on public.stock_requests for select to authenticated
  using ((select private.has_permission('requests.read'))
         or ((select private.has_permission('requests.create')) and requested_by = (select auth.uid())));
revoke insert, update, delete, truncate on public.stock_requests from authenticated;

create policy stock_request_items_select on public.stock_request_items for select to authenticated
  using (exists (select 1 from public.stock_requests r where r.id = request_id));  -- herda a RLS da requisição
revoke insert, update, delete, truncate on public.stock_request_items from authenticated;

-- Notificações: cada um só as próprias; pode apenas marcar como lida
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Novo campo de custo do material
grant insert (unit_cost) on public.materials to authenticated;
grant update (unit_cost) on public.materials to authenticated;

-- -----------------------------------------------------------------------------
-- RPCs: funcionários
-- -----------------------------------------------------------------------------
create or replace function public.set_employee_assignment(
  p_employee_id     uuid,
  p_department_id   uuid,
  p_job_function_id uuid,
  p_hire_date       date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.profiles;
begin
  if not private.has_permission('employees.manage') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  select * into v_old from public.profiles where id = p_employee_id for update;
  if v_old.id is null or v_old.role = 'cliente' then
    raise exception 'Funcionário não encontrado' using errcode = 'P0002';
  end if;
  if p_department_id is not null and not exists (select 1 from public.departments where id = p_department_id and active) then
    raise exception 'Setor inexistente ou inativo' using errcode = 'P0001';
  end if;
  if p_job_function_id is not null and not exists (select 1 from public.job_functions where id = p_job_function_id and active) then
    raise exception 'Função inexistente ou inativa' using errcode = 'P0001';
  end if;

  update public.profiles
     set department_id = p_department_id,
         job_function_id = p_job_function_id,
         hire_date = p_hire_date
   where id = p_employee_id;

  if v_old.department_id is distinct from p_department_id then
    perform private.notify_user(p_employee_id, 'Setor atualizado',
      'Seu vínculo de setor foi atualizado pela administração.', 'ADMIN', '/perfil');
  end if;
end;
$$;
revoke all on function public.set_employee_assignment(uuid, uuid, uuid, date) from public, anon;
grant execute on function public.set_employee_assignment(uuid, uuid, uuid, date) to authenticated;

-- Lista de seleção de funcionários: agora também para quem lança custos de
-- mão de obra ou pagamentos (sem dar acesso ao diretório completo).
create or replace function public.list_staff(p_roles public.app_role[] default null)
returns table (id uuid, full_name text, role public.app_role)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('production.write') or private.has_permission('maintenance.write')
          or private.has_permission('users.read') or private.has_permission('costs.write')
          or private.has_permission('payroll.manage') or private.has_permission('employees.read')) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.role from public.profiles p
     where p.status = 'ACTIVE' and p.role <> 'cliente'
       and (p_roles is null or p.role = any (p_roles))
     order by p.full_name;
end;
$$;

-- Meu perfil: dados do próprio usuário com nomes de setor/função/responsável
-- (o funcionário comum não lê as tabelas de setores diretamente).
create or replace function public.my_profile()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role, 'status', p.status,
           'job_title', p.job_title, 'phone', p.phone, 'hire_date', p.hire_date, 'created_at', p.created_at,
           'department_name', d.name, 'department_manager', m.full_name, 'job_function_name', jf.name)
    from public.profiles p
    left join public.departments d    on d.id = p.department_id
    left join public.profiles m       on m.id = d.manager_id
    left join public.job_functions jf on jf.id = p.job_function_id
   where p.id = auth.uid();
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- Equipe com setor, função e contagem por setor (para a tela de setores)
create or replace function public.list_employees()
returns table (
  id uuid, full_name text, email text, role public.app_role, status public.user_status,
  job_title text, department_id uuid, department_name text, job_function_id uuid,
  job_function_name text, hire_date date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('employees.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
  select p.id, p.full_name, p.email, p.role, p.status, p.job_title,
         p.department_id, d.name, p.job_function_id, jf.name, p.hire_date
    from public.profiles p
    left join public.departments d    on d.id = p.department_id
    left join public.job_functions jf on jf.id = p.job_function_id
   where p.role <> 'cliente'
   order by p.full_name;
end;
$$;
revoke all on function public.list_employees() from public, anon;
grant execute on function public.list_employees() to authenticated;

-- -----------------------------------------------------------------------------
-- RPCs: requisições de materiais
-- -----------------------------------------------------------------------------
create or replace function public.create_stock_request(
  p_items               jsonb,          -- [{ "material_id": uuid, "quantity": number }]
  p_notes               text default null,
  p_production_order_id uuid default null
)
returns public.stock_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req   public.stock_requests;
  v_count int;
begin
  if not private.has_permission('requests.create') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'Itens inválidos' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count < 1 or v_count > 30 then
    raise exception 'Inclua de 1 a 30 itens' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where (e->>'quantity') is null or (e->>'quantity')::numeric <= 0) then
    raise exception 'Todas as quantidades devem ser positivas' using errcode = 'P0001';
  end if;
  if p_production_order_id is not null and not exists (
       select 1 from public.production_orders
        where id = p_production_order_id and status not in ('CONCLUIDA', 'CANCELADA')) then
    raise exception 'OP inexistente ou encerrada' using errcode = 'P0001';
  end if;

  insert into public.stock_requests (requested_by, production_order_id, notes)
  values (auth.uid(), p_production_order_id, nullif(trim(p_notes), ''))
  returning * into v_req;

  -- Itens repetidos são somados
  insert into public.stock_request_items (request_id, material_id, quantity)
  select v_req.id, m.id, sum((e->>'quantity')::numeric)
    from jsonb_array_elements(p_items) e
    join public.materials m on m.id = (e->>'material_id')::uuid and m.active
   group by m.id;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Nenhum material válido informado' using errcode = 'P0001';
  end if;

  update public.stock_requests r
     set requires_attention = exists (
           select 1 from public.stock_request_items i join public.materials m on m.id = i.material_id
            where i.request_id = r.id and i.quantity > m.current_stock)
   where r.id = v_req.id
   returning * into v_req;

  perform private.notify_permission('requests.process', 'Nova requisição ' || v_req.code,
    'Uma nova requisição de materiais aguarda aprovação.', 'REQUISICAO', '/estoque/requisicoes', auth.uid());
  return v_req;
end;
$$;
revoke all on function public.create_stock_request(jsonb, text, uuid) from public, anon;
grant execute on function public.create_stock_request(jsonb, text, uuid) to authenticated;

-- Transição de status: approve | separate | complete | cancel
create or replace function public.transition_stock_request(
  p_request_id uuid,
  p_action     text,
  p_reason     text default null
)
returns public.stock_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req  public.stock_requests;
  v_item record;
  v_label text;
begin
  select * into v_req from public.stock_requests where id = p_request_id for update;
  if v_req.id is null then
    raise exception 'Requisição não encontrada' using errcode = 'P0002';
  end if;

  -- O solicitante pode cancelar a própria requisição enquanto PENDENTE.
  if not (private.has_permission('requests.process')
          or (p_action = 'cancel' and v_req.requested_by = auth.uid() and v_req.status = 'PENDENTE'
              and private.has_permission('requests.create'))) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  if p_action = 'approve' then
    if v_req.status <> 'PENDENTE' then
      raise exception 'Só é possível aprovar requisições pendentes' using errcode = 'P0001';
    end if;
    update public.stock_requests set status = 'APROVADA', approved_by = auth.uid(), approved_at = now()
     where id = v_req.id returning * into v_req;
    v_label := 'aprovada';

  elsif p_action = 'separate' then
    if v_req.status <> 'APROVADA' then
      raise exception 'A separação só começa após a aprovação' using errcode = 'P0001';
    end if;
    update public.stock_requests set status = 'EM_SEPARACAO', separated_at = now()
     where id = v_req.id returning * into v_req;
    v_label := 'em separação';

  elsif p_action = 'complete' then
    if v_req.status not in ('APROVADA', 'EM_SEPARACAO') then
      raise exception 'Só é possível concluir requisições aprovadas ou em separação' using errcode = 'P0001';
    end if;
    -- Baixa o saldo agora (o trigger de stock_movements trava a linha e
    -- impede saldo negativo; qualquer falta aborta a conclusão inteira).
    for v_item in
      select i.material_id, i.quantity from public.stock_request_items i where i.request_id = v_req.id
    loop
      insert into public.stock_movements (material_id, kind, quantity, reason, reference, production_order_id)
      values (v_item.material_id, 'SAIDA', v_item.quantity, 'Requisição de materiais', v_req.code, v_req.production_order_id);
    end loop;
    update public.stock_requests set status = 'CONCLUIDA', completed_by = auth.uid(), completed_at = now(),
           requires_attention = false
     where id = v_req.id returning * into v_req;
    v_label := 'concluída — materiais retirados';

  elsif p_action = 'cancel' then
    if v_req.status in ('CONCLUIDA', 'CANCELADA') then
      raise exception 'Requisição já encerrada' using errcode = 'P0001';
    end if;
    if length(trim(coalesce(p_reason, ''))) < 5 then
      raise exception 'Informe o motivo do cancelamento (mínimo 5 caracteres)' using errcode = 'P0001';
    end if;
    update public.stock_requests set status = 'CANCELADA', cancellation_reason = trim(p_reason), cancelled_at = now()
     where id = v_req.id returning * into v_req;
    v_label := 'cancelada';
  else
    raise exception 'Ação inválida' using errcode = '22023';
  end if;

  if v_req.requested_by is distinct from auth.uid() then
    perform private.notify_user(v_req.requested_by, 'Requisição ' || v_req.code,
      'Sua requisição foi ' || v_label || '.', 'REQUISICAO', '/estoque/requisicoes');
  end if;
  perform private.write_audit('stock_request.' || p_action, 'stock_requests', v_req.id::text,
    null, to_jsonb(v_req), jsonb_build_object('reason', p_reason));
  return v_req;
end;
$$;
revoke all on function public.transition_stock_request(uuid, text, text) from public, anon;
grant execute on function public.transition_stock_request(uuid, text, text) to authenticated;

create or replace function public.list_stock_requests()
returns table (
  id uuid, code text, status text, requested_by uuid, requester_name text,
  production_order_id uuid, production_order_code text, notes text, requires_attention boolean,
  cancellation_reason text, created_at timestamptz, completed_at timestamptz, items jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_all boolean := private.has_permission('requests.read');
begin
  if not (v_all or private.has_permission('requests.create')) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
  select r.id, r.code, r.status, r.requested_by, p.full_name, r.production_order_id, po.code,
         r.notes, r.requires_attention, r.cancellation_reason, r.created_at, r.completed_at,
         coalesce((select jsonb_agg(jsonb_build_object(
                    'material_id', m.id, 'sku', m.sku, 'name', m.name, 'unit', m.unit,
                    'quantity', i.quantity, 'available', m.current_stock) order by m.name)
                     from public.stock_request_items i join public.materials m on m.id = i.material_id
                    where i.request_id = r.id), '[]'::jsonb)
    from public.stock_requests r
    join public.profiles p on p.id = r.requested_by
    left join public.production_orders po on po.id = r.production_order_id
   where v_all or r.requested_by = auth.uid()
   order by (r.status in ('PENDENTE','APROVADA','EM_SEPARACAO')) desc, r.created_at desc
   limit 500;
end;
$$;
revoke all on function public.list_stock_requests() from public, anon;
grant execute on function public.list_stock_requests() to authenticated;

-- Catálogo enxuto de materiais para quem só solicita (sem inventory.read)
create or replace function public.request_material_picker()
returns table (id uuid, sku text, name text, unit text, current_stock numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('requests.create') or private.has_permission('inventory.read')) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query select m.id, m.sku, m.name, m.unit, m.current_stock
                 from public.materials m where m.active order by m.name;
end;
$$;
revoke all on function public.request_material_picker() from public, anon;
grant execute on function public.request_material_picker() to authenticated;

-- OPs abertas para vincular requisições, gastos e custos
create or replace function public.open_production_order_picker()
returns table (id uuid, code text, title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('production.read') or private.has_permission('requests.create')
          or private.has_permission('costs.write') or private.has_permission('expenses.write')) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query select po.id, po.code, po.title from public.production_orders po
                where po.status not in ('CONCLUIDA', 'CANCELADA') order by po.code desc;
end;
$$;
revoke all on function public.open_production_order_picker() from public, anon;
grant execute on function public.open_production_order_picker() to authenticated;

-- -----------------------------------------------------------------------------
-- RPCs: centro de custos
-- -----------------------------------------------------------------------------
create or replace function public.list_production_costs()
returns table (
  production_order_id uuid, code text, title text, status public.production_status,
  materials_total numeric, labor_total numeric, energy_total numeric, other_total numeric,
  total_cost numeric, last_entry_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('costs.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
  with mat as (
    select sm.production_order_id as po, sum(
             case sm.kind when 'SAIDA' then sm.quantity when 'ENTRADA' then -sm.quantity else 0 end
             * m.unit_cost) as v, max(sm.created_at) as at
      from public.stock_movements sm join public.materials m on m.id = sm.material_id
     where sm.production_order_id is not null group by sm.production_order_id
  ), ent as (
    select ce.production_order_id as po,
           sum(ce.amount) filter (where ce.kind = 'MAO_DE_OBRA') as labor,
           sum(ce.amount) filter (where ce.kind = 'ENERGIA') as energy,
           sum(ce.amount) filter (where ce.kind = 'OUTROS') as other,
           max(ce.created_at) as at
      from public.production_cost_entries ce group by ce.production_order_id
  ), exp as (
    select e.production_order_id as po, sum(e.amount) as v, max(e.created_at) as at
      from public.expenses e where e.production_order_id is not null group by e.production_order_id
  )
  select po.id, po.code, po.title, po.status,
         round(coalesce(mat.v, 0), 2), coalesce(ent.labor, 0), coalesce(ent.energy, 0),
         coalesce(ent.other, 0) + coalesce(exp.v, 0),
         round(coalesce(mat.v, 0), 2) + coalesce(ent.labor, 0) + coalesce(ent.energy, 0)
           + coalesce(ent.other, 0) + coalesce(exp.v, 0),
         greatest(mat.at, ent.at, exp.at)
    from public.production_orders po
    left join mat on mat.po = po.id
    left join ent on ent.po = po.id
    left join exp on exp.po = po.id
   where po.status <> 'CANCELADA' or mat.po is not null or ent.po is not null or exp.po is not null
   order by po.created_at desc;
end;
$$;
revoke all on function public.list_production_costs() from public, anon;
grant execute on function public.list_production_costs() to authenticated;

-- -----------------------------------------------------------------------------
-- Relatórios: devolve { columns: [{key,label,kind}], rows: [...] }
-- Cada relatório exige a permissão de leitura do módulo correspondente.
-- -----------------------------------------------------------------------------
create or replace function public.report_dataset(p_key text, p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date := coalesce(p_from, current_date - 90);
  v_to   date := coalesce(p_to, current_date);
  v_cols jsonb;
  v_rows jsonb;
  v_perm text;
begin
  if not private.has_permission('reports.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  v_perm := case p_key
    when 'inventory' then 'inventory.read' when 'consumption' then 'inventory.read'
    when 'requests' then 'requests.read'   when 'production' then 'production.read'
    when 'time' then 'production.read'     when 'orders' then 'orders.read'
    when 'costs' then 'costs.read'         when 'expenses' then 'expenses.read'
    when 'employees' then 'employees.read' else null end;
  if v_perm is null then
    raise exception 'Relatório desconhecido' using errcode = '22023';
  end if;
  if not private.has_permission(v_perm) then
    raise exception 'Acesso negado ao relatório' using errcode = '42501';
  end if;

  if p_key = 'inventory' then
    v_cols := '[{"key":"sku","label":"SKU"},{"key":"name","label":"Material"},{"key":"category","label":"Categoria"},
                {"key":"current_stock","label":"Saldo","kind":"number"},{"key":"min_stock","label":"Mínimo","kind":"number"},
                {"key":"unit","label":"Un."},{"key":"unit_cost","label":"Custo unit.","kind":"currency"},
                {"key":"stock_value","label":"Valor em estoque","kind":"currency"},{"key":"situation","label":"Situação"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.name), '[]') into v_rows from (
      select m.sku, m.name, m.category::text as category, m.current_stock, m.min_stock, m.unit, m.unit_cost,
             round(m.current_stock * m.unit_cost, 2) as stock_value,
             case when m.min_stock > 0 and m.current_stock <= m.min_stock * 0.5 then 'Crítico'
                  when m.min_stock > 0 and m.current_stock <= m.min_stock then 'Baixo' else 'Normal' end as situation
        from public.materials m where m.active) t;

  elsif p_key = 'consumption' then
    v_cols := '[{"key":"sku","label":"SKU"},{"key":"name","label":"Material"},{"key":"unit","label":"Un."},
                {"key":"entries","label":"Entradas","kind":"number"},{"key":"exits","label":"Saídas","kind":"number"},
                {"key":"adjustments","label":"Ajustes","kind":"number"},{"key":"exit_value","label":"Valor consumido","kind":"currency"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.exit_value desc), '[]') into v_rows from (
      select m.sku, m.name, m.unit,
             coalesce(sum(sm.quantity) filter (where sm.kind = 'ENTRADA'), 0) as entries,
             coalesce(sum(sm.quantity) filter (where sm.kind = 'SAIDA'), 0) as exits,
             coalesce(sum(sm.quantity) filter (where sm.kind = 'AJUSTE'), 0) as adjustments,
             round(coalesce(sum(sm.quantity) filter (where sm.kind = 'SAIDA'), 0) * m.unit_cost, 2) as exit_value
        from public.stock_movements sm join public.materials m on m.id = sm.material_id
       where sm.created_at::date between v_from and v_to
       group by m.id) t;

  elsif p_key = 'requests' then
    v_cols := '[{"key":"code","label":"Requisição"},{"key":"status","label":"Status"},{"key":"requester","label":"Solicitante"},
                {"key":"op","label":"OP"},{"key":"items","label":"Itens","kind":"number"},
                {"key":"created_at","label":"Criada em","kind":"datetime"},{"key":"completed_at","label":"Concluída em","kind":"datetime"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]') into v_rows from (
      select r.code, r.status, p.full_name as requester, po.code as op,
             (select count(*) from public.stock_request_items i where i.request_id = r.id) as items,
             r.created_at, r.completed_at
        from public.stock_requests r join public.profiles p on p.id = r.requested_by
        left join public.production_orders po on po.id = r.production_order_id
       where r.created_at::date between v_from and v_to) t;

  elsif p_key = 'production' then
    v_cols := '[{"key":"code","label":"OP"},{"key":"title","label":"Descrição"},{"key":"status","label":"Status"},
                {"key":"stages_done","label":"Etapas concluídas","kind":"number"},{"key":"stages_total","label":"Etapas","kind":"number"},
                {"key":"due_date","label":"Prazo","kind":"date"},{"key":"late","label":"Atrasada"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.code desc), '[]') into v_rows from (
      select po.code, po.title, po.status::text as status,
             (select count(*) from public.production_stages s where s.production_order_id = po.id and s.status = 'CONCLUIDA') as stages_done,
             (select count(*) from public.production_stages s where s.production_order_id = po.id) as stages_total,
             po.due_date,
             case when po.due_date < current_date and po.status not in ('CONCLUIDA','CANCELADA') then 'Sim' else 'Não' end as late
        from public.production_orders po
       where po.created_at::date <= v_to and (po.completed_at is null or po.completed_at::date >= v_from)) t;

  elsif p_key = 'time' then
    v_cols := '[{"key":"code","label":"OP"},{"key":"stage","label":"Etapa"},{"key":"status","label":"Status"},
                {"key":"started_at","label":"Início","kind":"datetime"},{"key":"completed_at","label":"Conclusão","kind":"datetime"},
                {"key":"minutes","label":"Tempo (min)","kind":"number"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.code desc, t.seq), '[]') into v_rows from (
      select po.code, s.sequence as seq, s.name as stage, s.status::text as status, s.started_at, s.completed_at,
             round(extract(epoch from (coalesce(s.completed_at, now()) - s.started_at)) / 60) as minutes
        from public.production_stages s join public.production_orders po on po.id = s.production_order_id
       where s.started_at is not null and s.started_at::date between v_from and v_to) t;

  elsif p_key = 'orders' then
    v_cols := '[{"key":"code","label":"Pedido"},{"key":"customer","label":"Cliente"},{"key":"status","label":"Status"},
                {"key":"order_date","label":"Data","kind":"date"},{"key":"expected_delivery","label":"Previsão","kind":"date"},
                {"key":"total_value","label":"Valor","kind":"currency"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.order_date desc), '[]') into v_rows from (
      select so.code, c.name as customer, so.status::text as status, so.order_date, so.expected_delivery, so.total_value
        from public.sales_orders so join public.customers c on c.id = so.customer_id
       where so.order_date between v_from and v_to) t;

  elsif p_key = 'costs' then
    v_cols := '[{"key":"code","label":"OP"},{"key":"title","label":"Descrição"},{"key":"materials_total","label":"Materiais","kind":"currency"},
                {"key":"labor_total","label":"Mão de obra","kind":"currency"},{"key":"energy_total","label":"Energia","kind":"currency"},
                {"key":"other_total","label":"Outros","kind":"currency"},{"key":"total_cost","label":"Custo total","kind":"currency"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.total_cost desc), '[]') into v_rows from (
      select c.code, c.title, c.materials_total, c.labor_total, c.energy_total, c.other_total, c.total_cost
        from public.list_production_costs() c where c.total_cost > 0) t;

  elsif p_key = 'expenses' then
    v_cols := '[{"key":"category","label":"Categoria"},{"key":"department","label":"Setor"},
                {"key":"count","label":"Lançamentos","kind":"number"},{"key":"total","label":"Total","kind":"currency"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.total desc), '[]') into v_rows from (
      select e.category, coalesce(d.name, '—') as department, count(*) as count, sum(e.amount) as total
        from public.expenses e left join public.departments d on d.id = e.department_id
       where e.expense_date between v_from and v_to
       group by e.category, d.name) t;

  elsif p_key = 'employees' then
    v_cols := '[{"key":"department","label":"Setor"},{"key":"active","label":"Ativos","kind":"number"},
                {"key":"pending","label":"Pendentes","kind":"number"},{"key":"inactive","label":"Suspensos/arquivados","kind":"number"},
                {"key":"total","label":"Total","kind":"number"}]';
    select coalesce(jsonb_agg(to_jsonb(t) order by t.total desc), '[]') into v_rows from (
      select coalesce(d.name, 'Sem setor') as department,
             count(*) filter (where p.status = 'ACTIVE') as active,
             count(*) filter (where p.status = 'PENDING') as pending,
             count(*) filter (where p.status in ('SUSPENDED','ARCHIVED')) as inactive,
             count(*) as total
        from public.profiles p left join public.departments d on d.id = p.department_id
       where p.role <> 'cliente' group by d.name) t;
  end if;

  return jsonb_build_object('key', p_key, 'from', v_from, 'to', v_to, 'columns', v_cols, 'rows', v_rows);
end;
$$;
revoke all on function public.report_dataset(text, date, date) from public, anon;
grant execute on function public.report_dataset(text, date, date) to authenticated;

-- -----------------------------------------------------------------------------
-- Painel inicial ampliado (mantém os blocos existentes e acrescenta os novos)
-- -----------------------------------------------------------------------------
create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb := '{}'::jsonb;
begin
  if not private.has_permission('dashboard.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  if private.has_permission('production.read') then
    v := v || jsonb_build_object('production', jsonb_build_object(
      'open',        (select count(*) from public.production_orders where status in ('PLANEJADA','EM_ANDAMENTO','PAUSADA')),
      'in_progress', (select count(*) from public.production_orders where status = 'EM_ANDAMENTO'),
      'paused',      (select count(*) from public.production_orders where status = 'PAUSADA'),
      'late',        (select count(*) from public.production_orders
                       where due_date < current_date and status not in ('CONCLUIDA','CANCELADA')),
      'done_30d',    (select count(*) from public.production_orders
                       where status = 'CONCLUIDA' and completed_at >= now() - interval '30 days')
    ));
  end if;

  if private.has_permission('equipment.read') then
    v := v || jsonb_build_object('equipment', (
      select jsonb_object_agg(s.status, s.n) from (
        select status, count(*) as n from public.equipment group by status) s));
  end if;

  if private.has_permission('inventory.read') then
    v := v || jsonb_build_object('inventory', jsonb_build_object(
      'critical', (select count(*) from public.stock_alerts where severity = 'CRITICO'),
      'low',      (select count(*) from public.stock_alerts where severity = 'BAIXO')
    ));
  end if;

  if private.has_permission('requests.read') then
    v := v || jsonb_build_object('requests', jsonb_build_object(
      'pending',   (select count(*) from public.stock_requests where status = 'PENDENTE'),
      'in_flow',   (select count(*) from public.stock_requests where status in ('APROVADA','EM_SEPARACAO')),
      'attention', (select count(*) from public.stock_requests
                     where requires_attention and status not in ('CONCLUIDA','CANCELADA'))
    ));
  end if;

  if private.has_permission('orders.read') then
    v := v || jsonb_build_object('orders', jsonb_build_object(
      'open',     (select count(*) from public.sales_orders where status in ('CONFIRMADO','EM_PRODUCAO','PRONTO')),
      'draft',    (select count(*) from public.sales_orders where status = 'RASCUNHO'),
      'ready',    (select count(*) from public.sales_orders where status = 'PRONTO'),
      'value_open', (select coalesce(sum(total_value), 0) from public.sales_orders
                      where status in ('CONFIRMADO','EM_PRODUCAO','PRONTO'))
    ));
  end if;

  if private.has_permission('maintenance.read') then
    v := v || jsonb_build_object('maintenance', jsonb_build_object(
      'next_7d',  (select count(*) from public.maintenance_orders
                    where status = 'AGENDADA' and scheduled_for < now() + interval '7 days'),
      'overdue',  (select count(*) from public.maintenance_orders
                    where status = 'AGENDADA' and scheduled_for < now()),
      'preventive_due', (select count(*) from public.preventive_due
                          where not already_scheduled and next_due_date <= current_date + 30)
    ));
  end if;

  if private.has_permission('expenses.read') then
    v := v || jsonb_build_object('finance', jsonb_build_object(
      'expenses_month', (select coalesce(sum(amount), 0) from public.expenses
                          where expense_date >= date_trunc('month', current_date)::date),
      'expenses_prev_month', (select coalesce(sum(amount), 0) from public.expenses
                          where expense_date >= (date_trunc('month', current_date) - interval '1 month')::date
                            and expense_date <  date_trunc('month', current_date)::date)
    ));
  end if;

  if private.has_permission('costs.read') then
    v := v || jsonb_build_object('costs', jsonb_build_object(
      'open_orders_cost', (select coalesce(sum(c.total_cost), 0) from public.list_production_costs() c
                            where c.status in ('PLANEJADA','EM_ANDAMENTO','PAUSADA'))
    ));
  end if;

  if private.has_permission('users.read') then
    v := v || jsonb_build_object('users', jsonb_build_object(
      'pending',     (select count(*) from public.profiles where status = 'PENDING'),
      'active',      (select count(*) from public.profiles where status = 'ACTIVE'),
      'open_invites',(select count(*) from public.invitations where status in ('PENDING','SENT','FAILED') and expires_at > now())
    ));
  end if;

  if private.has_permission('employees.read') then
    v := v || jsonb_build_object('employees', (
      select coalesce(jsonb_agg(jsonb_build_object('department', t.department, 'count', t.n) order by t.n desc), '[]')
        from (select coalesce(d.name, 'Sem setor') as department, count(*) as n
                from public.profiles p left join public.departments d on d.id = p.department_id
               where p.role <> 'cliente' and p.status = 'ACTIVE' group by d.name) t));
  end if;

  return v;
end;
$$;
revoke all on function public.dashboard_summary() from public, anon;
grant execute on function public.dashboard_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- Auditoria por linha nas tabelas novas (notificações ficam de fora: volume
-- alto e conteúdo derivado de eventos já auditados)
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'departments', 'job_functions', 'payroll_payments', 'expenses',
    'production_cost_entries', 'stock_requests', 'stock_request_items'
  ]
  loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function private.audit_row_change()', t);
  end loop;
end;
$$;
