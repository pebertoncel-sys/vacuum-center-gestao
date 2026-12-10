-- =============================================================================
-- Primeiro administrador (executar UMA vez, no SQL Editor do Supabase).
--
-- 1. Em Authentication > Users > "Add user", crie o usuário com e-mail
--    corporativo e senha forte (marque "Auto confirm user").
-- 2. Substitua o e-mail abaixo e execute este script.
-- Depois disso, todos os demais acessos são criados por convite no sistema.
-- =============================================================================
insert into public.profiles (id, email, full_name, role, status, approved_at)
select u.id, lower(u.email), 'Administrador do Sistema', 'admin', 'ACTIVE', now()
  from auth.users u
 where lower(u.email) = lower('admin@vacuumcenter.com.br')   -- <<< ALTERE AQUI
on conflict (id) do nothing;

select id, email, role, status from public.profiles where role = 'admin';
