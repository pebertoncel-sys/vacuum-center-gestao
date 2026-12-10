-- =============================================================================
-- Migration 0009: RPCs (regras de negócio no servidor).
-- Toda RPC SECURITY DEFINER verifica a permissão explicitamente no início.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Sessão: perfil + permissões do usuário logado (usado pelo frontend para
-- montar menus e rotas). Retorna o status mesmo se não ACTIVE, para que a
-- interface explique "aguardando aprovação" / "conta suspensa".
-- -----------------------------------------------------------------------------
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
      'status', p.status, 'job_title', p.job_title, 'customer_id', p.customer_id
    ),
    'permissions', coalesce((
      select jsonb_agg(rp.permission order by rp.permission)
        from public.role_permissions rp
       where rp.role = p.role and p.status = 'ACTIVE'
    ), '[]'::jsonb),
    'session_idle_minutes', coalesce(private.get_setting('security.session_idle_minutes'), '30'::jsonb)
  )
  from public.profiles p
  where p.id = auth.uid();
$$;
revoke all on function public.get_my_access() from public, anon;
grant execute on function public.get_my_access() to authenticated, service_role;

-- Lista enxuta de colaboradores ativos (para selecionar responsável/técnico)
create or replace function public.list_staff(p_roles public.app_role[] default null)
returns table (id uuid, full_name text, role public.app_role)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('production.write') or private.has_permission('maintenance.write')
          or private.has_permission('users.read')) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.role from public.profiles p
     where p.status = 'ACTIVE' and p.role <> 'cliente'
       and (p_roles is null or p.role = any (p_roles))
     order by p.full_name;
end;
$$;
revoke all on function public.list_staff(public.app_role[]) from public, anon;
grant execute on function public.list_staff(public.app_role[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Gestão de usuários (somente service_role; a Edge Function admin-users
-- valida a permissão users.manage do chamador antes de invocar)
-- Transições válidas:
--   approve     PENDING            -> ACTIVE
--   suspend     ACTIVE             -> SUSPENDED
--   reactivate  SUSPENDED          -> ACTIVE
--   archive     PENDING|ACTIVE|SUSPENDED -> ARCHIVED   (reversível)
--   restore     ARCHIVED           -> ACTIVE
--   change_role (qualquer status exceto ARCHIVED)
-- -----------------------------------------------------------------------------
create or replace function public.admin_apply_user_change(
  p_actor  uuid,
  p_user   uuid,
  p_action text,
  p_role   public.app_role default null,
  p_reason text default null,
  p_customer_id uuid default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.profiles;
  v_after  public.profiles;
  v_target public.user_status;
  v_active_admins int;
begin
  perform set_config('app.actor_id', p_actor::text, true);

  if not exists (select 1 from public.profiles a join public.role_permissions rp on rp.role = a.role
                  where a.id = p_actor and a.status = 'ACTIVE' and rp.permission = 'users.manage') then
    raise exception 'Ator sem permissão users.manage' using errcode = '42501';
  end if;

  if p_actor = p_user then
    raise exception 'Você não pode alterar o próprio acesso' using errcode = 'P0001';
  end if;

  select * into v_before from public.profiles where id = p_user for update;
  if v_before.id is null then
    raise exception 'Usuário não encontrado' using errcode = 'P0002';
  end if;

  v_target := case p_action
    when 'approve'    then case when v_before.status = 'PENDING'   then 'ACTIVE'    end
    when 'suspend'    then case when v_before.status = 'ACTIVE'    then 'SUSPENDED' end
    when 'reactivate' then case when v_before.status = 'SUSPENDED' then 'ACTIVE'    end
    when 'archive'    then case when v_before.status <> 'ARCHIVED' then 'ARCHIVED'  end
    when 'restore'    then case when v_before.status = 'ARCHIVED'  then 'ACTIVE'    end
    when 'change_role' then case when v_before.status <> 'ARCHIVED' then v_before.status::text end
  end::public.user_status;

  if v_target is null then
    raise exception 'Ação "%" não permitida para usuário com status %', p_action, v_before.status
      using errcode = 'P0001';
  end if;

  if p_action in ('suspend', 'archive') and length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Informe o motivo (mínimo 5 caracteres)' using errcode = 'P0001';
  end if;

  -- Nunca deixar o sistema sem administrador ativo
  if v_before.role = 'admin' and v_before.status = 'ACTIVE'
     and (v_target <> 'ACTIVE' or (p_action = 'change_role' and p_role <> 'admin')) then
    select count(*) into v_active_admins from public.profiles where role = 'admin' and status = 'ACTIVE';
    if v_active_admins <= 1 then
      raise exception 'Não é possível remover o último administrador ativo' using errcode = 'P0001';
    end if;
  end if;

  if p_action = 'change_role' then
    if p_role is null then
      raise exception 'Informe o novo papel' using errcode = 'P0001';
    end if;
    if p_role = 'cliente' and coalesce(p_customer_id, v_before.customer_id) is null then
      raise exception 'Usuário do portal precisa estar vinculado a um cliente' using errcode = 'P0001';
    end if;
    update public.profiles
       set role = p_role,
           customer_id = case when p_role = 'cliente' then coalesce(p_customer_id, customer_id) else null end
     where id = p_user
     returning * into v_after;
  else
    update public.profiles
       set status            = v_target,
           status_reason     = p_reason,
           status_changed_at = now(),
           approved_by       = case when p_action = 'approve' then p_actor else approved_by end,
           approved_at       = case when p_action = 'approve' then now()   else approved_at end,
           archived_by       = case when p_action = 'archive' then p_actor
                                    when p_action = 'restore' then null else archived_by end,
           archived_at       = case when p_action = 'archive' then now()
                                    when p_action = 'restore' then null else archived_at end
     where id = p_user
     returning * into v_after;
  end if;

  perform private.write_audit('user.' || p_action, 'profiles', p_user::text,
            jsonb_build_object('status', v_before.status, 'role', v_before.role),
            jsonb_build_object('status', v_after.status,  'role', v_after.role),
            jsonb_build_object('reason', p_reason), 'edge');
  return v_after;
end;
$$;
revoke all on function public.admin_apply_user_change(uuid, uuid, text, public.app_role, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_apply_user_change(uuid, uuid, text, public.app_role, text, uuid) to service_role;

-- Criação/registro de convites (service_role)
create or replace function public.create_invitation(
  p_actor uuid, p_email text, p_full_name text, p_role public.app_role,
  p_customer_id uuid, p_token_hash text
)
returns public.invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv     public.invitations;
  v_ttl     int := coalesce((private.get_setting('security.invite_ttl_hours'))::int, 72);
  v_domains jsonb := coalesce(private.get_setting('security.allowed_email_domains'), '[]'::jsonb);
  v_domain  text := lower(split_part(p_email, '@', 2));
begin
  perform set_config('app.actor_id', p_actor::text, true);

  if not exists (select 1 from public.profiles a join public.role_permissions rp on rp.role = a.role
                  where a.id = p_actor and a.status = 'ACTIVE' and rp.permission = 'users.manage') then
    raise exception 'Ator sem permissão users.manage' using errcode = '42501';
  end if;

  -- Usuários internos precisam de e-mail corporativo (clientes do portal não)
  if p_role <> 'cliente' and jsonb_array_length(v_domains) > 0
     and not (v_domains ? v_domain) then
    raise exception 'Use um e-mail corporativo (%)', (select string_agg(x, ', ') from jsonb_array_elements_text(v_domains) x)
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.profiles where lower(email) = lower(p_email)) then
    raise exception 'Já existe um usuário com este e-mail' using errcode = '23505';
  end if;

  -- Expira convites abertos vencidos para liberar o índice único
  update public.invitations set status = 'EXPIRED'
   where lower(email) = lower(p_email) and status in ('PENDING','SENT','FAILED') and expires_at <= now();

  insert into public.invitations (email, full_name, role, customer_id, token_hash, expires_at, invited_by)
  values (lower(trim(p_email)), trim(p_full_name), p_role,
          case when p_role = 'cliente' then p_customer_id end,
          p_token_hash, now() + make_interval(hours => v_ttl), p_actor)
  returning * into v_inv;

  return v_inv;
end;
$$;

create or replace function public.mark_invitation_sent(p_invitation_id uuid, p_ok boolean, p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.invitations
     set status = case when p_ok then 'SENT'::public.invite_status else 'FAILED'::public.invite_status end,
         sent_at = case when p_ok then now() else sent_at end,
         send_error = case when p_ok then null else left(p_error, 500) end
   where id = p_invitation_id and status in ('PENDING', 'SENT', 'FAILED');
$$;

-- Reenvio: gera novo token (o anterior deixa de valer) e renova a validade
create or replace function public.rotate_invitation_token(p_actor uuid, p_invitation_id uuid, p_token_hash text)
returns public.invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
  v_ttl int := coalesce((private.get_setting('security.invite_ttl_hours'))::int, 72);
begin
  perform set_config('app.actor_id', p_actor::text, true);
  update public.invitations
     set token_hash = p_token_hash, status = 'PENDING', expires_at = now() + make_interval(hours => v_ttl),
         send_error = null
   where id = p_invitation_id and status in ('PENDING', 'SENT', 'FAILED', 'EXPIRED')
     and not exists (select 1 from public.invitations o
                      where lower(o.email) = lower(invitations.email) and o.id <> p_invitation_id
                        and o.status in ('PENDING','SENT','FAILED'))
  returning * into v_inv;
  if v_inv.id is null then
    raise exception 'Convite não pode ser reenviado' using errcode = 'P0001';
  end if;
  return v_inv;
end;
$$;

create or replace function public.revoke_invitation(p_actor uuid, p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.actor_id', p_actor::text, true);
  update public.invitations
     set status = 'REVOKED', revoked_at = now(), revoked_by = p_actor
   where id = p_invitation_id and status in ('PENDING', 'SENT', 'FAILED');
  if not found then
    raise exception 'Convite não está em aberto' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.create_invitation(uuid, text, text, public.app_role, uuid, text) from public, anon, authenticated;
revoke all on function public.mark_invitation_sent(uuid, boolean, text)       from public, anon, authenticated;
revoke all on function public.rotate_invitation_token(uuid, uuid, text)       from public, anon, authenticated;
revoke all on function public.revoke_invitation(uuid, uuid)                   from public, anon, authenticated;
grant execute on function public.create_invitation(uuid, text, text, public.app_role, uuid, text) to service_role;
grant execute on function public.mark_invitation_sent(uuid, boolean, text)       to service_role;
grant execute on function public.rotate_invitation_token(uuid, uuid, text)       to service_role;
grant execute on function public.revoke_invitation(uuid, uuid)                   to service_role;

-- updated_by automático nas configurações
create or replace function private.set_settings_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := private.current_actor();
  return new;
end;
$$;
create trigger trg_settings_actor before update on public.system_settings
  for each row execute function private.set_settings_actor();

-- -----------------------------------------------------------------------------
-- Produção
-- -----------------------------------------------------------------------------
create or replace function public.list_production_orders(p_status public.production_status[] default null)
returns table (
  id uuid, code text, title text, status public.production_status, priority smallint,
  planned_start date, due_date date, started_at timestamptz, completed_at timestamptz,
  sales_order_code text, customer_name text, model_name text,
  stages_total int, stages_done int, current_stage text, is_late boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('production.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
  select po.id, po.code, po.title, po.status, po.priority, po.planned_start, po.due_date,
         po.started_at, po.completed_at, so.code, c.name, mm.name,
         (select count(*)::int from public.production_stages s where s.production_order_id = po.id),
         (select count(*)::int from public.production_stages s where s.production_order_id = po.id and s.status = 'CONCLUIDA'),
         (select s.name from public.production_stages s
           where s.production_order_id = po.id and s.status <> 'CONCLUIDA'
           order by s.sequence limit 1),
         (po.due_date is not null and po.due_date < current_date and po.status not in ('CONCLUIDA','CANCELADA'))
    from public.production_orders po
    left join public.sales_orders so  on so.id = po.sales_order_id
    left join public.customers c      on c.id = so.customer_id
    left join public.machine_models mm on mm.id = po.machine_model_id
   where p_status is null or po.status = any (p_status)
   order by po.priority, po.due_date nulls last, po.created_at;
end;
$$;
revoke all on function public.list_production_orders(public.production_status[]) from public, anon;
grant execute on function public.list_production_orders(public.production_status[]) to authenticated;

-- Avanço de etapa com regras de sequência e sincronização de status
create or replace function public.advance_stage(
  p_stage_id uuid,
  p_status   public.stage_status,
  p_note     text default null,
  p_responsible uuid default null
)
returns public.production_stages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage public.production_stages;
  v_po    public.production_orders;
  v_open  int;
  v_total int;
  v_done  int;
  v_from  public.stage_status;
begin
  if not private.has_permission('production.write') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  select * into v_stage from public.production_stages where id = p_stage_id for update;
  if v_stage.id is null then
    raise exception 'Etapa não encontrada' using errcode = 'P0002';
  end if;

  select * into v_po from public.production_orders where id = v_stage.production_order_id for update;
  if v_po.status in ('CONCLUIDA', 'CANCELADA') then
    raise exception 'Ordem % está %', v_po.code, v_po.status using errcode = 'P0001';
  end if;

  if v_stage.status = p_status then
    raise exception 'A etapa já está %', p_status using errcode = 'P0001';
  end if;

  if p_status = 'BLOQUEADA' and length(coalesce(trim(p_note), '')) < 5 then
    raise exception 'Informe o motivo do bloqueio' using errcode = 'P0001';
  end if;

  -- Só inicia/conclui se todas as etapas anteriores estiverem concluídas
  if p_status in ('EM_ANDAMENTO', 'CONCLUIDA') then
    select count(*) into v_open from public.production_stages
     where production_order_id = v_stage.production_order_id
       and sequence < v_stage.sequence and status <> 'CONCLUIDA';
    if v_open > 0 then
      raise exception 'Conclua as etapas anteriores antes de avançar esta' using errcode = 'P0001';
    end if;
  end if;

  v_from := v_stage.status;

  update public.production_stages
     set status = p_status,
         notes = coalesce(p_note, notes),
         responsible_id = coalesce(p_responsible, responsible_id, auth.uid()),
         started_at = case when p_status in ('EM_ANDAMENTO','CONCLUIDA') then coalesce(started_at, now())
                           when p_status = 'PENDENTE' then null else started_at end,
         completed_at = case when p_status = 'CONCLUIDA' then now() else null end
   where id = p_stage_id
   returning * into v_stage;

  insert into public.stage_events (stage_id, production_order_id, from_status, to_status, note, actor_id)
  values (v_stage.id, v_stage.production_order_id,
          v_from, p_status, p_note, auth.uid());

  -- Sincroniza ordem de produção
  select count(*), count(*) filter (where status = 'CONCLUIDA')
    into v_total, v_done
    from public.production_stages where production_order_id = v_po.id;

  if v_total > 0 and v_total = v_done then
    update public.production_orders set status = 'CONCLUIDA', completed_at = now() where id = v_po.id;
  elsif exists (select 1 from public.production_stages
                 where production_order_id = v_po.id and status = 'BLOQUEADA') then
    update public.production_orders set status = 'PAUSADA', started_at = coalesce(started_at, now()) where id = v_po.id;
  elsif v_done > 0 or p_status = 'EM_ANDAMENTO' then
    update public.production_orders set status = 'EM_ANDAMENTO', started_at = coalesce(started_at, now()), completed_at = null
     where id = v_po.id;
  end if;

  -- Sincroniza pedido de venda vinculado
  if v_po.sales_order_id is not null then
    if not exists (select 1 from public.production_orders
                    where sales_order_id = v_po.sales_order_id and status not in ('CONCLUIDA','CANCELADA')) then
      update public.sales_orders set status = 'PRONTO'
       where id = v_po.sales_order_id and status in ('CONFIRMADO','EM_PRODUCAO');
    else
      update public.sales_orders set status = 'EM_PRODUCAO'
       where id = v_po.sales_order_id and status in ('CONFIRMADO','PRONTO');
    end if;
  end if;

  return v_stage;
end;
$$;
revoke all on function public.advance_stage(uuid, public.stage_status, text, uuid) from public, anon;
grant execute on function public.advance_stage(uuid, public.stage_status, text, uuid) to authenticated;

-- Painel de equipamentos: métricas das últimas N horas
create or replace function public.equipment_overview(p_hours int default 24)
returns table (
  equipment_id uuid, tag text, name text, kind public.equipment_kind, status public.equipment_status,
  location text, last_reading_at timestamptz, readings int, avg_cycles_per_min numeric,
  avg_heater_temp_c numeric, avg_vacuum_kpa numeric, units_produced bigint, units_rejected bigint,
  reject_rate_pct numeric, availability_pct numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('equipment.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if p_hours not between 1 and 720 then
    raise exception 'Janela deve estar entre 1 e 720 horas' using errcode = '22023';
  end if;
  return query
  select e.id, e.tag, e.name, e.kind, e.status, e.location, e.last_reading_at,
         count(r.id)::int,
         round(avg(r.cycles_per_min), 2),
         round(avg(r.heater_temp_c), 1),
         round(avg(r.vacuum_kpa), 1),
         coalesce(sum(r.units_produced), 0)::bigint,
         coalesce(sum(r.units_rejected), 0)::bigint,
         case when coalesce(sum(r.units_produced), 0) = 0 then null
              else round(100.0 * sum(r.units_rejected) / sum(r.units_produced), 2) end,
         case when count(r.id) = 0 then null
              else round(100.0 * count(r.id) filter (where r.status = 'OPERANDO') / count(r.id), 1) end
    from public.equipment e
    left join public.equipment_readings r
           on r.equipment_id = e.id and r.recorded_at >= now() - make_interval(hours => p_hours)
   group by e.id
   order by e.tag;
end;
$$;
revoke all on function public.equipment_overview(int) from public, anon;
grant execute on function public.equipment_overview(int) to authenticated;

-- Ingestão de leituras por dispositivo (service_role; Edge Function ingest-readings)
create or replace function public.ingest_equipment_reading(
  p_key_hash text, p_recorded_at timestamptz, p_status public.equipment_status,
  p_cycles numeric, p_temp numeric, p_vacuum numeric, p_produced int, p_rejected int
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.equipment_devices;
  v_id bigint;
begin
  select * into v_device from public.equipment_devices where key_hash = p_key_hash and active;
  if v_device.id is null then
    raise exception 'Dispositivo não autorizado' using errcode = '42501';
  end if;
  if p_recorded_at > now() + interval '5 minutes' then
    raise exception 'recorded_at no futuro' using errcode = '22023';
  end if;
  insert into public.equipment_readings (equipment_id, recorded_at, status, cycles_per_min, heater_temp_c,
                                         vacuum_kpa, units_produced, units_rejected, source, created_by)
  values (v_device.equipment_id, coalesce(p_recorded_at, now()), p_status, p_cycles, p_temp, p_vacuum,
          coalesce(p_produced, 0), coalesce(p_rejected, 0), 'integracao', null)
  returning id into v_id;
  update public.equipment_devices set last_seen_at = now() where id = v_device.id;
  return v_id;
end;
$$;
revoke all on function public.ingest_equipment_reading(text, timestamptz, public.equipment_status, numeric, numeric, numeric, int, int) from public, anon, authenticated;
grant execute on function public.ingest_equipment_reading(text, timestamptz, public.equipment_status, numeric, numeric, numeric, int, int) to service_role;

-- -----------------------------------------------------------------------------
-- Vendas → Produção: libera um item do pedido criando a OP vinculada
-- -----------------------------------------------------------------------------
create or replace function public.release_item_to_production(p_item_id uuid, p_due_date date default null, p_priority smallint default 2)
returns public.production_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item  public.sales_order_items;
  v_order public.sales_orders;
  v_po    public.production_orders;
begin
  if not private.has_permission('orders.write') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  select * into v_item from public.sales_order_items where id = p_item_id for update;
  if v_item.id is null then
    raise exception 'Item não encontrado' using errcode = 'P0002';
  end if;
  select * into v_order from public.sales_orders where id = v_item.sales_order_id for update;

  if v_order.status not in ('CONFIRMADO', 'EM_PRODUCAO') then
    raise exception 'Confirme o pedido antes de liberar para produção' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.production_orders where sales_order_item_id = p_item_id and status <> 'CANCELADA') then
    raise exception 'Este item já possui ordem de produção' using errcode = 'P0001';
  end if;

  insert into public.production_orders (title, sales_order_id, sales_order_item_id, machine_model_id,
                                        priority, due_date, created_by)
  values (v_item.description || case when v_item.quantity > 1 then ' (x' || v_item.quantity || ')' else '' end,
          v_order.id, v_item.id, v_item.machine_model_id, p_priority,
          coalesce(p_due_date, v_order.expected_delivery), auth.uid())
  returning * into v_po;

  update public.sales_orders set status = 'EM_PRODUCAO' where id = v_order.id and status = 'CONFIRMADO';
  return v_po;
end;
$$;
revoke all on function public.release_item_to_production(uuid, date, smallint) from public, anon;
grant execute on function public.release_item_to_production(uuid, date, smallint) to authenticated;

-- Progresso de um pedido (uso interno de Vendas e do Portal do Pedido).
-- Expõe apenas dados apropriados ao cliente (sem observações internas).
create or replace function public.order_progress(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.sales_orders;
begin
  select * into v_order from public.sales_orders where id = p_order_id;

  if v_order.id is null
     or not (private.has_permission('orders.read')
             or (private.has_permission('portal.read') and v_order.customer_id = private.current_customer_id())) then
    -- Mesma resposta para "não existe" e "sem acesso" (evita enumeração)
    raise exception 'Pedido não encontrado' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id', v_order.id,
    'code', v_order.code,
    'status', v_order.status,
    'order_date', v_order.order_date,
    'expected_delivery', v_order.expected_delivery,
    'customer_name', (select name from public.customers where id = v_order.customer_id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id,
               'description', i.description,
               'quantity', i.quantity,
               'model', mm.name,
               'production', case when po.id is null then null else jsonb_build_object(
                  'code', po.code, 'status', po.status, 'due_date', po.due_date,
                  'stages', (select jsonb_agg(jsonb_build_object(
                                'sequence', s.sequence, 'name', s.name, 'status', s.status,
                                'completed_at', s.completed_at) order by s.sequence)
                               from public.production_stages s where s.production_order_id = po.id)
               ) end
             ) order by i.created_at)
        from public.sales_order_items i
        left join public.machine_models mm on mm.id = i.machine_model_id
        left join lateral (select * from public.production_orders x
                            where x.sales_order_item_id = i.id and x.status <> 'CANCELADA'
                            order by x.created_at desc limit 1) po on true
       where i.sales_order_id = v_order.id
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.order_progress(uuid) from public, anon;
grant execute on function public.order_progress(uuid) to authenticated;

-- Lista de pedidos do cliente logado (Portal)
create or replace function public.portal_list_orders()
returns table (id uuid, code text, status public.sales_order_status, order_date date, expected_delivery date, items int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer uuid := private.current_customer_id();
begin
  if not private.has_permission('portal.read') or v_customer is null then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
    select so.id, so.code, so.status, so.order_date, so.expected_delivery,
           (select count(*)::int from public.sales_order_items i where i.sales_order_id = so.id)
      from public.sales_orders so
     where so.customer_id = v_customer and so.status <> 'RASCUNHO'
     order by so.order_date desc;
end;
$$;
revoke all on function public.portal_list_orders() from public, anon;
grant execute on function public.portal_list_orders() to authenticated;

-- -----------------------------------------------------------------------------
-- Painel inicial: cada bloco só é preenchido se o usuário tiver permissão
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

  if private.has_permission('users.read') then
    v := v || jsonb_build_object('users', jsonb_build_object(
      'pending',     (select count(*) from public.profiles where status = 'PENDING'),
      'active',      (select count(*) from public.profiles where status = 'ACTIVE'),
      'open_invites',(select count(*) from public.invitations where status in ('PENDING','SENT','FAILED') and expires_at > now())
    ));
  end if;

  return v;
end;
$$;
revoke all on function public.dashboard_summary() from public, anon;
grant execute on function public.dashboard_summary() to authenticated;
