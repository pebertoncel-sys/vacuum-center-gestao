-- Etiquetas NFC: ler antes de gravar (11/12/2026)
-- A tela agora lê a etiqueta primeiro (número de série + o que está gravado), mostra se ela já é uma
-- etiqueta do ponto e, ao regravar, a etiqueta antiga com o mesmo número é desativada sozinha.

alter table public.ponto_nfc add column if not exists serial text;
create index if not exists ponto_nfc_serial on public.ponto_nfc (serial) where serial is not null;

/** O que é esta etiqueta para o ponto (pelo código gravado nela ou pelo número de série). */
create function public.ponto_nfc_identificar(p_serial text, p_codigo text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_nfc text := substring(coalesce(p_codigo, '') from 'VCPN-[TI]-[0-9a-f]{12}-[0-9a-f]{20}');
  v public.ponto_nfc;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  if v_nfc is not null and v_nfc = private.ponto_codigo_nfc(split_part(v_nfc, '-', 2), split_part(v_nfc, '-', 3)) then
    select * into v from public.ponto_nfc where etiqueta = split_part(v_nfc, '-', 3);
  end if;
  if v.id is null and nullif(trim(coalesce(p_serial, '')), '') is not null then
    select * into v from public.ponto_nfc where serial = lower(trim(p_serial)) and gravado_em is not null
     order by created_at desc limit 1;
  end if;
  if v.id is null then return null; end if;
  return jsonb_build_object('id', v.id, 'tipo', v.tipo, 'nome', v.nome, 'ativa', v.desativado_em is null,
                            'gravado_em', v.gravado_em, 'usos', v.usos);
end $$;

/** Cria a etiqueta guardando o número de série lido. */
create function public.ponto_nfc_criar(p_tipo text, p_nome text, p_serial text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  r := public.ponto_nfc_criar(p_tipo, p_nome);
  update public.ponto_nfc set serial = nullif(lower(trim(coalesce(p_serial, ''))), '') where id = (r->>'id')::uuid;
  return r;
end $$;

-- Ao confirmar a gravação, outras etiquetas com o mesmo número de série (a gravação antiga) param de valer.
create or replace function public.ponto_nfc_confirmar(p_id uuid, p_gravou boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_serial text;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  if p_gravou then
    update public.ponto_nfc set gravado_em = now() where id = p_id and gravado_em is null returning serial into v_serial;
    if v_serial is not null then
      update public.ponto_nfc set desativado_em = now(), desativado_por = auth.uid()
       where serial = v_serial and id <> p_id and desativado_em is null;
    end if;
  else
    delete from public.ponto_nfc where id = p_id and gravado_em is null and usos = 0;
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['ponto_nfc_identificar(text,text)', 'ponto_nfc_criar(text,text,text)', 'ponto_nfc_confirmar(uuid,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
