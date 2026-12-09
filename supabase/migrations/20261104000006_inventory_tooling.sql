-- =============================================================================
-- Migration 0006: matérias-primas, componentes, peças de reposição,
-- movimentações de estoque (imutáveis) e moldes/ferramental.
-- =============================================================================

create table public.materials (
  id             uuid primary key default gen_random_uuid(),
  sku            text not null unique check (sku ~ '^[A-Z0-9\-\.]{2,30}$'),
  name           text not null,
  category       public.material_category not null,
  unit           text not null check (unit in ('un', 'kg', 'm', 'm2', 'l', 'cj', 'pc')),
  min_stock      numeric(14,3) not null default 0 check (min_stock >= 0),
  current_stock  numeric(14,3) not null default 0 check (current_stock >= 0),
  location       text,
  supplier       text,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index idx_materials_category on public.materials (category);
create trigger trg_materials_updated before update on public.materials
  for each row execute function private.set_updated_at();

create table public.stock_movements (
  id                   bigint generated always as identity primary key,
  material_id          uuid not null references public.materials (id),
  kind                 public.movement_kind not null,
  quantity             numeric(14,3) not null,
  balance_after        numeric(14,3),
  reason               text not null check (length(trim(reason)) >= 3),
  reference            text,                                   -- NF, OP, requisição...
  production_order_id  uuid references public.production_orders (id),
  created_by           uuid references public.profiles (id) default auth.uid(),
  created_at           timestamptz not null default now(),
  constraint ck_qty_sign check (
    (kind in ('ENTRADA', 'SAIDA') and quantity > 0) or (kind = 'AJUSTE' and quantity <> 0)
  )
);
create index idx_movements_material on public.stock_movements (material_id, created_at desc);

-- Atualiza o saldo de forma serializada (lock da linha) e impede saldo negativo.
create or replace function private.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current numeric(14,3);
  v_delta   numeric(14,3);
begin
  select current_stock into v_current
    from public.materials where id = new.material_id for update;

  if v_current is null then
    raise exception 'Material não encontrado' using errcode = 'P0001';
  end if;

  v_delta := case new.kind
               when 'ENTRADA' then new.quantity
               when 'SAIDA'   then -new.quantity
               else new.quantity           -- AJUSTE: delta com sinal
             end;

  if v_current + v_delta < 0 then
    raise exception 'Saldo insuficiente: disponível %, solicitado %', v_current, abs(v_delta)
      using errcode = 'P0001';
  end if;

  update public.materials set current_stock = v_current + v_delta where id = new.material_id;
  new.balance_after := v_current + v_delta;
  new.created_by := private.current_actor();   -- nunca confia no valor enviado pelo cliente
  return new;
end;
$$;
create trigger trg_apply_stock_movement before insert on public.stock_movements
  for each row execute function private.apply_stock_movement();

create or replace function private.movements_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Movimentações de estoque não podem ser alteradas; lance um AJUSTE' using errcode = 'P0001';
end;
$$;
create trigger trg_movements_immutable before update or delete on public.stock_movements
  for each row execute function private.movements_immutable();

-- Alertas de reposição (view com security_invoker: respeita a RLS de materials)
create view public.stock_alerts
with (security_invoker = true) as
select m.id, m.sku, m.name, m.category, m.unit, m.current_stock, m.min_stock, m.location, m.supplier,
       case when m.current_stock = 0 or m.current_stock <= m.min_stock * 0.5 then 'CRITICO'
            else 'BAIXO' end as severity,
       greatest(m.min_stock * 2 - m.current_stock, 0) as suggested_purchase
  from public.materials m
 where m.active
   and m.min_stock > 0
   and m.current_stock <= m.min_stock;

-- -----------------------------------------------------------------------------
-- Moldes e ferramental (próprios ou mantidos para clientes)
-- -----------------------------------------------------------------------------
create table public.tooling (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique check (code ~ '^[A-Z0-9\-]{2,30}$'),
  description          text not null,
  kind                 public.tool_kind not null,
  customer_id          uuid references public.customers (id),       -- nulo = ferramental próprio
  machine_model_id     uuid references public.machine_models (id),  -- máquina compatível
  status               public.tool_status not null default 'EM_FABRICACAO',
  location             text not null default 'Ferramentaria',
  material             text,
  cavities             smallint check (cavities > 0),
  last_maintenance_at  date,
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index idx_tooling_customer on public.tooling (customer_id);
create trigger trg_tooling_updated before update on public.tooling
  for each row execute function private.set_updated_at();

create table public.tooling_movements (
  id             bigint generated always as identity primary key,
  tooling_id     uuid not null references public.tooling (id) on delete cascade,
  from_location  text,
  to_location    text,
  from_status    public.tool_status,
  to_status      public.tool_status,
  note           text,
  actor_id       uuid references public.profiles (id),
  created_at     timestamptz not null default now()
);
create index idx_tooling_mov on public.tooling_movements (tooling_id, created_at desc);

create or replace function private.track_tooling_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.tooling_movements (tooling_id, to_location, to_status, note, actor_id)
    values (new.id, new.location, new.status, 'Cadastro', private.current_actor());
  elsif new.location is distinct from old.location or new.status is distinct from old.status then
    insert into public.tooling_movements (tooling_id, from_location, to_location, from_status, to_status, actor_id)
    values (new.id, old.location, new.location, old.status, new.status, private.current_actor());
  end if;
  return null;
end;
$$;
create trigger trg_tooling_movement after insert or update on public.tooling
  for each row execute function private.track_tooling_movement();
