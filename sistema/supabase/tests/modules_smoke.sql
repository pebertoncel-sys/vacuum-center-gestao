-- =============================================================================
-- Testes dos módulos da migration 0011 (funcionários, financeiro, requisições,
-- notificações e relatórios). Executam em transação e desfazem tudo (ROLLBACK).
--
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/modules_smoke.sql
--
-- Requer o seed (supabase db reset). Cada bloco imprime "OK <caso>".
-- =============================================================================
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000a011', 'adm.mod@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000b011', 'prod.mod@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c011', 'est.mod@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000d011', 'vend.mod@vacuumcenter.com.br');

insert into public.profiles (id, email, full_name, role, status) values
  ('00000000-0000-4000-8000-00000000a011', 'adm.mod@vacuumcenter.com.br',  'Admin Módulos',    'admin',    'ACTIVE'),
  ('00000000-0000-4000-8000-00000000b011', 'prod.mod@vacuumcenter.com.br', 'Produção Módulos', 'producao', 'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c011', 'est.mod@vacuumcenter.com.br',  'Estoque Módulos',  'estoque',  'ACTIVE'),
  ('00000000-0000-4000-8000-00000000d011', 'vend.mod@vacuumcenter.com.br', 'Vendas Módulos',   'vendas',   'ACTIVE');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated;

-- ===========================================================================
-- 1. PRODUÇÃO solicita materiais (sem ver o estoque)
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-00000000b011');
set local role authenticated;
do $$
declare v_req public.stock_requests; v_mat uuid; v_po uuid;
begin
  assert (select count(*) from public.materials) = 0, 'produção NÃO deveria ver materiais';
  select id into v_mat from public.request_material_picker() where sku = 'MP-PET-050';
  assert v_mat is not null, 'picker deveria listar materiais para quem solicita';
  select id into v_po from public.open_production_order_picker() limit 1;

  v_req := public.create_stock_request(
    jsonb_build_array(jsonb_build_object('material_id', v_mat, 'quantity', 10),
                      jsonb_build_object('material_id', v_mat, 'quantity', 5)),
    'Teste automatizado', v_po);
  assert v_req.status = 'PENDENTE', 'nova requisição deveria ficar pendente';
  assert (select quantity from public.stock_request_items where request_id = v_req.id) = 15, 'itens repetidos somados';
  assert (select count(*) from public.list_stock_requests()) = 1, 'solicitante vê só a própria';

  begin
    perform public.transition_stock_request(v_req.id, 'approve');
    raise exception 'produção não deveria aprovar';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.create_stock_request('[]'::jsonb);
    raise exception 'deveria exigir itens';
  exception when sqlstate 'P0001' then null;
  end;

  begin
    insert into public.stock_requests (requested_by) values (auth.uid());
    raise exception 'insert direto deveria ser negado';
  exception when insufficient_privilege then null;
  end;

  insert into ctx values ('req', v_req.id::text), ('mat', v_mat::text), ('po', v_po::text);
  raise notice 'OK 1 produção cria requisição sem acesso ao estoque';
end $$;
reset role;

-- ===========================================================================
-- 2. ESTOQUE processa: saldo só baixa na conclusão; notificações
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-00000000c011');
set local role authenticated;
do $$
declare v_req uuid := (select v::uuid from ctx where k = 'req');
        v_mat uuid := (select v::uuid from ctx where k = 'mat');
        v_before numeric;
begin
  assert (select count(*) from public.notifications where category = 'REQUISICAO') >= 1, 'estoque deveria ser notificado';
  select current_stock into v_before from public.materials where id = v_mat;

  perform public.transition_stock_request(v_req, 'approve');
  perform public.transition_stock_request(v_req, 'separate');
  assert (select current_stock from public.materials where id = v_mat) = v_before, 'saldo não baixa antes da conclusão';

  perform public.transition_stock_request(v_req, 'complete');
  assert (select current_stock from public.materials where id = v_mat) = v_before - 15, 'saldo baixa na conclusão';
  assert (select count(*) from public.stock_movements where reference = (select code from public.stock_requests where id = v_req)) = 1,
         'movimentação de saída gerada com referência da requisição';

  begin
    perform public.transition_stock_request(v_req, 'cancel', 'tarde demais');
    raise exception 'não deveria cancelar concluída';
  exception when sqlstate 'P0001' then null;
  end;

  assert (select count(*) from public.expenses) = 0, 'estoque NÃO deveria ver gastos';
  assert (select count(*) from public.payroll_payments) = 0, 'estoque NÃO deveria ver pagamentos';
  raise notice 'OK 2 fluxo de requisição e baixa de saldo';
end $$;
reset role;

-- O solicitante foi notificado e só lê as próprias notificações
select pg_temp.act_as('00000000-0000-4000-8000-00000000b011');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.notifications where title like 'Requisição REQ-%') >= 1, 'solicitante notificado';
  assert (select count(*) from public.notifications where user_id <> auth.uid()) = 0, 'isolamento das notificações';
  update public.notifications set read_at = now();
  assert (select count(*) from public.notifications where read_at is null) = 0, 'marcar como lida';
  begin
    update public.notifications set title = 'x';
    raise exception 'título não deveria ser editável';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 3 notificações isoladas por usuário';
end $$;

-- Produção lança custos (calculados pelo banco) mas não vê pagamentos
do $$
declare v_po uuid := (select v::uuid from ctx where k = 'po'); v_amount numeric;
begin
  insert into public.production_cost_entries (production_order_id, kind, employee_id, hours, rate, amount)
  values (v_po, 'MAO_DE_OBRA', auth.uid(), 2.5, 40, 999999)
  returning amount into v_amount;
  assert v_amount = 100, 'valor da mão de obra calculado pelo banco (2,5 h × 40)';

  insert into public.production_cost_entries (production_order_id, kind, consumption_kwh, rate)
  values (v_po, 'ENERGIA', 120, 0.85);

  assert (select labor_total from public.list_production_costs() where production_order_id = v_po) = 100, 'mão de obra no centro de custos';
  assert (select energy_total from public.list_production_costs() where production_order_id = v_po) = 102, 'energia no centro de custos';

  begin
    update public.production_cost_entries set amount = 0;
    raise exception 'lançamento de custo deveria ser imutável';
  exception when insufficient_privilege or sqlstate 'P0001' then null;
  end;
  assert (select count(*) from public.payroll_payments) = 0, 'produção NÃO vê pagamentos de outros';
  raise notice 'OK 4 centro de custos calculado no banco';
end $$;
reset role;

-- ===========================================================================
-- 3. VENDAS: lê custos, não lança; relatório de pedidos sim, de gastos não
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-00000000d011');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.list_production_costs()) >= 1, 'vendas lê custos';
  begin
    insert into public.production_cost_entries (production_order_id, kind, amount, description)
    values ((select v::uuid from ctx where k = 'po'), 'OUTROS', 10, 'indevido');
    raise exception 'vendas não deveria lançar custo';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.report_dataset('orders');
    raise exception 'vendas não tem reports.read';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 5 vendas: custos somente leitura';
end $$;
reset role;

-- ===========================================================================
-- 4. ADMIN: setores, vínculo, pagamentos, gastos e relatórios
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-00000000a011');
set local role authenticated;
do $$
declare v_dep uuid; v_fn uuid; v_rep jsonb; v_po uuid := (select v::uuid from ctx where k = 'po');
begin
  insert into public.departments (code, name) values ('TESTE-PROD', 'Produção (teste)') returning id into v_dep;
  insert into public.job_functions (code, name) values ('TESTE-OP', 'Operador (teste)') returning id into v_fn;
  perform public.set_employee_assignment('00000000-0000-4000-8000-00000000b011', v_dep, v_fn, current_date);
  assert (select department_name from public.list_employees() where id = '00000000-0000-4000-8000-00000000b011') = 'Produção (teste)',
         'vínculo aplicado';

  begin
    delete from public.departments where id = v_dep;
    raise exception 'setor não deveria ser excluído';
  exception when insufficient_privilege then null;
  end;

  insert into public.payroll_payments (employee_id, amount, period_start, period_end)
  values ('00000000-0000-4000-8000-00000000b011', 3500, '2026-10-01', '2026-10-31');
  begin
    insert into public.payroll_payments (employee_id, amount, period_start, period_end, status)
    values ('00000000-0000-4000-8000-00000000b011', 10, '2026-10-01', '2026-10-31', 'PAGO');
    raise exception 'pago sem data deveria falhar';
  exception when check_violation then null;
  end;

  insert into public.expenses (category, description, amount, department_id, production_order_id)
  values ('OUTROS', 'Frete de componente', 250, v_dep, v_po);
  assert (select other_total from public.list_production_costs() where production_order_id = v_po) = 250, 'gasto vinculado entra em outros';

  v_rep := public.report_dataset('expenses');
  assert jsonb_array_length(v_rep -> 'rows') >= 1, 'relatório de gastos';
  v_rep := public.report_dataset('inventory');
  assert jsonb_array_length(v_rep -> 'columns') = 9, 'relatório de estoque com colunas';
  begin
    perform public.report_dataset('inexistente');
    raise exception 'relatório desconhecido deveria falhar';
  exception when sqlstate '22023' then null;
  end;

  assert public.dashboard_summary() ? 'requests', 'painel com requisições';
  assert public.dashboard_summary() ? 'finance', 'painel com financeiro';
  assert (select count(*) from public.audit_logs where resource_type = 'stock_requests') >= 1, 'requisições auditadas';
  raise notice 'OK 6 admin: estrutura, pagamentos, gastos e relatórios';
end $$;
reset role;

-- O funcionário vê o próprio pagamento e o setor pelo perfil
select pg_temp.act_as('00000000-0000-4000-8000-00000000b011');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.payroll_payments) = 1, 'funcionário vê o próprio pagamento';
  assert (public.my_profile() ->> 'department_name') = 'Produção (teste)', 'perfil mostra o setor';
  assert (select count(*) from public.departments) = 0, 'sem employees.read não lista setores';
  raise notice 'OK 7 meu perfil e pagamentos próprios';
end $$;
reset role;

rollback;
