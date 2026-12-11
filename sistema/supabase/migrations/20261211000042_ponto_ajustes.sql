-- Ajustes do ponto com autorização do funcionário (11/12/2026)
-- Regra: nenhuma marcação de ponto é corrigida, anulada ou lançada sem uma AUTORIZAÇÃO do próprio
-- funcionário para aquele período.
--  * A empresa (Administração/TI) envia um pedido de autorização (período + motivo); o funcionário
--    autoriza no app, ciente de que o ponto do período pode ser corrigido (ou recusa).
--  * O funcionário também pode pedir uma alteração; o pedido já vale como a autorização dele.
--  * Com a autorização, a empresa corrige; ao FINALIZAR, o período trava de novo e o funcionário
--    recebe o resumo do que mudou. Nova mudança = nova autorização.

create table public.ponto_ajustes (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.profiles (id) on delete cascade,
  inicio          date not null,
  fim             date not null,
  origem          text not null check (origem in ('EMPRESA', 'FUNCIONARIO')),
  status          text not null check (status in ('AGUARDANDO', 'AUTORIZADO', 'FINALIZADO', 'RECUSADO', 'CANCELADO')),
  motivo          text not null,                 -- por que a empresa quer corrigir / o que o funcionário pede
  ciente_texto    text,                          -- o aviso que o funcionário aceitou
  pedido_por      uuid references public.profiles (id),
  pedido_em       timestamptz not null default now(),
  autorizado_em   timestamptz,
  respondido_em   timestamptz,
  resposta        text,                          -- motivo da recusa ou do cancelamento
  finalizado_por  uuid references public.profiles (id),
  finalizado_em   timestamptz,
  resumo          text,                          -- o que mudou (montado ao finalizar)
  check (fim >= inicio and fim - inicio <= 62)
);
create index ponto_ajustes_func on public.ponto_ajustes (employee_id, status);
alter table public.ponto_ajustes enable row level security;
revoke all on public.ponto_ajustes from public, anon, authenticated;
create trigger trg_audit_ponto_ajustes after insert or update or delete on public.ponto_ajustes
  for each row execute function private.audit_row_change();

-- Cada correção guarda a autorização que a permitiu.
alter table public.time_punches add column if not exists ajuste_id uuid references public.ponto_ajustes (id);

-- Texto que o funcionário aceita ao autorizar (fica guardado junto da autorização).
create function private.ponto_ciente_texto(p_inicio date, p_fim date) returns text
language sql immutable set search_path = '' as $$
  select format('Estou ciente de que as marcações do meu ponto de %s a %s podem ser corrigidas pela empresa. '
             || 'Cada correção guarda o horário original e o motivo, e eu recebo o resumo quando o ajuste for finalizado. '
             || 'Depois de finalizado, nada mais pode ser alterado sem uma nova autorização minha.',
             to_char(p_inicio, 'DD/MM/YYYY'), to_char(p_fim, 'DD/MM/YYYY'));
$$;

/** Autorização ativa do funcionário que cobre o dia (ou erro claro). */
create function private.ponto_ajuste_exigir(p_employee uuid, p_horario timestamptz) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid; v_dia date := (p_horario at time zone 'America/Sao_Paulo')::date;
begin
  select id into v_id from public.ponto_ajustes
   where employee_id = p_employee and status = 'AUTORIZADO' and v_dia between inicio and fim
   order by autorizado_em desc limit 1;
  if v_id is null then
    raise exception 'Para mudar o ponto de % é preciso a autorização do funcionário. Envie um pedido em Ponto › Ajustes e espere ele autorizar no app.',
      to_char(v_dia, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  return v_id;
end $$;

-- ------------------------------------------------------------------ correções (agora exigem autorização)
create or replace function public.ponto_corrigir(p_id uuid, p_horario timestamptz, p_tipo text, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.time_punches; v_aj uuid;
begin
  perform private.ponto_checar_correcao(p_motivo, p_horario, p_tipo);
  select * into v from public.time_punches where id = p_id for update;
  if v.id is null then raise exception 'Marcação não encontrada' using errcode = 'P0002'; end if;
  if v.voided_at is not null then raise exception 'Esta marcação foi anulada.' using errcode = 'P0001'; end if;
  v_aj := private.ponto_ajuste_exigir(v.employee_id, v.punched_at);
  if p_horario is not null and private.ponto_ajuste_exigir(v.employee_id, p_horario) is distinct from v_aj then
    raise exception 'O novo horário fica fora do período autorizado pelo funcionário.' using errcode = 'P0001';
  end if;
  update public.time_punches
     set punched_at = coalesce(p_horario, punched_at), kind = coalesce(p_tipo, kind),
         original_at = coalesce(original_at, v.punched_at), original_kind = coalesce(original_kind, v.kind),
         note = trim(p_motivo), corrected_by = auth.uid(), corrected_at = now(), ajuste_id = v_aj
   where id = p_id;
  perform private.notify_user(v.employee_id, 'Seu ponto foi corrigido',
    format('%s de %s ajustada para %s às %s. Motivo: %s', private.ponto_rotulo(v.kind),
      to_char(v.punched_at at time zone 'America/Sao_Paulo', 'DD/MM'),
      lower(private.ponto_rotulo(coalesce(p_tipo, v.kind))),
      to_char(coalesce(p_horario, v.punched_at) at time zone 'America/Sao_Paulo', 'HH24:MI'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto/ajustes');
end $$;

create or replace function public.ponto_anular(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.time_punches; v_aj uuid;
begin
  perform private.ponto_checar_correcao(p_motivo, null, null);
  select * into v from public.time_punches where id = p_id for update;
  if v.id is null then raise exception 'Marcação não encontrada' using errcode = 'P0002'; end if;
  v_aj := private.ponto_ajuste_exigir(v.employee_id, v.punched_at);
  update public.time_punches
     set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_motivo), ajuste_id = v_aj
   where id = p_id and voided_at is null;
  perform private.notify_user(v.employee_id, 'Marcação de ponto anulada',
    format('%s de %s às %s foi anulada. Motivo: %s', private.ponto_rotulo(v.kind),
      to_char(v.punched_at at time zone 'America/Sao_Paulo', 'DD/MM'),
      to_char(v.punched_at at time zone 'America/Sao_Paulo', 'HH24:MI'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto/ajustes');
end $$;

create or replace function public.ponto_adicionar(p_employee uuid, p_tipo text, p_horario timestamptz, p_motivo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_aj uuid;
begin
  perform private.ponto_checar_correcao(p_motivo, p_horario, p_tipo);
  if p_tipo is null or p_horario is null then
    raise exception 'Informe o tipo e o horário da marcação.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_employee and role <> 'cliente') then
    raise exception 'Funcionário não encontrado' using errcode = 'P0002';
  end if;
  v_aj := private.ponto_ajuste_exigir(p_employee, p_horario);
  insert into public.time_punches (employee_id, kind, punched_at, source, note, created_by, ajuste_id)
  values (p_employee, p_tipo, p_horario, 'MANUAL', trim(p_motivo), auth.uid(), v_aj)
  returning id into v_id;
  perform private.notify_user(p_employee, 'Marcação de ponto lançada',
    format('%s em %s às %s lançada pela Administração. Motivo: %s', private.ponto_rotulo(p_tipo),
      to_char(p_horario at time zone 'America/Sao_Paulo', 'DD/MM'),
      to_char(p_horario at time zone 'America/Sao_Paulo', 'HH24:MI'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto/ajustes');
  return v_id;
end $$;

-- ------------------------------------------------------------------ o fluxo
create function private.ponto_ajuste_checar_periodo(p_inicio date, p_fim date) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_inicio is null or p_fim is null or p_fim < p_inicio then
    raise exception 'Informe o período (a data final não pode ser antes da inicial).' using errcode = 'P0001';
  end if;
  if p_fim - p_inicio > 62 then raise exception 'O período pode ter no máximo 2 meses.' using errcode = 'P0001'; end if;
  if p_fim > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'O período não pode incluir dias futuros.' using errcode = 'P0001';
  end if;
end $$;

/** Empresa: pede ao funcionário a autorização para corrigir o ponto de um período. */
create function public.ponto_ajuste_pedir_autorizacao(p_employee uuid, p_inicio date, p_fim date, p_motivo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.has_permission('timeclock.manage') then
    raise exception 'Só a Administração ou a TI podem pedir ajustes do ponto.' using errcode = '42501';
  end if;
  perform private.ponto_ajuste_checar_periodo(p_inicio, p_fim);
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Explique ao funcionário o motivo do ajuste (pelo menos 5 letras).' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_employee and role <> 'cliente') then
    raise exception 'Funcionário não encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.ponto_ajustes where employee_id = p_employee and status in ('AGUARDANDO', 'AUTORIZADO')
              and daterange(inicio, fim, '[]') && daterange(p_inicio, p_fim, '[]')) then
    raise exception 'Já existe um ajuste aberto deste funcionário que cobre parte deste período. Finalize ou cancele o outro antes.' using errcode = 'P0001';
  end if;
  insert into public.ponto_ajustes (employee_id, inicio, fim, origem, status, motivo, pedido_por)
  values (p_employee, p_inicio, p_fim, 'EMPRESA', 'AGUARDANDO', trim(p_motivo), auth.uid())
  returning id into v_id;
  perform private.notify_user(p_employee, 'Autorize o ajuste do seu ponto',
    format('A empresa pede autorização para corrigir seu ponto de %s a %s. Motivo: %s. Abra Ponto › Ajustes do ponto para autorizar ou recusar.',
      to_char(p_inicio, 'DD/MM'), to_char(p_fim, 'DD/MM'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto/ajustes');
  return v_id;
end $$;

/** Funcionário: autoriza (ciente das correções) ou recusa o pedido da empresa. */
create function public.ponto_ajuste_responder(p_id uuid, p_autoriza boolean, p_obs text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.ponto_ajustes; v_nome text;
begin
  select * into a from public.ponto_ajustes where id = p_id for update;
  if a.id is null or a.employee_id is distinct from auth.uid() then
    raise exception 'Pedido de ajuste não encontrado.' using errcode = 'P0002';
  end if;
  if a.status <> 'AGUARDANDO' then raise exception 'Este pedido já foi respondido.' using errcode = 'P0001'; end if;
  if not p_autoriza and length(trim(coalesce(p_obs, ''))) < 3 then
    raise exception 'Conte rapidamente por que você recusa (a empresa vai ler).' using errcode = 'P0001';
  end if;
  update public.ponto_ajustes
     set status = case when p_autoriza then 'AUTORIZADO' else 'RECUSADO' end,
         ciente_texto = case when p_autoriza then private.ponto_ciente_texto(inicio, fim) end,
         autorizado_em = case when p_autoriza then now() end,
         respondido_em = now(), resposta = nullif(trim(coalesce(p_obs, '')), '')
   where id = p_id;
  select full_name into v_nome from public.profiles where id = a.employee_id;
  perform private.notify_permission('timeclock.manage',
    case when p_autoriza then 'Ajuste do ponto autorizado' else 'Ajuste do ponto recusado' end,
    format('%s %s o ajuste do ponto de %s a %s.%s', coalesce(v_nome, 'O funcionário'),
      case when p_autoriza then 'autorizou' else 'recusou' end, to_char(a.inicio, 'DD/MM'), to_char(a.fim, 'DD/MM'),
      case when nullif(trim(coalesce(p_obs, '')), '') is not null then ' Observação: ' || trim(p_obs) else '' end),
    'GERAL', '/funcionarios/ponto?aba=ajustes', auth.uid());
end $$;

/** Funcionário: pede uma alteração do próprio ponto (o pedido já é a autorização dele). */
create function public.ponto_ajuste_solicitar(p_inicio date, p_fim date, p_pedido text, p_ciente boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_nome text;
begin
  if auth.uid() is null or not private.has_permission('timeclock.punch') then
    raise exception 'Sua conta não usa o ponto.' using errcode = '42501';
  end if;
  perform private.ponto_ajuste_checar_periodo(p_inicio, p_fim);
  if length(trim(coalesce(p_pedido, ''))) < 10 then
    raise exception 'Descreva o que precisa mudar (pelo menos 10 letras). Ex.: esqueci de marcar a saída às 17:30.' using errcode = 'P0001';
  end if;
  if not coalesce(p_ciente, false) then
    raise exception 'Marque que você está ciente de que o ponto do período pode ser corrigido.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ponto_ajustes where employee_id = auth.uid() and status in ('AGUARDANDO', 'AUTORIZADO')
              and daterange(inicio, fim, '[]') && daterange(p_inicio, p_fim, '[]')) then
    raise exception 'Você já tem um ajuste aberto que cobre parte deste período. Espere ele ser finalizado.' using errcode = 'P0001';
  end if;
  insert into public.ponto_ajustes (employee_id, inicio, fim, origem, status, motivo, ciente_texto, pedido_por, autorizado_em, respondido_em)
  values (auth.uid(), p_inicio, p_fim, 'FUNCIONARIO', 'AUTORIZADO', trim(p_pedido), private.ponto_ciente_texto(p_inicio, p_fim), auth.uid(), now(), now())
  returning id into v_id;
  select full_name into v_nome from public.profiles where id = auth.uid();
  perform private.notify_permission('timeclock.manage', 'Pedido de ajuste do ponto',
    format('%s pede alteração do ponto de %s a %s: %s', coalesce(v_nome, 'Um funcionário'),
      to_char(p_inicio, 'DD/MM'), to_char(p_fim, 'DD/MM'), trim(p_pedido)),
    'GERAL', '/funcionarios/ponto?aba=ajustes', auth.uid());
  return v_id;
end $$;

/** Empresa: termina o ajuste. O período trava de novo e o funcionário recebe o resumo. */
create function public.ponto_ajuste_finalizar(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.ponto_ajustes; v_resumo text; v_n int;
begin
  if not private.has_permission('timeclock.manage') then
    raise exception 'Só a Administração ou a TI podem finalizar ajustes do ponto.' using errcode = '42501';
  end if;
  select * into a from public.ponto_ajustes where id = p_id for update;
  if a.id is null then raise exception 'Ajuste não encontrado.' using errcode = 'P0002'; end if;
  if a.status <> 'AUTORIZADO' then raise exception 'Só dá para finalizar um ajuste autorizado.' using errcode = 'P0001'; end if;
  select count(*), string_agg(
           case
             when t.voided_at is not null then format('%s de %s às %s: anulada (%s)', private.ponto_rotulo(t.kind),
               to_char(t.punched_at at time zone 'America/Sao_Paulo', 'DD/MM'), to_char(t.punched_at at time zone 'America/Sao_Paulo', 'HH24:MI'), t.void_reason)
             when t.source = 'MANUAL' and t.original_at is null then format('%s de %s às %s: lançada (%s)', private.ponto_rotulo(t.kind),
               to_char(t.punched_at at time zone 'America/Sao_Paulo', 'DD/MM'), to_char(t.punched_at at time zone 'America/Sao_Paulo', 'HH24:MI'), t.note)
             else format('%s de %s: %s → %s às %s (%s)', private.ponto_rotulo(coalesce(t.original_kind, t.kind)),
               to_char(coalesce(t.original_at, t.punched_at) at time zone 'America/Sao_Paulo', 'DD/MM'),
               to_char(coalesce(t.original_at, t.punched_at) at time zone 'America/Sao_Paulo', 'HH24:MI'),
               lower(private.ponto_rotulo(t.kind)), to_char(t.punched_at at time zone 'America/Sao_Paulo', 'HH24:MI'), t.note)
           end, E'\n' order by t.punched_at)
    into v_n, v_resumo
    from public.time_punches t where t.ajuste_id = p_id;
  v_resumo := coalesce(v_resumo, 'Nenhuma marcação foi alterada.');
  update public.ponto_ajustes set status = 'FINALIZADO', finalizado_por = auth.uid(), finalizado_em = now(), resumo = v_resumo where id = p_id;
  perform private.notify_user(a.employee_id, 'Ajuste do ponto finalizado',
    format('O ajuste do seu ponto de %s a %s foi finalizado (%s alteração(ões)). Nada mais muda sem nova autorização sua. Veja o resumo em Ponto › Ajustes do ponto.',
      to_char(a.inicio, 'DD/MM'), to_char(a.fim, 'DD/MM'), v_n),
    'GERAL', '/funcionarios/ponto/ajustes');
  return v_resumo;
end $$;

/** Empresa: cancela um pedido que ainda não foi finalizado (ou recusa o pedido do funcionário). */
create function public.ponto_ajuste_cancelar(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.ponto_ajustes; v_n int;
begin
  if not private.has_permission('timeclock.manage') then
    raise exception 'Só a Administração ou a TI podem cancelar ajustes do ponto.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Escreva o motivo (o funcionário vai ler).' using errcode = 'P0001';
  end if;
  select * into a from public.ponto_ajustes where id = p_id for update;
  if a.id is null then raise exception 'Ajuste não encontrado.' using errcode = 'P0002'; end if;
  if a.status not in ('AGUARDANDO', 'AUTORIZADO') then raise exception 'Este ajuste já foi encerrado.' using errcode = 'P0001'; end if;
  select count(*) into v_n from public.time_punches where ajuste_id = p_id;
  if v_n > 0 then
    raise exception 'Já há % correção(ões) feitas com esta autorização: finalize o ajuste para o funcionário receber o resumo.', v_n using errcode = 'P0001';
  end if;
  update public.ponto_ajustes set status = 'CANCELADO', respondido_em = coalesce(respondido_em, now()), resposta = trim(p_motivo) where id = p_id;
  perform private.notify_user(a.employee_id,
    case when a.origem = 'FUNCIONARIO' then 'Pedido de ajuste do ponto não aceito' else 'Pedido de ajuste do ponto cancelado' end,
    format('O ajuste do ponto de %s a %s foi encerrado sem alterações. Motivo: %s', to_char(a.inicio, 'DD/MM'), to_char(a.fim, 'DD/MM'), trim(p_motivo)),
    'GERAL', '/funcionarios/ponto/ajustes');
end $$;

/** Lista de ajustes: o funcionário vê os dele; Administração/TI veem todos (ou de um funcionário). */
create function public.ponto_ajustes_listar(p_employee uuid default null)
returns table (
  id uuid, employee_id uuid, full_name text, inicio date, fim date, origem text, status text, motivo text,
  ciente_texto text, pedido_por_nome text, pedido_em timestamptz, autorizado_em timestamptz, respondido_em timestamptz,
  resposta text, finalizado_em timestamptz, resumo text, alteracoes integer
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.employee_id, p.full_name, a.inicio, a.fim, a.origem, a.status, a.motivo, a.ciente_texto,
         q.full_name, a.pedido_em, a.autorizado_em, a.respondido_em, a.resposta, a.finalizado_em, a.resumo,
         (select count(*)::int from public.time_punches t where t.ajuste_id = a.id)
    from public.ponto_ajustes a
    join public.profiles p on p.id = a.employee_id
    left join public.profiles q on q.id = a.pedido_por
   where (a.employee_id = auth.uid() and (p_employee is null or p_employee = auth.uid()))
      or (private.has_permission('timeclock.manage') and (p_employee is null or a.employee_id = p_employee))
   order by case a.status when 'AGUARDANDO' then 0 when 'AUTORIZADO' then 1 else 2 end, a.pedido_em desc
   limit 300;
$$;

do $$
declare f text;
begin
  foreach f in array array['ponto_ajuste_pedir_autorizacao(uuid,date,date,text)', 'ponto_ajuste_responder(uuid,boolean,text)',
                           'ponto_ajuste_solicitar(date,date,text,boolean)', 'ponto_ajuste_finalizar(uuid)',
                           'ponto_ajuste_cancelar(uuid,text)', 'ponto_ajustes_listar(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Sincronização entre computadores (rede de bancos)
do $$
begin
  if to_regclass('sync.tracked') is not null then
    insert into sync.tracked (tbl, pk_cols, ignore_cols) values ('public.ponto_ajustes', array['id'], '{}') on conflict do nothing;
    if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = 'public.ponto_ajustes'::regclass) then
      create trigger zz_sync_capture after insert or update or delete on public.ponto_ajustes
        for each row execute function sync.capture();
    end if;
  end if;
end $$;
