-- Rede de bancos em MALHA (11/12/2026)
-- Antes: cada filial trocava dados só com a principal (e, se ela caísse, com uma reserva).
-- Agora: cada máquina troca dados com TODAS as outras que estiverem no ar. Cada uma guarda a
-- cópia completa; enquanto sobrar uma máquina, os dados não se perdem.
-- A lista de máquinas (e a senha da rede, só a impressão bcrypt) circula entre todas e vale a
-- versão mais recente de cada linha; máquina removida vira "removida" (não some), para a remoção
-- também circular. Qualquer máquina da rede pode receber a entrada de uma máquina nova.

-- ---------------------------------------------------------------- lista de máquinas
alter table sync.nodes drop constraint if exists nodes_node_check;
alter table sync.nodes add constraint nodes_node_check check (node ~ '^[A-Z]$');
alter table sync.nodes add column if not exists updated_at timestamptz not null default now();
alter table sync.nodes add column if not exists removido boolean not null default false;

alter table sync.peers drop constraint if exists peers_peer_check;
alter table sync.peers add constraint peers_peer_check check (peer ~ '^[A-Z]$');
-- Letra da máquina pela qual esta entrou na rede (o endereço digitado na entrada vale para ela).
alter table sync.state add column if not exists central_node text not null default 'A';

-- Filial que já trocava com a principal continua de onde parou.
insert into sync.peers (peer, push_cursor, pull_cursor)
select 'A', push_cursor, pull_cursor from sync.state where role = 'filial' and node <> 'A'
on conflict (peer) do nothing;

-- Esta máquina na lista (com o próprio endereço). A principal ganha chave própria aqui.
create or replace function public.sync_eu(p_url text) returns text
language plpgsql security definer set search_path = '' as $$
declare s sync.state; v_hash text; v_url text := nullif(rtrim(trim(coalesce(p_url, '')), '/'), ''); v_rem boolean;
begin
  select * into s from sync.state;
  if not s.enabled then return 'desligada'; end if;
  select removido into v_rem from sync.nodes where node = s.node;
  if coalesce(v_rem, false) then return 'removida'; end if;
  if s.node_key is null then
    update sync.state set node_key = encode(extensions.gen_random_bytes(24), 'hex') where id returning * into s;
  end if;
  v_hash := encode(extensions.digest(s.node_key, 'sha256'), 'hex');
  if v_url is not null and v_url !~ '^https?://[A-Za-z0-9.:-]+$' then v_url := null; end if;
  insert into sync.nodes (node, name, key_hash, url, updated_at)
  values (s.node, s.machine_name, v_hash, v_url, now())
  on conflict (node) do update
     set name = excluded.name, key_hash = excluded.key_hash, url = coalesce(excluded.url, sync.nodes.url), updated_at = now()
   where (sync.nodes.name, sync.nodes.key_hash, sync.nodes.url) is distinct from
         (excluded.name, excluded.key_hash, coalesce(excluded.url, sync.nodes.url));
  return 'ok';
end $$;

create or replace function public.sync_node_url(p_node text, p_url text) returns void
language sql security definer set search_path = '' as $$
  update sync.nodes set url = nullif(rtrim(trim(p_url), '/'), ''), updated_at = now()
   where node = p_node and not removido and coalesce(p_url, '') ~ '^https?://[A-Za-z0-9.:-]+/?$'
     and url is distinct from nullif(rtrim(trim(p_url), '/'), '');
$$;

create or replace function public.sync_node_add(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_node text; v_key text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'Informe o nome da máquina.' using errcode = 'P0001'; end if;
  select l into v_node from unnest(string_to_array('B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S,T,U,V,W,X,Y,Z', ',')) l
   where l not in (select node from sync.nodes) and l <> (select node from sync.state)
   order by random() limit 1;   -- sorteada: duas máquinas aceitando entradas ao mesmo tempo dificilmente escolhem a mesma letra
  if v_node is null then raise exception 'Limite de 25 máquinas atingido.' using errcode = 'P0001'; end if;
  insert into sync.nodes (node, name, key_hash, updated_at) values (v_node, trim(p_name), encode(extensions.digest(v_key, 'sha256'), 'hex'), now());
  return jsonb_build_object('node', v_node, 'key', v_key, 'name', trim(p_name));
end $$;

create or replace function public.sync_node_remove(p_node text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_node = (select node from sync.state) then raise exception 'Esta é a própria máquina.' using errcode = 'P0001'; end if;
  update sync.nodes set removido = true, updated_at = now() where node = p_node and not removido;
end $$;

-- Qualquer máquina ligada recebe trocas de outra máquina da lista que não foi removida.
create or replace function public.sync_node_check(p_node text, p_key text, p_ip text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from sync.state where enabled) then return false; end if;
  if p_node = (select node from sync.state) then return false; end if;
  update sync.nodes set last_seen = now(), last_ip = p_ip
   where node = p_node and not removido and key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
  return found;
end $$;

create or replace function public.sync_registro() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'maquinas', coalesce((select jsonb_agg(jsonb_build_object('node', n.node, 'name', n.name, 'url', n.url, 'key_hash', n.key_hash,
                                                               'updated_at', n.updated_at, 'removido', n.removido) order by n.node)
                            from sync.nodes n), '[]'),
    'rede', (select jsonb_build_object('senha_hash', r.senha_hash, 'definida_em', r.definida_em) from sync.rede r));
$$;

drop function if exists public.sync_registro_salvar(jsonb);
create function public.sync_registro_salvar(p_maquinas jsonb, p_rede jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x jsonb; v_eu text;
begin
  select node into v_eu from sync.state;
  if jsonb_typeof(p_maquinas) = 'array' then
    for x in select * from jsonb_array_elements(p_maquinas) loop
      continue when coalesce(x ->> 'node', '') !~ '^[A-Z]$' or coalesce(x ->> 'key_hash', '') = '' or (x ->> 'updated_at') is null;
      if x ->> 'node' = v_eu then
        -- Sobre esta própria máquina, só vale a remoção feita pela TI em outra máquina.
        if coalesce((x ->> 'removido')::boolean, false) then
          update sync.nodes set removido = true, updated_at = (x ->> 'updated_at')::timestamptz
           where node = v_eu and updated_at < (x ->> 'updated_at')::timestamptz;
        end if;
        continue;
      end if;
      insert into sync.nodes (node, name, url, key_hash, updated_at, removido)
      values (x ->> 'node', x ->> 'name', x ->> 'url', x ->> 'key_hash', (x ->> 'updated_at')::timestamptz, coalesce((x ->> 'removido')::boolean, false))
      on conflict (node) do update
         set name = excluded.name, url = excluded.url, key_hash = excluded.key_hash, updated_at = excluded.updated_at, removido = excluded.removido
       where excluded.updated_at > sync.nodes.updated_at;
    end loop;
  end if;
  if jsonb_typeof(p_rede) = 'object' and coalesce(p_rede ->> 'senha_hash', '') <> '' then
    update sync.rede set senha_hash = p_rede ->> 'senha_hash', definida_em = (p_rede ->> 'definida_em')::timestamptz
     where id and (definida_em is null or definida_em < (p_rede ->> 'definida_em')::timestamptz);
  end if;
end $$;

-- ---------------------------------------------------------------- entrada por qualquer máquina
create or replace function public.sync_entrar(p_senha text, p_nome text, p_url text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s sync.state; r sync.rede; v_falhas int; v_total int; v_n jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('sync_entrar'));
  select * into s from sync.state;
  if not s.enabled then
    return jsonb_build_object('erro', 'Este endereço não faz parte de uma rede de bancos (sincronização desligada nele).');
  end if;
  select * into r from sync.rede;
  if r.senha_hash is null then
    return jsonb_build_object('erro', 'A rede ainda não tem senha. A TI define em Configurações › Sincronizar Dados.');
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
    format('"%s" entrou na rede de bancos como máquina %s (pela máquina "%s").', v_n ->> 'name', v_n ->> 'node', s.machine_name), 'GERAL', '/admin/configuracoes');
  return v_n || jsonb_build_object('central_nome', s.machine_name, 'central_node', s.node, 'limites', public.sync_limites());
end $$;

create or replace function public.sync_entrar_configurar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s sync.state; v_limpou boolean := false;
begin
  select * into s from sync.state;
  if coalesce(p ->> 'node', '') !~ '^[B-Z]$' or coalesce(p ->> 'central_url', '') !~ '^https?://' or coalesce(p ->> 'node_key', '') = '' then
    raise exception 'Resposta da rede inválida.' using errcode = 'P0001';
  end if;
  if s.enabled and exists (select 1 from sync.nodes where node <> s.node and not removido) then
    raise exception 'Esta máquina já faz parte de uma rede de bancos.' using errcode = 'P0001';
  end if;
  if s.snapshot_done and s.node <> p ->> 'node' then
    raise exception 'Esta máquina já sincronizou como "%".', s.node using errcode = 'P0001';
  end if;
  if not s.snapshot_done and not exists (select 1 from public.profiles) and not exists (select 1 from auth.users) then
    perform sync.limpar_instalacao_nova();
    v_limpou := true;
  end if;
  delete from sync.nodes where node = p ->> 'node' or node = s.node;   -- entrada antiga desta máquina (como principal sozinha)
  update sync.state set role = 'filial', node = p ->> 'node', central_url = rtrim(p ->> 'central_url', '/'),
         node_key = p ->> 'node_key', central_node = coalesce(nullif(p ->> 'central_node', ''), 'A'), machine_name = coalesce(nullif(p ->> 'machine_name', ''), machine_name),
         pull_cursor = 0, push_cursor = 0 where id;
  update sync.state set enabled = true where id;
  delete from sync.peers;
  perform sync.set_node_sequences(p ->> 'node', coalesce(p -> 'limites', '{}'));
  if not s.snapshot_done then
    if not v_limpou then perform sync.snapshot(); end if;
    update sync.state set snapshot_done = true where id;
  end if;
  return public.sync_status() || jsonb_build_object('limpou_exemplos', v_limpou);
end $$;

create or replace function public.sync_secret() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', enabled, 'role', role, 'node', node, 'central_url', central_url, 'node_key', node_key,
                            'central_node', central_node, 'push_cursor', push_cursor, 'pull_cursor', pull_cursor) from sync.state;
$$;

-- ---------------------------------------------------------------- status
create or replace function public.sync_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'role', s.role, 'node', s.node, 'machine_name', s.machine_name,
    'central_url', s.central_url, 'connected', s.node_key is not null,
    'last_ok', s.last_ok, 'last_error', s.last_error, 'last_error_at', s.last_error_at,
    'received', s.received, 'sent', s.sent,
    'pending', (select count(*) from sync.changes where origin = s.node
                  and seq > coalesce((select max(p.push_cursor) from sync.peers p), s.push_cursor)),
    'conflicts_open', (select count(*) from sync.conflicts where resolved_at is null),
    'senha_rede', (select r.senha_hash is not null from sync.rede r),
    'senha_rede_em', (select r.definida_em from sync.rede r),
    'peers', coalesce((select jsonb_agg(jsonb_build_object('peer', p.peer, 'last_ok', p.last_ok, 'last_error', p.last_error) order by p.peer) from sync.peers p), '[]'),
    'nodes', coalesce((select jsonb_agg(jsonb_build_object('node', n.node, 'name', n.name, 'url', n.url, 'last_seen', n.last_seen, 'last_ip', n.last_ip,
                                                           'created_at', n.created_at, 'removido', n.removido, 'eu', n.node = s.node) order by n.node)
                         from sync.nodes n), '[]'))
  from sync.state s;
$$;

do $$
declare f text;
begin
  foreach f in array array['sync_eu(text)', 'sync_secret()', 'sync_node_url(text,text)', 'sync_node_add(text)', 'sync_node_remove(text)',
                           'sync_node_check(text,text,text)', 'sync_registro()', 'sync_registro_salvar(jsonb,jsonb)',
                           'sync_entrar(text,text,text,text)', 'sync_entrar_configurar(jsonb)', 'sync_status()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
