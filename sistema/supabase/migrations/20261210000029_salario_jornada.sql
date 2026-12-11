-- Salário e jornada de cada funcionário, com o cálculo do valor da hora.
-- Dado financeiro restrito: só quem tem payroll.read vê (o funcionário vê o próprio);
-- só payroll.manage altera; toda alteração vai para a auditoria.
--
-- Cálculo (padrão CLT):
--   horas por dia   = saída − entrada − intervalo   (turno que vira a noite também conta)
--   horas na semana = horas por dia × dias trabalhados
--   horas no mês    = horas na semana × 5           (ex.: 44 h/semana → 220 h/mês)
--   valor da hora   = salário mensal ÷ horas no mês

create table public.employee_compensation (
  employee_id     uuid primary key references public.profiles (id) on delete cascade,
  monthly_salary  numeric(14,2) not null check (monthly_salary >= 0),
  start_time      time not null default '08:00',
  end_time        time not null default '17:48',
  break_minutes   integer not null default 60 check (break_minutes between 0 and 600),
  work_days       smallint[] not null default '{1,2,3,4,5}',  -- 0 = domingo … 6 = sábado
  updated_by      uuid references public.profiles (id),
  updated_at      timestamptz not null default now(),
  constraint ck_comp_dias check (work_days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(work_days) between 1 and 7)
);
alter table public.employee_compensation enable row level security;
revoke all on public.employee_compensation from public, anon, authenticated;

-- Horas por dia de uma jornada (em horas decimais)
create function private.horas_dia(p_start time, p_end time, p_break integer)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select greatest(0, round((
    (extract(epoch from (p_end - p_start)) / 60
      + case when p_end <= p_start then 1440 else 0 end)
    - p_break) / 60.0, 4))::numeric;
$$;

create function public.list_employee_compensation()
returns table (
  employee_id uuid, monthly_salary numeric, start_time time, end_time time,
  break_minutes integer, work_days smallint[], daily_hours numeric, weekly_hours numeric,
  monthly_hours numeric, hourly_rate numeric, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_todos boolean := private.has_permission('payroll.read');
begin
  return query
  select c.employee_id, c.monthly_salary, c.start_time, c.end_time, c.break_minutes, c.work_days,
         h.d, round(h.d * cardinality(c.work_days), 2), round(h.d * cardinality(c.work_days) * 5, 2),
         case when h.d * cardinality(c.work_days) > 0
              then round(c.monthly_salary / (h.d * cardinality(c.work_days) * 5), 2) end,
         c.updated_at
    from public.employee_compensation c
    cross join lateral (select private.horas_dia(c.start_time, c.end_time, c.break_minutes) as d) h
   where v_todos or c.employee_id = auth.uid();
end;
$$;
revoke all on function public.list_employee_compensation() from public, anon;
grant execute on function public.list_employee_compensation() to authenticated;

create function public.set_employee_compensation(
  p_employee_id    uuid,
  p_monthly_salary numeric,
  p_start_time     time,
  p_end_time       time,
  p_break_minutes  integer,
  p_work_days      smallint[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.employee_compensation;
  v_new public.employee_compensation;
  v_dias smallint[];
begin
  if not private.has_permission('payroll.manage') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_employee_id and role <> 'cliente') then
    raise exception 'Funcionário não encontrado' using errcode = 'P0002';
  end if;
  if p_monthly_salary is null or p_monthly_salary < 0 then
    raise exception 'Informe um salário válido' using errcode = 'P0001';
  end if;
  select array_agg(distinct d order by d) into v_dias from unnest(p_work_days) d;
  if v_dias is null then
    raise exception 'Marque pelo menos um dia da semana' using errcode = 'P0001';
  end if;
  if private.horas_dia(p_start_time, p_end_time, coalesce(p_break_minutes, 0)) <= 0 then
    raise exception 'A jornada precisa ter horas de trabalho (confira entrada, saída e intervalo)' using errcode = 'P0001';
  end if;

  select * into v_old from public.employee_compensation where employee_id = p_employee_id;
  insert into public.employee_compensation as c
         (employee_id, monthly_salary, start_time, end_time, break_minutes, work_days, updated_by, updated_at)
  values (p_employee_id, round(p_monthly_salary, 2), p_start_time, p_end_time, coalesce(p_break_minutes, 0), v_dias, auth.uid(), now())
  on conflict (employee_id) do update
     set monthly_salary = excluded.monthly_salary, start_time = excluded.start_time,
         end_time = excluded.end_time, break_minutes = excluded.break_minutes,
         work_days = excluded.work_days, updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;

  perform private.write_audit(case when v_old.employee_id is null then 'INSERT' else 'UPDATE' end,
    'employee_compensation', p_employee_id::text,
    case when v_old.employee_id is null then null else to_jsonb(v_old) end, to_jsonb(v_new));
end;
$$;
revoke all on function public.set_employee_compensation(uuid, numeric, time, time, integer, smallint[]) from public, anon;
grant execute on function public.set_employee_compensation(uuid, numeric, time, time, integer, smallint[]) to authenticated;
