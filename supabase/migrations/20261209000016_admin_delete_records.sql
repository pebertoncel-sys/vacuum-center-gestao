-- Exclusão em lote pelas telas (somente settings.manage).
-- Cada linha excluída continua registrada pelos triggers de auditoria e a
-- operação inteira deixa um registro "admin_delete". Registros ligados a
-- outros (chave estrangeira) não são apagados em cascata: a função recusa e
-- diz onde está o vínculo.

-- Lançamentos de custo: continuam sem UPDATE; DELETE só pela função abaixo.
create or replace function private.cost_entries_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.admin_delete', true) = 'on' then
    return old;
  end if;
  raise exception 'Lançamentos de custo não podem ser alterados; registre um novo lançamento' using errcode = 'P0001';
end;
$$;

create or replace function private.table_label(p_table text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce((jsonb_build_object(
    'customers', 'Clientes', 'sales_orders', 'Pedidos', 'sales_order_items', 'Itens de pedido',
    'production_orders', 'Ordens de produção', 'production_stages', 'Etapas de produção',
    'production_cost_entries', 'Custos de fabricação', 'materials', 'Materiais',
    'stock_movements', 'Movimentações de estoque', 'stock_requests', 'Requisições',
    'stock_request_items', 'Itens de requisição', 'tooling', 'Moldes e ferramental',
    'tooling_movements', 'Movimentações de ferramental', 'customer_machines', 'Parque instalado',
    'maintenance_orders', 'Ordens de manutenção', 'departments', 'Setores e áreas',
    'job_functions', 'Funções operacionais', 'payroll_payments', 'Pagamentos', 'expenses', 'Gastos',
    'equipment', 'Equipamentos', 'equipment_readings', 'Leituras de equipamento',
    'invitations', 'Convites', 'profiles', 'Usuários', 'machine_models', 'Modelos de máquina'
  ) ->> p_table), p_table);
$$;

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
  if not private.has_permission('settings.manage') then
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
revoke all on function private.table_label(text) from public, anon;
