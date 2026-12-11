-- Senha dos totens guardada protegida (bcrypt): ninguém consegue mais ver a senha, nem a TI
-- nem quem tiver acesso ao banco. Para trocar, use "Mudar senha". As senhas atuais continuam
-- valendo (são convertidas aqui) e os tablets ligados não saem.

alter table public.ponto_totens add column if not exists senha_hash text;
update public.ponto_totens set senha_hash = extensions.crypt(senha, extensions.gen_salt('bf', 10))
 where senha is not null and senha_hash is null;
alter table public.ponto_totens drop column senha;

create or replace function public.ponto_totem_desativar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  update public.ponto_totens set desativado_em = now(), desativado_por = auth.uid(), senha_hash = null
   where id = p_id and desativado_em is null;
  if not found then raise exception 'Totem não encontrado ou já desativado.'; end if;
  delete from public.ponto_totem_chaves where totem_id = p_id;
  perform private.write_audit('DELETE', 'ponto_totens', p_id::text, null, jsonb_build_object('desativado', true));
end $$;

drop function public.ponto_totens_lista();
create function public.ponto_totens_lista()
returns table(id uuid, nome text, tem_senha boolean, created_at timestamptz, visto_em timestamptz,
              desativado_em timestamptz, criado_por text, aparelhos integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
    select t.id, t.nome, t.senha_hash is not null, t.created_at,
           greatest(t.visto_em, (select max(c.visto_em) from public.ponto_totem_chaves c where c.totem_id = t.id)),
           t.desativado_em, p.full_name,
           (select count(*)::int from public.ponto_totem_chaves c where c.totem_id = t.id and c.visto_em > now() - interval '2 minutes')
      from public.ponto_totens t left join public.profiles p on p.id = t.created_by
     order by (t.desativado_em is not null), t.created_at desc;
end $$;
revoke all on function public.ponto_totens_lista() from public, anon;
grant execute on function public.ponto_totens_lista() to authenticated;

create or replace function public.ponto_totem_criar(p_nome text, p_senha text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_chave text; v_id uuid;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Só a Administração ou a TI podem criar totens.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Dê um nome ao totem (ex.: Entrada da fábrica).'; end if;
  perform private.ponto_checar_senha_totem(p_senha, null);
  v_chave := 'VCT1-' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ponto_totens (nome, chave_hash, created_by, senha_hash)
  values (trim(p_nome), extensions.digest(v_chave, 'sha256'), auth.uid(), extensions.crypt(p_senha, extensions.gen_salt('bf', 10)))
  returning id into v_id;
  perform private.write_audit('CREATE', 'ponto_totens', v_id::text, null, jsonb_build_object('nome', trim(p_nome)));
  return jsonb_build_object('id', v_id, 'chave', v_chave);
end $$;

create or replace function public.ponto_totem_mudar_senha(p_id uuid, p_senha text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Só a Administração ou a TI podem mudar a senha do totem.' using errcode = '42501'; end if;
  if not exists (select 1 from public.ponto_totens where id = p_id and desativado_em is null) then raise exception 'Totem não encontrado ou desativado.'; end if;
  perform private.ponto_checar_senha_totem(p_senha, p_id);
  update public.ponto_totens
     set senha_hash = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)),
         chave_hash = extensions.digest('VCT1-' || encode(extensions.gen_random_bytes(32), 'hex'), 'sha256')
   where id = p_id;
  delete from public.ponto_totem_chaves where totem_id = p_id;
  perform private.write_audit('UPDATE', 'ponto_totens', p_id::text, null, jsonb_build_object('senha', 'alterada'));
end $$;

create or replace function public.ponto_totens_para_entrar()
returns table(id uuid, nome text) language sql stable security definer set search_path = '' as $$
  select t.id, t.nome from public.ponto_totens t
   where t.desativado_em is null and t.senha_hash is not null
   order by t.nome;
$$;

create or replace function public.ponto_totem_entrar(p_totem uuid, p_senha text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_t public.ponto_totens; v_chave text; v_erros int;
begin
  perform pg_advisory_xact_lock(hashtext('ponto_totem_entrar'));
  delete from private.ponto_totem_tentativas where em < now() - interval '1 day';
  select count(*) into v_erros from private.ponto_totem_tentativas where not ok and em > now() - interval '15 minutes';
  if v_erros >= 10 then
    raise exception 'Muitas senhas erradas. Espere 15 minutos e tente de novo.' using errcode = 'P0001';
  end if;
  select * into v_t from public.ponto_totens where id = p_totem and desativado_em is null;
  if not found then
    return jsonb_build_object('erro', 'Este totem não existe mais ou foi desativado. Escolha outro.');
  end if;
  if v_t.senha_hash is null or v_t.senha_hash <> extensions.crypt(coalesce(p_senha, ''), v_t.senha_hash) then
    insert into private.ponto_totem_tentativas (ok) values (false);
    return jsonb_build_object('erro', 'Senha incorreta para o totem "' || v_t.nome || '".');
  end if;
  insert into private.ponto_totem_tentativas (ok) values (true);
  v_chave := 'VCT1-' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ponto_totem_chaves (totem_id, chave_hash, visto_em) values (v_t.id, extensions.digest(v_chave, 'sha256'), now());
  perform private.write_audit('LOGIN', 'ponto_totens', v_t.id::text, null, jsonb_build_object('nome', v_t.nome));
  return jsonb_build_object('chave', v_chave, 'nome', v_t.nome);
end $$;
