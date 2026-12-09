-- =============================================================================
-- Migration 0003: convites de onboarding com token de uso único.
-- O token em claro só existe no e-mail enviado; o banco guarda apenas o
-- hash SHA-256 (hex). Validade, revogação e consumo são verificados no servidor.
-- =============================================================================

create table public.invitations (
  id                uuid primary key default gen_random_uuid(),
  email             text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name         text not null check (length(trim(full_name)) between 2 and 120),
  role              public.app_role not null,
  customer_id       uuid references public.customers (id),
  token_hash        text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status            public.invite_status not null default 'PENDING',
  expires_at        timestamptz not null,
  sent_at           timestamptz,
  send_error        text,
  accepted_at       timestamptz,
  accepted_user_id  uuid references public.profiles (id),
  revoked_at        timestamptz,
  revoked_by        uuid references public.profiles (id),
  invited_by        uuid not null references public.profiles (id),
  created_at        timestamptz not null default now(),
  constraint ck_invite_cliente check (role <> 'cliente' or customer_id is not null)
);

-- No máximo um convite "em aberto" por e-mail
create unique index uq_invitations_open_email
  on public.invitations (lower(email))
  where status in ('PENDING', 'SENT', 'FAILED');

create index idx_invitations_status on public.invitations (status, created_at desc);

-- -----------------------------------------------------------------------------
-- RPCs exclusivas do service_role (chamadas pelas Edge Functions)
-- -----------------------------------------------------------------------------

-- Reivindica o convite de forma ATÔMICA: um único UPDATE condicional garante
-- uso único mesmo com requisições concorrentes.
create or replace function public.claim_invitation(p_token_hash text)
returns public.invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  -- Expira convites vencidos (housekeeping)
  update public.invitations
     set status = 'EXPIRED'
   where token_hash = p_token_hash
     and status in ('PENDING', 'SENT', 'FAILED')
     and expires_at <= now();

  update public.invitations
     set status = 'ACCEPTED', accepted_at = now()
   where token_hash = p_token_hash
     and status in ('PENDING', 'SENT', 'FAILED')
     and revoked_at is null
     and accepted_at is null
     and expires_at > now()
  returning * into v_inv;

  return v_inv; -- NULL quando inválido, expirado, revogado ou já usado
end;
$$;

-- Compensação: devolve o convite caso a criação do usuário no Auth falhe.
create or replace function public.release_invitation(p_invitation_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.invitations
     set status = 'SENT', accepted_at = null
   where id = p_invitation_id
     and status = 'ACCEPTED'
     and accepted_user_id is null;
$$;

-- Cria o perfil a partir do convite reivindicado.
create or replace function public.finalize_invitation(p_invitation_id uuid, p_user_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv     public.invitations;
  v_profile public.profiles;
  v_manual  boolean := coalesce((private.get_setting('security.require_manual_approval'))::boolean, true);
begin
  select * into v_inv from public.invitations
   where id = p_invitation_id and status = 'ACCEPTED' and accepted_user_id is null
   for update;

  if v_inv.id is null then
    raise exception 'Convite inválido para finalização' using errcode = 'P0001';
  end if;

  perform set_config('app.actor_id', p_user_id::text, true);

  insert into public.profiles (id, email, full_name, role, customer_id, status, approved_at, approved_by)
  values (
    p_user_id, lower(v_inv.email), v_inv.full_name, v_inv.role, v_inv.customer_id,
    case when v_manual then 'PENDING'::public.user_status else 'ACTIVE'::public.user_status end,
    case when v_manual then null else now() end,
    case when v_manual then null else v_inv.invited_by end
  )
  returning * into v_profile;

  update public.invitations set accepted_user_id = p_user_id where id = p_invitation_id;

  perform private.write_audit('invite.accept', 'invitations', v_inv.id::text, null,
            jsonb_build_object('user_id', p_user_id, 'initial_status', v_profile.status),
            '{}'::jsonb, 'edge');
  return v_profile;
end;
$$;

-- Consulta segura para pré-preencher o formulário de cadastro (sem consumir)
create or replace function public.peek_invitation(p_token_hash text)
returns table (email text, full_name text, role public.app_role, expires_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select i.email, i.full_name, i.role, i.expires_at
    from public.invitations i
   where i.token_hash = p_token_hash
     and i.status in ('PENDING', 'SENT', 'FAILED')
     and i.revoked_at is null
     and i.expires_at > now();
$$;

revoke all on function public.claim_invitation(text)            from public, anon, authenticated;
revoke all on function public.release_invitation(uuid)          from public, anon, authenticated;
revoke all on function public.finalize_invitation(uuid, uuid)   from public, anon, authenticated;
revoke all on function public.peek_invitation(text)             from public, anon, authenticated;
grant execute on function public.claim_invitation(text)          to service_role;
grant execute on function public.release_invitation(uuid)        to service_role;
grant execute on function public.finalize_invitation(uuid, uuid) to service_role;
grant execute on function public.peek_invitation(text)           to service_role;
