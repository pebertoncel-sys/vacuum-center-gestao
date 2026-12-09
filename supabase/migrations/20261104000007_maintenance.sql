-- =============================================================================
-- Migration 0007: parque instalado (máquinas entregues a clientes) e
-- cronograma de manutenção preventiva/corretiva.
-- =============================================================================

create table public.customer_machines (
  id                        uuid primary key default gen_random_uuid(),
  serial_number             text not null unique,
  machine_model_id          uuid not null references public.machine_models (id),
  customer_id               uuid not null references public.customers (id),
  sales_order_id            uuid references public.sales_orders (id),
  installed_at              date,
  warranty_until            date,
  preventive_interval_days  integer not null default 180 check (preventive_interval_days between 15 and 730),
  site_location             text,
  active                    boolean not null default true,
  notes                     text,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
create index idx_cm_customer on public.customer_machines (customer_id);
create trigger trg_cm_updated before update on public.customer_machines
  for each row execute function private.set_updated_at();

create sequence public.maintenance_order_seq;

create table public.maintenance_orders (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique
                         default ('OS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.maintenance_order_seq')::text, 5, '0')),
  customer_machine_id  uuid not null references public.customer_machines (id),
  kind                 public.maintenance_kind not null,
  status               public.maintenance_status not null default 'AGENDADA',
  scheduled_for        timestamptz not null,
  technician_id        uuid references public.profiles (id),
  description          text not null,
  report               text,                -- laudo técnico ao concluir
  started_at           timestamptz,
  completed_at         timestamptz,
  created_by           uuid references public.profiles (id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint ck_report_on_completion check (status <> 'CONCLUIDA' or (report is not null and completed_at is not null))
);
create index idx_mo_schedule on public.maintenance_orders (status, scheduled_for);
create index idx_mo_machine  on public.maintenance_orders (customer_machine_id, scheduled_for desc);
create trigger trg_mo_updated before update on public.maintenance_orders
  for each row execute function private.set_updated_at();

-- Próxima preventiva sugerida por máquina instalada
create view public.preventive_due
with (security_invoker = true) as
select cm.id as customer_machine_id,
       cm.serial_number,
       c.name as customer_name,
       mm.name as model_name,
       last_prev.completed_at as last_preventive_at,
       (coalesce(last_prev.completed_at::date, cm.installed_at, cm.created_at::date)
          + cm.preventive_interval_days) as next_due_date,
       exists (select 1 from public.maintenance_orders mo
                where mo.customer_machine_id = cm.id
                  and mo.kind = 'PREVENTIVA'
                  and mo.status in ('AGENDADA', 'EM_EXECUCAO')) as already_scheduled
  from public.customer_machines cm
  join public.customers c       on c.id = cm.customer_id
  join public.machine_models mm on mm.id = cm.machine_model_id
  left join lateral (
        select mo.completed_at from public.maintenance_orders mo
         where mo.customer_machine_id = cm.id and mo.kind = 'PREVENTIVA' and mo.status = 'CONCLUIDA'
         order by mo.completed_at desc limit 1) last_prev on true
 where cm.active;
