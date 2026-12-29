-- Banco reserva (29/12/2026)
-- 1) Uma máquina que já era um sistema separado pode virar cópia do central: os dados dela dão lugar aos da rede
--    (o servidor faz um backup antes). 2) Passe da rede: com o central fora do ar, o app entra na reserva sem pedir a
--    senha de novo. 3) Os arquivos anexados também são copiados entre as máquinas.

-- ---------------------------------------------------------------- trocar os dados desta máquina pelos da rede
create or replace function sync.esvaziar() returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record; v_pass int := 0; v_falta int; v_n bigint;
  -- Além do que circula na rede: o que aponta para as pessoas e cadastros que vão sair.
  v_tabs text[] := (select array_agg(tbl) from sync.tracked where tbl like 'public.%')
    || array['public.invitations', 'public.notifications', 'public.conversation_reads', 'public.offline_itens',
             'public.ponto_totem_chaves', 'public.ponto_totens', 'public.email_conexao'];
  t text;
begin
  perform set_config('sync.applying', 'on', true);
  foreach t in array v_tabs loop execute format('alter table %s disable trigger user', t); end loop;
  update public.system_settings set updated_by = null where updated_by is not null;
  loop
    v_pass := v_pass + 1; v_falta := 0;
    foreach t in array v_tabs loop
      begin execute format('delete from %s where true', t);
      exception when foreign_key_violation then v_falta := v_falta + 1;
      end;
    end loop;
    exit when v_falta = 0 or v_pass >= 12;
  end loop;
  if v_falta > 0 then raise exception 'Não consegui trocar os dados desta máquina (nada foi apagado).' using errcode = 'P0001'; end if;
  delete from auth.users where true;
  foreach t in array v_tabs loop execute format('alter table %s enable trigger user', t); end loop;
  delete from sync.changes where true; delete from sync.versions where true; delete from sync.conflicts where true; delete from sync.peers where true; delete from sync.nodes where true;
  update sync.rede set senha_hash = null, definida_por = null, definida_em = null where id;
  update sync.state set enabled = false, snapshot_done = false, received = 0, sent = 0, push_cursor = 0, pull_cursor = 0,
         last_ok = null, last_error = null, last_error_at = null where id;
  perform set_config('sync.applying', 'off', true);
end $$;
revoke all on function sync.esvaziar() from public, anon, authenticated;

-- Pela tela, o banco recusa DELETE sem WHERE: a entrada na rede de uma instalação nova falhava por isso.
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
        execute format('delete from %s where true', r.tbl);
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
  delete from sync.changes where true; delete from sync.versions where true;
  return v_pass;
end $$;
revoke all on function sync.limpar_instalacao_nova() from public, anon, authenticated;

-- p.substituir = true: apaga os dados desta máquina antes de entrar (só se ela não faz parte de outra rede).
create or replace function public.sync_entrar_configurar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s sync.state; v_limpou boolean := false; v_troca boolean := coalesce((p ->> 'substituir')::boolean, false);
begin
  if coalesce(p ->> 'node', '') !~ '^[B-Z]$' or coalesce(p ->> 'central_url', '') !~ '^https?://' or coalesce(p ->> 'node_key', '') = '' then
    raise exception 'Resposta da rede inválida.' using errcode = 'P0001';
  end if;
  select * into s from sync.state;
  if s.enabled and exists (select 1 from sync.nodes where node <> s.node and not removido) then
    raise exception 'Esta máquina já faz parte de uma rede de bancos.' using errcode = 'P0001';
  end if;
  if v_troca then
    perform sync.esvaziar();
    v_limpou := true;
    select * into s from sync.state;
  end if;
  if s.snapshot_done and s.node <> p ->> 'node' then
    raise exception 'Esta máquina já sincronizou como "%".', s.node using errcode = 'P0001';
  end if;
  if not v_limpou and not s.snapshot_done and not exists (select 1 from public.profiles) and not exists (select 1 from auth.users) then
    perform sync.limpar_instalacao_nova();
    v_limpou := true;
  end if;
  delete from sync.nodes where node = p ->> 'node' or node = s.node;   -- entrada antiga desta máquina (como principal sozinha)
  update sync.state set role = 'filial', node = p ->> 'node', central_url = rtrim(p ->> 'central_url', '/'),
         node_key = p ->> 'node_key', central_node = coalesce(nullif(p ->> 'central_node', ''), 'A'), machine_name = coalesce(nullif(p ->> 'machine_name', ''), machine_name),
         pull_cursor = 0, push_cursor = 0 where id;
  update sync.state set enabled = true where id;
  delete from sync.peers where true;
  perform sync.set_node_sequences(p ->> 'node', coalesce(p -> 'limites', '{}'));
  if not s.snapshot_done then
    if not v_limpou then perform sync.snapshot(); end if;
    update sync.state set snapshot_done = true where id;
  end if;
  return public.sync_status() || jsonb_build_object('limpou_exemplos', v_limpou);
end $$;

-- ---------------------------------------------------------------- passe da rede
-- Assinado com um segredo que só as máquinas da rede têm (a impressão da senha da rede, que circula entre elas).
-- Vale 7 dias; perde o valor se a pessoa trocar a senha, for suspensa, ou se a TI trocar a senha da rede.
create or replace function private.rede_assinar(p_corpo text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_corpo, 'vc-passe:' || r.senha_hash, 'sha256'), 'hex') from sync.rede r where r.senha_hash is not null;
$$;
create or replace function private.rede_marca_senha(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select left(encode(extensions.digest(coalesce(u.encrypted_password, '') || u.id::text, 'sha256'), 'hex'), 24) from auth.users u where u.id = p_id;
$$;
revoke all on function private.rede_assinar(text), private.rede_marca_senha(uuid) from public, anon, authenticated;

/* Para o app guardar enquanto o banco está no ar: o passe da pessoa e o endereço das outras máquinas. */
create or replace function public.rede_passe() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_corpo text; v_ass text; v_maq jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and status = 'ACTIVE') then return null; end if;
  if not (select enabled from sync.state) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('nome', n.name, 'url', n.url) order by n.node), '[]') into v_maq
    from sync.nodes n, sync.state s where n.node <> s.node and not n.removido and n.url is not null;
  v_corpo := auth.uid()::text || '.' || floor(extract(epoch from now() + interval '7 days'))::bigint || '.' || private.rede_marca_senha(auth.uid());
  v_ass := private.rede_assinar(v_corpo);
  return jsonb_build_object('passe', v_corpo || '.' || v_ass, 'maquinas', v_maq);
end $$;
revoke all on function public.rede_passe() from public, anon;
grant execute on function public.rede_passe() to authenticated;

create or replace function public.rede_passe_conferir(p_passe text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text[] := string_to_array(coalesce(p_passe, ''), '.'); v_ass text;
begin
  if array_length(v, 1) is distinct from 4 or v[1] !~ '^[0-9a-f-]{36}$' or v[2] !~ '^\d{1,12}$' then return null; end if;
  if not (select enabled from sync.state) then return null; end if;
  v_ass := private.rede_assinar(v[1] || '.' || v[2] || '.' || v[3]);
  if v_ass is null or v_ass <> v[4] or v[2]::bigint < extract(epoch from now()) then return null; end if;
  if v[3] is distinct from private.rede_marca_senha(v[1]::uuid) then return null; end if;
  return (select jsonb_build_object('id', p.id, 'email', u.email) from public.profiles p join auth.users u on u.id = p.id
           where p.id = v[1]::uuid and p.status = 'ACTIVE');
end $$;

-- ---------------------------------------------------------------- arquivos anexados
-- Lembra o que já esteve aqui: um arquivo apagado nesta máquina não volta pela cópia de outra.
create table if not exists sync.arquivos_vistos (bucket text not null, nome text not null, primary key (bucket, nome));

create or replace function public.sync_arquivos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('b', o.bucket_id, 'n', o.name)), '[]')
    from storage.objects o where o.bucket_id in ('tarefas', 'mensagens', 'relatorios');
$$;
create or replace function public.sync_arquivos_faltando(p_lista jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into sync.arquivos_vistos select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('tarefas', 'mensagens', 'relatorios') on conflict do nothing;
  return (select coalesce(jsonb_agg(x), '[]') from (
    select x from jsonb_array_elements(p_lista) x
     where x ->> 'b' in ('tarefas', 'mensagens', 'relatorios') and coalesce(x ->> 'n', '') <> ''
       and not exists (select 1 from sync.arquivos_vistos v where v.bucket = x ->> 'b' and v.nome = x ->> 'n') limit 25) f);
end $$;

-- Registro recusado porque chegou antes daquele de que depende, e que depois entrou: sai da lista de erros.
create or replace function public.sync_erros_resolvidos() returns void
language sql security definer set search_path = '' as $$
  delete from sync.conflicts c where c.kind = 'erro' and c.resolved_at is null
     and exists (select 1 from sync.changes m where m.tbl = c.tbl and m.pk = c.pk and m.row = c.discarded);
$$;

do $$
declare f text;
begin
  foreach f in array array['sync_entrar_configurar(jsonb)', 'rede_passe_conferir(text)', 'sync_arquivos()', 'sync_erros_resolvidos()', 'sync_arquivos_faltando(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
