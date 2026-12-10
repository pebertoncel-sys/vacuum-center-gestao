-- =============================================================================
-- Testes da Etapa 1: setores novos, chefe do setor, TI (admin) e Administração.
-- Executam dentro de uma transação e desfazem tudo ao final (ROLLBACK).
--
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/setores_smoke.sql
--
-- Cada bloco imprime "OK <caso>" ou aborta com a falha.
-- =============================================================================
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000c0a1', 'ti.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a2', 'adm.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a3', 'fin.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a4', 'ele.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a5', 'fer.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a6', 'ast.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a7', 'alm.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a8', 'est.set@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-00000000c0a9', 'novo.chefe@vacuumcenter.com.br');

insert into public.profiles (id, email, full_name, role, status) values
  ('00000000-0000-4000-8000-00000000c0a1', 'ti.set@vacuumcenter.com.br',  'TI Setores',            'admin',         'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a2', 'adm.set@vacuumcenter.com.br', 'Administração Setores', 'administracao', 'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a3', 'fin.set@vacuumcenter.com.br', 'Financeiro Setores',    'financeiro',    'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a4', 'ele.set@vacuumcenter.com.br', 'Eletricista Setores',   'eletricista',   'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a5', 'fer.set@vacuumcenter.com.br', 'Ferramentaria Setores', 'ferramentaria', 'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a6', 'ast.set@vacuumcenter.com.br', 'Assistência Setores',   'assistencia',   'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a7', 'alm.set@vacuumcenter.com.br', 'Almoxarifado Setores',  'almoxarifado',  'ACTIVE'),
  ('00000000-0000-4000-8000-00000000c0a8', 'est.set@vacuumcenter.com.br', 'Estoque Setores',       'estoque',       'ACTIVE');

-- Gasto usado no teste de exclusão
insert into public.expenses (id, category, description, amount)
values ('00000000-0000-4000-8000-00000000e0e1', 'OUTROS', 'Gasto de teste dos setores', 10);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- ===========================================================================
-- 1. TI (admin) mantém tudo
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a1');
set local role authenticated;
do $$
begin
  assert private.has_permission('settings.manage'), 'TI deveria ter settings.manage';
  assert private.has_permission('records.manage'),  'TI deveria ter records.manage';
  assert private.has_permission('users.manage'),    'TI deveria ter users.manage';
  raise notice 'OK 1 TI mantém tudo';
end $$;
reset role;

-- ===========================================================================
-- 2. Administração: tudo da empresa, sem a parte técnica
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a2');
set local role authenticated;
do $$
declare v_rows int;
begin
  assert not private.has_permission('settings.manage'), 'Administração NÃO deveria ter settings.manage';
  assert not private.has_permission('portal.read'),     'Administração NÃO deveria ter portal.read';
  assert private.has_permission('records.manage'), 'Administração deveria ter records.manage';
  assert private.has_permission('users.manage'),   'Administração deveria ter users.manage';
  assert private.has_permission('audit.read'),     'Administração deveria ter audit.read';
  assert private.has_permission('payroll.read'),   'Administração deveria ter payroll.read';
  assert private.has_permission('inventory.write'),'Administração deveria ter inventory.write';

  begin
    insert into public.role_permissions (role, permission) values ('financeiro', 'orders.read');
    assert false, 'Administração NÃO deveria alterar regras de acesso';
  exception when insufficient_privilege then null;
  end;

  update public.system_settings set value = '20' where key = 'security.password_min_length';
  get diagnostics v_rows = row_count;
  assert v_rows = 0, 'Administração NÃO deveria alterar configurações técnicas';
  raise notice 'OK 2 Administração sem parte técnica';
end $$;

-- 3. Administração exclui registros; Financeiro não
do $$
begin
  assert public.admin_delete_records('expenses', array['00000000-0000-4000-8000-00000000e0e1']) = 1,
    'Administração deveria excluir o gasto';
  raise notice 'OK 3a Administração exclui registros';
end $$;
reset role;

insert into public.expenses (id, category, description, amount)
values ('00000000-0000-4000-8000-00000000e0e2', 'OUTROS', 'Outro gasto de teste', 10);
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a3');
set local role authenticated;
do $$
begin
  begin
    perform public.admin_delete_records('expenses', array['00000000-0000-4000-8000-00000000e0e2']);
    assert false, 'Financeiro NÃO deveria excluir registros';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 3b Financeiro não exclui registros';
end $$;

-- ===========================================================================
-- 4. Setores isolados
-- ===========================================================================
do $$
begin
  -- financeiro (sessão atual)
  assert (select count(*) from public.expenses) >= 1, 'financeiro deveria ver gastos';
  assert (select count(*) from public.materials) = 0, 'financeiro NÃO deveria ver materiais';
  assert (select count(*) from public.sales_orders) = 0, 'financeiro NÃO deveria ver pedidos';
end $$;
reset role;

select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a7');  -- almoxarifado
set local role authenticated;
do $$
begin
  assert (select count(*) from public.materials) >= 1, 'almoxarifado deveria ver materiais';
  assert (select count(*) from public.sales_orders) = 0, 'almoxarifado NÃO deveria ver pedidos';
  assert (select count(*) from public.expenses) = 0, 'almoxarifado NÃO deveria ver gastos';
end $$;
reset role;

select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a4');  -- eletricista
set local role authenticated;
do $$
begin
  assert (select count(*) from public.maintenance_orders) >= 1, 'eletricista deveria ver manutenções';
  assert (select count(*) from public.expenses) = 0, 'eletricista NÃO deveria ver gastos';
  assert (select count(*) from public.sales_orders) = 0, 'eletricista NÃO deveria ver pedidos';
end $$;
reset role;

select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a5');  -- ferramentaria
set local role authenticated;
do $$
begin
  assert (select count(*) from public.tooling) >= 1, 'ferramentaria deveria ver moldes e ferramental';
  assert (select count(*) from public.sales_orders) = 0, 'ferramentaria NÃO deveria ver pedidos';
  assert (select count(*) from public.expenses) = 0, 'ferramentaria NÃO deveria ver gastos';
end $$;
reset role;

select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a6');  -- assistência técnica
set local role authenticated;
do $$
begin
  assert (select count(*) from public.customers) >= 1, 'assistência deveria ver clientes';
  assert (select count(*) from public.customer_machines) >= 1, 'assistência deveria ver o parque instalado';
  assert (select count(*) from public.expenses) = 0, 'assistência NÃO deveria ver gastos';
  raise notice 'OK 4 setores isolados';
end $$;
reset role;

-- ===========================================================================
-- 5. Último TI ativo não pode ser rebaixado, nem pela Administração
-- ===========================================================================
update public.profiles set status = 'SUSPENDED', status_changed_at = now()
 where role = 'admin' and status = 'ACTIVE' and id <> '00000000-0000-4000-8000-00000000c0a1';
do $$
begin
  begin
    perform public.admin_apply_user_change('00000000-0000-4000-8000-00000000c0a2',
      '00000000-0000-4000-8000-00000000c0a1', 'change_role', 'financeiro', null, null);
    assert false, 'NÃO deveria rebaixar o último TI';
  exception when raise_exception then
    assert sqlerrm like '%último administrador%', 'mensagem inesperada: ' || sqlerrm;
  end;
  raise notice 'OK 5 último TI protegido';
end $$;

-- ===========================================================================
-- 6. Chefe do setor
-- ===========================================================================
do $$
declare v public.profiles;
begin
  v := public.set_sector_lead('00000000-0000-4000-8000-00000000c0a2', '00000000-0000-4000-8000-00000000c0a8', true);
  assert v.is_sector_lead, 'estoque deveria virar chefe';
  assert exists (select 1 from public.audit_logs where action = 'user.set_lead'
                  and resource_id = '00000000-0000-4000-8000-00000000c0a8'), 'deveria auditar user.set_lead';

  begin
    perform public.set_sector_lead('00000000-0000-4000-8000-00000000c0a3', '00000000-0000-4000-8000-00000000c0a8', false);
    assert false, 'financeiro NÃO deveria marcar chefe';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 6 chefe do setor';
end $$;

-- A função de chefe não é chamável pelo site diretamente (só pela Edge Function)
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0a2');
set local role authenticated;
do $$
begin
  begin
    perform public.set_sector_lead('00000000-0000-4000-8000-00000000c0a2', '00000000-0000-4000-8000-00000000c0a8', false);
    assert false, 'set_sector_lead NÃO deveria ser chamável por authenticated';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 6b chefe só pela Edge Function';
end $$;
reset role;

-- ===========================================================================
-- 7. Convite de chefe: o perfil já nasce chefe
-- ===========================================================================
do $$
declare v_inv uuid; v public.profiles;
begin
  insert into public.invitations (email, full_name, role, token_hash, status, expires_at, invited_by,
                                  accepted_at, is_sector_lead)
  values ('novo.chefe@vacuumcenter.com.br', 'Novo Chefe', 'financeiro', repeat('a', 64), 'ACCEPTED',
          now() + interval '1 day', '00000000-0000-4000-8000-00000000c0a1', now(), true)
  returning id into v_inv;
  v := public.finalize_invitation(v_inv, '00000000-0000-4000-8000-00000000c0a9');
  assert v.is_sector_lead, 'perfil do convite de chefe deveria nascer chefe';
  assert v.role = 'financeiro', 'papel do convite deveria ser mantido';
  raise notice 'OK 7 convite de chefe';
end $$;

rollback;
