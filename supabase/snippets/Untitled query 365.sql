insert into public.profiles (id, email, full_name, role, status, approved_at)
select u.id, lower(u.email), 'Administrador do Sistema', 'admin', 'ACTIVE', now()
  from auth.users u
 where lower(u.email) = lower('admin@vacuumcenter.com.br')
on conflict (id) do nothing;

select id, email, role, status from public.profiles where role = 'admin';