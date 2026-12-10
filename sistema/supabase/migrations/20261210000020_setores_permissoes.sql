-- =============================================================================
-- Migration 0020: permissões dos setores novos, chefe do setor e a separação
-- entre TI (papel "admin") e Administração (papel "administracao").
--
--   • records.manage  (nova) excluir registros, corrigir histórico de estoque e
--                     limpar auditoria. Antes isso exigia settings.manage.
--   • settings.manage passa a significar só a parte técnica (Configurações:
--                     regras de acesso, rede, sincronizar, atualizações, e-mail).
--                     Fica só com o TI.
--   • is_sector_lead  marca o chefe do setor (perfil e convite). Na Etapa 1 só
--                     fica gravado; passa a ter efeito na Etapa 2.
--
-- Funciona num banco com dados: só acrescenta colunas/linhas
-- (on conflict do nothing) e recria funções com create or replace. Não mexe nas
-- permissões que o TI já tenha ajustado nos setores antigos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Chefe do setor
-- -----------------------------------------------------------------------------
alter table public.profiles    add column if not exists is_sector_lead boolean not null default false;
alter table public.invitations add column if not exists is_sector_lead boolean not null default false;

-- -----------------------------------------------------------------------------
-- Permissão nova e matriz padrão
-- -----------------------------------------------------------------------------
insert into public.permissions (key, module, description) values
  ('records.manage', 'Administração', 'Excluir registros, corrigir histórico de estoque e limpar auditoria')
on conflict (key) do nothing;

-- TI continua com tudo (ganha a permissão nova)
insert into public.role_permissions (role, permission) values ('admin', 'records.manage')
on conflict do nothing;

-- Administração: tudo, menos a parte técnica e o portal do cliente
insert into public.role_permissions (role, permission)
select 'administracao'::public.app_role, key from public.permissions
 where key not in ('settings.manage', 'portal.read')
on conflict do nothing;

insert into public.role_permissions (role, permission) values
  ('almoxarifado',  'dashboard.read'), ('almoxarifado',  'inventory.read'),   ('almoxarifado',  'requests.read'),
  ('almoxarifado',  'requests.create'),('almoxarifado',  'requests.process'),
  ('ferramentaria', 'dashboard.read'), ('ferramentaria', 'molds.read'),       ('ferramentaria', 'molds.write'),
  ('ferramentaria', 'equipment.read'), ('ferramentaria', 'machines.read'),    ('ferramentaria', 'requests.create'),
  ('eletricista',   'dashboard.read'), ('eletricista',   'maintenance.read'), ('eletricista',   'maintenance.write'),
  ('eletricista',   'machines.read'),  ('eletricista',   'equipment.read'),   ('eletricista',   'requests.create'),
  ('assistencia',   'dashboard.read'), ('assistencia',   'machines.read'),    ('assistencia',   'machines.write'),
  ('assistencia',   'orders.read'),    ('assistencia',   'maintenance.read'), ('assistencia',   'requests.create'),
  ('financeiro',    'dashboard.read'), ('financeiro',    'expenses.read'),    ('financeiro',    'expenses.write'),
  ('financeiro',    'costs.read'),     ('financeiro',    'costs.write'),      ('financeiro',    'reports.read'),
  ('financeiro',    'payroll.read'),   ('financeiro',    'payroll.manage'),   ('financeiro',    'employees.read')
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Quem pode excluir/corrigir registros: records.manage (Administração e TI)
-- ou settings.manage (TI, mesmo que alguém tire records.manage dele).
-- -----------------------------------------------------------------------------
create or replace function private.can_manage_records()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('records.manage') or private.has_permission('settings.manage');
$$;
grant execute on function private.can_manage_records() to authenticated, service_role;

-- remove_material: corpo idêntico ao de 20261209000013_purge_material.sql; só a checagem de permissão mudou.
create or replace function public.remove_material(p_material_id uuid, p_modo text default 'EXCLUIR')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_has_history boolean;
begin
  if not private.has_permission('inventory.write') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if p_modo not in ('EXCLUIR', 'DESATIVAR') then
    raise exception 'Modo inválido: use EXCLUIR ou DESATIVAR' using errcode = '22023';
  end if;

  perform 1 from public.materials where id = p_material_id for update;
  if not found then
    raise exception 'Material não encontrado' using errcode = 'P0001';
  end if;

  if p_modo = 'DESATIVAR' then
    update public.materials set active = false where id = p_material_id;
    return 'DESATIVADO';
  end if;

  v_has_history :=
       exists (select 1 from public.stock_movements     where material_id = p_material_id)
    or exists (select 1 from public.stock_request_items where material_id = p_material_id);

  if v_has_history then
    if not private.can_manage_records() then
      raise exception 'Somente administradores podem excluir materiais com histórico. Use Desativar.'
        using errcode = 'P0001';
    end if;
    perform set_config('app.purge_material_id', p_material_id::text, true);
    delete from public.stock_request_items where material_id = p_material_id;
    delete from public.stock_movements     where material_id = p_material_id;
    perform set_config('app.purge_material_id', '', true);
  end if;

  delete from public.materials where id = p_material_id;
  return 'EXCLUIDO';
end;
$$;
revoke all on function public.remove_material(uuid, text) from public, anon;
grant execute on function public.remove_material(uuid, text) to authenticated;

-- update_stock_movement: corpo idêntico ao de 20261209000014_manage_stock_history.sql; só a checagem de permissão mudou.
create or replace function public.update_stock_movement(
  p_movement_id bigint, p_quantity numeric, p_reason text, p_reference text default null)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.stock_movements%rowtype;
begin
  if not private.can_manage_records() then
    raise exception 'Somente administradores podem editar lançamentos.' using errcode = '42501';
  end if;

  select * into m from public.stock_movements where id = p_movement_id for update;
  if not found then
    raise exception 'Lançamento não encontrado' using errcode = 'P0001';
  end if;
  if m.kind in ('ENTRADA', 'SAIDA') and coalesce(p_quantity, 0) <= 0 then
    raise exception 'A quantidade deve ser maior que zero.' using errcode = 'P0001';
  end if;
  if m.kind = 'AJUSTE' and coalesce(p_quantity, 0) = 0 then
    raise exception 'O ajuste não pode ser zero.' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Informe o motivo (mínimo 3 caracteres).' using errcode = 'P0001';
  end if;

  perform 1 from public.materials where id = m.material_id for update;
  perform set_config('app.stock_admin_material_id', m.material_id::text, true);
  update public.stock_movements
     set quantity = p_quantity,
         reason = trim(p_reason),
         reference = nullif(trim(coalesce(p_reference, '')), '')
   where id = p_movement_id;
  perform private.recalc_material_stock(m.material_id);
  perform set_config('app.stock_admin_material_id', '', true);

  return (select current_stock from public.materials where id = m.material_id);
end;
$$;
revoke all on function public.update_stock_movement(bigint, numeric, text, text) from public, anon;
grant execute on function public.update_stock_movement(bigint, numeric, text, text) to authenticated;

-- delete_stock_movement: corpo idêntico ao de 20261209000014_manage_stock_history.sql; só a checagem de permissão mudou.
create or replace function public.delete_stock_movement(p_movement_id bigint)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_material uuid;
begin
  if not private.can_manage_records() then
    raise exception 'Somente administradores podem excluir lançamentos.' using errcode = '42501';
  end if;

  select material_id into v_material from public.stock_movements where id = p_movement_id;
  if not found then
    raise exception 'Lançamento não encontrado' using errcode = 'P0001';
  end if;

  perform 1 from public.materials where id = v_material for update;
  perform set_config('app.stock_admin_material_id', v_material::text, true);
  delete from public.stock_movements where id = p_movement_id;
  perform private.recalc_material_stock(v_material);
  perform set_config('app.stock_admin_material_id', '', true);

  return (select current_stock from public.materials where id = v_material);
end;
$$;
revoke all on function public.delete_stock_movement(bigint) from public, anon;
grant execute on function public.delete_stock_movement(bigint) to authenticated;

-- purge_audit_logs: corpo idêntico ao de 20261209000015_manage_audit_logs.sql; só a checagem de permissão mudou.
create or replace function public.purge_audit_logs(
  p_ids      bigint[]    default null,
  p_resource text        default null,
  p_actor    text        default null,
  p_from     timestamptz default null,
  p_to       timestamptz default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.can_manage_records() then
    raise exception 'Apenas administradores podem excluir registros da auditoria.' using errcode = '42501';
  end if;

  if p_ids is null and p_resource is null and nullif(trim(p_actor), '') is null
     and p_from is null and p_to is null then
    raise exception 'Escolha os registros ou aplique um filtro antes de excluir.' using errcode = '22023';
  end if;

  perform set_config('app.audit_purge', 'on', true);

  delete from public.audit_logs a
   where (p_ids is null or a.id = any (p_ids))
     and (p_resource is null or a.resource_type = p_resource)
     and (nullif(trim(p_actor), '') is null or a.actor_email ilike '%' || trim(p_actor) || '%')
     and (p_from is null or a.occurred_at >= p_from)
     and (p_to is null or a.occurred_at <= p_to);
  get diagnostics v_count = row_count;

  perform set_config('app.audit_purge', '', true);

  perform private.write_audit(
    'audit_purge', 'audit_logs', null, null, null,
    jsonb_build_object(
      'excluidos', v_count,
      'ids', to_jsonb(p_ids),
      'filtro', jsonb_strip_nulls(jsonb_build_object(
        'recurso', p_resource, 'ator', nullif(trim(p_actor), ''), 'de', p_from, 'ate', p_to))
    )
  );

  return v_count;
end;
$$;

revoke all on function public.purge_audit_logs(bigint[], text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.purge_audit_logs(bigint[], text, text, timestamptz, timestamptz) to authenticated;

-- admin_delete_records: corpo idêntico ao de 20261209000016_admin_delete_records.sql; só a checagem de permissão mudou.
create or replace function public.admin_delete_records(p_table text, p_ids text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed constant text[] := array[
    'customers', 'sales_orders', 'production_orders', 'materials', 'stock_requests', 'tooling',
    'customer_machines', 'maintenance_orders', 'departments', 'job_functions', 'payroll_payments',
    'expenses', 'production_cost_entries', 'equipment', 'invitations', 'machine_models'];
  v_count integer := 0;
  v_id text;
  v_ref text;
begin
  if not private.can_manage_records() then
    raise exception 'Apenas administradores podem excluir registros.' using errcode = '42501';
  end if;
  if not (p_table = any (v_allowed)) then
    raise exception 'Exclusão em lote não disponível para "%".', p_table using errcode = '22023';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    raise exception 'Selecione ao menos um registro.' using errcode = '22023';
  end if;

  if p_table = 'materials' then
    -- Materiais: mesma regra da lixeira da tela (apaga também o histórico).
    foreach v_id in array p_ids loop
      perform public.remove_material(v_id::uuid, 'EXCLUIR');
      v_count := v_count + 1;
    end loop;
  else
    perform set_config('app.admin_delete', 'on', true);
    begin
      execute format('delete from public.%I where id::text = any ($1)', p_table) using p_ids;
      get diagnostics v_count = row_count;
    exception when foreign_key_violation then
      get stacked diagnostics v_ref = table_name;
      raise exception 'Não dá para excluir: há registros ligados em "%". Exclua ou altere esses registros antes.',
        private.table_label(v_ref) using errcode = 'P0001';
    end;
    perform set_config('app.admin_delete', '', true);
  end if;

  perform private.write_audit('admin_delete', p_table, null, null, null,
    jsonb_build_object('excluidos', v_count, 'ids', to_jsonb(p_ids)));
  return v_count;
end;
$$;

revoke all on function public.admin_delete_records(text, text[]) from public, anon;
grant execute on function public.admin_delete_records(text, text[]) to authenticated;


-- finalize_invitation: corpo idêntico ao de 20261104000003_invitations.sql;
-- só passa a copiar a marcação de chefe do convite para o perfil.
create or replace function public.finalize_invitation(p_invitation_id uuid, p_user_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv     public.invitations;
  v_profile public.profiles;
  v_manual  boolean := coalesce((private.get_setting('security.require_manual_approval'))::boolean, true);
begin
  select * into v_inv from public.invitations
   where id = p_invitation_id and status = 'ACCEPTED' and accepted_user_id is null
   for update;

  if v_inv.id is null then
    raise exception 'Convite inválido para finalização' using errcode = 'P0001';
  end if;

  perform set_config('app.actor_id', p_user_id::text, true);

  insert into public.profiles (id, email, full_name, role, customer_id, status, approved_at, approved_by,
                               is_sector_lead)
  values (
    p_user_id, lower(v_inv.email), v_inv.full_name, v_inv.role, v_inv.customer_id,
    case when v_manual then 'PENDING'::public.user_status else 'ACTIVE'::public.user_status end,
    case when v_manual then null else now() end,
    case when v_manual then null else v_inv.invited_by end,
    v_inv.is_sector_lead and v_inv.role <> 'cliente'
  )
  returning * into v_profile;

  update public.invitations set accepted_user_id = p_user_id where id = p_invitation_id;

  perform private.write_audit('invite.accept', 'invitations', v_inv.id::text, null,
            jsonb_build_object('user_id', p_user_id, 'initial_status', v_profile.status),
            '{}'::jsonb, 'edge');
  return v_profile;
end;
$$;

revoke all on function public.finalize_invitation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finalize_invitation(uuid, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Marcar/desmarcar chefe do setor (somente service_role; a Edge Function
-- admin-users valida a permissão users.manage do chamador antes de invocar)
-- -----------------------------------------------------------------------------
create or replace function public.set_sector_lead(p_actor uuid, p_user uuid, p_lead boolean)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.profiles;
  v_after  public.profiles;
begin
  perform set_config('app.actor_id', p_actor::text, true);

  if not exists (select 1 from public.profiles a join public.role_permissions rp on rp.role = a.role
                  where a.id = p_actor and a.status = 'ACTIVE' and rp.permission = 'users.manage') then
    raise exception 'Ator sem permissão users.manage' using errcode = '42501';
  end if;

  select * into v_before from public.profiles where id = p_user for update;
  if v_before.id is null then
    raise exception 'Usuário não encontrado' using errcode = 'P0002';
  end if;
  if v_before.status = 'ARCHIVED' then
    raise exception 'Usuário arquivado não pode ser chefe do setor' using errcode = 'P0001';
  end if;
  if v_before.role = 'cliente' and coalesce(p_lead, false) then
    raise exception 'Usuário do portal não pode ser chefe do setor' using errcode = 'P0001';
  end if;

  update public.profiles set is_sector_lead = coalesce(p_lead, false)
   where id = p_user
   returning * into v_after;

  perform private.write_audit('user.set_lead', 'profiles', p_user::text,
            jsonb_build_object('is_sector_lead', v_before.is_sector_lead),
            jsonb_build_object('is_sector_lead', v_after.is_sector_lead),
            '{}'::jsonb, 'edge');
  return v_after;
end;
$$;
revoke all on function public.set_sector_lead(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_sector_lead(uuid, uuid, boolean) to service_role;
