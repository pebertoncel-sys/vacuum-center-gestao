-- Rede de bancos (11/12/2026)
-- 1) Senha da rede: a TI define na principal; fica guardada protegida (bcrypt), nunca no GitHub.
-- 2) Máquina nova entra na rede com o endereço da principal + a senha da rede (instalador ou tela).
--    Uma instalação nova (sem nenhuma conta) é limpa dos dados de exemplo antes de entrar,
--    e recebe tudo da principal; não manda nada de exemplo para a rede.
-- 3) Salários e jornadas (employee_compensation) passam a circular entre as máquinas.
-- 4) Principal fora do ar: cada filial continua funcionando com o próprio banco e as filiais
--    trocam dados entre si (a de menor letra que estiver no ar faz o papel de ponto de encontro).
--    Para isso a lista de máquinas (com o endereço e a impressão da chave) é copiada para todas.

-- ---------------------------------------------------------------- tabelas
create table if not exists sync.rede (
  id           boolean primary key default true check (id),
  senha_hash   text,
  definida_por uuid,
  definida_em  timestamptz
);
insert into sync.rede default values on conflict do nothing;

create table if not exists sync.entrar_tentativas (
  id bigserial primary key,
  ip text,
  ok boolean not null,
  em timestamptz not null default now()
);

alter table sync.nodes add column if not exists url text;

-- Cursores de troca com outras filiais (usados quando a principal está fora do ar).
create table if not exists sync.peers (
  peer        text primary key check (peer ~ '^[B-Z]$'),
  push_cursor bigint not null default 0,
  pull_cursor bigint not null default 0,
  last_ok     timestamptz,
  last_error  text
);

-- ---------------------------------------------------------------- salários circulando
insert into sync.tracked (tbl, pk_cols, ignore_cols)
values ('public.employee_compensation', '{employee_id}', '{}')
on conflict (tbl) do nothing;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = 'public.employee_compensation'::regclass) then
    create trigger zz_sync_capture after insert or update or delete on public.employee_compensation
      for each row execute function sync.capture();
  end if;
  -- Já sincronizando: os salários que já existem entram na fila (só o que ainda não tem versão).
  if exists (select 1 from sync.state where enabled and snapshot_done) then
    perform sync.snapshot();
  end if;
end $$;

-- ---------------------------------------------------------------- senha da rede
create or replace function public.sync_rede_definir_senha(p_senha text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_ti() then raise exception 'Só a TI pode definir a senha da rede.' using errcode = '42501'; end if;
  if length(coalesce(p_senha, '')) < 10 then raise exception 'A senha da rede precisa ter pelo menos 10 caracteres.' using errcode = 'P0001'; end if;
  if length(p_senha) > 72 then raise exception 'A senha da rede pode ter no máximo 72 caracteres.' using errcode = 'P0001'; end if;
  update sync.rede set senha_hash = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)),
                       definida_por = auth.uid(), definida_em = now() where id;
  perform private.write_audit('UPDATE', 'sync_rede', 'senha', null, jsonb_build_object('senha', 'alterada'));
end $$;
revoke all on function public.sync_rede_definir_senha(text) from public, anon;
grant execute on function public.sync_rede_definir_senha(text) to authenticated;

-- Pedido de entrada de uma máquina nova (chamado pelo servidor da principal, rota pública /__sync/entrar).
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
  return v_n || jsonb_build_object('central_nome', s.machine_name);
end $$;

-- ---------------------------------------------------------------- lista de máquinas copiada para todas
create or replace function public.sync_registro() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('node', n.node, 'name', n.name, 'url', n.url, 'key_hash', n.key_hash) order by n.node), '[]')
    from sync.nodes n;
$$;

create or replace function public.sync_registro_salvar(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from sync.state where role = 'filial') or jsonb_typeof(p) <> 'array' then return; end if;
  delete from sync.nodes where node not in (select x ->> 'node' from jsonb_array_elements(p) x);
  insert into sync.nodes (node, name, url, key_hash)
  select x ->> 'node', x ->> 'name', x ->> 'url', x ->> 'key_hash' from jsonb_array_elements(p) x
   where (x ->> 'node') ~ '^[B-Z]$' and coalesce(x ->> 'key_hash', '') <> ''
  on conflict (node) do update set name = excluded.name, url = excluded.url, key_hash = excluded.key_hash;
end $$;

-- Qualquer máquina ligada pode receber trocas de outra máquina da lista (não só a principal).
create or replace function public.sync_node_check(p_node text, p_key text, p_ip text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from sync.state where enabled) then return false; end if;
  if p_node = (select node from sync.state) then return false; end if;
  update sync.nodes set last_seen = now(), last_ip = p_ip
   where node = p_node and key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
  return found;
end $$;

-- ---------------------------------------------------------------- cursores entre filiais
create or replace function public.sync_peer(p_peer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p sync.peers;
begin
  insert into sync.peers (peer) values (p_peer) on conflict do nothing;
  select * into p from sync.peers where peer = p_peer;
  return to_jsonb(p);
end $$;

create or replace function public.sync_peer_record(p_peer text, p_push bigint, p_pull bigint, p_error text) returns void
language sql security definer set search_path = '' as $$
  update sync.peers set
    push_cursor = greatest(push_cursor, coalesce(p_push, push_cursor)),
    pull_cursor = greatest(pull_cursor, coalesce(p_pull, pull_cursor)),
    last_ok = case when p_error is null then now() else last_ok end,
    last_error = p_error
   where peer = p_peer;
$$;

-- ---------------------------------------------------------------- instalação nova entrando na rede
-- Apaga os dados de exemplo de uma instalação que ainda não tem nenhuma conta, para receber
-- tudo da principal. Recusa se já existir qualquer conta (não apaga dados reais).
create or replace function sync.limpar_instalacao_nova() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_pass int := 0; v_falta int; v_n int := 0;
begin
  if exists (select 1 from public.profiles) or exists (select 1 from auth.users) then
    raise exception 'Esta máquina já tem contas: os dados não serão apagados.' using errcode = 'P0001';
  end if;
  if (select snapshot_done or enabled from sync.state) then
    raise exception 'Esta máquina já sincronizou: os dados não serão apagados.' using errcode = 'P0001';
  end if;
  for r in select tbl from sync.tracked where tbl like 'public.%' loop
    execute format('alter table %s disable trigger user', r.tbl);
  end loop;
  loop
    v_pass := v_pass + 1; v_falta := 0;
    for r in select tbl from sync.tracked where tbl like 'public.%' loop
      begin
        execute format('delete from %s', r.tbl);
      exception when foreign_key_violation then v_falta := v_falta + 1;
      end;
    end loop;
    exit when v_falta = 0 or v_pass >= 10;
  end loop;
  for r in select tbl from sync.tracked where tbl like 'public.%' loop
    execute format('alter table %s enable trigger user', r.tbl);
    execute format('select count(*) from %s', r.tbl) into v_falta;
    v_n := v_n + v_falta;
  end loop;
  if v_n > 0 then raise exception 'Não consegui limpar os dados de exemplo (% registro(s) ficaram).', v_n using errcode = 'P0001'; end if;
  delete from sync.changes; delete from sync.versions;
  return v_pass;
end $$;

-- Liga esta máquina como filial a partir da resposta da principal (instalador ou tela).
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
  -- Instalação nova (sem contas): tira os dados de exemplo e não manda nada local para a rede.
  if not s.snapshot_done and not exists (select 1 from public.profiles) and not exists (select 1 from auth.users) then
    perform sync.limpar_instalacao_nova();
    v_limpou := true;
  end if;
  update sync.state set role = 'filial', node = p ->> 'node', central_url = rtrim(p ->> 'central_url', '/'),
         node_key = p ->> 'node_key', machine_name = coalesce(nullif(p ->> 'machine_name', ''), machine_name),
         pull_cursor = 0, push_cursor = 0 where id;
  update sync.state set enabled = true where id;
  perform sync.set_node_sequences(p ->> 'node');
  if not s.snapshot_done then
    if not v_limpou then perform sync.snapshot(); end if;   -- máquina com dados próprios: manda o que já tem
    update sync.state set snapshot_done = true where id;
  end if;
  return public.sync_status() || jsonb_build_object('limpou_exemplos', v_limpou);
end $$;

-- ---------------------------------------------------------------- status com a rede
create or replace function public.sync_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'role', s.role, 'node', s.node, 'machine_name', s.machine_name,
    'central_url', s.central_url, 'connected', s.node_key is not null,
    'last_ok', s.last_ok, 'last_error', s.last_error, 'last_error_at', s.last_error_at,
    'received', s.received, 'sent', s.sent,
    'pending', (select count(*) from sync.changes where origin = s.node and seq > s.push_cursor),
    'conflicts_open', (select count(*) from sync.conflicts where resolved_at is null),
    'senha_rede', (select r.senha_hash is not null from sync.rede r),
    'senha_rede_em', (select r.definida_em from sync.rede r),
    'peers', coalesce((select jsonb_agg(jsonb_build_object('peer', p.peer, 'last_ok', p.last_ok, 'last_error', p.last_error) order by p.peer) from sync.peers p), '[]'),
    'nodes', coalesce((select jsonb_agg(jsonb_build_object('node', n.node, 'name', n.name, 'url', n.url, 'last_seen', n.last_seen, 'last_ip', n.last_ip,
                                                           'created_at', n.created_at) order by n.node) from sync.nodes n), '[]'))
  from sync.state s;
$$;

do $$
declare f text;
begin
  foreach f in array array['sync_entrar(text,text,text,text)', 'sync_registro()', 'sync_registro_salvar(jsonb)',
                           'sync_node_check(text,text,text)', 'sync_peer(text)', 'sync_peer_record(text,bigint,bigint,text)',
                           'sync_entrar_configurar(jsonb)', 'sync_status()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke all on function sync.limpar_instalacao_nova() from public, anon, authenticated;
