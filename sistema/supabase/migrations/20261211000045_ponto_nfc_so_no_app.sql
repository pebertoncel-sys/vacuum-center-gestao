-- Ponto por NFC só dentro do app (11/12/2026)
-- As etiquetas passam a guardar só o código (sem link), e o leitor de NFC só liga na tela
-- "Marcar ponto por NFC" do app. Para as etiquetas antigas (que ainda têm o link), o banco recusa
-- o código quando ele chega pelo link aberto fora do app: só vale por registrar_ponto_nfc.

create or replace function public.registrar_ponto(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_cod   text := substring(coalesce(p_codigo, '') from 'VCP1-[TI]-[0-9]+-[0-9a-f]{20}');
  v_nfc   text := substring(coalesce(p_codigo, '') from 'VCPN-[TI]-[0-9a-f]{12}-[0-9a-f]{20}');
  v_tipo  text;
  v_hora  bigint;
  v_et    text;
  v_tag   public.ponto_nfc;
  v_fonte text := 'QR';
  v_agora bigint := private.ponto_hora_atual();
  v_ult   record;
  v_kind  text;
  v_nova  public.time_punches;
  v_nome  text;
begin
  if not private.has_permission('timeclock.punch') then
    raise exception 'Sua conta não pode bater ponto. Fale com a Administração.' using errcode = '42501';
  end if;
  if v_cod is null and v_nfc is null then
    raise exception 'Este código não é do ponto da Vacuum Center.' using errcode = 'P0001';
  end if;

  if v_nfc is not null then
    -- Etiqueta NFC só vale pela tela "Marcar ponto por NFC" do app (registrar_ponto_nfc).
    -- Assim, aproximar o celular fora do app (etiquetas antigas com link) não marca o ponto.
    if coalesce(current_setting('vc.ponto_nfc_app', true), '') <> '1' then
      raise exception 'Para marcar o ponto pela etiqueta, abra o app Vacuum Center em Ponto › Marcar ponto por NFC e aproxime o celular.' using errcode = 'P0001';
    end if;
    v_fonte := 'NFC';
    v_tipo := split_part(v_nfc, '-', 2);
    v_et   := split_part(v_nfc, '-', 3);
    if v_nfc <> private.ponto_codigo_nfc(v_tipo, v_et) then
      raise exception 'Etiqueta NFC inválida. Use uma etiqueta gravada pela Administração.' using errcode = 'P0001';
    end if;
    select * into v_tag from public.ponto_nfc where etiqueta = v_et and tipo = v_tipo;
    if v_tag.id is null or v_tag.desativado_em is not null then
      raise exception 'Esta etiqueta NFC foi desativada. Use outra etiqueta ou o QR code do ponto.' using errcode = 'P0001';
    end if;
  else
    v_tipo := split_part(v_cod, '-', 2);
    v_hora := split_part(v_cod, '-', 3)::bigint;
    if v_cod <> private.ponto_codigo(v_tipo, v_hora) then
      raise exception 'QR code inválido. Leia o QR code que está na tela do ponto.' using errcode = 'P0001';
    end if;
    if not (v_hora = v_agora
            or (v_hora = v_agora - 1 and now() < to_timestamp(v_agora * 3600) + interval '5 minutes')) then
      raise exception 'Este QR code já expirou (ele muda a cada hora). Leia o QR code que está na tela agora.' using errcode = 'P0001';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('ponto:' || v_uid::text));

  select kind, punched_at into v_ult
    from public.time_punches
   where employee_id = v_uid and voided_at is null and punched_at > now() - interval '18 hours'
   order by punched_at desc
   limit 1;

  if v_ult.punched_at is not null and v_ult.punched_at > now() - interval '1 minute' then
    raise exception 'Seu ponto já foi registrado às % (%). Espere 1 minuto para marcar de novo.',
      to_char(v_ult.punched_at at time zone 'America/Sao_Paulo', 'HH24:MI'),
      case v_ult.kind when 'ENTRADA' then 'entrada' when 'INICIO_INTERVALO' then 'início do intervalo'
                      when 'FIM_INTERVALO' then 'volta do intervalo' else 'saída' end
      using errcode = 'P0001';
  end if;

  if v_tipo = 'T' then
    v_kind := case
      when v_ult.kind is null or v_ult.kind = 'SAIDA' then 'ENTRADA'
      when v_ult.kind = 'INICIO_INTERVALO'           then 'FIM_INTERVALO'
      else 'SAIDA' end;
  else
    if v_ult.kind is null or v_ult.kind = 'SAIDA' then
      raise exception 'Marque primeiro a entrada (QR code ou etiqueta de Entrada/saída).' using errcode = 'P0001';
    end if;
    v_kind := case when v_ult.kind = 'INICIO_INTERVALO' then 'FIM_INTERVALO' else 'INICIO_INTERVALO' end;
  end if;

  insert into public.time_punches (employee_id, kind, punched_at, source, created_by)
  values (v_uid, v_kind, now(), v_fonte, v_uid)
  returning * into v_nova;

  if v_tag.id is not null then
    update public.ponto_nfc set usado_em = now(), usos = usos + 1 where id = v_tag.id;
  end if;

  select full_name into v_nome from public.profiles where id = v_uid;
  return jsonb_build_object('id', v_nova.id, 'kind', v_nova.kind, 'punched_at', v_nova.punched_at, 'nome', v_nome);
end;
$$;

/** Marcar o ponto com o código lido na tela "Marcar ponto por NFC" do app. */
create function public.registrar_ponto_nfc(p_codigo text, p_pelo_app boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(p_pelo_app, false) or substring(coalesce(p_codigo, '') from 'VCPN-[TI]-[0-9a-f]{12}-[0-9a-f]{20}') is null then
    raise exception 'Para marcar o ponto pela etiqueta, abra o app Vacuum Center em Ponto › Marcar ponto por NFC e aproxime o celular.' using errcode = 'P0001';
  end if;
  perform set_config('vc.ponto_nfc_app', '1', true);
  return public.registrar_ponto(p_codigo);
end $$;

revoke all on function public.registrar_ponto(text) from public, anon;
grant execute on function public.registrar_ponto(text) to authenticated;
revoke all on function public.registrar_ponto_nfc(text, boolean) from public, anon;
grant execute on function public.registrar_ponto_nfc(text, boolean) to authenticated;
