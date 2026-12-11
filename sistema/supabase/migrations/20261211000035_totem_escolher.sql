-- Entrar como totem: primeiro escolhe QUAL totem, depois digita a senha dele.
-- Como a senha agora vale só para o totem escolhido, dois totens podem ter a mesma senha.

-- Lista pública só com os nomes dos totens ativos que já têm senha (nada mais)
create or replace function public.ponto_totens_para_entrar()
returns table (id uuid, nome text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.nome from public.ponto_totens t
   where t.desativado_em is null and t.senha is not null
   order by t.nome;
$$;

-- Senha: só tamanho (não precisa mais ser diferente das outras)
create or replace function private.ponto_checar_senha_totem(p_senha text, p_ignorar uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if length(coalesce(p_senha, '')) < 6 then raise exception 'A senha do totem precisa ter pelo menos 6 caracteres.'; end if;
  if length(p_senha) > 40 then raise exception 'A senha do totem pode ter no máximo 40 caracteres.'; end if;
end $$;

-- Entrar: totem escolhido + senha dele. A versão antiga (só senha) deixa de existir.
drop function public.ponto_totem_entrar(text);
create function public.ponto_totem_entrar(p_totem uuid, p_senha text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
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
  if v_t.senha is null or v_t.senha <> coalesce(p_senha, '') then
    insert into private.ponto_totem_tentativas (ok) values (false);
    return jsonb_build_object('erro', 'Senha incorreta para o totem "' || v_t.nome || '".');
  end if;
  insert into private.ponto_totem_tentativas (ok) values (true);
  v_chave := 'VCT1-' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ponto_totem_chaves (totem_id, chave_hash, visto_em) values (v_t.id, extensions.digest(v_chave, 'sha256'), now());
  perform private.write_audit('LOGIN', 'ponto_totens', v_t.id::text, null, jsonb_build_object('nome', v_t.nome));
  return jsonb_build_object('chave', v_chave, 'nome', v_t.nome);
end $$;

revoke all on function public.ponto_totens_para_entrar() from public;
revoke all on function public.ponto_totem_entrar(uuid, text) from public;
grant execute on function public.ponto_totens_para_entrar() to anon, authenticated;
grant execute on function public.ponto_totem_entrar(uuid, text) to anon, authenticated;
