-- =============================================================================
-- Migration 0014: administração do histórico de estoque.
--
--   reverse_stock_movement(id, motivo)   estorna um lançamento criando outro
--                                        contrário (inventory.write). O rastro
--                                        fica; cada lançamento só pode ser
--                                        estornado uma vez.
--   update_stock_movement(id, qtd, motivo, ref)   corrige um lançamento
--                                        (settings.manage = administrador).
--   delete_stock_movement(id)            apaga um lançamento (administrador).
--
-- Editar/excluir recalculam balance_after de todo o histórico do material e o
-- saldo atual; a operação é recusada se o saldo ficar negativo em algum ponto.
-- A imutabilidade de stock_movements continua valendo para todo o resto: só
-- estas funções liberam a alteração, por uma marca local à transação. Todas
-- as alterações ficam registradas em audit_logs pelos triggers de auditoria.
-- =============================================================================

alter table public.stock_movements
  add column reverses_id bigint references public.stock_movements (id) on delete set null;
create unique index uq_movements_reverses on public.stock_movements (reverses_id) where reverses_id is not null;

-- Libera UPDATE/DELETE só quando uma função administrativa marcou o material.
create or replace function private.movements_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.material_id::text in (
       coalesce(current_setting('app.purge_material_id', true), ''),
       coalesce(current_setting('app.stock_admin_material_id', true), '')) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'Movimentações de estoque não podem ser alteradas; lance um AJUSTE' using errcode = 'P0001';
end;
$$;

-- Recalcula o saldo após cada lançamento e o saldo atual do material.
create or replace function private.recalc_material_stock(p_material_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       record;
  v_saldo numeric(14,3) := 0;
begin
  for r in
    select id, kind, quantity, balance_after, created_at
      from public.stock_movements
     where material_id = p_material_id
     order by created_at, id
  loop
    v_saldo := v_saldo + case r.kind when 'SAIDA' then -r.quantity else r.quantity end;
    if v_saldo < 0 then
      raise exception 'Essa alteração deixaria o saldo negativo (%) a partir do lançamento de %.',
        replace(rtrim(rtrim(to_char(v_saldo, 'FM999999990.000'), '0'), '.'), '.', ','), to_char(r.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
        using errcode = 'P0001';
    end if;
    if r.balance_after is distinct from v_saldo then
      update public.stock_movements set balance_after = v_saldo where id = r.id;
    end if;
  end loop;

  update public.materials set current_stock = v_saldo
   where id = p_material_id and current_stock is distinct from v_saldo;
  return v_saldo;
end;
$$;
revoke all on function private.recalc_material_stock(uuid) from public, anon, authenticated;

-- Estorno: lançamento contrário, com rastro.
create or replace function public.reverse_stock_movement(p_movement_id bigint, p_reason text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  m     public.stock_movements%rowtype;
  v_id  bigint;
begin
  if not private.has_permission('inventory.write') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  select * into m from public.stock_movements where id = p_movement_id;
  if not found then
    raise exception 'Lançamento não encontrado' using errcode = 'P0001';
  end if;
  if m.reverses_id is not null then
    raise exception 'Este lançamento já é um estorno. Para desfazê-lo, um administrador pode excluí-lo.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.stock_movements where reverses_id = p_movement_id) then
    raise exception 'Este lançamento já foi estornado.' using errcode = 'P0001';
  end if;

  insert into public.stock_movements (material_id, kind, quantity, reason, reference, production_order_id, reverses_id)
  values (
    m.material_id,
    case m.kind when 'ENTRADA' then 'SAIDA'::public.movement_kind
                when 'SAIDA'   then 'ENTRADA'::public.movement_kind
                else 'AJUSTE'::public.movement_kind end,
    case m.kind when 'AJUSTE' then -m.quantity else m.quantity end,
    coalesce(nullif(trim(p_reason), ''), 'Estorno do lançamento #' || m.id),
    'EST-' || m.id,
    m.production_order_id,
    m.id
  )
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.reverse_stock_movement(bigint, text) from public, anon;
grant execute on function public.reverse_stock_movement(bigint, text) to authenticated;

-- Correção de lançamento (administrador).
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
  if not private.has_permission('settings.manage') then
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

-- Exclusão de lançamento (administrador).
create or replace function public.delete_stock_movement(p_movement_id bigint)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_material uuid;
begin
  if not private.has_permission('settings.manage') then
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
