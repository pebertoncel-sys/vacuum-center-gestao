-- =============================================================================
-- Migration 0004: catálogo de máquinas (ficha técnica) e pedidos de venda
-- =============================================================================

create table public.machine_models (
  id                      uuid primary key default gen_random_uuid(),
  code                    text not null unique check (code ~ '^[A-Z0-9\-]{2,30}$'),
  name                    text not null,
  category                public.machine_category not null,
  forming_area_mm         text,                  -- ex.: "600 x 400"
  max_sheet_thickness_mm  numeric(6,2) check (max_sheet_thickness_mm > 0),
  nominal_cycles_per_min  numeric(6,2) check (nominal_cycles_per_min > 0),
  power_kw                numeric(7,2) check (power_kw > 0),
  voltage                 text,
  specs                   jsonb not null default '{}'::jsonb, -- atributos adicionais livres
  description             text,
  active                  boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create trigger trg_machine_models_updated before update on public.machine_models
  for each row execute function private.set_updated_at();

create sequence public.sales_order_seq;

create table public.sales_orders (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique
                       default ('PED-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.sales_order_seq')::text, 5, '0')),
  customer_id        uuid not null references public.customers (id),
  status             public.sales_order_status not null default 'RASCUNHO',
  order_date         date not null default current_date,
  expected_delivery  date,
  total_value        numeric(14,2) not null default 0 check (total_value >= 0),
  notes              text,                -- observações internas (não aparecem no portal)
  created_by         uuid references public.profiles (id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint ck_delivery_after_order check (expected_delivery is null or expected_delivery >= order_date)
);
create index idx_sales_orders_customer on public.sales_orders (customer_id);
create index idx_sales_orders_status   on public.sales_orders (status);
create trigger trg_sales_orders_updated before update on public.sales_orders
  for each row execute function private.set_updated_at();

create table public.sales_order_items (
  id                uuid primary key default gen_random_uuid(),
  sales_order_id    uuid not null references public.sales_orders (id) on delete cascade,
  machine_model_id  uuid references public.machine_models (id),
  description       text not null,
  quantity          integer not null check (quantity > 0),
  unit_price        numeric(14,2) not null default 0 check (unit_price >= 0),
  created_at        timestamptz not null default now()
);
create index idx_items_order on public.sales_order_items (sales_order_id);

-- Mantém total_value coerente com os itens
create or replace function private.recalc_order_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order uuid := coalesce(new.sales_order_id, old.sales_order_id);
begin
  update public.sales_orders so
     set total_value = coalesce((select sum(i.quantity * i.unit_price)
                                   from public.sales_order_items i
                                  where i.sales_order_id = v_order), 0)
   where so.id = v_order;
  return null;
end;
$$;
create trigger trg_items_total after insert or update or delete on public.sales_order_items
  for each row execute function private.recalc_order_total();
