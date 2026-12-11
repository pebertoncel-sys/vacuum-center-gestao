-- Ponto eletrônico por QR code.
--
-- Dois QR codes ficam numa tela (ex.: tablet na entrada): "Trabalho" e "Intervalo".
-- Eles mudam a cada hora cheia (código assinado com um segredo do servidor; um QR antigo
-- deixa de valer, com 5 minutos de tolerância logo depois da troca).
--
-- O funcionário lê o QR com o celular e o sistema decide a marcação sozinho:
--   QR Trabalho : sem expediente aberto  -> ENTRADA
--                 trabalhando            -> SAIDA (fim do expediente)
--                 em intervalo           -> FIM_INTERVALO (voltou a trabalhar)
--   QR Intervalo: trabalhando            -> INICIO_INTERVALO
--                 em intervalo           -> FIM_INTERVALO
--
-- Cada marcação fica no nome do funcionário (ele vê as próprias). Administração e TI
-- (timeclock.manage) veem todos, as horas trabalhadas, os dias e as faltas, e corrigem
-- marcações erradas. Corrigir ponto NÃO mexe no salário (employee_compensation fica igual);
-- toda correção guarda o horário original, o motivo, quem corrigiu e vai para a auditoria.

-- ------------------------------------------------------------------ Permissões
insert into public.permissions (key, module, description) values
  ('timeclock.punch',  'Funcionários', 'Bater o próprio ponto pelo QR code e ver as próprias marcações'),
  ('timeclock.manage', 'Funcionários', 'Mostrar os QR codes do ponto, ver horas e faltas de todos e corrigir marcações')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission)
select e.enumlabel::public.app_role, 'timeclock.punch'
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role' and e.enumlabel <> 'cliente'
on conflict do nothing;

insert into public.role_permissions (role, permission) values
  ('admin', 'timeclock.manage'), ('administracao', 'timeclock.manage')
on conflict do nothing;

-- ------------------------------------------------------------------ Tabelas
create table public.time_punches (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('ENTRADA', 'INICIO_INTERVALO', 'FIM_INTERVALO', 'SAIDA')),
  punched_at    timestamptz not null,
  source        text not null default 'QR' check (source in ('QR', 'MANUAL')),
  original_at   timestamptz,          -- horário marcado antes de uma correção
  original_kind text,
  note          text,                 -- motivo da correção ou da marcação manual
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  corrected_by  uuid references public.profiles (id),
  corrected_at  timestamptz,
  voided_at     timestamptz,          -- marcação anulada (não conta nas horas)
  voided_by     uuid references public.profiles (id),
  void_reason   text
);
create index time_punches_func_hora on public.time_punches (employee_id, punched_at);
alter table public.time_punches enable row level security;
revoke all on public.time_punches from public, anon, authenticated;

create trigger trg_audit_time_punches after insert or update or delete on public.time_punches
  for each row execute function private.audit_row_change();

-- Segredo que assina os QR codes e o dia em que o ponto começou a valer
-- (faltas só contam a partir desse dia).
create table private.ponto_config (
  id      boolean primary key default true check (id),
  segredo bytea not null default extensions.gen_random_bytes(32),
  inicio  date not null default (now() at time zone 'America/Sao_Paulo')::date
);
insert into private.ponto_config default values;
revoke all on private.ponto_config from public, anon, authenticated;

-- ------------------------------------------------------------------ QR codes
create function private.ponto_hora_atual()
returns bigint
language sql
stable
set search_path = ''
as $$ select floor(extract(epoch from now()) / 3600)::bigint $$;

create function private.ponto_codigo(p_tipo text, p_hora bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'VCP1-' || p_tipo || '-' || p_hora || '-'
         || substr(encode(extensions.hmac(convert_to(p_tipo || ':' || p_hora, 'UTF8'), c.segredo, 'sha256'), 'hex'), 1, 20)
    from private.ponto_config c
$$;
revoke all on function private.ponto_codigo(text, bigint) from public, anon, authenticated;

/** Os dois QR codes da hora atual (só Administração e TI). */
create function public.ponto_qr_atual()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_h bigint := private.ponto_hora_atual();
begin
  if not private.has_permission('timeclock.manage') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'trabalho',   private.ponto_codigo('T', v_h),
    'intervalo',  private.ponto_codigo('I', v_h),
    'valido_ate', to_timestamp((v_h + 1) * 3600),
    'agora',      now()
  );
end;
$$;
revoke all on function public.ponto_qr_atual() from public, anon;
grant execute on function public.ponto_qr_atual() to authenticated;

-- ------------------------------------------------------------------ Bater o ponto
create function public.registrar_ponto(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_cod   text := substring(coalesce(p_codigo, '') from 'VCP1-[TI]-[0-9]+-[0-9a-f]{20}');
  v_tipo  text;
  v_hora  bigint;
  v_agora bigint := private.ponto_hora_atual();
  v_ult   record;
  v_kind  text;
  v_nova  public.time_punches;
  v_nome  text;
begin
  if not private.has_permission('timeclock.punch') then
    raise exception 'Sua conta não pode bater ponto. Fale com a Administração.' using errcode = '42501';
  end if;
  if v_cod is null then
    raise exception 'Este QR code não é do ponto da Vacuum Center.' using errcode = 'P0001';
  end if;
  v_tipo := split_part(v_cod, '-', 2);
  v_hora := split_part(v_cod, '-', 3)::bigint;
  if v_cod <> private.ponto_codigo(v_tipo, v_hora) then
    raise exception 'QR code inválido. Leia o QR code que está na tela do ponto.' using errcode = 'P0001';
  end if;
  if not (v_hora = v_agora
          or (v_hora = v_agora - 1 and now() < to_timestamp(v_agora * 3600) + interval '5 minutes')) then
    raise exception 'Este QR code já expirou (ele muda a cada hora). Leia o QR code que está na tela agora.' using errcode = 'P0001';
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
      raise exception 'Marque primeiro a entrada no QR code de Trabalho.' using errcode = 'P0001';
    end if;
    v_kind := case when v_ult.kind = 'INICIO_INTERVALO' then 'FIM_INTERVALO' else 'INICIO_INTERVALO' end;
  end if;

  insert into public.time_punches (employee_id, kind, punched_at, source, created_by)
  values (v_uid, v_kind, now(), 'QR', v_uid)
  returning * into v_nova;

  select full_name into v_nome from public.profiles where id = v_uid;
  return jsonb_build_object('id', v_nova.id, 'kind', v_nova.kind, 'punched_at', v_nova.punched_at, 'nome', v_nome);
end;
$$;
revoke all on function public.registrar_ponto(text) from public, anon;
grant execute on function public.registrar_ponto(text) to authenticated;

-- ------------------------------------------------------------------ Horas, dias e faltas
-- Uma linha por funcionário por dia (até hoje). Quem não é da Administração/TI só vê a si mesmo.
-- Situação: OK, FALTA, INCOMPLETO (faltou marcar a saída), TRABALHANDO, EM_INTERVALO,
--           PENDENTE (hoje, ainda sem marcação), FOLGA (dia fora da jornada, sem marcação),
--           EXTRA (trabalhou num dia fora da jornada).
create function public.ponto_dias(p_inicio date, p_fim date, p_employee uuid default null)
returns table (
  employee_id uuid, full_name text, dia date, esperado boolean,
  minutos_esperados integer, minutos_trabalhados integer, minutos_intervalo integer,
  entrada timestamptz, saida timestamptz, situacao text, marcacoes jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz      constant text := 'America/Sao_Paulo';
  v_manage  boolean := private.has_permission('timeclock.manage');
  v_hoje    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ini_cfg date;
  v_fim     date;
  e         record;
  p         record;
  v_mapa    jsonb;
  v_dia_j   date;
  v_ent_j   timestamptz;
  d         date;
  m         jsonb;
  v_dias    smallint[];
  v_hd      numeric;
  v_comeco  date;
  v_seg     timestamptz; v_int timestamptz; v_t timestamptz;
  v_trab    numeric; v_interv numeric;
  v_ent     timestamptz; v_sai timestamptz;
  v_tem     boolean;
begin
  if p_inicio is null or p_fim is null or p_fim < p_inicio then
    raise exception 'Período inválido' using errcode = 'P0001';
  end if;
  if p_fim - p_inicio > 400 then
    raise exception 'Escolha um período de até 1 ano' using errcode = 'P0001';
  end if;
  if not v_manage then
    if not private.has_permission('timeclock.punch') then
      raise exception 'Acesso negado' using errcode = '42501';
    end if;
    p_employee := auth.uid();
  end if;
  select c.inicio into v_ini_cfg from private.ponto_config c;
  v_fim := least(p_fim, v_hoje);

  for e in
    select pr.id, pr.full_name, pr.hire_date, c.work_days, c.start_time, c.end_time, c.break_minutes
      from public.profiles pr
      left join public.employee_compensation c on c.employee_id = pr.id
     where pr.role <> 'cliente'
       and (p_employee is null and pr.status = 'ACTIVE' or pr.id = p_employee)
     order by pr.full_name
  loop
    v_dias := coalesce(e.work_days, '{1,2,3,4,5}'::smallint[]);
    v_hd := case when e.start_time is null then 8 else private.horas_dia(e.start_time, e.end_time, e.break_minutes) end;
    v_comeco := greatest(v_ini_cfg, coalesce(e.hire_date, v_ini_cfg));

    -- Agrupa as marcações por jornada: tudo depois de uma ENTRADA conta no dia dessa entrada
    -- (turno que passa da meia-noite fica no dia em que começou).
    v_mapa := '{}'; v_dia_j := null; v_ent_j := null;
    for p in
      select tp.id, tp.kind, tp.punched_at, tp.source, tp.original_at, tp.original_kind, tp.note,
             tp.voided_at, tp.void_reason
        from public.time_punches tp
       where tp.employee_id = e.id
         and tp.punched_at >= ((p_inicio - 1)::timestamp at time zone v_tz)
         and tp.punched_at <  ((p_fim + 2)::timestamp at time zone v_tz)
         and (v_manage or tp.voided_at is null)
       order by tp.punched_at
    loop
      if p.voided_at is null and p.kind = 'ENTRADA' then
        v_dia_j := (p.punched_at at time zone v_tz)::date; v_ent_j := p.punched_at;
      elsif v_dia_j is null or v_ent_j is null or p.punched_at - v_ent_j > interval '18 hours' then
        v_dia_j := (p.punched_at at time zone v_tz)::date; v_ent_j := null;
      end if;
      v_mapa := jsonb_set(v_mapa, array[v_dia_j::text],
        coalesce(v_mapa -> v_dia_j::text, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'id', p.id, 'kind', p.kind, 'at', p.punched_at, 'source', p.source,
          'original_at', p.original_at, 'original_kind', p.original_kind, 'note', p.note,
          'anulada', p.voided_at is not null, 'void_reason', p.void_reason)));
      if p.kind = 'SAIDA' and p.voided_at is null then v_ent_j := null; v_dia_j := null; end if;
    end loop;

    d := p_inicio;
    while d <= v_fim loop
      m := coalesce(v_mapa -> d::text, '[]'::jsonb);
      esperado := d >= v_comeco and extract(dow from d)::smallint = any (v_dias);
      v_seg := null; v_int := null; v_trab := 0; v_interv := 0; v_ent := null; v_sai := null; v_tem := false;
      for p in select x.value as j from jsonb_array_elements(m) x loop
        continue when (p.j ->> 'anulada')::boolean;
        v_tem := true;
        v_t := (p.j ->> 'at')::timestamptz;
        case p.j ->> 'kind'
          when 'ENTRADA' then
            if v_seg is null and v_int is null then v_seg := v_t; end if;
            v_ent := coalesce(v_ent, v_t);
          when 'INICIO_INTERVALO' then
            if v_seg is not null then v_trab := v_trab + extract(epoch from v_t - v_seg); v_seg := null; end if;
            v_int := v_t;
          when 'FIM_INTERVALO' then
            if v_int is not null then v_interv := v_interv + extract(epoch from v_t - v_int); v_int := null; end if;
            if v_seg is null then v_seg := v_t; end if;
          when 'SAIDA' then
            if v_seg is not null then v_trab := v_trab + extract(epoch from v_t - v_seg); v_seg := null; end if;
            if v_int is not null then v_interv := v_interv + extract(epoch from v_t - v_int); v_int := null; end if;
            v_sai := v_t;
        end case;
      end loop;

      if d = v_hoje and v_seg is not null then v_trab := v_trab + extract(epoch from now() - v_seg); end if;
      if d = v_hoje and v_int is not null then v_interv := v_interv + extract(epoch from now() - v_int); end if;

      situacao := case
        when not v_tem and d = v_hoje and esperado then 'PENDENTE'
        when not v_tem and esperado then 'FALTA'
        when not v_tem then 'FOLGA'
        when d = v_hoje and v_int is not null then 'EM_INTERVALO'
        when d = v_hoje and v_seg is not null then 'TRABALHANDO'
        when v_seg is not null or v_int is not null or v_sai is null then 'INCOMPLETO'
        when not esperado then 'EXTRA'
        else 'OK' end;

      -- dias de folga sem marcação e dias antes do início do ponto não aparecem
      if v_tem or (esperado) then
        employee_id := e.id; full_name := e.full_name; dia := d;
        minutos_esperados := case when esperado then round(v_hd * 60) else 0 end;
        minutos_trabalhados := round(v_trab / 60); minutos_intervalo := round(v_interv / 60);
        entrada := v_ent; saida := v_sai; marcacoes := m;
        return next;
      end if;
      d := d + 1;
    end loop;
  end loop;
end;
$$;
revoke all on function public.ponto_dias(date, date, uuid) from public, anon;
grant execute on function public.ponto_dias(date, date, uuid) to authenticated;

-- ------------------------------------------------------------------ Correções (Administração e TI)
create function private.ponto_checar_correcao(p_motivo text, p_horario timestamptz, p_tipo text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.has_permission('timeclock.manage') then
    raise exception 'Só a Administração ou a TI podem corrigir o ponto.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Escreva o motivo da correção (pelo menos 5 letras).' using errcode = 'P0001';
  end if;
  if p_horario is not null and p_horario > now() + interval '1 minute' then
    raise exception 'O horário não pode ser no futuro.' using errcode = 'P0001';
  end if;
  if p_tipo is not null and p_tipo not in ('ENTRADA', 'INICIO_INTERVALO', 'FIM_INTERVALO', 'SAIDA') then
    raise exception 'Tipo de marcação inválido.' using errcode = 'P0001';
  end if;
end;
$$;

create function private.ponto_rotulo(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$ select case p_kind when 'ENTRADA' then 'Entrada' when 'INICIO_INTERVALO' then 'Início do intervalo'
                         when 'FIM_INTERVALO' then 'Volta do intervalo' when 'SAIDA' then 'Saída' else p_kind end $$;

/** Corrige horário e/ou tipo de uma marcação. Guarda o original e o motivo. */
create function public.ponto_corrigir(p_id uuid, p_horario timestamptz, p_tipo text, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.time_punches;
begin
  perform private.ponto_checar_correcao(p_motivo, p_horario, p_tipo);
  select * into v from public.time_punches where id = p_id for update;
  if v.id is null then raise exception 'Marcação não encontrada' using errcode = 'P0002'; end if;
  if v.voided_at is not null then raise exception 'Esta marcação foi anulada.' using errcode = 'P0001'; end if;
  update public.time_punches
     set punched_at = coalesce(p_horario, punched_at), kind = coalesce(p_tipo, kind),
         original_at = coalesce(original_at, v.punched_at), original_kind = coalesce(original_kind, v.kind),
         note = trim(p_motivo), corrected_by = auth.uid(), corrected_at = now()
   where id = p_id;
  perform private.notify_user(v.employee_id, 'Seu ponto foi corrigido',
    format('%s de %s ajustada para %s às %s. Motivo: %s', private.ponto_rotulo(v.kind),
      to_char(v.punched_at at time zone 'America/Sao_Paulo', 'DD/MM'),
      lower(private.ponto_rotulo(coalesce(p_tipo, v.kind))),
      to_char(coalesce(p_horario, v.punched_at) at time zone 'America/Sao_Paulo', 'HH24:MI'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto');
end;
$$;

/** Anula uma marcação errada (não apaga: fica registrada como anulada). */
create function public.ponto_anular(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.time_punches;
begin
  perform private.ponto_checar_correcao(p_motivo, null, null);
  select * into v from public.time_punches where id = p_id for update;
  if v.id is null then raise exception 'Marcação não encontrada' using errcode = 'P0002'; end if;
  update public.time_punches
     set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_motivo)
   where id = p_id and voided_at is null;
  perform private.notify_user(v.employee_id, 'Marcação de ponto anulada',
    format('%s de %s às %s foi anulada. Motivo: %s', private.ponto_rotulo(v.kind),
      to_char(v.punched_at at time zone 'America/Sao_Paulo', 'DD/MM'),
      to_char(v.punched_at at time zone 'America/Sao_Paulo', 'HH24:MI'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto');
end;
$$;

/** Lança uma marcação que o funcionário esqueceu de fazer. */
create function public.ponto_adicionar(p_employee uuid, p_tipo text, p_horario timestamptz, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.ponto_checar_correcao(p_motivo, p_horario, p_tipo);
  if p_tipo is null or p_horario is null then
    raise exception 'Informe o tipo e o horário da marcação.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_employee and role <> 'cliente') then
    raise exception 'Funcionário não encontrado' using errcode = 'P0002';
  end if;
  insert into public.time_punches (employee_id, kind, punched_at, source, note, created_by)
  values (p_employee, p_tipo, p_horario, 'MANUAL', trim(p_motivo), auth.uid())
  returning id into v_id;
  perform private.notify_user(p_employee, 'Marcação de ponto lançada',
    format('%s em %s às %s lançada pela Administração. Motivo: %s', private.ponto_rotulo(p_tipo),
      to_char(p_horario at time zone 'America/Sao_Paulo', 'DD/MM'),
      to_char(p_horario at time zone 'America/Sao_Paulo', 'HH24:MI'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto');
  return v_id;
end;
$$;

revoke all on function public.ponto_corrigir(uuid, timestamptz, text, text) from public, anon;
revoke all on function public.ponto_anular(uuid, text) from public, anon;
revoke all on function public.ponto_adicionar(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.ponto_corrigir(uuid, timestamptz, text, text) to authenticated;
grant execute on function public.ponto_anular(uuid, text) to authenticated;
grant execute on function public.ponto_adicionar(uuid, text, timestamptz, text) to authenticated;

-- ------------------------------------------------------------------ Sincronização entre computadores
do $$
begin
  if to_regclass('sync.tracked') is not null then
    insert into sync.tracked (tbl, pk_cols, ignore_cols) values ('public.time_punches', array['id'], '{}') on conflict do nothing;
    if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = 'public.time_punches'::regclass) then
      create trigger zz_sync_capture after insert or update or delete on public.time_punches
        for each row execute function sync.capture();
    end if;
  end if;
end $$;
