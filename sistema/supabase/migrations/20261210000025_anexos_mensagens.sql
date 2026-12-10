-- =============================================================================
-- Migration 0025: anexos (arquivos, documentos, fotos e LINKS) nas atividades
-- e canal de Mensagens entre usuários, com avisos.
--
--   • Tarefas: anexos passam a aceitar link (kind = 'link', url https?://).
--   • Relatórios de trabalho: a coluna reservada "attachments" passa a ser
--     usada (arquivos no balde "relatorios" e links). list_work_reports devolve.
--   • Mensagens: canal "Geral" (todos os funcionários) e conversas diretas
--     entre quaisquer usuários (cliente do portal só fala com funcionários).
--     Cada mensagem avisa quem recebe (um aviso por conversa, que vai sendo
--     atualizado enquanto não for lido). Anexos no balde "mensagens" e links.
--
-- Só acrescenta (tabelas/colunas/linhas novas, create or replace). Não apaga dados.
-- =============================================================================

-- ------------------------------------------------------- categoria de aviso
alter table public.notifications drop constraint if exists notifications_category_check;
alter table public.notifications add constraint notifications_category_check
  check (category in ('GERAL', 'ESTOQUE', 'REQUISICAO', 'PRODUCAO', 'FINANCEIRO', 'ADMIN', 'MENSAGEM'));

-- ===================================================================== TAREFAS
alter table public.task_attachments add column if not exists kind text not null default 'file';
alter table public.task_attachments add column if not exists url text;
alter table public.task_attachments alter column storage_path drop not null;
alter table public.task_attachments drop constraint if exists ck_task_attachment_kind;
alter table public.task_attachments add constraint ck_task_attachment_kind check (
  (kind = 'file' and storage_path is not null)
  or (kind = 'link' and url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 2000)
);

create or replace function public.add_task_link(p_task uuid, p_url text, p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v public.tasks; v_url text := btrim(p_url);
begin
  select * into v from public.tasks where id = p_task;
  if v.id is null or not private.can_see_task(p_task) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if v.status = 'CANCELADA' then
    raise exception 'Tarefa cancelada não recebe anexos' using errcode = 'P0001';
  end if;
  if v_url !~* '^https?://[^[:space:]]+$' then
    raise exception 'Link inválido: use um endereço começando com http:// ou https://' using errcode = 'P0001';
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  insert into public.task_attachments (task_id, kind, url, file_name, uploaded_by)
  values (p_task, 'link', v_url, left(coalesce(nullif(btrim(p_name), ''), v_url), 200), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.add_task_link(uuid, text, text) from public, anon;
grant execute on function public.add_task_link(uuid, text, text) to authenticated;

-- list_tasks: igual à 0023, com kind e url nos anexos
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
                   select jsonb_agg(jsonb_build_object('id', at.id, 'kind', at.kind, 'path', at.storage_path, 'url', at.url,
                                                       'name', at.file_name, 'mime', at.mime_type, 'size', at.size_bytes,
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

-- ======================================================= RELATÓRIOS DE TRABALHO
-- Mesma regra de quem vê de list_work_reports (0024)
create or replace function private.can_see_work_report(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.work_reports w
     where w.id = p_id
       and exists (select 1 from public.profiles me where me.id = auth.uid() and me.status = 'ACTIVE')
       and (w.author_id = auth.uid()
            or private.has_permission('work_reports.review_all')
            or (private.has_permission('work_reports.review')
                and exists (select 1 from public.profiles me
                             where me.id = auth.uid() and me.is_sector_lead and me.role = w.sector)))
  );
$$;

create or replace function private.can_see_work_report_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v text := split_part(p_name, '/', 1);
begin
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return private.can_see_work_report(v::uuid);
end;
$$;
grant execute on function private.can_see_work_report(uuid) to authenticated, service_role;
grant execute on function private.can_see_work_report_path(text) to authenticated, service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('relatorios', 'relatorios', false, 26214400)
on conflict (id) do nothing;
drop policy if exists relatorios_select on storage.objects;
create policy relatorios_select on storage.objects for select to authenticated
  using (bucket_id = 'relatorios' and private.can_see_work_report_path(name));
-- Só o autor envia arquivos, e só enquanto o relatório não foi aprovado
create or replace function private.can_upload_work_report_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.work_reports w
                  where w.id::text = split_part(p_name, '/', 1) and w.author_id = auth.uid() and w.status <> 'APROVADO');
$$;
grant execute on function private.can_upload_work_report_path(text) to authenticated, service_role;
drop policy if exists relatorios_insert on storage.objects;
create policy relatorios_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'relatorios' and private.can_upload_work_report_path(name));

-- Anexa arquivo (já enviado ao Storage) ou link ao relatório
create or replace function public.add_work_report_attachment(
  p_id uuid, p_kind text, p_path text default null, p_url text default null,
  p_name text default null, p_mime text default null, p_size bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v public.work_reports; v_item jsonb; v_nome text;
begin
  select * into v from public.work_reports where id = p_id for update;
  if v.id is null or v.author_id <> auth.uid() then
    raise exception 'Só quem fez o relatório pode anexar' using errcode = '42501';
  end if;
  if v.status = 'APROVADO' then
    raise exception 'Relatório aprovado não recebe anexos' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v.attachments) >= 30 then
    raise exception 'Limite de 30 anexos por relatório' using errcode = 'P0001';
  end if;
  select full_name into v_nome from public.profiles where id = auth.uid();

  if p_kind = 'file' then
    if split_part(coalesce(p_path, ''), '/', 1) <> p_id::text
       or not exists (select 1 from storage.objects where bucket_id = 'relatorios' and name = p_path) then
      raise exception 'Arquivo não encontrado' using errcode = 'P0002';
    end if;
    v_item := jsonb_build_object('id', gen_random_uuid(), 'kind', 'file', 'path', p_path,
                                 'name', left(coalesce(nullif(btrim(p_name), ''), 'arquivo'), 200),
                                 'mime', p_mime, 'size', p_size, 'by', v_nome, 'created_at', now());
  elsif p_kind = 'link' then
    if btrim(coalesce(p_url, '')) !~* '^https?://[^[:space:]]+$' or char_length(p_url) > 2000 then
      raise exception 'Link inválido: use um endereço começando com http:// ou https://' using errcode = 'P0001';
    end if;
    v_item := jsonb_build_object('id', gen_random_uuid(), 'kind', 'link', 'url', btrim(p_url),
                                 'name', left(coalesce(nullif(btrim(p_name), ''), btrim(p_url)), 200),
                                 'by', v_nome, 'created_at', now());
  else
    raise exception 'Tipo de anexo inválido' using errcode = 'P0001';
  end if;

  perform set_config('app.actor_id', auth.uid()::text, true);
  update public.work_reports set attachments = attachments || jsonb_build_array(v_item) where id = p_id;
  return v_item;
end;
$$;
revoke all on function public.add_work_report_attachment(uuid, text, text, text, text, text, bigint) from public, anon;
grant execute on function public.add_work_report_attachment(uuid, text, text, text, text, text, bigint) to authenticated;

-- list_work_reports: igual à 0024 + attachments (o retorno muda, então recria)
drop function if exists public.list_work_reports();
create function public.list_work_reports()
returns table (
  id uuid, author_id uuid, author_name text, sector public.app_role, result text, description text,
  status text, review_note text, reviewer_name text, reviewed_at timestamptz, applied_to_target boolean,
  submitted_at timestamptz, production_stage_id uuid, stage_label text,
  maintenance_order_id uuid, maintenance_label text, can_review boolean, attachments jsonb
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
         w.status = 'ENVIADO' and private.can_review_work_report(w.sector, w.author_id),
         w.attachments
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
revoke all on function public.list_work_reports() from public, anon;
grant execute on function public.list_work_reports() to authenticated;

-- ==================================================================== MENSAGENS
insert into public.permissions (key, module, description) values
  ('messages.use', 'Mensagens', 'Enviar e receber mensagens')
on conflict (key) do nothing;
insert into public.role_permissions (role, permission)
select e.enumlabel::public.app_role, 'messages.use'
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'app_role'
on conflict do nothing;

create table if not exists public.conversations (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('GERAL', 'DIRETA')),
  title            text,
  user_a           uuid references public.profiles (id),
  user_b           uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now(),
  constraint ck_conversation_direta check (kind <> 'DIRETA' or (user_a is not null and user_b is not null and user_a < user_b)),
  constraint uq_conversation_par unique (user_a, user_b)
);

-- Canal Geral com id fixo (o mesmo em todos os computadores)
insert into public.conversations (id, kind, title)
values ('00000000-0000-4000-8000-000000000001', 'GERAL', 'Geral')
on conflict (id) do nothing;

create table if not exists public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid not null references public.profiles (id),
  body             text not null default '' check (char_length(body) <= 4000),
  created_at       timestamptz not null default now()
);
create index if not exists idx_messages_conversation on public.messages (conversation_id, created_at desc);

create table if not exists public.message_attachments (
  id               uuid primary key default gen_random_uuid(),
  message_id       uuid not null references public.messages (id) on delete cascade,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  kind             text not null check (kind in ('file', 'link')),
  storage_path     text unique,
  url              text,
  file_name        text not null check (char_length(file_name) between 1 and 200),
  mime_type        text,
  size_bytes       bigint,
  created_at       timestamptz not null default now(),
  constraint ck_message_attachment check (
    (kind = 'file' and storage_path is not null)
    or (kind = 'link' and url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 2000))
);
create index if not exists idx_message_attachments_message on public.message_attachments (message_id);

create table if not exists public.conversation_reads (
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null references public.profiles (id),
  last_read_at     timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- --------------------------------------------------------- quem fala com quem
create or replace function private.can_see_conversation(p_conv uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('messages.use') and exists (
    select 1 from public.conversations c, public.profiles me
     where c.id = p_conv and me.id = auth.uid()
       and ((c.kind = 'GERAL' and me.role <> 'cliente') or auth.uid() in (c.user_a, c.user_b))
  );
$$;

create or replace function private.can_message(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('messages.use') and exists (
    select 1 from public.profiles me, public.profiles t
     where me.id = auth.uid() and t.id = p_target and t.id <> me.id and t.status = 'ACTIVE'
       and not (me.role = 'cliente' and t.role = 'cliente')
  );
$$;

create or replace function private.can_see_conversation_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v text := split_part(p_name, '/', 1);
begin
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return private.can_see_conversation(v::uuid);
end;
$$;
grant execute on function private.can_see_conversation(uuid) to authenticated, service_role;
grant execute on function private.can_message(uuid) to authenticated, service_role;
grant execute on function private.can_see_conversation_path(text) to authenticated, service_role;

-- --------------------------------------------------------------------- RLS
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;
alter table public.conversation_reads enable row level security;

drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations for select to authenticated
  using ((select private.can_see_conversation(id)));
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated
  using ((select private.can_see_conversation(conversation_id)));
drop policy if exists message_attachments_select on public.message_attachments;
create policy message_attachments_select on public.message_attachments for select to authenticated
  using ((select private.can_see_conversation(conversation_id)));
drop policy if exists conversation_reads_select on public.conversation_reads;
create policy conversation_reads_select on public.conversation_reads for select to authenticated
  using (user_id = auth.uid());

grant select on public.conversations, public.messages, public.message_attachments, public.conversation_reads to authenticated;
revoke insert, update, delete, truncate on public.conversations, public.messages, public.message_attachments, public.conversation_reads from authenticated, anon;

-- Sincronização entre computadores (os arquivos em si não são copiados)
do $$
declare t text;
begin
  if to_regclass('sync.tracked') is not null then
    foreach t in array array['public.conversations', 'public.messages', 'public.message_attachments'] loop
      insert into sync.tracked (tbl, pk_cols, ignore_cols) values (t, array['id'], '{}') on conflict do nothing;
      if not exists (select 1 from pg_trigger where tgname = 'zz_sync_capture' and tgrelid = t::regclass) then
        execute format('create trigger zz_sync_capture after insert or update or delete on %s for each row execute function sync.capture()', t);
      end if;
    end loop;
  end if;
end $$;

-- ------------------------------------------------------------------ Storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('mensagens', 'mensagens', false, 26214400)
on conflict (id) do nothing;
drop policy if exists mensagens_select on storage.objects;
create policy mensagens_select on storage.objects for select to authenticated
  using (bucket_id = 'mensagens' and private.can_see_conversation_path(name));
drop policy if exists mensagens_insert on storage.objects;
create policy mensagens_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'mensagens' and private.can_see_conversation_path(name));

-- ------------------------------------------------------------------ funções
create or replace function public.list_message_contacts()
returns table (id uuid, full_name text, role public.app_role, job_title text, department_name text, is_sector_lead boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.role, p.job_title, d.name, p.is_sector_lead
    from public.profiles p
    left join public.departments d on d.id = p.department_id
   where private.can_message(p.id)
   order by p.full_name;
$$;

create or replace function public.open_direct_conversation(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_a uuid; v_b uuid; v_id uuid;
begin
  if not private.can_message(p_user) then
    raise exception 'Você não pode conversar com esta pessoa' using errcode = '42501';
  end if;
  v_a := least(auth.uid(), p_user); v_b := greatest(auth.uid(), p_user);
  select id into v_id from public.conversations where user_a = v_a and user_b = v_b;
  if v_id is null then
    insert into public.conversations (kind, user_a, user_b) values ('DIRETA', v_a, v_b)
    on conflict (user_a, user_b) do nothing
    returning id into v_id;
    if v_id is null then select id into v_id from public.conversations where user_a = v_a and user_b = v_b; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.list_conversations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('messages.use') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x.j order by x.geral desc, x.ultimo desc)
      from (
        select (c.kind = 'GERAL') as geral, c.last_message_at as ultimo,
               jsonb_build_object(
                 'id', c.id, 'kind', c.kind,
                 'title', case when c.kind = 'GERAL' then coalesce(c.title, 'Geral') else o.full_name end,
                 'other', case when o.id is null then null else jsonb_build_object(
                            'id', o.id, 'name', o.full_name, 'role', o.role, 'job_title', o.job_title,
                            'is_sector_lead', o.is_sector_lead, 'active', o.status = 'ACTIVE') end,
                 'last_message_at', c.last_message_at,
                 'last', (select jsonb_build_object('body', m.body, 'sender', s.full_name, 'mine', m.sender_id = auth.uid(),
                                                    'created_at', m.created_at,
                                                    'attachments', (select count(*) from public.message_attachments a where a.message_id = m.id))
                            from public.messages m join public.profiles s on s.id = m.sender_id
                           where m.conversation_id = c.id order by m.created_at desc limit 1),
                 'unread', (select count(*) from public.messages m
                             where m.conversation_id = c.id and m.sender_id <> auth.uid()
                               and m.created_at > coalesce((select r.last_read_at from public.conversation_reads r
                                                             where r.conversation_id = c.id and r.user_id = auth.uid()), '-infinity'::timestamptz))
               ) as j
          from public.conversations c
          left join public.profiles o on o.id = case when c.user_a = auth.uid() then c.user_b else c.user_a end
                                     and c.kind = 'DIRETA'
         where private.can_see_conversation(c.id)
           and (c.kind = 'GERAL' or exists (select 1 from public.messages m where m.conversation_id = c.id)
                or c.user_a = auth.uid() or c.user_b = auth.uid())
      ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_messages(p_conv uuid, p_limit int default 300)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_see_conversation(p_conv) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x.j order by x.criado)
      from (
        select m.created_at as criado,
               jsonb_build_object(
                 'id', m.id, 'body', m.body, 'created_at', m.created_at, 'mine', m.sender_id = auth.uid(),
                 'sender', jsonb_build_object('id', s.id, 'name', s.full_name, 'role', s.role, 'job_title', s.job_title,
                                              'is_sector_lead', s.is_sector_lead),
                 'attachments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'path', a.storage_path,
                                                          'url', a.url, 'name', a.file_name, 'mime', a.mime_type, 'size', a.size_bytes)
                                                          order by a.created_at)
                                            from public.message_attachments a where a.message_id = m.id), '[]'::jsonb)
               ) as j
          from public.messages m join public.profiles s on s.id = m.sender_id
         where m.conversation_id = p_conv
         order by m.created_at desc
         limit greatest(1, least(coalesce(p_limit, 300), 1000))
      ) x
  ), '[]'::jsonb);
end;
$$;

-- Marca como lida e limpa o aviso da conversa
create or replace function public.mark_conversation_read(p_conv uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_see_conversation(p_conv) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and link = '/mensagens?c=' || p_conv;
end;
$$;

-- Envia a mensagem (texto e links); arquivos vêm depois por add_message_attachment.
-- p_files = quantos arquivos ainda vão ser anexados (permite mensagem só com arquivo).
create or replace function public.send_message(
  p_conv uuid, p_body text default '', p_links jsonb default '[]'::jsonb, p_files int default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c        public.conversations;
  v_id     uuid;
  v_body   text := btrim(coalesce(p_body, ''));
  v_eu     text;
  v_link   text := '/mensagens?c=' || p_conv;
  v_titulo text;
  v_texto  text;
  l        jsonb;
  v_links  int := 0;
begin
  if not private.can_see_conversation(p_conv) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  select * into c from public.conversations where id = p_conv;
  if c.kind = 'DIRETA' and not exists (
       select 1 from public.profiles p where p.status = 'ACTIVE'
          and p.id = case when c.user_a = auth.uid() then c.user_b else c.user_a end) then
    raise exception 'Esta pessoa não está mais ativa no sistema' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(p_links, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_links, '[]'::jsonb)) > 10 then
    raise exception 'Até 10 links por mensagem' using errcode = 'P0001';
  end if;
  v_links := jsonb_array_length(coalesce(p_links, '[]'::jsonb));
  if v_body = '' and v_links = 0 and coalesce(p_files, 0) = 0 then
    raise exception 'Escreva uma mensagem ou anexe algo' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Mensagem muito longa (até 4000 caracteres)' using errcode = 'P0001';
  end if;

  insert into public.messages (conversation_id, sender_id, body) values (p_conv, auth.uid(), v_body)
  returning id into v_id;

  for l in select * from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) loop
    if btrim(coalesce(l->>'url', '')) !~* '^https?://[^[:space:]]+$' then
      raise exception 'Link inválido: %', coalesce(l->>'url', '') using errcode = 'P0001';
    end if;
    insert into public.message_attachments (message_id, conversation_id, kind, url, file_name)
    values (v_id, p_conv, 'link', btrim(l->>'url'), left(coalesce(nullif(btrim(l->>'name'), ''), btrim(l->>'url')), 200));
  end loop;

  update public.conversations set last_message_at = now() where id = p_conv;
  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;

  -- Aviso: um por conversa e pessoa; enquanto não for lido, só é atualizado
  select full_name into v_eu from public.profiles where id = auth.uid();
  v_titulo := case when c.kind = 'GERAL' then 'Nova mensagem em ' || coalesce(c.title, 'Geral') else 'Mensagem de ' || v_eu end;
  v_texto  := case when c.kind = 'GERAL' then v_eu || ': ' else '' end
              || coalesce(nullif(left(v_body, 140), ''), case when v_links > 0 then '🔗 link' else '📎 anexo' end);

  with alvo as (
    select p.id from public.profiles p
     where p.status = 'ACTIVE' and p.id <> auth.uid()
       and (case when c.kind = 'GERAL' then p.role <> 'cliente' else p.id in (c.user_a, c.user_b) end)
       and (exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'messages.use'))
  ), atualizados as (
    update public.notifications n
       set title = v_titulo, message = v_texto, created_at = now()
      from alvo
     where n.user_id = alvo.id and n.link = v_link and n.read_at is null
    returning n.user_id
  )
  insert into public.notifications (user_id, title, message, category, link)
  select alvo.id, v_titulo, v_texto, 'MENSAGEM', v_link
    from alvo where alvo.id not in (select user_id from atualizados);

  return v_id;
end;
$$;

create or replace function public.add_message_attachment(
  p_message uuid, p_path text, p_name text, p_mime text default null, p_size bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare m public.messages; v_id uuid;
begin
  select * into m from public.messages where id = p_message;
  if m.id is null or m.sender_id <> auth.uid() or not private.can_see_conversation(m.conversation_id) then
    raise exception 'Só quem enviou a mensagem pode anexar' using errcode = '42501';
  end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> m.conversation_id::text
     or not exists (select 1 from storage.objects where bucket_id = 'mensagens' and name = p_path) then
    raise exception 'Arquivo não encontrado' using errcode = 'P0002';
  end if;
  insert into public.message_attachments (message_id, conversation_id, kind, storage_path, file_name, mime_type, size_bytes)
  values (m.id, m.conversation_id, 'file', p_path, left(coalesce(nullif(btrim(p_name), ''), 'arquivo'), 200), p_mime, p_size)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.list_message_contacts() from public, anon;
revoke all on function public.open_direct_conversation(uuid) from public, anon;
revoke all on function public.list_conversations() from public, anon;
revoke all on function public.list_messages(uuid, int) from public, anon;
revoke all on function public.mark_conversation_read(uuid) from public, anon;
revoke all on function public.send_message(uuid, text, jsonb, int) from public, anon;
revoke all on function public.add_message_attachment(uuid, text, text, text, bigint) from public, anon;
grant execute on function public.list_message_contacts() to authenticated;
grant execute on function public.open_direct_conversation(uuid) to authenticated;
grant execute on function public.list_conversations() to authenticated;
grant execute on function public.list_messages(uuid, int) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.send_message(uuid, text, jsonb, int) to authenticated;
grant execute on function public.add_message_attachment(uuid, text, text, text, bigint) to authenticated;
