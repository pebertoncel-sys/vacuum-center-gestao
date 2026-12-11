-- Tipo de contrato no salário/jornada: CLT ou CNPJ (PJ).
--   CLT  : salário mensal; horas no mês = horas na semana × 5 (divisor da CLT, 44 h → 220 h)
--   CNPJ : valor mensal fixo OU valor por hora; horas no mês = horas na semana × 52 ÷ 12 (≈ 4,33 semanas)
--          com valor por hora, o sistema estima quanto dá no mês.

alter table public.employee_compensation
  add column contract_type text not null default 'CLT' check (contract_type in ('CLT', 'CNPJ')),
  add column cnpj          text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  add column pay_basis     text not null default 'MENSAL' check (pay_basis in ('MENSAL', 'HORA')),
  add column hourly_value  numeric(14,2) check (hourly_value is null or hourly_value >= 0),
  alter column monthly_salary drop not null,
  add constraint ck_comp_base check (
    (pay_basis = 'MENSAL' and monthly_salary is not null)
    or (pay_basis = 'HORA' and contract_type = 'CNPJ' and hourly_value is not null));

drop function public.list_employee_compensation();
drop function public.set_employee_compensation(uuid, numeric, time, time, integer, smallint[]);

create function public.list_employee_compensation()
returns table (
  employee_id uuid, contract_type text, cnpj text, pay_basis text,
  monthly_salary numeric, hourly_value numeric,
  start_time time, end_time time, break_minutes integer, work_days smallint[],
  daily_hours numeric, weekly_hours numeric, monthly_hours numeric,
  hourly_rate numeric, monthly_estimate numeric, updated_at timestamptz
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
  select c.employee_id, c.contract_type, c.cnpj, c.pay_basis, c.monthly_salary, c.hourly_value,
         c.start_time, c.end_time, c.break_minutes, c.work_days,
         h.d, round(h.sem, 2), round(h.mes, 2),
         case when c.pay_basis = 'HORA' then c.hourly_value
              when h.mes > 0 then round(c.monthly_salary / h.mes, 2) end,
         case when c.pay_basis = 'HORA' then round(c.hourly_value * h.mes, 2)
              else c.monthly_salary end,
         c.updated_at
    from public.employee_compensation c
    cross join lateral (
      select x.d, x.d * cardinality(c.work_days) as sem,
             x.d * cardinality(c.work_days) * case when c.contract_type = 'CLT' then 5 else 52.0 / 12 end as mes
        from (select private.horas_dia(c.start_time, c.end_time, c.break_minutes) as d) x
    ) h
   where v_todos or c.employee_id = auth.uid();
end;
$$;
revoke all on function public.list_employee_compensation() from public, anon;
grant execute on function public.list_employee_compensation() to authenticated;

create function public.set_employee_compensation(
  p_employee_id    uuid,
  p_contract_type  text,
  p_pay_basis      text,
  p_monthly_salary numeric,
  p_hourly_value   numeric,
  p_cnpj           text,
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
  v_old  public.employee_compensation;
  v_new  public.employee_compensation;
  v_dias smallint[];
  v_cnpj text := nullif(regexp_replace(coalesce(p_cnpj, ''), '[^0-9]', '', 'g'), '');
  v_base text := case when p_contract_type = 'CLT' then 'MENSAL' else p_pay_basis end;
begin
  if not private.has_permission('payroll.manage') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_employee_id and role <> 'cliente') then
    raise exception 'Funcionário não encontrado' using errcode = 'P0002';
  end if;
  if p_contract_type not in ('CLT', 'CNPJ') then
    raise exception 'Escolha CLT ou CNPJ' using errcode = 'P0001';
  end if;
  if v_base not in ('MENSAL', 'HORA') then
    raise exception 'Escolha se o valor é mensal ou por hora' using errcode = 'P0001';
  end if;
  if v_base = 'MENSAL' and (p_monthly_salary is null or p_monthly_salary < 0) then
    raise exception 'Informe um valor mensal válido' using errcode = 'P0001';
  end if;
  if v_base = 'HORA' and (p_hourly_value is null or p_hourly_value < 0) then
    raise exception 'Informe um valor por hora válido' using errcode = 'P0001';
  end if;
  if v_cnpj is not null and length(v_cnpj) <> 14 then
    raise exception 'O CNPJ precisa ter 14 números' using errcode = 'P0001';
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
         (employee_id, contract_type, cnpj, pay_basis, monthly_salary, hourly_value,
          start_time, end_time, break_minutes, work_days, updated_by, updated_at)
  values (p_employee_id, p_contract_type, case when p_contract_type = 'CNPJ' then v_cnpj end, v_base,
          case when v_base = 'MENSAL' then round(p_monthly_salary, 2) end,
          case when v_base = 'HORA' then round(p_hourly_value, 2) end,
          p_start_time, p_end_time, coalesce(p_break_minutes, 0), v_dias, auth.uid(), now())
  on conflict (employee_id) do update
     set contract_type = excluded.contract_type, cnpj = excluded.cnpj, pay_basis = excluded.pay_basis,
         monthly_salary = excluded.monthly_salary, hourly_value = excluded.hourly_value,
         start_time = excluded.start_time, end_time = excluded.end_time,
         break_minutes = excluded.break_minutes, work_days = excluded.work_days,
         updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;

  perform private.write_audit(case when v_old.employee_id is null then 'INSERT' else 'UPDATE' end,
    'employee_compensation', p_employee_id::text,
    case when v_old.employee_id is null then null else to_jsonb(v_old) end, to_jsonb(v_new));
end;
$$;
revoke all on function public.set_employee_compensation(uuid, text, text, numeric, numeric, text, time, time, integer, smallint[]) from public, anon;
grant execute on function public.set_employee_compensation(uuid, text, text, numeric, numeric, text, time, time, integer, smallint[]) to authenticated;
