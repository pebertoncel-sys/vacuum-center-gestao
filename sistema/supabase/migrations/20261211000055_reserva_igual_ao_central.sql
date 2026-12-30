-- Reserva igual ao central (29/12/2026)
-- Toda vez que uma reserva liga e o central está no ar, os dados dela são apagados e dão lugar a uma cópia exata do central.
-- 1) A cópia chega inteira a uma área separada. 2) Se a reserva tem algo que o central ainda não tem, nada é apagado: primeiro envia.
-- 3) Apagar e gravar acontecem numa operação só: se algo falhar no meio, fica tudo como estava.

create table if not exists sync.espelho (
  tbl text not null, pk jsonb not null, row jsonb, changed_at timestamptz not null, origin text not null, deleted boolean not null,
  primary key (tbl, pk)
);
create table if not exists sync.espelho_info (
  id boolean primary key default true check (id), total bigint not null, seq bigint not null, recusados jsonb not null default '[]', em timestamptz not null default now()
);
alter table sync.espelho enable row level security;
alter table sync.espelho_info enable row level security;
revoke all on sync.espelho, sync.espelho_info from public, anon, authenticated;

-- ---------------------------------------------------------------- no central: entrega a cópia
create or replace function public.sync_copia_inicio() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from sync.state where enabled and node = 'A' and role = 'central') then
    raise exception 'Só o central entrega a cópia completa.' using errcode = 'P0001';
  end if;
  perform sync.snapshot();   -- registro que ainda não estava na fila entra agora
  return jsonb_build_object(
    'seq', (select coalesce(max(seq), 0) from sync.changes),
    'total', (select count(*) from sync.versions),
    -- O que chegou aqui e não pôde ser gravado: fica guardado na lista de conflitos do central.
    'recusados', (select coalesce(jsonb_agg(distinct jsonb_build_object('tbl', tbl, 'pk', pk)), '[]') from sync.conflicts where kind = 'erro'));
end $$;

create or replace function public.sync_copia_pagina(p_tbl text, p_pk text, p_limit integer default 500) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_row jsonb; v_where text; v jsonb[] := '{}'; v_n int := 0; v_t text; v_k text;
begin
  for r in select v.*, t.pk_cols from sync.versions v join sync.tracked t on t.tbl = v.tbl
            where (v.tbl collate "C", v.pk::text collate "C") > (coalesce(p_tbl, ''), coalesce(p_pk, ''))
            order by v.tbl collate "C", v.pk::text collate "C" limit p_limit loop
    v_row := null;
    if not r.deleted then
      v_where := (select string_agg(format('t.%1$I = r.%1$I', k), ' and ') from unnest(r.pk_cols) k);
      execute format('select to_jsonb(t) from %s t, jsonb_populate_record(null::%s, $1) r where %s', r.tbl, r.tbl, v_where) into v_row using r.pk;
    end if;
    v := v || jsonb_build_object('tbl', r.tbl, 'pk', r.pk, 'row', v_row, 'changed_at', r.changed_at, 'origin', r.origin, 'deleted', r.deleted);
    v_n := v_n + 1; v_t := r.tbl; v_k := r.pk::text;
  end loop;
  return jsonb_build_object('linhas', to_jsonb(v), 'tbl', v_t, 'pk', v_k, 'fim', v_n < p_limit);
end $$;

-- ---------------------------------------------------------------- na reserva: guarda a cópia numa área separada
create or replace function public.sync_espelho_comecar(p_inicio jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from sync.espelho where true;
  delete from sync.espelho_info where true;
  insert into sync.espelho_info (total, seq, recusados)
  values ((p_inicio ->> 'total')::bigint, (p_inicio ->> 'seq')::bigint, coalesce(p_inicio -> 'recusados', '[]'));
end $$;

create or replace function public.sync_espelho_guardar(p_linhas jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into sync.espelho (tbl, pk, row, changed_at, origin, deleted)
  select x.tbl, x.pk, nullif(x.row, 'null'::jsonb), x.changed_at, x.origin, x.deleted
    from jsonb_to_recordset(p_linhas) x(tbl text, pk jsonb, row jsonb, changed_at timestamptz, origin text, deleted boolean)
  on conflict (tbl, pk) do update set row = excluded.row, changed_at = excluded.changed_at, origin = excluded.origin, deleted = excluded.deleted;
$$;

-- Tabelas que apontam uma para a outra (setor e responsável) não saem enquanto a ligação existir: solta as ligações opcionais.
create or replace function sync.soltar(p_tbl text) returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  for k in select distinct a.attname::text from pg_constraint c
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
            where c.contype = 'f' and c.conrelid = p_tbl::regclass and not a.attnotnull loop
    begin execute format('update %s set %I = null where %I is not null', p_tbl, k, k);
    exception when check_violation then null;
    end;
  end loop;
end $$;
revoke all on function sync.soltar(text) from public, anon, authenticated;

-- A entrada na rede "trocando os dados" parava no mesmo ponto quando algum setor tinha responsável.
do $$
declare d text := pg_get_functiondef('sync.esvaziar()'::regprocedure); v_de text := 'v_pass := v_pass + 1; v_falta := 0;';
begin
  if position('sync.soltar' in d) > 0 then return; end if;
  if position(v_de in d) = 0 then raise exception 'sync.esvaziar diferente do esperado'; end if;
  execute replace(d, v_de, v_de || ' if v_pass = 6 then foreach t in array v_tabs loop perform sync.soltar(t); end loop; end if;');
end $$;

-- ---------------------------------------------------------------- na reserva: apaga tudo e grava a cópia (tudo ou nada)
-- Devolve {"falta": n} sem mexer em nada quando esta máquina tem algo que o central ainda não recebeu.
create or replace function sync.espelhar() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s sync.state; i sync.espelho_info; t text; v_n bigint; v_m bigint; v_total bigint := 0; v_sobra bigint := 0; v_falta int; v_pass int := 0;
  v_pub text[]; v_pend text[]; v_resto text[]; v_adiar text[] := '{}'; v_cols text[]; v_nulos text[]; v_pks text[]; v_sel text; v_email jsonb;
begin
  select * into s from sync.state;
  if not s.enabled or s.role <> 'filial' or s.node = 'A' then raise exception 'Só uma reserva pode ser trocada pela cópia do central.'; end if;
  select * into i from sync.espelho_info where em > now() - interval '30 minutes';
  if not found or (select count(*) from sync.espelho) < i.total then raise exception 'A cópia do central não chegou inteira.'; end if;
  if not exists (select 1 from sync.espelho where tbl = 'public.profiles' and row ->> 'role' = 'admin' and row ->> 'status' = 'ACTIVE') then
    raise exception 'A cópia do central veio sem nenhum administrador.';
  end if;

  perform set_config('sync.applying', 'on', true);
  perform set_config('lock_timeout', '20s', true);
  select array_agg(tbl order by tbl) into v_pub from sync.tracked where tbl like 'public.%';
  -- Desligar as regras das tabelas também segura as gravações até o fim (as leituras continuam).
  foreach t in array v_pub loop execute format('alter table %s disable trigger user', t); end loop;
  lock table auth.users, auth.identities, private.ponto_config, sync.versions in share row exclusive mode;

  select count(*) into v_n from sync.versions v
   where not exists (select 1 from sync.espelho e where e.tbl = v.tbl and e.pk = v.pk and (e.changed_at, e.origin) >= (v.changed_at, v.origin))
     and not exists (select 1 from jsonb_array_elements(i.recusados) x where x ->> 'tbl' = v.tbl and x -> 'pk' = v.pk);
  if v_n > 0 then
    foreach t in array v_pub loop execute format('alter table %s enable trigger user', t); end loop;
    perform set_config('sync.applying', 'off', true);
    return jsonb_build_object('falta', v_n);
  end if;

  -- Quantos registros daqui não existem no central (só para contar na tela).
  foreach t in array v_pub || array['auth.users'] loop
    execute format('select count(*) from %1$s t where not sync.so_desta(%1$L, to_jsonb(t))
                       and not exists (select 1 from sync.espelho e where e.tbl = %1$L and e.pk = sync.pk_of(%1$L, to_jsonb(t)) and e.row is not null)', t) into v_m;
    v_sobra := v_sobra + v_m;
  end loop;

  -- 1) Limpa. Fica só o que é desta máquina: endereço, servidor de e-mail e a conta do Google ligada a ela.
  select to_jsonb(c) into v_email from (select id, vinculado_por from public.email_conexao where vinculado_por is not null limit 1) c;
  update public.system_settings set updated_by = null where updated_by is not null;
  delete from public.system_settings x where not sync.so_desta('public.system_settings', to_jsonb(x));
  loop
    v_pass := v_pass + 1; v_falta := 0;
    if v_pass = 6 then foreach t in array v_pub loop perform sync.soltar(t); end loop; end if;
    foreach t in array v_pub loop
      continue when t = 'public.system_settings';
      begin execute format('delete from %s where true', t);
      exception when foreign_key_violation then v_falta := v_falta + 1;
      end;
    end loop;
    exit when v_falta = 0;
    if v_pass >= 15 then raise exception 'Não consegui limpar os dados desta máquina.'; end if;
  end loop;
  -- As contas que existem no central ficam (só são atualizadas), para não desconectar quem está usando esta máquina.
  delete from auth.identities x where not exists (select 1 from sync.espelho e where e.tbl = 'auth.identities' and e.row is not null and e.row ->> 'id' = x.id::text);
  delete from auth.users x where not exists (select 1 from sync.espelho e where e.tbl = 'auth.users' and e.row is not null and e.row ->> 'id' = x.id::text);

  -- 2) Grava a cópia. Cada tabela entra depois daquelas de que depende; num círculo (setor e responsável), a ligação entra no fim.
  select array_agg(tbl order by tbl) into v_pend from sync.tracked;
  v_pass := 0;
  while coalesce(array_length(v_pend, 1), 0) > 0 loop
    v_pass := v_pass + 1; v_resto := '{}';
    if v_pass > 80 then raise exception 'Não consegui gravar a cópia: %', v_pend; end if;
    foreach t in array v_pend loop
      select sync.cols(t), pk_cols into v_cols, v_pks from sync.tracked where tbl = t;
      v_nulos := case when t = any (v_adiar) then (
        select array_agg(distinct a.attname::text) from pg_constraint c
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
         where c.contype = 'f' and c.conrelid = t::regclass and not a.attnotnull and a.attname <> all (v_pks)) end;
      v_sel := (select string_agg(case when k = any (coalesce(v_nulos, '{}')) then 'null' else format('r.%I', k) end, ', ' order by n) from unnest(v_cols) with ordinality u(k, n));
      begin
        execute format('insert into %1$s (%2$s) overriding system value select %3$s from sync.espelho e, jsonb_populate_record(null::%1$s, e.row) r
                          where e.tbl = %4$L and e.row is not null on conflict (%5$s) do %6$s', t,
          (select string_agg(quote_ident(k), ', ' order by n) from unnest(v_cols) with ordinality u(k, n)), v_sel, t,
          (select string_agg(quote_ident(k), ', ') from unnest(v_pks) k),
          coalesce('update set ' || (select string_agg(format('%1$I = excluded.%1$I', k), ', ') from unnest(v_cols) k where k <> all (v_pks)), 'nothing'));
      exception when foreign_key_violation then v_resto := v_resto || t;
      end;
    end loop;
    -- Ninguém avançou: solta as ligações opcionais de uma tabela por vez.
    if v_resto = v_pend then
      select x into t from unnest(v_resto) x where x <> all (v_adiar) order by x limit 1;
      if t is null then raise exception 'Não consegui gravar a cópia: %', v_resto; end if;
      v_adiar := v_adiar || t;
    end if;
    v_pend := v_resto;
  end loop;
  foreach t in array v_adiar loop
    select sync.cols(t), pk_cols into v_cols, v_pks from sync.tracked where tbl = t;
    execute format('update %1$s t set %2$s from sync.espelho e, jsonb_populate_record(null::%1$s, e.row) r where e.tbl = %3$L and e.row is not null and %4$s', t,
      (select string_agg(format('%1$I = r.%1$I', k), ', ') from unnest(v_cols) k where k <> all (v_pks)), t,
      (select string_agg(format('t.%1$I = r.%1$I', k), ' and ') from unnest(v_pks) k));
  end loop;
  if v_email is not null then
    update public.email_conexao c set vinculado_por = p.id from public.profiles p where to_jsonb(c) -> 'id' = v_email -> 'id' and p.id::text = v_email ->> 'vinculado_por';
  end if;

  -- 3) Confere tabela por tabela antes de valer.
  for t in select tbl from sync.tracked loop
    execute format('select count(*) from %1$s t where not sync.so_desta(%1$L, to_jsonb(t))', t) into v_n;
    select count(*) into v_m from sync.espelho e where e.tbl = t and e.row is not null and not sync.so_desta(t, e.row);
    if v_n <> v_m then raise exception 'A cópia de % não bateu (% aqui, % no central).', t, v_n, v_m; end if;
    v_total := v_total + v_n;
  end loop;

  -- 4) A partir daqui esta máquina conhece exatamente o que o central conhece.
  delete from sync.changes where true;
  delete from sync.versions where true;
  delete from sync.conflicts where true;
  insert into sync.versions (tbl, pk, changed_at, origin, deleted) select tbl, pk, changed_at, origin, deleted from sync.espelho where deleted or row is not null;
  insert into sync.changes (tbl, pk, op, row, changed_at, origin)
  select tbl, pk, case when deleted then 'D' else 'U' end, row, changed_at, origin from sync.espelho where deleted or row is not null order by changed_at, tbl;
  update sync.peers set push_cursor = 0 where peer <> 'A';
  insert into sync.peers (peer) values ('A') on conflict do nothing;
  update sync.peers set push_cursor = (select coalesce(max(seq), 0) from sync.changes), pull_cursor = i.seq where peer = 'A';
  foreach t in array v_pub loop execute format('alter table %s enable trigger user', t); end loop;
  delete from sync.espelho where true;
  delete from sync.espelho_info where true;
  perform set_config('sync.applying', 'off', true);
  perform public.sync_ajustar_numeracao();
  return jsonb_build_object('registros', v_total, 'sobra', v_sobra);
end $$;
revoke all on function sync.espelhar() from public, anon, authenticated;

-- Manda de novo ao central o que esta máquina registrou (sem incluir sobras antigas que nunca fizeram parte da rede).
create or replace function public.sync_reenviar(p_peer text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_row jsonb; v_where text;
begin
  -- Registro sem o histórico de envio: recria, senão ele nunca chegaria ao central e a limpeza ficaria parada.
  for r in select v.*, t.pk_cols from sync.versions v join sync.tracked t on t.tbl = v.tbl
            where not exists (select 1 from sync.changes c where c.tbl = v.tbl and c.pk = v.pk and c.changed_at = v.changed_at and c.origin = v.origin) loop
    v_row := null;
    if not r.deleted then
      v_where := (select string_agg(format('t.%1$I = r.%1$I', k), ' and ') from unnest(r.pk_cols) k);
      execute format('select to_jsonb(t) from %s t, jsonb_populate_record(null::%s, $1) r where %s', r.tbl, r.tbl, v_where) into v_row using r.pk;
      if v_row is null then delete from sync.versions where tbl = r.tbl and pk = r.pk; continue; end if;   -- não existe mais aqui: não há o que enviar
    end if;
    insert into sync.changes (tbl, pk, op, row, changed_at, origin)
    values (r.tbl, r.pk, case when r.deleted then 'D' else 'U' end, v_row, r.changed_at, r.origin);
  end loop;
  update sync.peers set push_cursor = 0 where peer = p_peer;
end $$;

do $$
declare f text;
begin
  foreach f in array array['sync_copia_inicio()', 'sync_copia_pagina(text, text, integer)', 'sync_espelho_comecar(jsonb)', 'sync_espelho_guardar(jsonb)', 'sync_reenviar(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
