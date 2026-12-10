-- =============================================================================
-- Testes da Etapa 2: relatórios de trabalho e aprovação do chefe do setor.
-- Executam dentro de uma transação e desfazem tudo ao final (ROLLBACK).
--
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/relatorios_smoke.sql
-- =============================================================================
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000d0001', 'op1.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0002', 'op2.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0003', 'chefe.prod.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0004', 'chefe.man.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0005', 'adm.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0006', 'fer.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0007', 'fin.rel@vacuumcenter.com.br'),
  ('00000000-0000-4000-8000-0000000d0008', 'man.rel@vacuumcenter.com.br');

insert into public.profiles (id, email, full_name, role, status, is_sector_lead) values
  ('00000000-0000-4000-8000-0000000d0001', 'op1.rel@vacuumcenter.com.br',        'Operador Um',       'producao',      'ACTIVE', false),
  ('00000000-0000-4000-8000-0000000d0002', 'op2.rel@vacuumcenter.com.br',        'Operador Dois',     'producao',      'ACTIVE', false),
  ('00000000-0000-4000-8000-0000000d0003', 'chefe.prod.rel@vacuumcenter.com.br', 'Chefe Produção',    'producao',      'ACTIVE', true),
  ('00000000-0000-4000-8000-0000000d0004', 'chefe.man.rel@vacuumcenter.com.br',  'Chefe Manutenção',  'manutencao',    'ACTIVE', true),
  ('00000000-0000-4000-8000-0000000d0005', 'adm.rel@vacuumcenter.com.br',        'Dono Relatórios',   'administracao', 'ACTIVE', false),
  ('00000000-0000-4000-8000-0000000d0006', 'fer.rel@vacuumcenter.com.br',        'Ferramenteiro',     'ferramentaria', 'ACTIVE', false),
  ('00000000-0000-4000-8000-0000000d0007', 'fin.rel@vacuumcenter.com.br',        'Financeiro Rel',    'financeiro',    'ACTIVE', false),
  ('00000000-0000-4000-8000-0000000d0008', 'man.rel@vacuumcenter.com.br',        'Técnico Manutenção','manutencao',    'ACTIVE', false);

-- Nenhum outro chefe de ferramentaria ativo (para testar "setor sem chefe")
update public.profiles set is_sector_lead = false
 where role = 'ferramentaria' and id <> '00000000-0000-4000-8000-0000000d0006';

-- OP de teste (as etapas padrão são criadas pelo gatilho) e uma manutenção
insert into public.production_orders (id, title)
values ('00000000-0000-4000-8000-0000000d0a01', 'OP de teste dos relatórios');
insert into public.maintenance_orders (id, customer_machine_id, kind, scheduled_for, description)
select '00000000-0000-4000-8000-0000000d0b01', id, 'CORRETIVA', now(), 'Manutenção de teste dos relatórios'
  from public.customer_machines limit 1;

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.stage(p_seq int) returns uuid language sql as $$
  select id from public.production_stages
   where production_order_id = '00000000-0000-4000-8000-0000000d0a01' and sequence = p_seq;
$$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
grant execute on function pg_temp.stage(int) to authenticated;

-- ===========================================================================
-- 1. Operador envia relatório livre e relatório ligado à etapa 1
-- ===========================================================================
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0001');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  r := public.submit_work_report('DEU_CERTO', 'Limpei a termoformadora da linha 1');
  assert r.status = 'ENVIADO' and r.sector = 'producao', 'relatório livre deveria nascer ENVIADO no setor produção';
  insert into ids values ('livre', r.id);

  r := public.submit_work_report('DEU_CERTO', 'Terminei a primeira etapa da OP', pg_temp.stage(1));
  insert into ids values ('etapa1', r.id);

  r := public.submit_work_report('PROBLEMA', 'Tentei a segunda etapa, chapa empenou', pg_temp.stage(2));
  insert into ids values ('etapa2', r.id);

  begin
    perform public.submit_work_report('DEU_CERTO', 'oi');
    assert false, 'descrição curta deveria ser recusada';
  exception when check_violation or raise_exception then null;
  end;

  begin
    insert into public.work_reports (author_id, sector, result, description)
    values (auth.uid(), 'producao', 'DEU_CERTO', 'escrita direta na tabela');
    assert false, 'escrita direta deveria ser bloqueada';
  exception when insufficient_privilege then null;
  end;

  assert not (public.get_my_access() -> 'permissions') ? 'work_reports.review',
    'operador comum NÃO deveria receber work_reports.review';
  assert (public.get_my_access() -> 'permissions') ? 'work_reports.create', 'operador deveria poder criar';
  raise notice 'OK 1 operador envia relatórios';
end $$;
reset role;

-- 2. Colega (não chefe) não vê nem aprova
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0002');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.list_work_reports() where id = (select v from ids where k = 'livre')) = 0,
    'colega NÃO deveria ver relatório de outro';
  begin
    perform public.review_work_report((select v from ids where k = 'livre'), 'APROVAR');
    assert false, 'colega NÃO deveria aprovar';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 2 colega não vê nem aprova';
end $$;
reset role;

-- 3. Chefe da manutenção não aprova relatório da produção
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0004');
set local role authenticated;
do $$
begin
  begin
    perform public.review_work_report((select v from ids where k = 'livre'), 'APROVAR');
    assert false, 'chefe de outro setor NÃO deveria aprovar';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK 3 chefe de outro setor bloqueado';
end $$;
reset role;

-- 4. Chefe da produção: vê, devolve, aprova com concluir
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0003');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  assert (public.get_my_access() -> 'permissions') ? 'work_reports.review', 'chefe deveria receber work_reports.review';
  assert (public.get_my_access() -> 'profile' ->> 'is_sector_lead')::boolean, 'get_my_access deveria trazer is_sector_lead';
  assert (select can_review from public.list_work_reports() where id = (select v from ids where k = 'livre')),
    'chefe deveria ver e poder aprovar';
  assert (select author_name from public.list_work_reports() where id = (select v from ids where k = 'livre')) = 'Operador Um',
    'lista deveria trazer o nome do autor';
  assert (select stage_label from public.list_work_reports() where id = (select v from ids where k = 'etapa1')) like 'OP-%',
    'lista deveria trazer a OP da etapa';

  begin
    perform public.review_work_report((select v from ids where k = 'livre'), 'DEVOLVER', null);
    assert false, 'devolver sem observação deveria falhar';
  exception when raise_exception then null;
  end;
  r := public.review_work_report((select v from ids where k = 'livre'), 'DEVOLVER', 'Diga qual máquina foi limpa');
  assert r.status = 'DEVOLVIDO', 'deveria ficar DEVOLVIDO';

  -- etapa 2 com a 1 ainda aberta: recusa inteira
  begin
    perform public.review_work_report((select v from ids where k = 'etapa2'), 'APROVAR', 'ok', true);
    assert false, 'concluir etapa 2 antes da 1 deveria falhar';
  exception when raise_exception then null;
  end;

  r := public.review_work_report((select v from ids where k = 'etapa1'), 'APROVAR', 'Conferido na máquina', true);
  assert r.status = 'APROVADO' and r.applied_to_target, 'deveria aprovar e aplicar';
  assert (select status from public.production_stages where id = pg_temp.stage(1)) = 'CONCLUIDA',
    'etapa 1 deveria estar CONCLUIDA';
  raise notice 'OK 4 chefe devolve e aprova concluindo a etapa';
end $$;
reset role;

do $$
begin
  assert (select status from public.work_reports where id = (select v from ids where k = 'etapa2')) = 'ENVIADO',
    'relatório da etapa 2 deveria continuar ENVIADO após a recusa';
  assert exists (select 1 from public.notifications where user_id = '00000000-0000-4000-8000-0000000d0001'
                  and link = '/relatorios-trabalho'), 'autor deveria ser notificado';
  assert exists (select 1 from public.notifications where user_id = '00000000-0000-4000-8000-0000000d0003'
                  and link = '/relatorios-trabalho/aprovar'), 'chefe deveria ser notificado do relatório novo';
  assert exists (select 1 from public.audit_logs where resource_type = 'work_reports'), 'deveria auditar';
  raise notice 'OK 5 notificações, auditoria e recusa inteira';
end $$;

-- 6. Autor corrige o devolvido; aprovado não muda mais
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0001');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  r := public.resubmit_work_report((select v from ids where k = 'livre'), 'DEU_CERTO', 'Limpei a termoformadora TF-01');
  assert r.status = 'ENVIADO', 'corrigido deveria voltar a ENVIADO';
  begin
    perform public.resubmit_work_report((select v from ids where k = 'etapa1'), 'DEU_CERTO', 'mudando o aprovado');
    assert false, 'aprovado NÃO deveria ser corrigido';
  exception when raise_exception then null;
  end;
  raise notice 'OK 6 correção do devolvido';
end $$;
reset role;

-- 7. Chefe não aprova o próprio relatório
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0003');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  r := public.submit_work_report('DEU_CERTO', 'Relatório do próprio chefe');
  begin
    perform public.review_work_report(r.id, 'APROVAR');
    assert false, 'chefe NÃO deveria aprovar o próprio';
  exception when insufficient_privilege then null;
  end;
  insert into ids values ('chefe', r.id);
  raise notice 'OK 7 chefe não aprova o próprio';
end $$;
reset role;

-- 8. Ferramentaria sem chefe: Administração aprova; manutenção concluída ao aprovar
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0006');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  r := public.submit_work_report('DEU_CERTO', 'Ajustei o molde 12');
  insert into ids values ('ferr', r.id);
end $$;
reset role;

select pg_temp.act_as('00000000-0000-4000-8000-0000000d0008');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  r := public.submit_work_report('DEU_CERTO', 'Troquei a resistência da máquina', null, '00000000-0000-4000-8000-0000000d0b01');
  insert into ids values ('manut', r.id);
end $$;
reset role;

select pg_temp.act_as('00000000-0000-4000-8000-0000000d0005');
set local role authenticated;
do $$
declare r public.work_reports;
begin
  assert (public.get_my_access() -> 'permissions') ? 'work_reports.review', 'Administração deveria receber work_reports.review';
  r := public.review_work_report((select v from ids where k = 'ferr'), 'APROVAR', 'ok');
  assert r.status = 'APROVADO', 'Administração deveria aprovar setor sem chefe';
  r := public.review_work_report((select v from ids where k = 'chefe'), 'APROVAR');
  assert r.status = 'APROVADO', 'Administração deveria aprovar relatório do chefe';
  r := public.review_work_report((select v from ids where k = 'manut'), 'APROVAR', 'Conferido', true);
  assert r.applied_to_target, 'deveria aplicar na manutenção';
  raise notice 'OK 8 Administração aprova (sem chefe, do chefe, manutenção)';
end $$;
reset role;

do $$
begin
  assert (select status from public.maintenance_orders where id = '00000000-0000-4000-8000-0000000d0b01') = 'CONCLUIDA',
    'manutenção deveria estar CONCLUIDA';
  assert (select report from public.maintenance_orders where id = '00000000-0000-4000-8000-0000000d0b01') like '%Troquei a resistência%',
    'laudo deveria trazer o texto do relatório';
  raise notice 'OK 9 manutenção concluída com laudo';
end $$;

-- 10. Financeiro não usa relatórios
select pg_temp.act_as('00000000-0000-4000-8000-0000000d0007');
set local role authenticated;
do $$
begin
  begin
    perform public.submit_work_report('DEU_CERTO', 'Lancei os gastos do dia');
    assert false, 'financeiro NÃO deveria enviar relatório';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.list_work_reports()) = 0, 'financeiro NÃO deveria ver relatórios';
  raise notice 'OK 10 financeiro fora dos relatórios';
end $$;
reset role;

rollback;
