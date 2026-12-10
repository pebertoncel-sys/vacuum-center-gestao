-- =============================================================================
-- Migration 0022: a lista da equipe passa a dizer quem é chefe do setor.
-- Mesmo corpo de list_employees (0011) + is_sector_lead. Como o retorno muda,
-- a função é recriada (drop + create) dentro da mesma migração. Não mexe em dados.
-- =============================================================================

drop function if exists public.list_employees();

create function public.list_employees()
returns table (
  id uuid, full_name text, email text, role public.app_role, status public.user_status,
  job_title text, department_id uuid, department_name text, job_function_id uuid,
  job_function_name text, hire_date date, is_sector_lead boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('employees.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
  select p.id, p.full_name, p.email, p.role, p.status, p.job_title,
         p.department_id, d.name, p.job_function_id, jf.name, p.hire_date, p.is_sector_lead
    from public.profiles p
    left join public.departments d    on d.id = p.department_id
    left join public.job_functions jf on jf.id = p.job_function_id
   where p.role <> 'cliente'
   order by p.full_name;
end;
$$;
revoke all on function public.list_employees() from public, anon;
grant execute on function public.list_employees() to authenticated;
