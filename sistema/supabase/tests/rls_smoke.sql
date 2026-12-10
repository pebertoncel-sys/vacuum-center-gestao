-- =============================================================================
-- Testes de autorização (RLS/RPC) — executam dentro de uma transação e
-- desfazem tudo ao final (ROLLBACK).
--
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_smoke.sql
--
-- Cada bloco imprime "OK <caso>" ou aborta com a falha.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- Fixtures: usuários de cada setor
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000000a2', 'admin2@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000000b1', 'producao@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000000c1', 'estoque@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000000d1', 'vendas@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000000e1', 'cliente@exemplo.com'),
  ('00000000-0000-4000-8000-0000000000f1', 'pendente@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000000aa', 'novo@vacuumcenter.com.br');  -- criado pelo Auth no aceite do convite

insert into public.profiles (id, email, full_name, role, status, customer_id) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@vacuumcenter.com.br',    'Admin Teste',    'admin',    'ACTIVE', null),
  ('00000000-0000-4000-8000-0000000000a2', 'admin2@vacuumcenter.com.br',   'Admin Dois',     'admin',    'ACTIVE', null),
  ('00000000-0000-4000-8000-0000000000b1', 'producao@vacuumcenter.com.br', 'Produção Teste', 'producao', 'ACTIVE', null),
  ('00000000-0000-4000-8000-0000000000c1', 'estoque@vacuumcenter.com.br',  'Estoque Teste',  'estoque',  'ACTIVE', null),
  ('00000000-0000-4000-8000-0000000000d1', 'vendas@vacuumcenter.com.br',   'Vendas Teste',   'vendas',   'ACTIVE', null),
  ('00000000-0000-4000-8000-0000000000e1', 'cliente@exemplo.com',          'Cliente Teste',  'cliente',  'ACTIVE', '11111111-1111-4111-8111-111111111111'),
  ('00000000-0000-4000-8000-0000000000f1', 'pendente@vacuumcenter.com.br', 'Pendente Teste', 'producao', 'PENDING', null);

-- Simula a sessão de um usuário (equivalente ao JWT do Supabase)
create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- ===========================================================================
-- 1. PRODUÇÃO: vê ordens, não vê estoque nem vendas
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.production_orders) >= 1, 'produção deveria ver OPs';
  assert (select count(*) from public.list_production_orders()) >= 1, 'RPC de OPs deveria responder';
  assert (select count(*) from public.materials) = 0, 'produção NÃO deveria ver materiais';
  assert (select count(*) from public.sales_orders) = 0, 'produção NÃO deveria ver pedidos';
  assert (select count(*) from public.audit_logs) = 0, 'produção NÃO deveria ver auditoria';
  assert (select count(*) from public.profiles) = 1, 'produção só vê o próprio perfil';
  assert not (public.dashboard_summary() ? 'inventory'), 'dashboard não deve trazer estoque';
  assert (public.dashboard_summary() ? 'production'), 'dashboard deve trazer produção';
  raise notice 'OK 1 produção isolada';
end $$;

-- Avanço de etapa respeita a sequência
do $$
declare v_stage uuid;
begin
  select id into v_stage from public.production_stages
   where production_order_id = 'd0000000-0000-4000-8000-000000000001' and sequence = 6;
  begin
    perform public.advance_stage(v_stage, 'EM_ANDAMENTO');
    raise exception 'deveria bloquear etapa fora de ordem';
  exception when sqlstate 'P0001' then null;
  end;
  perform public.advance_stage((select id from public.production_stages
     where production_order_id = 'd0000000-0000-4000-8000-000000000001' and sequence = 5), 'CONCLUIDA', 'Painel testado');
  perform public.advance_stage(v_stage, 'EM_ANDAMENTO');
  assert (select count(*) from public.stage_events where stage_id = v_stage) = 1, 'histórico de etapa';
  raise notice 'OK 2 avanço sequencial de etapas';
end $$;

-- Produção não pode escrever no estoque
do $$
begin
  begin
    insert into public.stock_movements (material_id, kind, quantity, reason)
    select id, 'SAIDA', 1, 'teste indevido' from public.materials limit 1;
    -- materials invisível => 0 linhas; tenta com id conhecido
    insert into public.stock_movements (material_id, kind, quantity, reason)
    values ((select id from public.equipment limit 1), 'SAIDA', 1, 'teste indevido');
    raise exception 'produção não deveria lançar movimentação';
  exception when insufficient_privilege or foreign_key_violation or sqlstate 'P0001' then null;
  end;
  raise notice 'OK 3 produção sem escrita no estoque';
end $$;
reset role;

-- ===========================================================================
-- 2. ESTOQUE: movimentação com saldo, sem editar saldo diretamente
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c1');
set local role authenticated;
do $$
declare v_mat uuid; v_before numeric;
begin
  select id, current_stock into v_mat, v_before from public.materials where sku = 'MP-PET-050';
  insert into public.stock_movements (material_id, kind, quantity, reason, reference)
  values (v_mat, 'SAIDA', 50, 'Consumo OP teste', 'OP-TESTE');
  assert (select current_stock from public.materials where id = v_mat) = v_before - 50, 'saldo deveria baixar';

  begin
    insert into public.stock_movements (material_id, kind, quantity, reason) values (v_mat, 'SAIDA', 999999, 'estouro');
    raise exception 'deveria impedir saldo negativo';
  exception when sqlstate 'P0001' then null;
  end;

  begin
    update public.materials set current_stock = 99999 where id = v_mat;
    raise exception 'não deveria editar saldo diretamente';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.stock_movements set quantity = 1;
    raise exception 'movimentação deveria ser imutável';
  exception when insufficient_privilege or sqlstate 'P0001' then null;
  end;

  assert (select count(*) from public.stock_alerts where sku = 'PR-VED-SIL' and severity = 'CRITICO') = 1, 'alerta crítico';
  assert (select count(*) from public.production_orders) = 0, 'estoque NÃO deveria ver OPs';
  raise notice 'OK 4 estoque: saldo, imutabilidade e alertas';
end $$;
reset role;

-- ===========================================================================
-- 3. CLIENTE (Portal): só o próprio pedido, via RPC
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.sales_orders) = 0, 'cliente não lê a tabela de pedidos';
  assert (select count(*) from public.portal_list_orders()) = 1, 'cliente vê 1 pedido próprio';
  assert (public.order_progress('b0000000-0000-4000-8000-000000000001') ->> 'code') is not null, 'progresso próprio';
  assert (public.order_progress('b0000000-0000-4000-8000-000000000001') -> 'notes') is null, 'sem notas internas';
  begin
    perform public.order_progress('b0000000-0000-4000-8000-000000000002');
    raise exception 'cliente não deveria ver pedido de outro cliente';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.dashboard_summary();
    raise exception 'cliente não tem dashboard interno';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 5 portal do pedido isolado por cliente';
end $$;
reset role;

-- ===========================================================================
-- 4. PENDENTE: autenticado mas sem nenhuma permissão
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
set local role authenticated;
do $$
begin
  assert jsonb_array_length(public.get_my_access() -> 'permissions') = 0, 'pendente sem permissões';
  assert (public.get_my_access() -> 'profile' ->> 'status') = 'PENDING', 'status visível';
  assert (select count(*) from public.production_orders) = 0, 'pendente não vê OPs';
  begin
    update public.profiles set full_name = 'Hack' where id = '00000000-0000-4000-8000-0000000000f1';
    -- política exige ACTIVE: 0 linhas atualizadas
    assert (select full_name from public.profiles where id = '00000000-0000-4000-8000-0000000000f1') = 'Pendente Teste', 'pendente não edita perfil';
  end;
  begin
    update public.profiles set status = 'ACTIVE' where id = '00000000-0000-4000-8000-0000000000f1';
    raise exception 'não deveria alterar o próprio status';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 6 conta pendente bloqueada';
end $$;
reset role;

-- ===========================================================================
-- 5. VENDAS: pedidos sim, convites/usuários não; libera item para produção
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
set local role authenticated;
do $$
declare v_po public.production_orders;
begin
  assert (select count(*) from public.sales_orders) = 3, 'vendas vê pedidos';
  assert (select count(*) from public.invitations) = 0, 'vendas não vê convites';
  v_po := public.release_item_to_production('c0000000-0000-4000-8000-000000000002');
  assert v_po.code like 'OP-%', 'OP criada';
  assert (select count(*) from public.production_orders) = 0, 'vendas não lê OPs diretamente';
  assert jsonb_array_length((public.order_progress('b0000000-0000-4000-8000-000000000002') -> 'items' -> 0 -> 'production' -> 'stages')) = 8,
         'progresso com 8 etapas padrão';
  begin
    perform public.release_item_to_production('c0000000-0000-4000-8000-000000000002');
    raise exception 'não deveria duplicar OP';
  exception when sqlstate 'P0001' then null;
  end;
  begin
    perform public.admin_apply_user_change('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b1', 'suspend');
    raise exception 'RPC administrativa não pode ser chamada por authenticated';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 7 vendas → produção e isolamento administrativo';
end $$;
reset role;

-- ===========================================================================
-- 6. ADMIN: auditoria imutável, token_hash protegido
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000000a1');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.audit_logs
           where resource_type = 'stock_movements'
             and actor_id = '00000000-0000-4000-8000-0000000000c1') >= 1, 'auditoria registra ator';
  begin
    delete from public.audit_logs;
    raise exception 'auditoria deveria ser imutável';
  exception when insufficient_privilege or sqlstate 'P0001' then null;
  end;
  begin
    perform token_hash from public.invitations limit 1;
    raise exception 'token_hash não deveria ser legível';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.role_permissions where role = 'admin' and permission = 'users.manage';
    raise exception 'admin não pode perder users.manage';
  exception when sqlstate 'P0001' then null;
  end;
  raise notice 'OK 8 admin: auditoria e segredos protegidos';
end $$;
reset role;

-- ===========================================================================
-- 7. CICLO DE VIDA (como as Edge Functions fazem, via service_role)
-- ===========================================================================
set local role service_role;
do $$
declare
  v_inv public.invitations;
  v_hash text := repeat('ab', 32);
  v_p public.profiles;
begin
  begin
    perform public.create_invitation('00000000-0000-4000-8000-0000000000a1', 'fulano@gmail.com', 'Fulano', 'producao', null, repeat('cd', 32));
    raise exception 'deveria exigir domínio corporativo';
  exception when sqlstate 'P0001' then null;
  end;

  v_inv := public.create_invitation('00000000-0000-4000-8000-0000000000a1', 'novo@vacuumcenter.com.br', 'Novo Colaborador', 'estoque', null, v_hash);
  assert v_inv.status = 'PENDING', 'convite criado';
  assert (select count(*) from public.peek_invitation(v_hash)) = 1, 'peek válido';

  v_inv := public.claim_invitation(v_hash);
  assert v_inv.id is not null, 'primeiro uso aceito';
  assert (public.claim_invitation(v_hash)).id is null, 'segundo uso recusado (uso único)';

  v_p := public.finalize_invitation(v_inv.id, '00000000-0000-4000-8000-0000000000aa');
  assert v_p.status = 'PENDING', 'aprovação manual exigida';

  v_p := public.admin_apply_user_change('00000000-0000-4000-8000-0000000000a1', v_p.id, 'approve');
  assert v_p.status = 'ACTIVE', 'aprovado';

  v_p := public.admin_apply_user_change('00000000-0000-4000-8000-0000000000a1', v_p.id, 'archive', null, 'Desligamento');
  assert v_p.status = 'ARCHIVED' and v_p.archived_at is not null, 'arquivado';
  v_p := public.admin_apply_user_change('00000000-0000-4000-8000-0000000000a1', v_p.id, 'restore');
  assert v_p.status = 'ACTIVE' and v_p.archived_at is null, 'restaurado';

  begin
    perform public.admin_apply_user_change('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', 'suspend', null, 'auto-bloqueio');
    raise exception 'não deveria alterar o próprio acesso';
  exception when sqlstate 'P0001' then null;
  end;

  -- suspende produção
  perform public.admin_apply_user_change('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'suspend', null, 'Teste de suspensão');

  assert (select count(*) from public.audit_logs where action like 'user.%') >= 4, 'eventos de usuário auditados';
  assert (select count(*) from public.audit_logs where action = 'user.approve' and actor_id = '00000000-0000-4000-8000-0000000000a1') = 1, 'ator do approve';
  raise notice 'OK 9 convite de uso único, aprovação, arquivamento e restauração';
end $$;
reset role;

-- Usuário suspenso perde o acesso imediatamente (mesmo com token válido)
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.production_orders) = 0, 'suspenso não vê OPs';
  raise notice 'OK 10 suspensão corta acesso no banco';
end $$;
reset role;

-- Anônimo não lê nada além das configurações públicas
set local role anon;
do $$
begin
  assert (select count(*) from public.system_settings) = 2, 'anon só vê configurações públicas';
  begin
    perform 1 from public.customers;
    raise exception 'anon não deveria ler clientes';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 11 anônimo isolado';
end $$;
reset role;

rollback;
