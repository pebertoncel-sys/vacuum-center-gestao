-- Entrar como totem só com senha (sem e-mail).
-- Cada totem tem uma senha definida pela Administração/TI, que podem ver e mudar a senha.
-- Ao mudar a senha, os tablets daquele totem saem e precisam entrar com a senha nova.
-- Proteção contra chute: depois de 10 senhas erradas em 15 minutos, a entrada por senha
-- de totem fica bloqueada por 15 minutos.

alter table public.ponto_totens add column senha text;

-- Uma chave por tablet que entrou com a senha
create table public.ponto_totem_chaves (
  id uuid primary key default gen_random_uuid(),
  totem_id uuid not null references public.ponto_totens(id) on delete cascade,
  chave_hash bytea not null unique,
  created_at timestamptz not null default now(),
  visto_em timestamptz
);
create index on public.ponto_totem_chaves (totem_id);
alter table public.ponto_totem_chaves enable row level security;
revoke all on public.ponto_totem_chaves from public, anon, authenticated;

create table private.ponto_totem_tentativas (
  em timestamptz not null default now(),
  ok boolean not null
);
create index on private.ponto_totem_tentativas (em);

create or replace function private.ponto_checar_senha_totem(p_senha text, p_ignorar uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if length(coalesce(p_senha, '')) < 6 then raise exception 'A senha do totem precisa ter pelo menos 6 caracteres.'; end if;
  if length(p_senha) > 40 then raise exception 'A senha do totem pode ter no máximo 40 caracteres.'; end if;
  if exists (select 1 from public.ponto_totens where senha = p_senha and desativado_em is null and id is distinct from p_ignorar) then
    raise exception 'Outro totem já usa esta senha. Escolha uma senha diferente.';
  end if;
end $$;

-- Lista agora traz a senha (só Administração/TI chegam aqui)
drop function public.ponto_totens_lista();
create function public.ponto_totens_lista()
returns table (id uuid, nome text, senha text, created_at timestamptz, visto_em timestamptz, desativado_em timestamptz, criado_por text, aparelhos int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
    select t.id, t.nome, t.senha, t.created_at,
           greatest(t.visto_em, (select max(c.visto_em) from public.ponto_totem_chaves c where c.totem_id = t.id)),
           t.desativado_em, p.full_name,
           (select count(*)::int from public.ponto_totem_chaves c where c.totem_id = t.id and c.visto_em > now() - interval '2 minutes')
      from public.ponto_totens t left join public.profiles p on p.id = t.created_by
     order by (t.desativado_em is not null), t.created_at desc;
end $$;

-- Criar agora pede a senha
drop function public.ponto_totem_criar(text);
create function public.ponto_totem_criar(p_nome text, p_senha text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_chave text; v_id uuid;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Só a Administração ou a TI podem criar totens.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Dê um nome ao totem (ex.: Entrada da fábrica).'; end if;
  perform private.ponto_checar_senha_totem(p_senha, null);
  v_chave := 'VCT1-' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ponto_totens (nome, chave_hash, created_by, senha)
  values (trim(p_nome), extensions.digest(v_chave, 'sha256'), auth.uid(), p_senha)
  returning id into v_id;
  perform private.write_audit('CREATE', 'ponto_totens', v_id::text, null, jsonb_build_object('nome', trim(p_nome)));
  return jsonb_build_object('id', v_id, 'chave', v_chave);
end $$;

-- Mudar a senha: os tablets desse totem saem e precisam da senha nova
create or replace function public.ponto_totem_mudar_senha(p_id uuid, p_senha text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Só a Administração ou a TI podem mudar a senha do totem.' using errcode = '42501'; end if;
  if not exists (select 1 from public.ponto_totens where id = p_id and desativado_em is null) then raise exception 'Totem não encontrado ou desativado.'; end if;
  perform private.ponto_checar_senha_totem(p_senha, p_id);
  update public.ponto_totens
     set senha = p_senha, chave_hash = extensions.digest('VCT1-' || encode(extensions.gen_random_bytes(32), 'hex'), 'sha256')
   where id = p_id;
  delete from public.ponto_totem_chaves where totem_id = p_id;
  perform private.write_audit('UPDATE', 'ponto_totens', p_id::text, null, jsonb_build_object('senha', 'alterada'));
end $$;

-- Desativar também tira os tablets que entraram com senha
create or replace function public.ponto_totem_desativar(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  update public.ponto_totens set desativado_em = now(), desativado_por = auth.uid(), senha = null
   where id = p_id and desativado_em is null;
  if not found then raise exception 'Totem não encontrado ou já desativado.'; end if;
  delete from public.ponto_totem_chaves where totem_id = p_id;
  perform private.write_audit('DELETE', 'ponto_totens', p_id::text, null, jsonb_build_object('desativado', true));
end $$;

-- Entrar como totem: só a senha. Devolve a chave do tablet.
create or replace function public.ponto_totem_entrar(p_senha text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_t public.ponto_totens; v_chave text; v_erros int;
begin
  perform pg_advisory_xact_lock(hashtext('ponto_totem_entrar'));
  delete from private.ponto_totem_tentativas where em < now() - interval '1 day';
  select count(*) into v_erros from private.ponto_totem_tentativas where not ok and em > now() - interval '15 minutes';
  if v_erros >= 10 then
    raise exception 'Muitas senhas erradas. Espere 15 minutos e tente de novo.' using errcode = 'P0001';
  end if;
  select * into v_t from public.ponto_totens
   where senha is not null and senha = coalesce(p_senha, '') and desativado_em is null;
  if not found then
    insert into private.ponto_totem_tentativas (ok) values (false);
    return jsonb_build_object('erro', 'Senha do totem incorreta.');
  end if;
  insert into private.ponto_totem_tentativas (ok) values (true);
  v_chave := 'VCT1-' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ponto_totem_chaves (totem_id, chave_hash, visto_em) values (v_t.id, extensions.digest(v_chave, 'sha256'), now());
  perform private.write_audit('LOGIN', 'ponto_totens', v_t.id::text, null, jsonb_build_object('nome', v_t.nome));
  return jsonb_build_object('chave', v_chave, 'nome', v_t.nome);
end $$;

-- QR do totem: aceita a chave de ativação ou a chave de quem entrou com senha
create or replace function public.ponto_totem_qr(p_chave text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_t public.ponto_totens; v_c public.ponto_totem_chaves; v_hash bytea; v_h bigint := private.ponto_hora_atual();
begin
  if p_chave is null or p_chave !~ '^VCT1-[0-9a-f]{64}$' then
    raise exception 'Este aparelho não é um totem ativo.' using errcode = '28000';
  end if;
  v_hash := extensions.digest(p_chave, 'sha256');
  select * into v_c from public.ponto_totem_chaves where chave_hash = v_hash;
  if found then
    select * into v_t from public.ponto_totens where id = v_c.totem_id;
    if v_c.visto_em is null or v_c.visto_em < now() - interval '50 seconds' then
      update public.ponto_totem_chaves set visto_em = now() where id = v_c.id;
    end if;
  else
    select * into v_t from public.ponto_totens where chave_hash = v_hash;
    if found and (v_t.visto_em is null or v_t.visto_em < now() - interval '50 seconds') then
      update public.ponto_totens set visto_em = now() where id = v_t.id;
    end if;
  end if;
  if v_t.id is null or v_t.desativado_em is not null then
    raise exception 'Este totem foi desativado ou a senha mudou. Entre de novo com a senha do totem.' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'nome', v_t.nome,
    'trabalho', private.ponto_codigo('T', v_h),
    'intervalo', private.ponto_codigo('I', v_h),
    'valido_ate', to_timestamp((v_h + 1) * 3600),
    'agora', now());
end $$;

revoke all on function public.ponto_totens_lista() from public, anon;
revoke all on function public.ponto_totem_criar(text, text) from public, anon;
revoke all on function public.ponto_totem_mudar_senha(uuid, text) from public, anon;
revoke all on function public.ponto_totem_entrar(text) from public;
revoke all on function private.ponto_checar_senha_totem(text, uuid) from public, anon, authenticated;
grant execute on function public.ponto_totens_lista() to authenticated;
grant execute on function public.ponto_totem_criar(text, text) to authenticated;
grant execute on function public.ponto_totem_mudar_senha(uuid, text) to authenticated;
grant execute on function public.ponto_totem_entrar(text) to anon, authenticated;
