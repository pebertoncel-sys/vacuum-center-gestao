-- Gmail que envia os convites, vinculado pelo próprio app em Meu perfil (29/12/2026)
-- A senha de app fica cifrada com uma chave que só existe neste computador; nem o administrador consegue lê-la pelo app.
-- Fora da rede de bancos de propósito: cada computador tem a sua chave.
create table if not exists public.email_conexao (
  id boolean primary key default true check (id),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  segredo text not null,
  vinculado_por uuid references public.profiles(id) on delete set null,
  vinculado_em timestamptz not null default now()
);
alter table public.email_conexao enable row level security;
revoke all on public.email_conexao from public, anon, authenticated;
grant select, insert, update, delete on public.email_conexao to service_role;
