-- =============================================================================
-- Migration 0024 (era 0021 na outra máquina): relatórios de trabalho e aprovação do chefe do setor (Etapa 2).
--
--   • O funcionário envia um relatório (deu certo / teve problema), livre ou
--     ligado a uma etapa de OP ou a uma manutenção.
--   • O chefe do setor aprova (com observação) ou devolve para correção.
--     Administração e TI aprovam de qualquer setor (setor sem chefe, férias).
--   • Aprovar pode concluir a etapa/manutenção ligada, pelas mesmas regras de hoje.
--   • Anexos: coluna reservada (attachments), ainda sem uso.
--
-- Só acrescenta: tabela nova, permissões novas (on conflict do nothing) e
-- funções novas. get_my_access é recriada para trazer is_sector_lead.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
insert into public.permissions (key, module, description) values
  ('work_reports.create',     'Relatórios', 'Fazer relatórios de trabalho'),
  ('work_reports.review',     'Relatórios', 'Aprovar relatórios do próprio setor (vale só para o chefe do setor)'),
  ('work_reports.review_all', 'Relatórios', 'Aprovar relatórios de todos os setores')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission) values
  ('producao',      'work_reports.create'), ('producao',      'work_reports.review'),
  ('manutencao',    'work_reports.create'), ('manutencao',    'work_reports.review'),
  ('eletricista',   'work_reports.create'), ('eletricista',   'work_reports.review'),
  ('ferramentaria', 'work_reports.create'), ('ferramentaria', 'work_reports.review'),
  ('assistencia',   'work_reports.create'), ('assistencia',   'work_reports.review'),
  ('admin',         'work_reports.review_all'),
  ('administracao', 'work_reports.review_all')
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Tabela
-- -----------------------------------------------------------------------------
create table if not exists public.work_reports (
  id                    uuid primary key default gen_random_uuid(),
  author_id             uuid not null references public.profiles (id) default auth.uid(),
  sector                public.app_role not null,
  result                text not null check (result in ('DEU_CERTO', 'PROBLEMA')),
  description           text not null check (length(trim(description)) between 5 and 4000),
  production_stage_id   uuid references public.production_stages (id),
  maintenance_order_id  uuid references public.maintenance_orders (id),
  status                text not null default 'ENVIADO' check (status in ('ENVIADO', 'APROVADO', 'DEVOLVIDO')),
  review_note           text,
  reviewer_id           uuid references public.profiles (id),
  reviewed_at           timestamptz,
  applied_to_target     boolean not null default false,
  attachments           jsonb not null default '[]'::jsonb,   -- reservado para fotos (ainda sem uso)
  submitted_at          timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint ck_work_report_one_target check (production_stage_id is null or maintenance_order_id is null),
  constraint ck_work_report_returned_note check (status <> 'DEVOLVIDO' or length(trim(coalesce(review_note, ''))) >= 5)
);
create index if not exists idx_work_reports_sector on public.work_reports (sector, status, submitted_at desc);
create index if not exists idx_work_reports_author on public.work_reports (author_id, submitted_at desc);

drop trigger if exists trg_work_reports_updated on public.work_reports;
create trigger trg_work_reports_updated before update on public.work_reports
  for each row execute function private.set_updated_at();

drop trigger if exists trg_audit_work_reports on public.work_reports;
create trigger trg_audit_work_reports after insert or update or delete on public.work_reports
  for each row execute function private.audit_row_change();

-- Leitura e escrita só pelas funções abaixo
alter table public.work_reports enable row level security;
revoke all on public.work_reports from anon, authenticated;

-- Sincronização entre máquinas (desligada por padrão): a tabela passa a circular
insert into sync.tracked (tbl, pk_cols, ignore_cols) values ('public.work_reports', '{id}', '{}')
on conflict do nothing;
drop trigger if exists zz_sync_capture on public.work_reports;
create trigger zz_sync_capture after insert or update or delete on public.work_reports
  for each row execute function sync.capture();

-- -----------------------------------------------------------------------------
-- Quem pode aprovar um relatório de um setor
-- -----------------------------------------------------------------------------
create or replace function private.can_review_work_report(p_sector public.app_role, p_author uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is distinct from p_author
     and (private.has_permission('work_reports.review_all')
          or (private.has_permission('work_reports.review')
              and exists (select 1 from public.profiles p
                           where p.id = auth.uid() and p.status = 'ACTIVE'
                             and p.is_sector_lead and p.role = p_sector)));
$$;
grant execute on function private.can_review_work_report(public.app_role, uuid) to authenticated, service_role;

-- Valida a ligação opcional (etapa ou manutenção em aberto, com permissão de ver)
create or replace function private.check_work_report_target(p_stage_id uuid, p_maintenance_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_stage_id is not null and p_maintenance_id is not null then
    raise exception 'Ligue o relatório a uma etapa OU a uma manutenção, não às duas.' using errcode = 'P0001';
  end if;
  if p_stage_id is not null then
    if not private.has_permission('production.read') then
      raise exception 'Você não pode ligar relatórios a etapas de produção.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.production_stages s join public.production_orders o on o.id = s.production_order_id
                    where s.id = p_stage_id and s.status <> 'CONCLUIDA' and o.status not in ('CONCLUIDA', 'CANCELADA')) then
      raise exception 'A etapa escolhida não está em aberto.' using errcode = 'P0001';
    end if;
  end if;
  if p_maintenance_id is not null then
    if not private.has_permission('maintenance.read') then
      raise exception 'Você não pode ligar relatórios a manutenções.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.maintenance_orders m
                    where m.id = p_maintenance_id and m.status not in ('CONCLUIDA', 'CANCELADA')) then
      raise exception 'A manutenção escolhida não está em aberto.' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

-- Avisa quem aprova: chefe(s) do setor; se não houver, quem aprova todos os setores
create or replace function private.notify_work_report_reviewers(p_report public.work_reports)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author text;
  v_msg    text;
  v_n      int;
begin
  select full_name into v_author from public.profiles where id = p_report.author_id;
  v_msg := format('%s enviou um relatório (%s).', v_author,
                  case p_report.result when 'DEU_CERTO' then 'deu certo' else 'teve problema' end);

  insert into public.notifications (user_id, title, message, category, link)
  select p.id, 'Relatório para aprovar', v_msg, 'PRODUCAO', '/relatorios-trabalho/aprovar'
    from public.profiles p
    join public.role_permissions rp on rp.role = p.role and rp.permission = 'work_reports.review'
   where p.status = 'ACTIVE' and p.is_sector_lead and p.role = p_report.sector
     and p.id <> p_report.author_id;
  get diagnostics v_n = row_count;

  if v_n = 0 then
    perform private.notify_permission('work_reports.review_all', 'Relatório para aprovar', v_msg,
                                      'PRODUCAO', '/relatorios-trabalho/aprovar', p_report.author_id);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Enviar, corrigir e aprovar/devolver
-- -----------------------------------------------------------------------------
create or replace function public.submit_work_report(
  p_result text, p_description text, p_stage_id uuid default null, p_maintenance_id uuid default null
)
returns public.work_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_rep  public.work_reports;
begin
  if not private.has_permission('work_reports.create') then
    raise exception 'Seu setor não usa relatórios de trabalho.' using errcode = '42501';
  end if;
  perform private.check_work_report_target(p_stage_id, p_maintenance_id);
  select role into v_role from public.profiles where id = auth.uid();

  insert into public.work_reports (author_id, sector, result, description, production_stage_id, maintenance_order_id)
  values (auth.uid(), v_role, p_result, trim(coalesce(p_description, '')), p_stage_id, p_maintenance_id)
  returning * into v_rep;

  perform private.notify_work_report_reviewers(v_rep);
  return v_rep;
end;
$$;

create or replace function public.resubmit_work_report(
  p_id uuid, p_result text, p_description text, p_stage_id uuid default null, p_maintenance_id uuid default null
)
returns public.work_reports
language plpgsql
security definer
set search_path = ''
as $$
declare v_rep public.work_reports;
begin
  if not private.has_permission('work_reports.create') then
    raise exception 'Seu setor não usa relatórios de trabalho.' using errcode = '42501';
  end if;
  select * into v_rep from public.work_reports where id = p_id for update;
  if v_rep.id is null or v_rep.author_id is distinct from auth.uid() then
    raise exception 'Relatório não encontrado' using errcode = 'P0002';
  end if;
  if v_rep.status <> 'DEVOLVIDO' then
    raise exception 'Só relatórios devolvidos podem ser corrigidos.' using errcode = 'P0001';
  end if;
  perform private.check_work_report_target(p_stage_id, p_maintenance_id);

  update public.work_reports
     set result = p_result, description = trim(coalesce(p_description, '')),
         production_stage_id = p_stage_id, maintenance_order_id = p_maintenance_id,
         status = 'ENVIADO', submitted_at = now()
   where id = p_id
   returning * into v_rep;

  perform private.notify_work_report_reviewers(v_rep);
  return v_rep;
end;
$$;

create or replace function public.review_work_report(
  p_id uuid, p_action text, p_note text default null, p_apply boolean default false
)
returns public.work_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rep  public.work_reports;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into v_rep from public.work_reports where id = p_id for update;
  if v_rep.id is null then
    raise exception 'Relatório não encontrado' using errcode = 'P0002';
  end if;
  if not private.can_review_work_report(v_rep.sector, v_rep.author_id) then
    raise exception 'Você não pode aprovar este relatório.' using errcode = '42501';
  end if;
  if v_rep.status <> 'ENVIADO' then
    raise exception 'Este relatório já foi %.', lower(v_rep.status) using errcode = 'P0001';
  end if;

  if p_action = 'DEVOLVER' then
    if length(coalesce(v_note, '')) < 5 then
      raise exception 'Escreva a observação para o funcionário (mínimo 5 caracteres).' using errcode = 'P0001';
    end if;
    update public.work_reports
       set status = 'DEVOLVIDO', review_note = v_note, reviewer_id = auth.uid(), reviewed_at = now()
     where id = p_id returning * into v_rep;
    perform private.notify_user(v_rep.author_id, 'Relatório devolvido', v_note, 'PRODUCAO', '/relatorios-trabalho');
    return v_rep;
  end if;

  if p_action <> 'APROVAR' then
    raise exception 'Ação inválida: use APROVAR ou DEVOLVER' using errcode = '22023';
  end if;

  if p_apply and v_rep.production_stage_id is not null then
    -- Mesmas regras de hoje (permissão production.write e etapas anteriores concluídas)
    perform public.advance_stage(v_rep.production_stage_id, 'CONCLUIDA', v_note);
  elsif p_apply and v_rep.maintenance_order_id is not null then
    if not private.has_permission('maintenance.write') then
      raise exception 'Você não pode concluir manutenções.' using errcode = '42501';
    end if;
    update public.maintenance_orders
       set status = 'CONCLUIDA',
           report = v_rep.description || coalesce(E'\n\nObservação do chefe: ' || v_note, ''),
           started_at = coalesce(started_at, now()),
           completed_at = now()
     where id = v_rep.maintenance_order_id and status not in ('CONCLUIDA', 'CANCELADA');
    if not found then
      raise exception 'A manutenção ligada não está mais em aberto.' using errcode = 'P0001';
    end if;
  end if;

  update public.work_reports
     set status = 'APROVADO', review_note = v_note, reviewer_id = auth.uid(), reviewed_at = now(),
         applied_to_target = coalesce(p_apply, false)
                             and (production_stage_id is not null or maintenance_order_id is not null)
   where id = p_id returning * into v_rep;
  perform private.notify_user(v_rep.author_id, 'Relatório aprovado',
                              coalesce(v_note, 'Seu relatório foi aprovado.'), 'PRODUCAO', '/relatorios-trabalho');
  return v_rep;
end;
$$;

-- -----------------------------------------------------------------------------
-- Leitura: próprios relatórios + os que a pessoa pode aprovar
-- -----------------------------------------------------------------------------
create or replace function public.list_work_reports()
returns table (
  id uuid, author_id uuid, author_name text, sector public.app_role, result text, description text,
  status text, review_note text, reviewer_name text, reviewed_at timestamptz, applied_to_target boolean,
  submitted_at timestamptz, production_stage_id uuid, stage_label text,
  maintenance_order_id uuid, maintenance_label text, can_review boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.author_id, a.full_name, w.sector, w.result, w.description,
         w.status, w.review_note, r.full_name, w.reviewed_at, w.applied_to_target,
         w.submitted_at, w.production_stage_id,
         case when s.id is not null then o.code || ' · ' || s.name end,
         w.maintenance_order_id,
         case when m.id is not null then m.code || ' · ' || left(m.description, 60) end,
         w.status = 'ENVIADO' and private.can_review_work_report(w.sector, w.author_id)
    from public.work_reports w
    join public.profiles a on a.id = w.author_id
    left join public.profiles r on r.id = w.reviewer_id
    left join public.production_stages s on s.id = w.production_stage_id
    left join public.production_orders o on o.id = s.production_order_id
    left join public.maintenance_orders m on m.id = w.maintenance_order_id
   where exists (select 1 from public.profiles me where me.id = auth.uid() and me.status = 'ACTIVE')
     and (w.author_id = auth.uid()
          or private.has_permission('work_reports.review_all')
          or (private.has_permission('work_reports.review')
              and exists (select 1 from public.profiles me
                           where me.id = auth.uid() and me.is_sector_lead and me.role = w.sector)))
   order by w.submitted_at desc;
$$;

-- Opções para ligar o relatório (só o que a pessoa pode ver e está em aberto)
create or replace function public.work_report_targets()
returns table (kind text, id uuid, label text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'ETAPA', s.id, o.code || ' · ' || s.sequence || '. ' || s.name
    from public.production_stages s
    join public.production_orders o on o.id = s.production_order_id
   where private.has_permission('production.read')
     and s.status <> 'CONCLUIDA' and o.status not in ('CONCLUIDA', 'CANCELADA')
  union all
  select 'MANUTENCAO', m.id, m.code || ' · ' || left(m.description, 60)
    from public.maintenance_orders m
   where private.has_permission('maintenance.read')
     and m.status not in ('CONCLUIDA', 'CANCELADA')
  order by 1, 3;
$$;

revoke all on function public.submit_work_report(text, text, uuid, uuid)          from public, anon;
revoke all on function public.resubmit_work_report(uuid, text, text, uuid, uuid)  from public, anon;
revoke all on function public.review_work_report(uuid, text, text, boolean)       from public, anon;
revoke all on function public.list_work_reports()                                 from public, anon;
revoke all on function public.work_report_targets()                               from public, anon;
grant execute on function public.submit_work_report(text, text, uuid, uuid)         to authenticated;
grant execute on function public.resubmit_work_report(uuid, text, text, uuid, uuid) to authenticated;
grant execute on function public.review_work_report(uuid, text, text, boolean)      to authenticated;
grant execute on function public.list_work_reports()                                to authenticated;
grant execute on function public.work_report_targets()                              to authenticated;

-- -----------------------------------------------------------------------------
-- get_my_access: traz is_sector_lead e só entrega work_reports.review a quem pode
-- aprovar de fato (chefe do setor com a permissão, ou quem aprova todos os setores).
-- Mantém os extras do chefe do setor (role_lead_permissions, migração 0021).
-- -----------------------------------------------------------------------------
create or replace function public.get_my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with perms as (
    select rp.permission
      from public.profiles p
      join public.role_permissions rp on rp.role = p.role
     where p.id = auth.uid() and p.status = 'ACTIVE'
    union
    select rl.permission
      from public.profiles p
      join public.role_lead_permissions rl on rl.role = p.role
     where p.id = auth.uid() and p.status = 'ACTIVE' and p.is_sector_lead
  ), ajustadas as (
    select permission from perms
     where permission <> 'work_reports.review'
        or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_sector_lead)
    union
    select 'work_reports.review' where exists (select 1 from perms where permission = 'work_reports.review_all')
  )
  select jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role,
      'status', p.status, 'job_title', p.job_title, 'customer_id', p.customer_id,
      'is_sector_lead', p.is_sector_lead
    ),
    'permissions', coalesce((select jsonb_agg(permission order by permission) from ajustadas), '[]'::jsonb),
    'session_idle_minutes', coalesce(private.get_setting('security.session_idle_minutes'), '30'::jsonb)
  )
  from public.profiles p
  where p.id = auth.uid();
$$;
revoke all on function public.get_my_access() from public, anon;
grant execute on function public.get_my_access() to authenticated, service_role;
