-- Ponto por etiqueta NFC (11/12/2026)
-- A Administração/TI grava, pelo celular ou tablet, uma etiqueta NFC fixa (na parede, na entrada…) de um
-- dos dois tipos: Entrada/saída (T) ou Intervalo (I). O funcionário encosta o próprio celular na etiqueta:
-- abre o link do ponto e a marcação é feita na hora, como no QR code.
-- Diferente do QR (que muda a cada hora), a etiqueta é FIXA. Por isso cada etiqueta fica numa lista e pode
-- ser desativada a qualquer momento (o código dela para de valer na hora).
-- Código gravado: VCPN-<T|I>-<id da etiqueta, 12 hex>-<assinatura, 20 hex>

create table public.ponto_nfc (
  id            uuid primary key default gen_random_uuid(),
  etiqueta      text not null unique,                    -- 12 hex, vai dentro do código
  tipo          text not null check (tipo in ('T', 'I')),
  nome          text not null,                           -- onde fica a etiqueta
  criado_por    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  gravado_em    timestamptz,                             -- confirmado depois de gravar com sucesso
  desativado_em timestamptz,
  desativado_por uuid references public.profiles (id),
  usado_em      timestamptz,
  usos          integer not null default 0
);
alter table public.ponto_nfc enable row level security;
revoke all on public.ponto_nfc from public, anon, authenticated;
create trigger trg_audit_ponto_nfc after insert or update or delete on public.ponto_nfc
  for each row execute function private.audit_row_change();

-- A marcação passa a poder vir de uma etiqueta NFC.
alter table public.time_punches drop constraint time_punches_source_check;
alter table public.time_punches add constraint time_punches_source_check check (source in ('QR', 'MANUAL', 'NFC'));

create function private.ponto_codigo_nfc(p_tipo text, p_etiqueta text)
returns text language sql stable security definer set search_path = '' as $$
  select 'VCPN-' || p_tipo || '-' || p_etiqueta || '-'
         || substr(encode(extensions.hmac(convert_to('nfc:' || p_tipo || ':' || p_etiqueta, 'UTF8'), c.segredo, 'sha256'), 'hex'), 1, 20)
    from private.ponto_config c
$$;
revoke all on function private.ponto_codigo_nfc(text, text) from public, anon, authenticated;

/** Cria uma etiqueta e devolve o código para gravar (só Administração e TI). */
create function public.ponto_nfc_criar(p_tipo text, p_nome text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_et text := encode(extensions.gen_random_bytes(6), 'hex'); v_id uuid;
begin
  if not private.has_permission('timeclock.manage') then
    raise exception 'Só a Administração ou a TI podem gravar etiquetas do ponto.' using errcode = '42501';
  end if;
  if p_tipo not in ('T', 'I') then raise exception 'Escolha o tipo da etiqueta.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome para saber onde a etiqueta fica (ex.: Entrada da fábrica).' using errcode = 'P0001';
  end if;
  insert into public.ponto_nfc (etiqueta, tipo, nome, criado_por) values (v_et, p_tipo, left(trim(p_nome), 60), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'codigo', private.ponto_codigo_nfc(p_tipo, v_et));
end $$;

/** Depois de gravar: confirma (gravou) ou descarta (a gravação falhou e a etiqueta não foi usada). */
create function public.ponto_nfc_confirmar(p_id uuid, p_gravou boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  if p_gravou then
    update public.ponto_nfc set gravado_em = now() where id = p_id and gravado_em is null;
  else
    delete from public.ponto_nfc where id = p_id and gravado_em is null and usos = 0;
  end if;
end $$;

create function public.ponto_nfc_desativar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  update public.ponto_nfc set desativado_em = now(), desativado_por = auth.uid() where id = p_id and desativado_em is null;
end $$;

create function public.ponto_nfc_lista()
returns table (id uuid, tipo text, nome text, criado_por text, created_at timestamptz, gravado_em timestamptz,
               desativado_em timestamptz, usado_em timestamptz, usos integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
    select n.id, n.tipo, n.nome, p.full_name, n.created_at, n.gravado_em, n.desativado_em, n.usado_em, n.usos
      from public.ponto_nfc n left join public.profiles p on p.id = n.criado_por
     where n.gravado_em is not null or n.created_at > now() - interval '10 minutes'
     order by (n.desativado_em is not null), n.created_at desc;
end $$;

-- ------------------------------------------------------------------ Bater o ponto (QR ou NFC)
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

do $$
declare f text;
begin
  foreach f in array array['ponto_nfc_criar(text,text)', 'ponto_nfc_confirmar(uuid,boolean)',
                           'ponto_nfc_desativar(uuid)', 'ponto_nfc_lista()', 'registrar_ponto(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Sincronização entre computadores (rede de bancos)
do $$
begin
  if to_regclass('sync.tracked') is not null then
    insert into sync.tracked (tbl, pk_cols, ignore_cols) values ('public.ponto_nfc', array['id'], '{}') on conflict do nothing;
    if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = 'public.ponto_nfc'::regclass) then
      create trigger zz_sync_capture after insert or update or delete on public.ponto_nfc
        for each row execute function sync.capture();
    end if;
  end if;
end $$;
