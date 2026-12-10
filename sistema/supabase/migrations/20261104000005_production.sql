-- =============================================================================
-- Migration 0005: ordens de produção, etapas, histórico de avanço e
-- monitoramento de equipamentos (termoformadoras e seladoras de blister).
-- =============================================================================

create sequence public.production_order_seq;

create table public.production_orders (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique
                         default ('OP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.production_order_seq')::text, 5, '0')),
  title                text not null,
  sales_order_id       uuid references public.sales_orders (id),
  sales_order_item_id  uuid references public.sales_order_items (id),
  machine_model_id     uuid references public.machine_models (id),
  status               public.production_status not null default 'PLANEJADA',
  priority             smallint not null default 2 check (priority between 1 and 3), -- 1 alta, 2 normal, 3 baixa
  planned_start        date,
  due_date             date,
  started_at           timestamptz,
  completed_at         timestamptz,
  notes                text,
  created_by           uuid references public.profiles (id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index idx_po_status   on public.production_orders (status, due_date);
create index idx_po_sales    on public.production_orders (sales_order_id);
create trigger trg_po_updated before update on public.production_orders
  for each row execute function private.set_updated_at();

create table public.production_stages (
  id                    uuid primary key default gen_random_uuid(),
  production_order_id   uuid not null references public.production_orders (id) on delete cascade,
  sequence              smallint not null check (sequence > 0),
  name                  text not null,
  status                public.stage_status not null default 'PENDENTE',
  responsible_id        uuid references public.profiles (id),
  started_at            timestamptz,
  completed_at          timestamptz,
  notes                 text,
  updated_at            timestamptz not null default now(),
  unique (production_order_id, sequence)
);
create trigger trg_stages_updated before update on public.production_stages
  for each row execute function private.set_updated_at();

-- Histórico de avanço (somente inserção, via RPC advance_stage)
create table public.stage_events (
  id                    bigint generated always as identity primary key,
  stage_id              uuid not null references public.production_stages (id) on delete cascade,
  production_order_id   uuid not null references public.production_orders (id) on delete cascade,
  from_status           public.stage_status,
  to_status             public.stage_status not null,
  note                  text,
  actor_id              uuid references public.profiles (id),
  created_at            timestamptz not null default now()
);
create index idx_stage_events_po on public.stage_events (production_order_id, created_at desc);

-- Roteiro padrão de fabricação (editável em system_settings)
insert into public.system_settings (key, value, description) values
  ('production.default_stages',
   '["Engenharia e projeto", "Corte e usinagem", "Caldeiraria e estrutura", "Montagem mecânica", "Montagem elétrica e automação", "Testes e try-out", "Inspeção de qualidade", "Embalagem e expedição"]',
   'Etapas criadas automaticamente para cada nova ordem de produção');

create or replace function private.create_default_stages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stages jsonb := coalesce(private.get_setting('production.default_stages'), '[]'::jsonb);
begin
  insert into public.production_stages (production_order_id, sequence, name)
  select new.id, s.ord::smallint, s.name
    from jsonb_array_elements_text(v_stages) with ordinality as s(name, ord);
  return new;
end;
$$;
create trigger trg_po_default_stages after insert on public.production_orders
  for each row execute function private.create_default_stages();

-- -----------------------------------------------------------------------------
-- Equipamentos monitorados e leituras operacionais
-- -----------------------------------------------------------------------------
create table public.equipment (
  id                uuid primary key default gen_random_uuid(),
  tag               text not null unique check (tag ~ '^[A-Z0-9\-]{2,20}$'),
  name              text not null,
  kind              public.equipment_kind not null,
  machine_model_id  uuid references public.machine_models (id),
  location          text,
  status            public.equipment_status not null default 'OFFLINE',
  last_reading_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger trg_equipment_updated before update on public.equipment
  for each row execute function private.set_updated_at();

create table public.equipment_readings (
  id               bigint generated always as identity primary key,
  equipment_id     uuid not null references public.equipment (id) on delete cascade,
  recorded_at      timestamptz not null default now(),
  status           public.equipment_status not null,
  cycles_per_min   numeric(6,2) check (cycles_per_min >= 0),
  heater_temp_c    numeric(6,2) check (heater_temp_c between -20 and 600),
  vacuum_kpa       numeric(6,2) check (vacuum_kpa between -101.4 and 0),   -- pressão manométrica
  units_produced   integer not null default 0 check (units_produced >= 0),
  units_rejected   integer not null default 0 check (units_rejected >= 0),
  source           text not null default 'manual' check (source in ('manual', 'integracao')),
  created_by       uuid references public.profiles (id) default auth.uid(),
  ingested_at      timestamptz not null default now(),
  constraint ck_rejects_le_produced check (units_rejected <= units_produced)
);
create index idx_readings_eq_time on public.equipment_readings (equipment_id, recorded_at desc);

-- Dispositivos/gateways autorizados a enviar leituras (Edge Function ingest)
create table public.equipment_devices (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  uuid not null references public.equipment (id) on delete cascade,
  label         text not null,
  key_hash      text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  active        boolean not null default true,
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now()
);

create or replace function private.sync_equipment_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.equipment e
     set status = new.status, last_reading_at = new.recorded_at
   where e.id = new.equipment_id
     and (e.last_reading_at is null or e.last_reading_at <= new.recorded_at);
  return null;
end;
$$;
create trigger trg_readings_sync after insert on public.equipment_readings
  for each row execute function private.sync_equipment_status();
