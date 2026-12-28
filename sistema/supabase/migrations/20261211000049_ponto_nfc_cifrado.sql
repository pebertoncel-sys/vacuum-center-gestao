-- Etiquetas NFC cifradas (27/12/2026)
-- A etiqueta passa a guardar só 48 bytes que parecem aleatórios: 16 de sorteio, 16 cifrados (AES-256) e
-- 16 de selo (HMAC). Nada ali diz que é da Vacuum Center, nem o que faz. Só o banco abre, e só pelas
-- telas do ponto. O selo inclui o número da etiqueta: copiar o conteúdo para outra não serve.
-- As etiquetas antigas continuam valendo até serem regravadas (a lista mostra quais são).

alter table public.ponto_nfc add column if not exists cifrada boolean not null default false;

/** Chaves próprias do NFC, tiradas do segredo do ponto. */
create function private.ponto_nfc_chave(p_uso text)
returns bytea language sql stable security definer set search_path = '' as $$
  select extensions.hmac(convert_to('nfc2:' || p_uso, 'UTF8'), c.segredo, 'sha256') from private.ponto_config c
$$;

/** Número da etiqueta que entra no selo. Etiqueta que sorteia o número a cada leitura (08:…) fica sem ele. */
create function private.ponto_nfc_serial(p_serial text)
returns text language sql immutable set search_path = '' as $$
  select case when s ~ '^08[0-9a-f]{6}$' then '' else s end
    from (select regexp_replace(lower(coalesce(p_serial, '')), '[^0-9a-f]', '', 'g') s) x
$$;

create function private.ponto_nfc_cifrar(p_tipo text, p_etiqueta text, p_serial text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_iv bytea := extensions.gen_random_bytes(16);
  v_corpo bytea;
begin
  v_corpo := v_iv || extensions.encrypt_iv(convert_to(p_tipo, 'UTF8') || decode(p_etiqueta, 'hex'), private.ponto_nfc_chave('cifra'), v_iv, 'aes-cbc/pad:pkcs');
  return translate(encode(v_corpo || substring(extensions.hmac(v_corpo || convert_to(private.ponto_nfc_serial(p_serial), 'UTF8'),
    private.ponto_nfc_chave('selo'), 'sha256') from 1 for 16), 'base64'), E'\n', '');
end $$;

/** Abre a etiqueta e devolve o código interno do ponto; null se não for nossa, se foi alterada ou copiada. */
create function private.ponto_nfc_abrir(p_dados text, p_serial text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v bytea; v_claro bytea;
begin
  if coalesce(p_dados, '') !~ '^[A-Za-z0-9+/]{64}$' then return null; end if;
  v := decode(p_dados, 'base64');
  if substring(v from 33 for 16) <> substring(extensions.hmac(substring(v from 1 for 32) || convert_to(private.ponto_nfc_serial(p_serial), 'UTF8'),
       private.ponto_nfc_chave('selo'), 'sha256') from 1 for 16) then return null; end if;
  v_claro := extensions.decrypt_iv(substring(v from 17 for 16), private.ponto_nfc_chave('cifra'), substring(v from 1 for 16), 'aes-cbc/pad:pkcs');
  return private.ponto_codigo_nfc(convert_from(substring(v_claro from 1 for 1), 'UTF8'), encode(substring(v_claro from 2), 'hex'));
end $$;
revoke all on function private.ponto_nfc_chave(text), private.ponto_nfc_serial(text), private.ponto_nfc_cifrar(text, text, text),
  private.ponto_nfc_abrir(text, text) from public, anon, authenticated;

/** Cria a etiqueta e devolve o conteúdo já cifrado para gravar. */
create or replace function public.ponto_nfc_criar(p_tipo text, p_nome text, p_serial text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; v public.ponto_nfc;
begin
  r := public.ponto_nfc_criar(p_tipo, p_nome);
  update public.ponto_nfc set serial = nullif(lower(trim(coalesce(p_serial, ''))), ''), cifrada = true
   where id = (r->>'id')::uuid returning * into v;
  return jsonb_build_object('id', v.id, 'dados', private.ponto_nfc_cifrar(v.tipo, v.etiqueta, v.serial));
end $$;
-- A versão antiga devolvia o código aberto: fica só para uso interno.
revoke all on function public.ponto_nfc_criar(text, text) from public, anon, authenticated;

/** O que é esta etiqueta para o ponto (cifrada, antiga ou só pelo número de série). */
create function public.ponto_nfc_identificar(p_serial text, p_codigo text, p_dados text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return public.ponto_nfc_identificar(p_serial, coalesce(private.ponto_nfc_abrir(p_dados, p_serial), p_codigo));
end $$;

/** Bater o ponto com a etiqueta cifrada (só a tela "Marcar ponto por NFC" chama). */
create function public.registrar_ponto_nfc_cifrado(p_dados text, p_serial text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cod text;
begin
  if not private.has_permission('timeclock.punch') then
    raise exception 'Sua conta não pode bater ponto. Fale com a Administração.' using errcode = '42501';
  end if;
  v_cod := private.ponto_nfc_abrir(p_dados, p_serial);
  if v_cod is null then
    raise exception 'Esta etiqueta não é do ponto da empresa, ou é uma cópia. Use a etiqueta gravada pela Administração.' using errcode = 'P0001';
  end if;
  perform set_config('vc.ponto_nfc_app', '1', true);
  return public.registrar_ponto(v_cod);
end $$;

-- Etiqueta regravada com cifra: o código antigo dela não vale mais; e a cifrada não aceita o código aberto.
create or replace function public.registrar_ponto_nfc(p_codigo text, p_pelo_app boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nfc text := substring(coalesce(p_codigo, '') from 'VCPN-[TI]-[0-9a-f]{12}-[0-9a-f]{20}');
begin
  if not coalesce(p_pelo_app, false) or v_nfc is null then
    raise exception 'Para marcar o ponto pela etiqueta, abra o app Vacuum Center em Ponto › Marcar ponto por NFC e aproxime o celular.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ponto_nfc where etiqueta = split_part(v_nfc, '-', 3) and cifrada) then
    raise exception 'Etiqueta NFC inválida. Use uma etiqueta gravada pela Administração.' using errcode = 'P0001';
  end if;
  perform set_config('vc.ponto_nfc_app', '1', true);
  return public.registrar_ponto(p_codigo);
end $$;

drop function public.ponto_nfc_lista();
create function public.ponto_nfc_lista()
returns table (id uuid, tipo text, nome text, criado_por text, created_at timestamptz, gravado_em timestamptz,
               desativado_em timestamptz, usado_em timestamptz, usos integer, cifrada boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
    select n.id, n.tipo, n.nome, p.full_name, n.created_at, n.gravado_em, n.desativado_em, n.usado_em, n.usos, n.cifrada
      from public.ponto_nfc n left join public.profiles p on p.id = n.criado_por
     where n.gravado_em is not null or n.created_at > now() - interval '10 minutes'
     order by (n.desativado_em is not null), n.created_at desc;
end $$;

do $$
declare f text;
begin
  foreach f in array array['ponto_nfc_criar(text,text,text)', 'ponto_nfc_identificar(text,text,text)',
                           'registrar_ponto_nfc_cifrado(text,text)', 'registrar_ponto_nfc(text,boolean)', 'ponto_nfc_lista()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
