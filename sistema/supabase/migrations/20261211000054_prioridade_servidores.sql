-- Prioridade dos servidores e cópia completa (29/12/2026)
-- 1) As tabelas que ainda ficavam só em cada máquina passam a circular na rede (convites, avisos, leituras de conversa,
--    totens, segredo do ponto, configurações). 2) Lista de servidores em ordem: o central primeiro, depois a ordem da TI.
-- 3) Conferência da cópia entre as máquinas.

-- ---------------------------------------------------------------- o que continua sendo só de cada máquina
create or replace function sync.so_desta(p_tbl text, p_row jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case p_tbl
    -- endereço e servidor de e-mail: a senha do e-mail fica cifrada com a chave de cada máquina
    when 'public.system_settings' then p_row ->> 'key' = 'app.public_url' or p_row ->> 'key' like 'smtp.%'
    when 'public.notifications' then p_row ->> 'title' = 'Conflito de sincronização'
    else false end;
$$;
revoke all on function sync.so_desta(text, jsonb) from public, anon, authenticated;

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
  if sync.so_desta(v_tbl, coalesce(v_new, v_old)) then return null; end if;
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

-- Numa reserva, as configurações e o segredo do ponto criados na instalação não entram na fila: valem os do central.
create or replace function sync.snapshot() returns bigint
language plpgsql security definer set search_path = '' as $$
declare r record; v_node text; v_role text; v_at text; v_n bigint := 0; v_c bigint;
begin
  select node, role into v_node, v_role from sync.state;
  for r in select t.tbl, t.pk_cols from sync.tracked t loop
    continue when v_role = 'filial' and r.tbl in ('public.system_settings', 'private.ponto_config');
    v_at := case
      when exists (select 1 from pg_attribute where attrelid = r.tbl::regclass and attname = 'updated_at' and not attisdropped) then 't.updated_at'
      when exists (select 1 from pg_attribute where attrelid = r.tbl::regclass and attname = 'created_at' and not attisdropped) then 't.created_at'
      else 'null' end;
    execute format($f$
      with s as (
        select sync.pk_of(%1$L, to_jsonb(t)) as pk, to_jsonb(t) as row, coalesce(%2$s, '2000-01-01'::timestamptz) as at
          from %3$s t where not sync.so_desta(%1$L, to_jsonb(t))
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

-- ---------------------------------------------------------------- tabelas que passam a circular
insert into sync.tracked (tbl, pk_cols, ignore_cols) values
  ('public.invitations', '{id}', '{}'),
  ('public.notifications', '{id}', '{}'),
  ('public.conversation_reads', '{conversation_id,user_id}', '{}'),
  ('public.offline_itens', '{id}', '{}'),             -- lançamento já enviado a uma máquina não entra de novo em outra
  ('public.ponto_totens', '{id}', '{visto_em}'),
  ('public.ponto_totem_chaves', '{id}', '{visto_em}'),
  ('private.ponto_config', '{id}', '{}'),             -- com o mesmo segredo, etiquetas e QR do ponto valem em todas
  ('public.system_settings', '{key}', '{updated_by}')
on conflict (tbl) do nothing;

do $$
declare t text; f text; d text;
begin
  foreach t in array array['public.invitations', 'public.notifications', 'public.conversation_reads', 'public.offline_itens',
                           'public.ponto_totens', 'public.ponto_totem_chaves', 'private.ponto_config', 'public.system_settings'] loop
    execute format('drop trigger if exists zz_sync_capture on %s', t);
    execute format('create trigger zz_sync_capture after insert or update or delete on %s for each row execute function sync.capture()', t);
  end loop;

  -- Ao entrar na rede os dados saem, mas as configurações ficam (as desta máquina valem só nela; as outras chegam do central).
  foreach f in array array['sync.esvaziar()', 'sync.limpar_instalacao_nova()'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position($x$tbl like 'public.%'$x$ in d) = 0 then raise exception 'função % diferente do esperado', f; end if;
    execute replace(d, $x$tbl like 'public.%'$x$, $x$tbl like 'public.%' and tbl <> 'public.system_settings'$x$);
  end loop;

  -- O que já foi aplicado e chega repetido não mexe mais nas tabelas (a troca agora é a cada 5 segundos).
  d := pg_get_functiondef('public.sync_apply(jsonb)'::regprocedure);
  if position($x$where x ->> 'tbl' in (select tbl from sync.tracked);$x$ in d) = 0 then raise exception 'sync_apply diferente do esperado'; end if;
  execute replace(d, $x$where x ->> 'tbl' in (select tbl from sync.tracked);$x$,
    $x$where x ->> 'tbl' in (select tbl from sync.tracked)
     and not exists (select 1 from sync.versions v where v.tbl = x ->> 'tbl' and v.pk = x -> 'pk'
                        and v.changed_at = (x ->> 'changed_at')::timestamptz and v.origin = x ->> 'origin');$x$);
end $$;

-- Máquinas que já estão na rede: o que existe nestas tabelas entra na fila, e tudo é buscado de novo
-- (uma máquina que atualizou antes desta já tinha mandado, e aqui ainda não havia onde guardar).
do $$
begin
  if (select snapshot_done from sync.state) then
    perform sync.snapshot();
    update sync.peers set pull_cursor = 0 where true;
  end if;
end $$;

-- ---------------------------------------------------------------- ordem dos servidores
-- O central é sempre a máquina A (quem entra na rede recebe de B em diante) e sempre o primeiro. Depois vale a ordem escolhida pela TI (configuração rede.prioridade); o resto, por letra.
create or replace function public.rede_servidores() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not s.enabled then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('no', n.node, 'nome', n.name, 'url', n.url, 'central', n.node = 'A', 'eu', n.node = s.node)
                     order by n.node <> 'A', coalesce(o.pos, 1000), n.node)
      from sync.nodes n
      left join (select v.no, min(v.pos) as pos from public.system_settings g, jsonb_array_elements_text(g.value) with ordinality v(no, pos)
                  where g.key = 'rede.prioridade' and jsonb_typeof(g.value) = 'array' group by v.no) o on o.no = n.node
     where not n.removido), '[]') end
  from sync.state s;
$$;
revoke all on function public.rede_servidores() from public, anon, authenticated;
grant execute on function public.rede_servidores() to service_role;

create or replace function public.rede_definir_prioridade(p_ordem text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('settings.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  if coalesce(array_length(p_ordem, 1), 0) = 0 or exists (select 1 from unnest(p_ordem) x where x is null or x !~ '^[A-Z]$') then
    raise exception 'Ordem inválida' using errcode = 'P0001';
  end if;
  insert into public.system_settings (key, value, description, is_public)
  values ('rede.prioridade', to_jsonb(p_ordem), 'Ordem dos servidores: qual assume quando o central cai.', false)
  on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public.rede_definir_prioridade(text[]) from public, anon;
grant execute on function public.rede_definir_prioridade(text[]) to authenticated;

create or replace function public.rede_passe() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_corpo text; v_ass text; v_maq jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and status = 'ACTIVE') then return null; end if;
  if not (select enabled from sync.state) then return null; end if;
  -- "maquinas" fica para os aparelhos que ainda estão com a versão anterior do app.
  select coalesce(jsonb_agg(jsonb_build_object('nome', n.name, 'url', n.url) order by n.node), '[]') into v_maq
    from sync.nodes n, sync.state s where n.node <> s.node and not n.removido and n.url is not null;
  v_corpo := auth.uid()::text || '.' || floor(extract(epoch from now() + interval '7 days'))::bigint || '.' || private.rede_marca_senha(auth.uid());
  v_ass := private.rede_assinar(v_corpo);
  return jsonb_build_object('passe', v_corpo || '.' || v_ass, 'maquinas', v_maq, 'servidores', public.rede_servidores());
end $$;

-- ---------------------------------------------------------------- conferência da cópia
-- Por tabela: quantos registros e uma impressão das versões. Iguais nas duas máquinas = cópia completa.
create or replace function public.sync_contagem() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; v jsonb := '{}'; v_n bigint; v_v text;
begin
  for r in select tbl from sync.tracked order by tbl loop
    execute format('select count(*) from %s t where not sync.so_desta(%L, to_jsonb(t))', r.tbl, r.tbl) into v_n;
    select md5(coalesce(string_agg(x.pk::text || extract(epoch from x.changed_at) || x.origin || x.deleted, ',' order by x.pk::text collate "C"), '')) into v_v
      from sync.versions x where x.tbl = r.tbl;
    v := v || jsonb_build_object(r.tbl, jsonb_build_object('n', v_n, 'v', v_v));
  end loop;
  return v;
end $$;

-- Passa tudo de novo entre esta máquina e a outra (o que já está igual é só conferido).
create or replace function public.sync_recopiar(p_peer text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- Registro que sumiu daqui sem ter sido apagado pelo sistema: esquece que já veio, para ser aceito de novo.
  for r in select tbl from sync.tracked loop
    execute format('delete from sync.versions v where v.tbl = %L and not v.deleted
                       and not exists (select 1 from %s t where sync.pk_of(%L, to_jsonb(t)) = v.pk)', r.tbl, r.tbl, r.tbl);
  end loop;
  perform sync.snapshot();
  update sync.peers set push_cursor = 0, pull_cursor = 0 where peer = p_peer;
end $$;
revoke all on function public.sync_contagem(), public.sync_recopiar(text) from public, anon, authenticated;
grant execute on function public.sync_contagem(), public.sync_recopiar(text) to service_role;

-- Com mais de 500 mudanças em 30 segundos (máquina nova entrando, importação), a leitura voltava sempre às mesmas 500
-- primeiras e a cópia parava. Agora a página anda sempre; as que apareceram atrasadas vão junto com a última.
create or replace function public.sync_changes_since(p_after bigint, p_only_origin text default null, p_exclude_origin text default null, p_limit integer default 500)
returns jsonb language sql stable security definer set search_path = '' as $$
  with pag as materialized (
    select * from sync.changes
     where seq > p_after
       and (p_only_origin is null or origin = p_only_origin)
       and (p_exclude_origin is null or origin <> p_exclude_origin)
     order by seq limit p_limit
  ), fim as (select count(*) < p_limit as ultima, max(seq) as maior from pag
  ), c as (
    select * from pag
    union all
    (select x.* from sync.changes x, fim
      where fim.ultima and x.seq <= p_after and x.created_at > now() - interval '30 seconds'   -- janela para transações lentas
        and (p_only_origin is null or x.origin = p_only_origin)
        and (p_exclude_origin is null or x.origin <> p_exclude_origin)
      order by x.seq desc limit 2000)
  )
  select jsonb_build_object(
    'changes', coalesce((select jsonb_agg(jsonb_build_object('tbl', tbl, 'pk', pk, 'op', op, 'row', row, 'changed_at', changed_at,
                                                            'origin', origin, 'base_at', base_at, 'base_origin', base_origin) order by seq) from c), '[]'),
    'more', (select not ultima from fim),
    'last_seq', (select case when ultima then greatest(p_after, coalesce(maior, 0),
                                                       coalesce((select max(seq) from sync.changes where created_at < now() - interval '30 seconds'), 0))
                             else maior end from fim));
$$;

-- Número da última mudança: o servidor confere depois de cada gravação e, se houve novidade, copia na hora.
create or replace function public.sync_ultima() returns bigint
language sql stable security definer set search_path = '' as $$ select coalesce(max(seq), 0) from sync.changes; $$;
revoke all on function public.sync_ultima() from public, anon, authenticated;
grant execute on function public.sync_ultima() to service_role;
