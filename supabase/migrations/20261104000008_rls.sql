-- =============================================================================
-- Migration 0008: Row Level Security em TODAS as tabelas + privilégios por
-- coluna. A autorização é verificada no banco em cada requisição; o frontend
-- apenas esconde o que o usuário não pode usar.
--
-- Padrão: (select private.has_permission('x')) — o subselect faz o Postgres
-- avaliar a função uma vez por consulta (initPlan), e não uma vez por linha.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Habilita RLS (sem política = acesso negado)
-- -----------------------------------------------------------------------------
alter table public.customers          enable row level security;
alter table public.profiles           enable row level security;
alter table public.permissions        enable row level security;
alter table public.role_permissions   enable row level security;
alter table public.system_settings    enable row level security;
alter table public.audit_logs         enable row level security;
alter table public.invitations        enable row level security;
alter table public.machine_models     enable row level security;
alter table public.sales_orders       enable row level security;
alter table public.sales_order_items  enable row level security;
alter table public.production_orders  enable row level security;
alter table public.production_stages  enable row level security;
alter table public.stage_events       enable row level security;
alter table public.equipment          enable row level security;
alter table public.equipment_readings enable row level security;
alter table public.equipment_devices  enable row level security;
alter table public.materials          enable row level security;
alter table public.stock_movements    enable row level security;
alter table public.tooling            enable row level security;
alter table public.tooling_movements  enable row level security;
alter table public.customer_machines  enable row level security;
alter table public.maintenance_orders enable row level security;

-- O papel anon não acessa nenhuma tabela, exceto configurações públicas.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.system_settings to anon;

-- -----------------------------------------------------------------------------
-- Administração
-- -----------------------------------------------------------------------------
-- profiles: cada um vê o próprio; users.read vê o diretório. Escrita
-- administrativa só via Edge Function (service_role) + RPC auditada.
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.has_permission('users.read')));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) and status = 'ACTIVE')
  with check (id = (select auth.uid()));
revoke insert, update, delete, truncate on public.profiles from authenticated;
grant update (full_name, phone, job_title) on public.profiles to authenticated;

create policy permissions_select on public.permissions for select to authenticated
  using ((select private.has_permission('settings.manage')));
revoke insert, update, delete, truncate on public.permissions from authenticated;

create policy role_permissions_select on public.role_permissions for select to authenticated
  using ((select private.has_permission('settings.manage')));
create policy role_permissions_insert on public.role_permissions for insert to authenticated
  with check ((select private.has_permission('settings.manage')));
create policy role_permissions_delete on public.role_permissions for delete to authenticated
  using ((select private.has_permission('settings.manage')));
revoke update, truncate on public.role_permissions from authenticated;

create policy settings_select_public on public.system_settings for select to anon, authenticated
  using (is_public);
create policy settings_select_admin on public.system_settings for select to authenticated
  using ((select private.has_permission('settings.manage')));
create policy settings_update on public.system_settings for update to authenticated
  using ((select private.has_permission('settings.manage')))
  with check ((select private.has_permission('settings.manage')));
revoke insert, update, delete, truncate on public.system_settings from authenticated;
grant update (value) on public.system_settings to authenticated;

create policy audit_select on public.audit_logs for select to authenticated
  using ((select private.has_permission('audit.read')));
revoke insert, update, delete, truncate on public.audit_logs from authenticated;

-- invitations: leitura administrativa SEM a coluna token_hash
create policy invitations_select on public.invitations for select to authenticated
  using ((select private.has_permission('users.read')));
revoke all on public.invitations from authenticated;
grant select (id, email, full_name, role, customer_id, status, expires_at, sent_at, send_error,
              accepted_at, accepted_user_id, revoked_at, revoked_by, invited_by, created_at)
  on public.invitations to authenticated;

-- -----------------------------------------------------------------------------
-- Vendas
-- -----------------------------------------------------------------------------
create policy customers_select on public.customers for select to authenticated
  using (
    (select private.has_permission('orders.read'))
    or (select private.has_permission('maintenance.read'))
    or (select private.has_permission('molds.read'))
    or (select private.has_permission('users.read'))
    or id = (select private.current_customer_id())
  );
create policy customers_insert on public.customers for insert to authenticated
  with check ((select private.has_permission('orders.write')));
create policy customers_update on public.customers for update to authenticated
  using ((select private.has_permission('orders.write')))
  with check ((select private.has_permission('orders.write')));
revoke delete, truncate on public.customers from authenticated;

create policy machine_models_select on public.machine_models for select to authenticated
  using (
    (select private.has_permission('machines.read'))
    or (select private.has_permission('orders.read'))
    or (select private.has_permission('production.read'))
    or (select private.has_permission('molds.read'))
    or (select private.has_permission('equipment.read'))
  );
create policy machine_models_insert on public.machine_models for insert to authenticated
  with check ((select private.has_permission('machines.write')));
create policy machine_models_update on public.machine_models for update to authenticated
  using ((select private.has_permission('machines.write')))
  with check ((select private.has_permission('machines.write')));
revoke delete, truncate on public.machine_models from authenticated;

-- Pedidos: o cliente NÃO lê a tabela diretamente (há campos internos);
-- o Portal do Pedido usa a RPC portal_order_status.
create policy sales_orders_select on public.sales_orders for select to authenticated
  using ((select private.has_permission('orders.read')));
create policy sales_orders_insert on public.sales_orders for insert to authenticated
  with check ((select private.has_permission('orders.write')) and created_by = (select auth.uid()));
create policy sales_orders_update on public.sales_orders for update to authenticated
  using ((select private.has_permission('orders.write')))
  with check ((select private.has_permission('orders.write')));
create policy sales_orders_delete_draft on public.sales_orders for delete to authenticated
  using ((select private.has_permission('orders.write')) and status = 'RASCUNHO');
revoke update, truncate on public.sales_orders from authenticated;
grant update (customer_id, status, order_date, expected_delivery, notes) on public.sales_orders to authenticated;

create policy items_select on public.sales_order_items for select to authenticated
  using ((select private.has_permission('orders.read')));
create policy items_write on public.sales_order_items for all to authenticated
  using (
    (select private.has_permission('orders.write'))
    and exists (select 1 from public.sales_orders so
                 where so.id = sales_order_id and so.status in ('RASCUNHO', 'CONFIRMADO'))
  )
  with check (
    (select private.has_permission('orders.write'))
    and exists (select 1 from public.sales_orders so
                 where so.id = sales_order_id and so.status in ('RASCUNHO', 'CONFIRMADO'))
  );

-- -----------------------------------------------------------------------------
-- Produção
-- -----------------------------------------------------------------------------
create policy po_select on public.production_orders for select to authenticated
  using ((select private.has_permission('production.read')));
create policy po_insert on public.production_orders for insert to authenticated
  with check ((select private.has_permission('production.write')) and created_by = (select auth.uid()));
create policy po_update on public.production_orders for update to authenticated
  using ((select private.has_permission('production.write')))
  with check ((select private.has_permission('production.write')));
revoke delete, truncate on public.production_orders from authenticated;
revoke update on public.production_orders from authenticated;
grant update (title, priority, planned_start, due_date, notes, machine_model_id) on public.production_orders to authenticated;

create policy stages_select on public.production_stages for select to authenticated
  using ((select private.has_permission('production.read')));
create policy stages_insert on public.production_stages for insert to authenticated
  with check ((select private.has_permission('production.write')));
revoke update, delete, truncate on public.production_stages from authenticated; -- avanço via RPC advance_stage

create policy stage_events_select on public.stage_events for select to authenticated
  using ((select private.has_permission('production.read')));
revoke insert, update, delete, truncate on public.stage_events from authenticated;

create policy equipment_select on public.equipment for select to authenticated
  using ((select private.has_permission('equipment.read')));
create policy equipment_insert on public.equipment for insert to authenticated
  with check ((select private.has_permission('equipment.write')));
create policy equipment_update on public.equipment for update to authenticated
  using ((select private.has_permission('equipment.write')))
  with check ((select private.has_permission('equipment.write')));
revoke delete, truncate on public.equipment from authenticated;

create policy readings_select on public.equipment_readings for select to authenticated
  using ((select private.has_permission('equipment.read')));
create policy readings_insert_manual on public.equipment_readings for insert to authenticated
  with check ((select private.has_permission('equipment.write'))
              and source = 'manual' and created_by = (select auth.uid()));
revoke update, delete, truncate on public.equipment_readings from authenticated;

create policy devices_select on public.equipment_devices for select to authenticated
  using ((select private.has_permission('equipment.write')));
revoke all on public.equipment_devices from authenticated;
grant select (id, equipment_id, label, active, last_seen_at, created_at) on public.equipment_devices to authenticated;

-- -----------------------------------------------------------------------------
-- Estoque e Ferramental
-- -----------------------------------------------------------------------------
create policy materials_select on public.materials for select to authenticated
  using ((select private.has_permission('inventory.read')));
create policy materials_insert on public.materials for insert to authenticated
  with check ((select private.has_permission('inventory.write')) and current_stock = 0);
create policy materials_update on public.materials for update to authenticated
  using ((select private.has_permission('inventory.write')))
  with check ((select private.has_permission('inventory.write')));
revoke insert, update, delete, truncate on public.materials from authenticated;
grant insert (sku, name, category, unit, min_stock, location, supplier, active) on public.materials to authenticated;
grant update (name, category, unit, min_stock, location, supplier, active)      on public.materials to authenticated;
-- current_stock só muda pelo trigger de stock_movements

create policy movements_select on public.stock_movements for select to authenticated
  using ((select private.has_permission('inventory.read')));
create policy movements_insert on public.stock_movements for insert to authenticated
  with check ((select private.has_permission('inventory.write')));
revoke update, delete, truncate on public.stock_movements from authenticated;

create policy tooling_select on public.tooling for select to authenticated
  using ((select private.has_permission('molds.read')));
create policy tooling_insert on public.tooling for insert to authenticated
  with check ((select private.has_permission('molds.write')));
create policy tooling_update on public.tooling for update to authenticated
  using ((select private.has_permission('molds.write')))
  with check ((select private.has_permission('molds.write')));
revoke delete, truncate on public.tooling from authenticated;

create policy tooling_mov_select on public.tooling_movements for select to authenticated
  using ((select private.has_permission('molds.read')));
revoke insert, update, delete, truncate on public.tooling_movements from authenticated;

-- -----------------------------------------------------------------------------
-- Manutenção e Suporte Técnico
-- -----------------------------------------------------------------------------
create policy cm_select on public.customer_machines for select to authenticated
  using ((select private.has_permission('machines.read')) or (select private.has_permission('maintenance.read')));
create policy cm_insert on public.customer_machines for insert to authenticated
  with check ((select private.has_permission('machines.write')));
create policy cm_update on public.customer_machines for update to authenticated
  using ((select private.has_permission('machines.write')))
  with check ((select private.has_permission('machines.write')));
revoke delete, truncate on public.customer_machines from authenticated;

create policy mo_select on public.maintenance_orders for select to authenticated
  using ((select private.has_permission('maintenance.read')));
create policy mo_insert on public.maintenance_orders for insert to authenticated
  with check ((select private.has_permission('maintenance.write')) and created_by = (select auth.uid()));
create policy mo_update on public.maintenance_orders for update to authenticated
  using ((select private.has_permission('maintenance.write')))
  with check ((select private.has_permission('maintenance.write')));
revoke delete, truncate on public.maintenance_orders from authenticated;
