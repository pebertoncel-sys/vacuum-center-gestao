-- Sincronização entre máquinas (central + filiais), DESLIGADA por padrão.
-- Só tabelas da Vacuum Center listadas em sync.tracked circulam; configurações locais
-- (system_settings), notificações e dados de outros sistemas nunca entram.
-- Cada mudança local vira uma linha em sync.changes; a central repassa as mudanças
-- de uma filial para as outras. Vale a última edição (horário + máquina); edições
-- simultâneas do mesmo registro com conteúdo diferente ficam em sync.conflicts.

create schema if not exists sync;
revoke all on schema sync from public, anon, authenticated;

-- ---------------------------------------------------------------- estado local
create table sync.state (
  id            boolean primary key default true check (id),
  enabled       boolean not null default false,
  role          text not null default 'central' check (role in ('central', 'filial')),
  node          text not null default 'A' check (node ~ '^[A-Z]$'),
  machine_name  text not null default 'Central',
  central_url   text,
  node_key      text,
  push_cursor   bigint not null default 0,
  pull_cursor   bigint not null default 0,
  snapshot_done boolean not null default false,
  last_ok       timestamptz,
  last_error    text,
  last_error_at timestamptz,
  received      bigint not null default 0,
  sent          bigint not null default 0
);
insert into sync.state default values on conflict do nothing;

-- Máquinas autorizadas a sincronizar com esta central.
create table sync.nodes (
  node       text primary key check (node ~ '^[B-Z]$'),
  name       text not null,
  key_hash   text not null,
  created_at timestamptz not null default now(),
  last_seen  timestamptz,
  last_ip    text
);

-- Tabelas que sincronizam (somente dados da Vacuum Center).
create table sync.tracked (
  tbl         text primary key,
  pk_cols     text[] not null,
  ignore_cols text[] not null default '{}'   -- colunas que sozinhas não geram mudança
);

create table sync.changes (
  seq         bigserial primary key,
  tbl         text not null,
  pk          jsonb not null,
  op          char(1) not null check (op in ('U', 'D')),
  row         jsonb,
  changed_at  timestamptz not null,
  origin      text not null,
  base_at     timestamptz,
  base_origin text,
  created_at  timestamptz not null default now()
);
create index changes_origin_seq on sync.changes (origin, seq);
create index changes_created on sync.changes (created_at);

-- Versão atual de cada registro (para decidir quem vence).
create table sync.versions (
  tbl        text not null,
  pk         jsonb not null,
  changed_at timestamptz not null,
  origin     text not null,
  deleted    boolean not null default false,
  primary key (tbl, pk)
);

create table sync.conflicts (
  id               bigserial primary key,
  kind             text not null check (kind in ('edicao', 'estoque', 'erro')),
  tbl              text,
  pk               jsonb,
  kept             jsonb,
  discarded        jsonb,
  kept_origin      text,
  discarded_origin text,
  detail           text,
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz
);

insert into sync.tracked (tbl, pk_cols, ignore_cols)
select t.tbl,
       array(select a.attname::text
               from pg_index i
               join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
              where i.indrelid = t.tbl::regclass and i.indisprimary
              order by array_position(i.indkey::int2[], a.attnum)),
       t.ign
  from (values
    ('public.customers', '{}'::text[]), ('public.customer_machines', '{}'), ('public.machine_models', '{}'),
    ('public.sales_orders', '{}'), ('public.sales_order_items', '{}'),
    ('public.production_orders', '{}'), ('public.production_stages', '{}'), ('public.stage_events', '{}'),
    ('public.production_cost_entries', '{}'),
    ('public.materials', '{current_stock}'), ('public.stock_movements', '{balance_after}'),
    ('public.stock_requests', '{}'), ('public.stock_request_items', '{}'),
    ('public.tooling', '{}'), ('public.tooling_movements', '{}'),
    ('public.maintenance_orders', '{}'),
    ('public.equipment', '{}'), ('public.equipment_devices', '{}'), ('public.equipment_readings', '{}'),
    ('public.departments', '{}'), ('public.job_functions', '{}'),
    ('public.payroll_payments', '{}'), ('public.expenses', '{}'),
    ('public.profiles', '{}'), ('public.role_permissions', '{}'), ('public.audit_logs', '{}'),
    ('auth.users', '{last_sign_in_at,confirmation_sent_at,recovery_sent_at,email_change_sent_at,reauthentication_sent_at,recovery_token,confirmation_token,reauthentication_token,email_change_token_new,email_change_token_current}'),
    ('auth.identities', '{last_sign_in_at}')
  ) as t(tbl, ign);

-- ---------------------------------------------------------------- utilitários
create or replace function sync.pk_of(p_tbl text, p_row jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_object_agg(k, p_row -> k) from sync.tracked t, unnest(t.pk_cols) k where t.tbl = p_tbl;
$$;

create or replace function sync.cols(p_tbl text) returns text[]
language sql stable set search_path = '' as $$
  select array_agg(a.attname::text order by a.attnum)
    from pg_attribute a
   where a.attrelid = p_tbl::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
$$;

-- Conteúdo comparável (sem colunas voláteis).
create or replace function sync.cmp(p_tbl text, p_row jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case when jsonb_typeof(p_row) = 'object' then p_row - (t.ignore_cols || array['updated_at']) end
    from sync.tracked t where t.tbl = p_tbl;
$$;

-- Prefixo dos códigos (PED-B-2026-00001) quando a sincronização está ligada.
create or replace function private.sync_code_prefix() returns text
language sql stable security definer set search_path = '' as $$
  select case when s.enabled then s.node || '-' else '' end from sync.state s;
$$;
grant execute on function private.sync_code_prefix() to authenticated, service_role;

alter table public.sales_orders alter column code set default
  'PED-' || private.sync_code_prefix() || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.sales_order_seq')::text, 5, '0');
alter table public.production_orders alter column code set default
  'OP-' || private.sync_code_prefix() || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.production_order_seq')::text, 5, '0');
alter table public.maintenance_orders alter column code set default
  'OS-' || private.sync_code_prefix() || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.maintenance_order_seq')::text, 5, '0');
alter table public.stock_requests alter column code set default
  'REQ-' || private.sync_code_prefix() || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.stock_request_seq')::text, 5, '0');

-- Números sequenciais (id bigint) intercalados por máquina: A termina em 01, B em 02...
create or replace function sync.set_node_sequences(p_node text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_max bigint; n int := ascii(p_node) - 64;
begin
  for r in select c.table_schema, c.table_name, c.column_name
             from information_schema.columns c
            where c.is_identity = 'YES' and (c.table_schema || '.' || c.table_name) in (select tbl from sync.tracked)
  loop
    execute format('select coalesce(max(%I), 0) from %I.%I', r.column_name, r.table_schema, r.table_name) into v_max;
    execute format('alter table %I.%I alter column %I set increment by 100 restart with %s',
                   r.table_schema, r.table_name, r.column_name, (v_max / 100 + 1) * 100 + n);
  end loop;
end $$;

-- ---------------------------------------------------------------- captura
create or replace function sync.capture() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_tbl text := tg_table_schema || '.' || tg_table_name;
  v_new jsonb; v_old jsonb; v_pk jsonb; v_node text; v_at timestamptz := clock_timestamp(); v_ver record;
begin
  if current_setting('sync.applying', true) = 'on' then return null; end if;   -- mudança recebida: registrada pelo sync_apply
  select node into v_node from sync.state where enabled;
  if v_node is null then return null; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op = 'UPDATE' and sync.cmp(v_tbl, v_new) = sync.cmp(v_tbl, v_old) then return null; end if;
  v_pk := sync.pk_of(v_tbl, coalesce(v_new, v_old));
  select changed_at, origin into v_ver from sync.versions where tbl = v_tbl and pk = v_pk;
  insert into sync.changes (tbl, pk, op, row, changed_at, origin, base_at, base_origin)
  values (v_tbl, v_pk, case when tg_op = 'DELETE' then 'D' else 'U' end, v_new, v_at, v_node, v_ver.changed_at, v_ver.origin);
  insert into sync.versions (tbl, pk, changed_at, origin, deleted)
  values (v_tbl, v_pk, v_at, v_node, tg_op = 'DELETE')
  on conflict (tbl, pk) do update set changed_at = excluded.changed_at, origin = excluded.origin, deleted = excluded.deleted;
  return null;
end $$;

do $$
declare r record;
begin
  for r in select tbl from sync.tracked loop
    execute format('create trigger zz_sync_capture after insert or update or delete on %s for each row execute function sync.capture()', r.tbl);
  end loop;
end $$;

-- Fotografia inicial: tudo que já existe entra na fila ao ligar a sincronização.
create or replace function sync.snapshot() returns bigint
language plpgsql security definer set search_path = '' as $$
declare r record; v_node text; v_at text; v_n bigint := 0; v_c bigint;
begin
  select node into v_node from sync.state;
  for r in select t.tbl, t.pk_cols from sync.tracked t loop
    v_at := case
      when exists (select 1 from pg_attribute where attrelid = r.tbl::regclass and attname = 'updated_at' and not attisdropped) then 't.updated_at'
      when exists (select 1 from pg_attribute where attrelid = r.tbl::regclass and attname = 'created_at' and not attisdropped) then 't.created_at'
      else 'null' end;
    execute format($f$
      with s as (
        select sync.pk_of(%1$L, to_jsonb(t)) as pk, to_jsonb(t) as row, coalesce(%2$s, '2000-01-01'::timestamptz) as at
          from %3$s t
      ), novos as (
        select s.* from s where not exists (select 1 from sync.versions v where v.tbl = %1$L and v.pk = s.pk)
      ), ins as (
        insert into sync.changes (tbl, pk, op, row, changed_at, origin)
        select %1$L, pk, 'U', row, at, %4$L from novos returning 1
      )
      insert into sync.versions (tbl, pk, changed_at, origin)
      select %1$L, pk, at, %4$L from novos on conflict do nothing
    $f$, r.tbl, v_at, r.tbl, v_node);
    get diagnostics v_c = row_count;
    v_n := v_n + v_c;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------- estoque
create or replace function sync.recalc_stock(p_material uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_saldo numeric; v_nome text;
begin
  perform set_config('app.stock_admin_material_id', p_material::text, true);
  begin
    perform private.recalc_material_stock(p_material);
  exception when others then
    -- Baixas feitas em máquinas diferentes deixaram o saldo negativo: aceita e avisa.
    select coalesce(sum(case kind when 'SAIDA' then -quantity else quantity end), 0) into v_saldo
      from public.stock_movements where material_id = p_material;
    update public.materials set current_stock = greatest(v_saldo, 0) where id = p_material;
    select name into v_nome from public.materials where id = p_material;
    if not exists (select 1 from sync.conflicts where kind = 'estoque' and pk = jsonb_build_object('id', p_material) and resolved_at is null) then
      insert into sync.conflicts (kind, tbl, pk, detail)
      values ('estoque', 'public.materials', jsonb_build_object('id', p_material),
              format('Saldo de "%s" ficou %s após sincronizar baixas de máquinas diferentes. Confira e lance um AJUSTE.', v_nome, v_saldo));
      perform private.notify_permission('settings.manage', 'Estoque negativo após sincronizar',
              format('"%s" ficou com saldo %s. Confira e lance um ajuste.', v_nome, v_saldo), 'ESTOQUE', '/estoque/materiais');
    end if;
  end;
  perform set_config('app.stock_admin_material_id', '', true);
end $$;

-- ---------------------------------------------------------------- aplicar mudanças recebidas
create or replace function public.sync_apply(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c jsonb; v_tbl text; v_pk jsonb; v_ver record; v_cur jsonb; v_cols text[]; v_pkcols text[];
  v_newer boolean; v_concurrent boolean; v_differs boolean;
  v_pending jsonb := coalesce(p_changes, '[]'); v_retry jsonb; v_pass int := 0;
  v_applied int := 0; v_skipped int := 0; v_conf int := 0; v_err int := 0; v_lasterr text;
  v_tables text[]; v_mats uuid[] := '{}'; t text; m uuid; v_upd text; v_where text;
begin
  if jsonb_typeof(v_pending) <> 'array' then raise exception 'Formato inválido'; end if;
  perform set_config('sync.applying', 'on', true);
  select array_agg(distinct x ->> 'tbl') into v_tables from jsonb_array_elements(v_pending) x
   where x ->> 'tbl' in (select tbl from sync.tracked);
  -- Sem efeitos colaterais (auditoria duplicada, etapas automáticas, bloqueios): o registro chega pronto.
  foreach t in array coalesce(v_tables, '{}') loop
    if t like 'public.%' then execute format('alter table %s disable trigger user', t); end if;
  end loop;

  loop
    v_pass := v_pass + 1; v_retry := '[]';
    for c in select * from jsonb_array_elements(v_pending) loop
      v_tbl := c ->> 'tbl';
      if v_tbl not in (select tbl from sync.tracked) then v_skipped := v_skipped + 1; continue; end if;  -- só dados da Vacuum Center
      v_pk := c -> 'pk';
      select changed_at, origin, deleted into v_ver from sync.versions where tbl = v_tbl and pk = v_pk;
      if found and v_ver.changed_at = (c ->> 'changed_at')::timestamptz and v_ver.origin = c ->> 'origin' then
        v_skipped := v_skipped + 1; continue;                                   -- já aplicado
      end if;
      v_newer := not found or ((c ->> 'changed_at')::timestamptz, c ->> 'origin') > (v_ver.changed_at, v_ver.origin);
      v_concurrent := found and v_ver.origin <> c ->> 'origin'
                      and (v_ver.changed_at, v_ver.origin) is distinct from ((c ->> 'base_at')::timestamptz, c ->> 'base_origin');
      select pk_cols into v_pkcols from sync.tracked where tbl = v_tbl;
      v_where := (select string_agg(format('t.%1$I = r.%1$I', k), ' and ') from unnest(v_pkcols) k);
      execute format('select to_jsonb(t) from %s t, jsonb_populate_record(null::%s, $1) r where %s', v_tbl, v_tbl, v_where)
        into v_cur using v_pk;
      v_differs := sync.cmp(v_tbl, v_cur) is distinct from sync.cmp(v_tbl, c -> 'row');

      if not v_newer then
        if v_concurrent and v_differs and not exists (
             select 1 from sync.conflicts x where x.tbl = v_tbl and x.pk = v_pk and x.discarded_origin = c ->> 'origin'
                and x.discarded = c -> 'row') then                                 -- já registrado (reenvio)
          insert into sync.conflicts (kind, tbl, pk, kept, discarded, kept_origin, discarded_origin, detail)
          values ('edicao', v_tbl, v_pk, v_cur, c -> 'row', v_ver.origin, c ->> 'origin', 'Editado em duas máquinas; ficou a edição mais recente.');
          v_conf := v_conf + 1;
        end if;
        v_skipped := v_skipped + 1; continue;
      end if;

      begin
        if c ->> 'op' = 'D' then
          execute format('delete from %s t using jsonb_populate_record(null::%s, $1) r where %s', v_tbl, v_tbl, v_where) using v_pk;
        else
          v_cols := sync.cols(v_tbl);
          v_upd := (select string_agg(format('%1$I = excluded.%1$I', k), ', ') from unnest(v_cols) k where k <> all (v_pkcols));
          execute format('insert into %s (%s) overriding system value select %s from jsonb_populate_record(null::%s, $1) on conflict (%s) do %s',
                         v_tbl,
                         (select string_agg(quote_ident(k), ', ') from unnest(v_cols) k),
                         (select string_agg(quote_ident(k), ', ') from unnest(v_cols) k),
                         v_tbl,
                         (select string_agg(quote_ident(k), ', ') from unnest(v_pkcols) k),
                         coalesce('update set ' || v_upd, 'nothing'))
            using c -> 'row';
        end if;
      exception
        when foreign_key_violation then
          if v_pass < 4 then v_retry := v_retry || jsonb_build_array(c); continue; end if;
          v_err := v_err + 1; v_lasterr := sqlerrm;
          insert into sync.conflicts (kind, tbl, pk, discarded, discarded_origin, detail)
          values ('erro', v_tbl, v_pk, c -> 'row', c ->> 'origin', 'Não aplicado: ' || sqlerrm);
          continue;
        when others then
          v_err := v_err + 1; v_lasterr := sqlerrm;
          insert into sync.conflicts (kind, tbl, pk, discarded, discarded_origin, detail)
          values ('erro', v_tbl, v_pk, c -> 'row', c ->> 'origin', 'Não aplicado: ' || sqlerrm);
          continue;
      end;

      if v_concurrent and v_differs and v_cur is not null then
        insert into sync.conflicts (kind, tbl, pk, kept, discarded, kept_origin, discarded_origin, detail)
        values ('edicao', v_tbl, v_pk, c -> 'row', v_cur, c ->> 'origin', v_ver.origin, 'Editado em duas máquinas; ficou a edição mais recente.');
        v_conf := v_conf + 1;
      end if;

      -- Registra para repassar às outras máquinas e guarda a versão vencedora.
      insert into sync.changes (tbl, pk, op, row, changed_at, origin, base_at, base_origin)
      values (v_tbl, v_pk, c ->> 'op', c -> 'row', (c ->> 'changed_at')::timestamptz, c ->> 'origin',
              (c ->> 'base_at')::timestamptz, c ->> 'base_origin');
      insert into sync.versions (tbl, pk, changed_at, origin, deleted)
      values (v_tbl, v_pk, (c ->> 'changed_at')::timestamptz, c ->> 'origin', c ->> 'op' = 'D')
      on conflict (tbl, pk) do update set changed_at = excluded.changed_at, origin = excluded.origin, deleted = excluded.deleted;
      v_applied := v_applied + 1;

      if v_tbl = 'public.materials' then v_mats := v_mats || (v_pk ->> 'id')::uuid; end if;
      if v_tbl = 'public.stock_movements' then
        v_mats := v_mats || coalesce((c -> 'row' ->> 'material_id')::uuid, (v_cur ->> 'material_id')::uuid);
      end if;
    end loop;
    exit when jsonb_array_length(v_retry) = 0;
    v_pending := v_retry;
  end loop;

  foreach t in array coalesce(v_tables, '{}') loop
    if t like 'public.%' then execute format('alter table %s enable trigger user', t); end if;
  end loop;

  perform set_config('sync.applying', 'off', true);
  -- Saldo recalculado a partir das movimentações de todas as máquinas.
  for m in select distinct x from unnest(v_mats) x where x is not null and exists (select 1 from public.materials where id = x) loop
    perform sync.recalc_stock(m);
  end loop;

  if v_conf > 0 then
    perform private.notify_permission('settings.manage', 'Conflito de sincronização',
      format('%s registro(s) foram editados em duas máquinas ao mesmo tempo. Veja em Configurações > Sincronizar Dados.', v_conf),
      'GERAL', '/admin/configuracoes');
  end if;
  update sync.state set received = received + v_applied where id;
  return jsonb_build_object('applied', v_applied, 'skipped', v_skipped, 'conflicts', v_conf, 'errors', v_err, 'last_error', v_lasterr);
end $$;

-- ---------------------------------------------------------------- leitura de mudanças
create or replace function public.sync_changes_since(p_after bigint, p_only_origin text default null,
                                                     p_exclude_origin text default null, p_limit int default 500)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (
    select * from sync.changes
     where (seq > p_after or created_at > now() - interval '30 seconds')   -- janela para transações lentas
       and (p_only_origin is null or origin = p_only_origin)
       and (p_exclude_origin is null or origin <> p_exclude_origin)
     order by seq limit p_limit
  )
  select jsonb_build_object(
    'changes', coalesce((select jsonb_agg(jsonb_build_object('tbl', tbl, 'pk', pk, 'op', op, 'row', row, 'changed_at', changed_at,
                                                            'origin', origin, 'base_at', base_at, 'base_origin', base_origin) order by seq) from c), '[]'),
    'more', (select count(*) from c) = p_limit,
    'last_seq', case when (select count(*) from c) = p_limit then (select max(seq) from c)
                     else greatest(p_after, coalesce((select max(seq) from c), 0),
                                   coalesce((select max(seq) from sync.changes where created_at < now() - interval '30 seconds'), 0)) end);
$$;

-- ---------------------------------------------------------------- configuração e status
create or replace function public.sync_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'role', s.role, 'node', s.node, 'machine_name', s.machine_name,
    'central_url', s.central_url, 'connected', s.node_key is not null,
    'last_ok', s.last_ok, 'last_error', s.last_error, 'last_error_at', s.last_error_at,
    'received', s.received, 'sent', s.sent,
    'pending', (select count(*) from sync.changes where origin = s.node and seq > s.push_cursor),
    'conflicts_open', (select count(*) from sync.conflicts where resolved_at is null),
    'nodes', coalesce((select jsonb_agg(jsonb_build_object('node', n.node, 'name', n.name, 'last_seen', n.last_seen, 'last_ip', n.last_ip,
                                                           'created_at', n.created_at) order by n.node) from sync.nodes n), '[]'))
  from sync.state s;
$$;

create or replace function public.sync_secret() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', enabled, 'role', role, 'node', node, 'central_url', central_url, 'node_key', node_key,
                            'push_cursor', push_cursor, 'pull_cursor', pull_cursor) from sync.state;
$$;

create or replace function public.sync_configure(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s sync.state; v_snap bigint := 0;
begin
  select * into s from sync.state;
  if p ? 'role' and p ->> 'role' = 'filial' then
    if coalesce(p ->> 'node', '') !~ '^[B-Z]$' or coalesce(p ->> 'central_url', '') !~ '^https?://' or coalesce(p ->> 'node_key', '') = '' then
      raise exception 'Código de conexão inválido.' using errcode = 'P0001';
    end if;
    if s.snapshot_done and s.node <> p ->> 'node' then
      raise exception 'Esta máquina já sincronizou como "%". Para trocar a letra, peça uma nova instalação.', s.node using errcode = 'P0001';
    end if;
    update sync.state set role = 'filial', node = p ->> 'node', central_url = rtrim(p ->> 'central_url', '/'), node_key = p ->> 'node_key',
           machine_name = coalesce(nullif(p ->> 'machine_name', ''), machine_name), pull_cursor = 0 where id;
  elsif p ? 'role' and p ->> 'role' = 'central' then
    if s.snapshot_done and s.node <> 'A' then
      raise exception 'Esta máquina já sincronizou como filial "%".', s.node using errcode = 'P0001';
    end if;
    update sync.state set role = 'central', node = 'A', central_url = null, node_key = null where id;
  end if;
  if p ? 'machine_name' then update sync.state set machine_name = coalesce(nullif(p ->> 'machine_name', ''), machine_name) where id; end if;
  if p ? 'enabled' then
    if (p ->> 'enabled')::boolean then
      select * into s from sync.state;
      if s.role = 'filial' and s.node_key is null then
        raise exception 'Cole o código de conexão da central antes de ativar.' using errcode = 'P0001';
      end if;
      update sync.state set enabled = true where id;
      perform sync.set_node_sequences(s.node);
      if not s.snapshot_done then
        v_snap := sync.snapshot();
        update sync.state set snapshot_done = true where id;
      end if;
    else
      update sync.state set enabled = false where id;
    end if;
  end if;
  return public.sync_status() || jsonb_build_object('snapshot', v_snap);
end $$;

create or replace function public.sync_record(p_push bigint, p_pull bigint, p_sent int, p_error text) returns void
language sql security definer set search_path = '' as $$
  update sync.state set
    push_cursor = greatest(push_cursor, coalesce(p_push, push_cursor)),
    pull_cursor = greatest(pull_cursor, coalesce(p_pull, pull_cursor)),
    sent = sent + coalesce(p_sent, 0),
    last_ok = case when p_error is null then now() else last_ok end,
    last_error = p_error,
    last_error_at = case when p_error is null then last_error_at else now() end where id;
$$;

create or replace function public.sync_node_add(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_node text; v_key text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'Informe o nome da máquina.' using errcode = 'P0001'; end if;
  select l into v_node from unnest(string_to_array('B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S,T,U,V,W,X,Y,Z', ',')) l
   where l not in (select node from sync.nodes) order by l limit 1;
  if v_node is null then raise exception 'Limite de 25 máquinas atingido.' using errcode = 'P0001'; end if;
  insert into sync.nodes (node, name, key_hash) values (v_node, trim(p_name), encode(extensions.digest(v_key, 'sha256'), 'hex'));
  return jsonb_build_object('node', v_node, 'key', v_key, 'name', trim(p_name));
end $$;

create or replace function public.sync_node_remove(p_node text) returns void
language sql security definer set search_path = '' as $$ delete from sync.nodes where node = p_node; $$;

create or replace function public.sync_node_check(p_node text, p_key text, p_ip text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from sync.state where enabled and role = 'central') then return false; end if;
  update sync.nodes set last_seen = now(), last_ip = p_ip
   where node = p_node and key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
  return found;
end $$;

create or replace function public.sync_conflicts(p_limit int default 50) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(c) order by c.id desc), '[]') from (
    select * from sync.conflicts order by (resolved_at is null) desc, id desc limit p_limit) c;
$$;

create or replace function public.sync_conflict_resolve(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  update sync.conflicts set resolved_at = now() where (p_id is null or id = p_id) and resolved_at is null;
$$;

do $$
declare f text;
begin
  foreach f in array array['sync_apply(jsonb)', 'sync_changes_since(bigint,text,text,int)', 'sync_status()', 'sync_secret()',
                           'sync_configure(jsonb)', 'sync_record(bigint,bigint,int,text)', 'sync_node_add(text)',
                           'sync_node_remove(text)', 'sync_node_check(text,text,text)', 'sync_conflicts(int)',
                           'sync_conflict_resolve(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
