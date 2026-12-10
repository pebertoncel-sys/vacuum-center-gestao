-- =============================================================================
-- Migration 0023: Tarefas.
--
--   • O chefe do setor (ou TI/Administração) atribui uma tarefa a alguém da
--     equipe, com descrição, prazo opcional e anexos (fotos, PDFs etc.).
--   • A pessoa recebe um aviso (notifications) e marca "Feito"; quem enviou é
--     avisado. Quem enviou pode alterar o prazo, reabrir ou cancelar.
--   • Permissões novas: tasks.read (todos os setores internos) e tasks.assign
--     (TI e Administração no setor inteiro; nos demais, só o chefe do setor).
--     Quem tem tasks.assign só atribui ao próprio setor, exceto TI/Administração.
--   • Anexos ficam no Storage, balde privado "tarefas", pasta = id da tarefa.
--
-- Só cria tabelas, funções e linhas novas (on conflict do nothing). Não mexe em dados.
-- =============================================================================

-- ------------------------------------------------------------------ permissões
insert into public.permissions (key, module, description) values
  ('tasks.read',   'Tarefas', 'Ver e concluir as próprias tarefas'),
  ('tasks.assign', 'Tarefas', 'Atribuir tarefas à equipe do setor')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission)
select e.enumlabel::public.app_role, 'tasks.read'
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role' and e.enumlabel <> 'cliente'
on conflict do nothing;

insert into public.role_permissions (role, permission)
select e.enumlabel::public.app_role, 'tasks.assign'
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role' and e.enumlabel in ('admin', 'administracao')
on conflict do nothing;

insert into public.role_lead_permissions (role, permission)
select e.enumlabel::public.app_role, 'tasks.assign'
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role' and e.enumlabel not in ('admin', 'administracao', 'cliente')
on conflict do nothing;

-- -------------------------------------------------------------------- tabelas
create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 2 and 160),
  description  text not null default '' check (char_length(description) <= 5000),
  assigned_to  uuid not null references public.profiles (id),
  assigned_by  uuid not null references public.profiles (id),
  due_at       timestamptz,
  status       text not null default 'PENDENTE' check (status in ('PENDENTE', 'FEITA', 'CANCELADA')),
  done_at      timestamptz,
  done_note    text check (done_note is null or char_length(done_note) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists idx_tasks_assigned_to on public.tasks (assigned_to, status, created_at desc);
create index if not exists idx_tasks_assigned_by on public.tasks (assigned_by, created_at desc);

create table if not exists public.task_attachments (
  id            uuid primary key default gen_random_uuid(),
  task_id       uuid not null references public.tasks (id) on delete cascade,
  storage_path  text not null unique,
  file_name     text not null check (char_length(file_name) between 1 and 200),
  mime_type     text,
  size_bytes    bigint,
  uploaded_by   uuid not null references public.profiles (id),
  created_at    timestamptz not null default now()
);
create index if not exists idx_task_attachments_task on public.task_attachments (task_id);

-- ------------------------------------------------------- quem atribui/vê o quê
-- Quem tem tasks.assign "lidera" o alvo: TI/Administração lideram todos os
-- funcionários; os demais, só quem é do mesmo setor.
create or replace function private.lidera(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('tasks.assign') and exists (
    select 1 from public.profiles a, public.profiles t
     where a.id = auth.uid() and t.id = p_target and t.role <> 'cliente'
       and (a.role in ('admin', 'administracao') or t.role = a.role)
  );
$$;

create or replace function private.can_see_task(p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('tasks.read') and exists (
    select 1 from public.tasks t
     where t.id = p_task
       and (t.assigned_to = auth.uid() or t.assigned_by = auth.uid() or private.lidera(t.assigned_to))
  );
$$;

-- Para o Storage: a pasta do arquivo é o id da tarefa
create or replace function private.can_see_task_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v text := split_part(p_name, '/', 1);
begin
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return private.can_see_task(v::uuid);
end;
$$;

grant execute on function private.lidera(uuid) to authenticated, service_role;
grant execute on function private.can_see_task(uuid) to authenticated, service_role;
grant execute on function private.can_see_task_path(text) to authenticated, service_role;

-- ------------------------------------------------------------------------ RLS
alter table public.tasks enable row level security;
alter table public.task_attachments enable row level security;

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using ((select private.can_see_task(id)));
drop policy if exists task_attachments_select on public.task_attachments;
create policy task_attachments_select on public.task_attachments for select to authenticated
  using ((select private.can_see_task(task_id)));

-- Escrita só pelas funções abaixo
grant select on public.tasks, public.task_attachments to authenticated;
revoke insert, update, delete, truncate on public.tasks, public.task_attachments from authenticated, anon;

-- Auditoria
drop trigger if exists trg_audit_tasks on public.tasks;
create trigger trg_audit_tasks after insert or update or delete on public.tasks
  for each row execute function private.audit_row_change();
drop trigger if exists trg_audit_task_attachments on public.task_attachments;
create trigger trg_audit_task_attachments after insert or update or delete on public.task_attachments
  for each row execute function private.audit_row_change();

-- Sincronização entre computadores (os arquivos em si não são copiados)
do $$
declare t text;
begin
  if to_regclass('sync.tracked') is not null then
    foreach t in array array['public.tasks', 'public.task_attachments'] loop
      insert into sync.tracked (tbl, pk_cols, ignore_cols) values (t, array['id'], '{}') on conflict do nothing;
      if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = t::regclass) then
        execute format('create trigger zz_sync_capture after insert or update or delete on %s for each row execute function sync.capture()', t);
      end if;
    end loop;
  end if;
end $$;

-- -------------------------------------------------------------------- Storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('tarefas', 'tarefas', false, 26214400)   -- até 25 MB por arquivo
on conflict (id) do nothing;

drop policy if exists tarefas_select on storage.objects;
create policy tarefas_select on storage.objects for select to authenticated
  using (bucket_id = 'tarefas' and private.can_see_task_path(name));
drop policy if exists tarefas_insert on storage.objects;
create policy tarefas_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tarefas' and private.can_see_task_path(name));

-- ------------------------------------------------------------------ funções
create or replace function private.quando(p timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$ select to_char(p at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI') $$;

-- Quem pode receber tarefa de mim
create or replace function public.list_task_assignees()
returns table (id uuid, full_name text, role public.app_role, job_title text, department_name text, is_sector_lead boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('tasks.assign') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return query
  select p.id, p.full_name, p.role, p.job_title, d.name, p.is_sector_lead
    from public.profiles p
    left join public.departments d on d.id = p.department_id
   where p.status = 'ACTIVE' and private.lidera(p.id)
   order by p.full_name;
end;
$$;

create or replace function public.create_task(
  p_assigned_to uuid, p_title text, p_description text default '', p_due_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_eu   text;
begin
  if not exists (select 1 from public.profiles where id = p_assigned_to and status = 'ACTIVE')
     or not private.lidera(p_assigned_to) then
    raise exception 'Você não pode atribuir tarefa a esta pessoa' using errcode = '42501';
  end if;
  if p_due_at is not null and p_due_at <= now() then
    raise exception 'O prazo precisa ser no futuro' using errcode = 'P0001';
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);

  insert into public.tasks (title, description, assigned_to, assigned_by, due_at)
  values (btrim(p_title), coalesce(btrim(p_description), ''), p_assigned_to, auth.uid(), p_due_at)
  returning id into v_id;

  select full_name into v_eu from public.profiles where id = auth.uid();
  if p_assigned_to <> auth.uid() then
    perform private.notify_user(p_assigned_to, 'Nova tarefa: ' || btrim(p_title),
      'Enviada por ' || v_eu || coalesce(' · prazo ' || private.quando(p_due_at), ''), 'GERAL', '/tarefas?t=' || v_id);
  end if;
  return v_id;
end;
$$;

create or replace function public.complete_task(p_task uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v public.tasks; v_eu text;
begin
  select * into v from public.tasks where id = p_task for update;
  if v.id is null or v.assigned_to <> auth.uid() or not private.has_permission('tasks.read') then
    raise exception 'Só quem recebeu a tarefa pode marcá-la como feita' using errcode = '42501';
  end if;
  if v.status <> 'PENDENTE' then
    raise exception 'Esta tarefa não está pendente' using errcode = 'P0001';
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  update public.tasks set status = 'FEITA', done_at = now(), done_note = nullif(btrim(p_note), ''), updated_at = now()
   where id = p_task;
  select full_name into v_eu from public.profiles where id = auth.uid();
  if v.assigned_by <> auth.uid() then
    perform private.notify_user(v.assigned_by, 'Tarefa feita: ' || v.title,
      v_eu || ' marcou como feita' || coalesce(': ' || nullif(btrim(p_note), ''), '.'), 'GERAL', '/tarefas?t=' || v.id);
  end if;
end;
$$;

-- Quem enviou (ou o líder) muda o prazo, reabre ou cancela
create or replace function public.update_task(p_task uuid, p_action text, p_due_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v public.tasks; v_msg text;
begin
  select * into v from public.tasks where id = p_task for update;
  if v.id is null or not (v.assigned_by = auth.uid() or private.lidera(v.assigned_to)) then
    raise exception 'Só quem enviou a tarefa pode alterá-la' using errcode = '42501';
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);

  if p_action = 'prazo' then
    if v.status <> 'PENDENTE' then raise exception 'Só tarefas pendentes mudam de prazo' using errcode = 'P0001'; end if;
    if p_due_at is not null and p_due_at <= now() then raise exception 'O prazo precisa ser no futuro' using errcode = 'P0001'; end if;
    update public.tasks set due_at = p_due_at, updated_at = now() where id = p_task;
    v_msg := case when p_due_at is null then 'O prazo foi retirado.' else 'Novo prazo: ' || private.quando(p_due_at) || '.' end;
  elsif p_action = 'reabrir' then
    if v.status = 'PENDENTE' then return; end if;
    update public.tasks set status = 'PENDENTE', done_at = null, updated_at = now() where id = p_task;
    v_msg := 'A tarefa foi reaberta.';
  elsif p_action = 'cancelar' then
    if v.status = 'CANCELADA' then return; end if;
    update public.tasks set status = 'CANCELADA', updated_at = now() where id = p_task;
    v_msg := 'A tarefa foi cancelada.';
  else
    raise exception 'Ação inválida' using errcode = 'P0001';
  end if;

  if v.assigned_to <> auth.uid() then
    perform private.notify_user(v.assigned_to, 'Tarefa alterada: ' || v.title, v_msg, 'GERAL', '/tarefas?t=' || v.id);
  end if;
end;
$$;

create or replace function public.add_task_attachment(
  p_task uuid, p_path text, p_file_name text, p_mime text default null, p_size bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v public.tasks;
begin
  select * into v from public.tasks where id = p_task;
  if v.id is null or not private.can_see_task(p_task) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if v.status = 'CANCELADA' then
    raise exception 'Tarefa cancelada não recebe anexos' using errcode = 'P0001';
  end if;
  if split_part(p_path, '/', 1) <> p_task::text then
    raise exception 'Arquivo fora da pasta da tarefa' using errcode = 'P0001';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'tarefas' and name = p_path) then
    raise exception 'Arquivo não encontrado' using errcode = 'P0002';
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  insert into public.task_attachments (task_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (p_task, p_path, left(p_file_name, 200), p_mime, p_size, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Lista das tarefas que eu posso ver, com quem enviou/recebeu, setor, cargo e anexos
create or replace function public.list_tasks()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('tasks.read') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(s.j order by s.ordem, s.criado desc)
      from (
        select t.created_at as criado,
               case t.status when 'PENDENTE' then 0 when 'FEITA' then 1 else 2 end as ordem,
               jsonb_build_object(
                 'id', t.id, 'title', t.title, 'description', t.description, 'status', t.status,
                 'due_at', t.due_at, 'created_at', t.created_at, 'done_at', t.done_at, 'done_note', t.done_note,
                 'updated_at', t.updated_at,
                 'to', jsonb_build_object('id', a.id, 'name', a.full_name, 'role', a.role, 'job_title', a.job_title,
                                          'department', da.name, 'job_function', fa.name, 'is_sector_lead', a.is_sector_lead),
                 'from', jsonb_build_object('id', b.id, 'name', b.full_name, 'role', b.role, 'job_title', b.job_title,
                                            'department', db.name, 'job_function', fb.name, 'is_sector_lead', b.is_sector_lead),
                 'attachments', coalesce((
                   select jsonb_agg(jsonb_build_object('id', at.id, 'path', at.storage_path, 'name', at.file_name,
                                                       'mime', at.mime_type, 'size', at.size_bytes,
                                                       'by', u.full_name, 'created_at', at.created_at) order by at.created_at)
                     from public.task_attachments at join public.profiles u on u.id = at.uploaded_by
                    where at.task_id = t.id), '[]'::jsonb)
               ) as j
          from public.tasks t
          join public.profiles a on a.id = t.assigned_to
          join public.profiles b on b.id = t.assigned_by
          left join public.departments da on da.id = a.department_id
          left join public.departments db on db.id = b.department_id
          left join public.job_functions fa on fa.id = a.job_function_id
          left join public.job_functions fb on fb.id = b.job_function_id
         where t.assigned_to = auth.uid() or t.assigned_by = auth.uid() or private.lidera(t.assigned_to)
         order by t.created_at desc
         limit 500
      ) s
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_task_assignees() from public, anon;
revoke all on function public.create_task(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.complete_task(uuid, text) from public, anon;
revoke all on function public.update_task(uuid, text, timestamptz) from public, anon;
revoke all on function public.add_task_attachment(uuid, text, text, text, bigint) from public, anon;
revoke all on function public.list_tasks() from public, anon;
grant execute on function public.list_task_assignees() to authenticated;
grant execute on function public.create_task(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.complete_task(uuid, text) to authenticated;
grant execute on function public.update_task(uuid, text, timestamptz) to authenticated;
grant execute on function public.add_task_attachment(uuid, text, text, text, bigint) to authenticated;
grant execute on function public.list_tasks() to authenticated;
