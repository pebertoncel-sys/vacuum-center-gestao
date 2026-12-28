-- Prioridade dos lançamentos feitos sem conexão.
-- O app envia a fila com o cabeçalho x-vc-offline {id, base, em, t}. Aqui o banco decide, na mesma transação:
--   1. o que foi mudado por uma máquina conectada depois do que o aparelho tinha visto NÃO é sobrescrito;
--   2. entre dois lançamentos offline, vale o do responsável pelo setor; empatando, o feito por último;
--   3. o mesmo lançamento nunca entra duas vezes (resposta perdida no meio do envio).
-- Quem está conectado não manda o cabeçalho: nada muda para ele.

create table if not exists public.offline_itens (
  id text primary key check (length(id) between 8 and 80),
  usuario uuid,
  tx bigint not null,
  recebido_em timestamptz not null default now()
);
-- Última mudança offline de cada registro (para comparar prioridades).
create table if not exists public.offline_alteracoes (
  tabela text not null,
  registro text not null,
  usuario uuid,
  prioridade smallint not null,
  lancado_em timestamptz not null,
  aplicado_em timestamptz not null,
  primary key (tabela, registro)
);
alter table public.offline_itens enable row level security;
alter table public.offline_alteracoes enable row level security;
revoke all on public.offline_itens, public.offline_alteracoes from anon, authenticated;

-- Papéis que respondem por cada tabela.
create or replace function private.papeis_do_setor(p_tabela text) returns text[]
language sql immutable set search_path to '' as $$
  select case
    when p_tabela in ('materials','stock_movements','stock_requests','stock_request_items') then array['estoque','almoxarifado']
    when p_tabela in ('tooling','tooling_movements') then array['ferramentaria']
    when p_tabela in ('production_orders','production_stages','production_cost_entries','equipment','machine_models') then array['producao']
    when p_tabela in ('customers','sales_orders','sales_order_items') then array['vendas']
    when p_tabela in ('customer_machines','maintenance_orders') then array['manutencao','assistencia','eletricista']
    when p_tabela in ('expenses','payroll_payments','employee_compensation') then array['financeiro']
    else array['administracao']
  end
$$;

-- 2 = responsável/chefe do setor dono da tabela; 1 = trabalha no setor; 0 = outros.
create or replace function private.prioridade_offline(p_usuario uuid, p_tabela text) returns smallint
language sql stable security definer set search_path to '' as $$
  select coalesce((
    select case
      when p.role::text = any (s.papeis) and p.is_sector_lead then 2
      when exists (select 1 from public.departments d join public.profiles m on m.department_id = d.id
                    where d.manager_id = p.id and d.active and m.status = 'ACTIVE' and m.role::text = any (s.papeis)) then 2
      when p.role::text = any (s.papeis) then 1
      else 0 end
    from public.profiles p, (select private.papeis_do_setor(p_tabela) as papeis) s
    where p.id = p_usuario), 0)::smallint
$$;

create or replace function private.dados_offline() returns jsonb
language plpgsql stable set search_path to '' as $$
begin
  return (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-vc-offline')::jsonb;
exception when others then
  raise exception 'Lançamento offline inválido' using errcode = '22023';
end $$;

-- Uma vez por comando: recusa o lançamento que já entrou.
create or replace function private.offline_uma_vez() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v jsonb := private.dados_offline(); v_tx bigint;
begin
  if v is null or pg_trigger_depth() > 1 then return null; end if;
  insert into public.offline_itens (id, usuario, tx) values (v ->> 'id', auth.uid(), txid_current()) on conflict (id) do nothing;
  select tx into v_tx from public.offline_itens where id = v ->> 'id';
  if v_tx is distinct from txid_current() then
    raise exception 'Este lançamento já tinha sido enviado' using errcode = 'VC001';
  end if;
  return null;
end $$;

-- Por registro alterado ou excluído: confere a prioridade e anota a mudança offline.
create or replace function private.offline_prioridade() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v jsonb := private.dados_offline();
  v_velho jsonb; v_reg text; v_eu uuid := auth.uid(); v_minha smallint; v_em timestamptz; v_mudou timestamptz;
  v_ult public.offline_alteracoes;
begin
  if v is null then return case when tg_op = 'DELETE' then old else new end; end if;
  v_velho := to_jsonb(old);
  v_reg := coalesce(v_velho ->> 'id', v_velho ->> 'key', v_velho ->> 'employee_id');
  -- O relógio do aparelho não pode "vir do futuro" para ganhar de todos.
  v_em := least(coalesce((v ->> 'em')::timestamptz, now()), now());
  v_mudou := old.updated_at;
  v_minha := private.prioridade_offline(v_eu, tg_table_name);

  -- Só o registro que a pessoa mudou é conferido; os que o banco ajusta por consequência (ex.: saldo) não.
  if pg_trigger_depth() = 1 and tg_table_name = coalesce(v ->> 't', tg_table_name)
     and v_mudou > coalesce((v ->> 'base')::timestamptz, v_em) and v_mudou <> now() then
    select * into v_ult from public.offline_alteracoes where tabela = tg_table_name and registro = v_reg;
    if not found or v_ult.aplicado_em <> v_mudou then
      raise exception 'Uma máquina conectada ao banco alterou este registro antes de você se reconectar. Os dados do banco têm preferência'
        using errcode = 'VC002';
    elsif v_ult.usuario is distinct from v_eu
      and (v_ult.prioridade > v_minha or (v_ult.prioridade = v_minha and v_ult.lancado_em > v_em)) then
      raise exception '%', case when v_ult.prioridade > v_minha
          then 'O responsável pelo setor (ou alguém do setor) também alterou este registro sem conexão e tem prioridade'
          else 'Outra pessoa alterou este registro depois de você, também sem conexão' end
        using errcode = 'VC002';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  insert into public.offline_alteracoes (tabela, registro, usuario, prioridade, lancado_em, aplicado_em)
  values (tg_table_name, v_reg, v_eu, v_minha, v_em, now())
  on conflict (tabela, registro) do update set usuario = excluded.usuario, prioridade = excluded.prioridade,
    lancado_em = excluded.lancado_em, aplicado_em = excluded.aplicado_em;
  return new;
end $$;

revoke all on function private.papeis_do_setor(text), private.prioridade_offline(uuid, text), private.dados_offline(),
  private.offline_uma_vez(), private.offline_prioridade() from public, anon;

do $$
declare t text;
begin
  foreach t in array array['customers','customer_machines','machine_models','departments','equipment','expenses','job_functions',
    'maintenance_orders','materials','payroll_payments','production_cost_entries','production_orders','production_stages',
    'sales_order_items','sales_orders','stock_movements','stock_request_items','stock_requests','tooling','tooling_movements',
    'profiles','system_settings','tasks','work_reports','employee_compensation'] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop trigger if exists aa_offline_uma_vez on public.%I', t);
    execute format('create trigger aa_offline_uma_vez before insert or update or delete on public.%I for each statement execute function private.offline_uma_vez()', t);
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'updated_at') then
      execute format('drop trigger if exists aa_offline_prioridade on public.%I', t);
      execute format('create trigger aa_offline_prioridade before update or delete on public.%I for each row execute function private.offline_prioridade()', t);
    end if;
  end loop;
  -- As outras máquinas da rede de bancos precisam saber que a mudança foi offline.
  if to_regclass('sync.tracked') is not null then
    insert into sync.tracked (tbl, pk_cols, ignore_cols) values ('public.offline_alteracoes', array['tabela','registro'], '{}') on conflict do nothing;
    if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = 'public.offline_alteracoes'::regclass) then
      create trigger zz_sync_capture after insert or update or delete on public.offline_alteracoes
        for each row execute function sync.capture();
    end if;
  end if;
end $$;
