-- Revisão de segurança (11/12/2026): tira permissões que não deviam existir.
-- 1) Visitantes (anon, sem login) não acessam nenhuma tabela, só as configurações públicas
--    (a regra de linha já limitava isso; agora nem a permissão de tabela existe).
-- 2) Ninguém do app pode usar TRUNCATE (apagar a tabela inteira de uma vez, sem passar
--    pelas regras de linha nem pela auditoria).
-- 3) Tabelas criadas no futuro já nascem sem acesso de visitante e sem TRUNCATE.

do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') loop
    execute format('revoke all on table public.%I from anon', r.relname);
    execute format('revoke truncate on table public.%I from authenticated', r.relname);
  end loop;
end $$;

grant select on public.system_settings to anon;   -- só as linhas marcadas como públicas (regra is_public)

alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke truncate on tables from authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
