-- =============================================================================
-- Migration 0021: o chefe do setor passa a ter efeito.
--
--   • role_lead_permissions  extras que só o CHEFE de cada setor recebe, além
--                            do que o setor inteiro já tem (role_permissions).
--                            O TI ajusta em Configurações › Regras de acesso.
--   • has_permission / get_my_access / notify_permission passam a somar esses
--     extras quando profiles.is_sector_lead = true.
--   • get_my_access devolve is_sector_lead, para o perfil mostrar "Chefe do setor".
--
-- Funciona num banco com dados: só cria tabela/linhas (on conflict do nothing)
-- e recria funções com create or replace. Ninguém perde acesso.
-- =============================================================================

create table if not exists public.role_lead_permissions (
  role        public.app_role not null,
  permission  text not null references public.permissions (key) on delete cascade,
  granted_at  timestamptz not null default now(),
  primary key (role, permission)
);

alter table public.role_lead_permissions enable row level security;

drop policy if exists role_lead_permissions_select on public.role_lead_permissions;
drop policy if exists role_lead_permissions_insert on public.role_lead_permissions;
drop policy if exists role_lead_permissions_delete on public.role_lead_permissions;
create policy role_lead_permissions_select on public.role_lead_permissions for select to authenticated
  using ((select private.has_permission('settings.manage')));
create policy role_lead_permissions_insert on public.role_lead_permissions for insert to authenticated
  with check ((select private.has_permission('settings.manage')));
create policy role_lead_permissions_delete on public.role_lead_permissions for delete to authenticated
  using ((select private.has_permission('settings.manage')));
grant select, insert, delete on public.role_lead_permissions to authenticated;
revoke update, truncate on public.role_lead_permissions from authenticated;

-- Auditoria (igual às regras de acesso do setor)
drop trigger if exists trg_audit_role_lead_permissions on public.role_lead_permissions;
create trigger trg_audit_role_lead_permissions after insert or update or delete on public.role_lead_permissions
  for each row execute function private.audit_row_change();

-- Sincronização entre computadores (igual a role_permissions)
do $$
begin
  if to_regclass('sync.tracked') is not null then
    insert into sync.tracked (tbl, pk_cols, ignore_cols)
    values ('public.role_lead_permissions', array['role', 'permission'], '{}')
    on conflict do nothing;
    if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture'
                    and tgrelid = 'public.role_lead_permissions'::regclass) then
      create trigger zz_sync_capture after insert or update or delete on public.role_lead_permissions
        for each row execute function sync.capture();
    end if;
  end if;
end $$;

-- Extras padrão do chefe em cada setor interno: ver a equipe, os relatórios e
-- o histórico (auditoria). TI, Administração (já veem tudo) e Cliente ficam de fora.
insert into public.role_lead_permissions (role, permission)
select r::public.app_role, p
  from unnest(array['producao', 'estoque', 'manutencao', 'vendas', 'financeiro',
                    'eletricista', 'ferramentaria', 'assistencia', 'almoxarifado']) r,
       unnest(array['employees.read', 'reports.read', 'audit.read']) p
 where exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                where t.typname = 'app_role' and e.enumlabel = r)
   and exists (select 1 from public.permissions where key = p)
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Checagem de permissão: setor + extras do chefe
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
     where p.id = auth.uid()
       and p.status = 'ACTIVE'
       and (
         exists (select 1 from public.role_permissions rp
                  where rp.role = p.role and rp.permission = p_permission)
         or (p.is_sector_lead and exists (select 1 from public.role_lead_permissions rl
                                            where rl.role = p.role and rl.permission = p_permission))
       )
  );
$$;

create or replace function public.get_my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role,
      'status', p.status, 'job_title', p.job_title, 'customer_id', p.customer_id,
      'is_sector_lead', p.is_sector_lead
    ),
    'permissions', coalesce((
      select jsonb_agg(x.permission order by x.permission)
        from (
          select rp.permission from public.role_permissions rp where rp.role = p.role
          union
          select rl.permission from public.role_lead_permissions rl where rl.role = p.role and p.is_sector_lead
        ) x
       where p.status = 'ACTIVE'
    ), '[]'::jsonb),
    'session_idle_minutes', coalesce(private.get_setting('security.session_idle_minutes'), '30'::jsonb)
  )
  from public.profiles p
  where p.id = auth.uid();
$$;
revoke all on function public.get_my_access() from public, anon;
grant execute on function public.get_my_access() to authenticated, service_role;

-- Avisos por permissão também chegam ao chefe que tem o extra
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
   where p.status = 'ACTIVE'
     and p.id is distinct from p_except
     and (
       exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = p_permission)
       or (p.is_sector_lead and exists (select 1 from public.role_lead_permissions rl
                                          where rl.role = p.role and rl.permission = p_permission))
     );
$$;

-- Meu perfil: passa a dizer se a pessoa é chefe do setor (mesmo corpo de 0011 + is_sector_lead)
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
           'department_name', d.name, 'department_manager', m.full_name, 'job_function_name', jf.name,
           'is_sector_lead', p.is_sector_lead)
    from public.profiles p
    left join public.departments d    on d.id = p.department_id
    left join public.profiles m       on m.id = d.manager_id
    left join public.job_functions jf on jf.id = p.job_function_id
   where p.id = auth.uid();
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;
