-- =============================================================================
-- Migration 0010: liga a auditoria por linha às tabelas sensíveis.
-- Leituras de equipamentos (alto volume) e históricos já imutáveis
-- (stage_events, tooling_movements) não são duplicados aqui.
-- =============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'role_permissions', 'system_settings', 'invitations',
    'customers', 'machine_models', 'sales_orders', 'sales_order_items',
    'production_orders', 'production_stages', 'equipment', 'equipment_devices',
    'materials', 'stock_movements', 'tooling',
    'customer_machines', 'maintenance_orders'
  ]
  loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function private.audit_row_change()', t);
  end loop;
end;
$$;
