-- Rede de bancos: numeração sequencial segura numa máquina nova.
-- Problema achado no teste: a máquina nova começava a numerar (ex.: auditoria) a partir de 102,
-- mas a principal já tinha registros antigos com esses números (de antes de ligar a sincronização).
-- Correção: a principal manda, junto com a resposta de entrada, o maior número de cada tabela;
-- a máquina nova começa acima disso. E, a cada lote recebido, a numeração é conferida de novo.

drop function if exists sync.set_node_sequences(text);
create function sync.set_node_sequences(p_node text, p_limites jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_max bigint; n int := ascii(p_node) - 64;
begin
  for r in select c.table_schema, c.table_name, c.column_name
             from information_schema.columns c
            where c.is_identity = 'YES' and (c.table_schema || '.' || c.table_name) in (select tbl from sync.tracked)
  loop
    execute format('select coalesce(max(%I), 0) from %I.%I', r.column_name, r.table_schema, r.table_name) into v_max;
    v_max := greatest(v_max, coalesce((p_limites ->> (r.table_schema || '.' || r.table_name || '.' || r.column_name))::bigint, 0));
    execute format('alter table %I.%I alter column %I set increment by 100 restart with %s',
                   r.table_schema, r.table_name, r.column_name, (v_max / 100 + 1) * 100 + n);
  end loop;
end $$;

-- Maior número de cada tabela numerada (a principal manda para quem está entrando).
create or replace function public.sync_limites() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_max bigint; v jsonb := '{}';
begin
  for r in select c.table_schema, c.table_name, c.column_name
             from information_schema.columns c
            where c.is_identity = 'YES' and (c.table_schema || '.' || c.table_name) in (select tbl from sync.tracked)
  loop
    execute format('select coalesce(max(%I), 0) from %I.%I', r.column_name, r.table_schema, r.table_name) into v_max;
    v := v || jsonb_build_object(r.table_schema || '.' || r.table_name || '.' || r.column_name, v_max);
  end loop;
  return v;
end $$;

-- Depois de receber dados: se algum número recebido passou da numeração local, ela pula para cima.
create or replace function public.sync_ajustar_numeracao() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_max bigint; v_prox bigint; v_node text; v_n int := 0;
begin
  select node into v_node from sync.state where enabled;
  if v_node is null then return 0; end if;
  for r in select c.table_schema, c.table_name, c.column_name,
                  pg_get_serial_sequence(format('%I.%I', c.table_schema, c.table_name), c.column_name) as seq
             from information_schema.columns c
            where c.is_identity = 'YES' and (c.table_schema || '.' || c.table_name) in (select tbl from sync.tracked)
  loop
    execute format('select coalesce(max(%I), 0) from %I.%I', r.column_name, r.table_schema, r.table_name) into v_max;
    execute format('select case when is_called then last_value + 100 else last_value end from %s', r.seq) into v_prox;
    if v_prox <= v_max then
      execute format('alter table %I.%I alter column %I restart with %s',
                     r.table_schema, r.table_name, r.column_name, (v_max / 100 + 1) * 100 + (ascii(v_node) - 64));
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;

-- Entrada: a resposta leva os limites de numeração.
create or replace function public.sync_entrar(p_senha text, p_nome text, p_url text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s sync.state; r sync.rede; v_falhas int; v_total int; v_n jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('sync_entrar'));
  select * into s from sync.state;
  if not (s.enabled and s.role = 'central') then
    return jsonb_build_object('erro', 'Este endereço não é a máquina principal da rede (ou a sincronização está desligada nela).');
  end if;
  select * into r from sync.rede;
  if r.senha_hash is null then
    return jsonb_build_object('erro', 'A principal ainda não tem senha da rede. A TI define em Configurações › Sincronizar Dados.');
  end if;
  delete from sync.entrar_tentativas where em < now() - interval '1 day';
  select count(*) filter (where ip = p_ip), count(*) into v_falhas, v_total
    from sync.entrar_tentativas where not ok and em > now() - interval '15 minutes';
  if v_falhas >= 5 or v_total >= 30 then
    return jsonb_build_object('erro', 'Muitas senhas erradas. Espere 15 minutos e tente de novo.');
  end if;
  if r.senha_hash <> extensions.crypt(coalesce(p_senha, ''), r.senha_hash) then
    insert into sync.entrar_tentativas (ip, ok) values (p_ip, false);
    return jsonb_build_object('erro', 'Senha da rede incorreta.');
  end if;
  insert into sync.entrar_tentativas (ip, ok) values (p_ip, true);
  v_n := public.sync_node_add(coalesce(nullif(left(trim(coalesce(p_nome, '')), 60), ''), 'Máquina nova'));
  update sync.nodes set url = nullif(rtrim(trim(coalesce(p_url, '')), '/'), '') where node = v_n ->> 'node';
  perform private.notify_permission('storage.manage', 'Nova máquina entrou na rede',
    format('"%s" entrou na rede de bancos como máquina %s.', v_n ->> 'name', v_n ->> 'node'), 'GERAL', '/admin/configuracoes');
  return v_n || jsonb_build_object('central_nome', s.machine_name, 'limites', public.sync_limites());
end $$;

create or replace function public.sync_entrar_configurar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s sync.state; v_limpou boolean := false;
begin
  select * into s from sync.state;
  if coalesce(p ->> 'node', '') !~ '^[B-Z]$' or coalesce(p ->> 'central_url', '') !~ '^https?://' or coalesce(p ->> 'node_key', '') = '' then
    raise exception 'Resposta da principal inválida.' using errcode = 'P0001';
  end if;
  if s.enabled and s.role = 'central' and exists (select 1 from sync.nodes) then
    raise exception 'Esta máquina é a principal da rede; ela não pode entrar em outra rede.' using errcode = 'P0001';
  end if;
  if s.snapshot_done and s.node <> p ->> 'node' then
    raise exception 'Esta máquina já sincronizou como "%".', s.node using errcode = 'P0001';
  end if;
  if not s.snapshot_done and not exists (select 1 from public.profiles) and not exists (select 1 from auth.users) then
    perform sync.limpar_instalacao_nova();
    v_limpou := true;
  end if;
  update sync.state set role = 'filial', node = p ->> 'node', central_url = rtrim(p ->> 'central_url', '/'),
         node_key = p ->> 'node_key', machine_name = coalesce(nullif(p ->> 'machine_name', ''), machine_name),
         pull_cursor = 0, push_cursor = 0 where id;
  update sync.state set enabled = true where id;
  perform sync.set_node_sequences(p ->> 'node', coalesce(p -> 'limites', '{}'));
  if not s.snapshot_done then
    if not v_limpou then perform sync.snapshot(); end if;
    update sync.state set snapshot_done = true where id;
  end if;
  return public.sync_status() || jsonb_build_object('limpou_exemplos', v_limpou);
end $$;

-- sync_configure chamava a versão antiga (1 argumento): continua funcionando pelo valor padrão.
do $$
declare f text;
begin
  foreach f in array array['sync_limites()', 'sync_ajustar_numeracao()', 'sync_entrar(text,text,text,text)', 'sync_entrar_configurar(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke all on function sync.set_node_sequences(text, jsonb) from public, anon, authenticated;
