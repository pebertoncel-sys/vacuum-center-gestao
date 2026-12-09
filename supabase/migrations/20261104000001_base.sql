-- =============================================================================
-- Vacuum Center — Gestão Industrial
-- Migration 0001: schema privado, tipos (enums) e funções utilitárias
-- =============================================================================
-- O schema "private" NÃO é exposto pela API (PostgREST). Funções SECURITY
-- DEFINER usadas pelas políticas RLS ficam aqui para não virarem endpoints.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Enums de identidade e acesso
-- -----------------------------------------------------------------------------
create type public.app_role as enum (
  'admin',        -- Administração
  'producao',     -- Produção
  'estoque',      -- Estoque e Ferramental
  'vendas',       -- Pedidos e Vendas
  'manutencao',   -- Manutenção e Suporte Técnico
  'cliente'       -- Portal do Pedido (cliente externo)
);

create type public.user_status as enum ('PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

create type public.invite_status as enum ('PENDING', 'SENT', 'FAILED', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- -----------------------------------------------------------------------------
-- Enums de domínio
-- -----------------------------------------------------------------------------
create type public.machine_category  as enum ('AUTOMATICA', 'SEMIAUTOMATICA', 'SELADORA');
create type public.sales_order_status as enum ('RASCUNHO', 'CONFIRMADO', 'EM_PRODUCAO', 'PRONTO', 'ENTREGUE', 'CANCELADO');
create type public.production_status as enum ('PLANEJADA', 'EM_ANDAMENTO', 'PAUSADA', 'CONCLUIDA', 'CANCELADA');
create type public.stage_status      as enum ('PENDENTE', 'EM_ANDAMENTO', 'BLOQUEADA', 'CONCLUIDA');
create type public.equipment_kind    as enum ('TERMOFORMADORA', 'SELADORA_BLISTER');
create type public.equipment_status  as enum ('OPERANDO', 'SETUP', 'PARADA', 'MANUTENCAO', 'OFFLINE');
create type public.material_category as enum ('MATERIA_PRIMA', 'COMPONENTE', 'PECA_REPOSICAO');
create type public.movement_kind     as enum ('ENTRADA', 'SAIDA', 'AJUSTE');
create type public.tool_kind         as enum ('MOLDE', 'FERRAMENTA', 'DISPOSITIVO');
create type public.tool_status       as enum ('EM_FABRICACAO', 'DISPONIVEL', 'EM_USO', 'EM_MANUTENCAO', 'COM_CLIENTE', 'DESCARTADO');
create type public.maintenance_kind  as enum ('PREVENTIVA', 'CORRETIVA');
create type public.maintenance_status as enum ('AGENDADA', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA');

-- -----------------------------------------------------------------------------
-- updated_at automático
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ator da operação: usuário do JWT ou, quando a chamada vem de uma Edge
-- Function com service_role, o ator informado via set_config('app.actor_id').
-- -----------------------------------------------------------------------------
create or replace function private.current_actor()
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.uid(),
    nullif(current_setting('app.actor_id', true), '')::uuid
  );
$$;

grant execute on function private.current_actor() to authenticated, service_role;
