-- =============================================================================
-- Migration 0026: aba Armazenamento (só TI = perfil administrador) e
-- mensagens mais leves (carrega só as novas / páginas anteriores).
--
--   • storage.manage: só o papel admin. Vê o uso do banco e dos arquivos e
--     pode limpar: avisos lidos antigos, mensagens antigas, anexos antigos
--     das mensagens e arquivos soltos (sem registro). Toda limpeza é auditada.
--   • O TI pode apagar arquivos dos baldes tarefas/mensagens/relatorios pela
--     API do Storage (política de delete), usado pela limpeza.
--   • list_messages ganha p_after (só as novas) e p_before (anteriores).
--   • unread_messages_count(): contador do menu.
-- =============================================================================

insert into public.permissions (key, module, description) values
  ('storage.manage', 'Administração', 'Ver e limpar o armazenamento (TI)')
on conflict (key) do nothing;
insert into public.role_permissions (role, permission) values ('admin', 'storage.manage')
on conflict do nothing;

create or replace function private.is_ti()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('storage.manage')
     and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and status = 'ACTIVE');
$$;
grant execute on function private.is_ti() to authenticated, service_role;

-- (a API do Storage só apaga o que a pessoa também consegue ver)
drop policy if exists ti_ve_anexos on storage.objects;
create policy ti_ve_anexos on storage.objects for select to authenticated
  using (bucket_id in ('tarefas', 'mensagens', 'relatorios') and private.is_ti());
drop policy if exists ti_apaga_anexos on storage.objects;
create policy ti_apaga_anexos on storage.objects for delete to authenticated
  using (bucket_id in ('tarefas', 'mensagens', 'relatorios') and private.is_ti());

-- ------------------------------------------------------------ visão geral
create or replace function public.storage_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  if not private.is_ti() then
    raise exception 'Apenas o TI pode ver o armazenamento' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'banco_bytes', pg_database_size(current_database()),
    'baldes', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', b.id, 'arquivos', coalesce(x.n, 0), 'bytes', coalesce(x.bytes, 0)) order by b.id)
        from storage.buckets b
        left join (select bucket_id, count(*) n, sum(coalesce((metadata->>'size')::bigint, 0)) bytes
                     from storage.objects group by bucket_id) x on x.bucket_id = b.id), '[]'::jsonb),
    'tabelas', coalesce((
      select jsonb_agg(jsonb_build_object('tabela', c.relname, 'bytes', pg_total_relation_size(c.oid), 'linhas', greatest(c.reltuples, 0)::bigint)
                       order by pg_total_relation_size(c.oid) desc)
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and pg_total_relation_size(c.oid) > 0), '[]'::jsonb),
    'mensagens', (select count(*) from public.messages),
    'mensagem_mais_antiga', (select min(created_at) from public.messages),
    'avisos', (select count(*) from public.notifications),
    'avisos_lidos', (select count(*) from public.notifications where read_at is not null),
    'auditoria', (select count(*) from public.audit_logs)
  ) into v;
  return v;
end;
$$;

-- --------------------------------------------- arquivos soltos (sem registro)
create or replace function private.arquivos_soltos()
returns table (bucket text, path text, bytes bigint, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name, coalesce((o.metadata->>'size')::bigint, 0), o.created_at
    from storage.objects o
   where o.created_at < now() - interval '1 hour'   -- não pega envio em andamento
     and ((o.bucket_id = 'tarefas' and not exists (select 1 from public.task_attachments a where a.storage_path = o.name))
       or (o.bucket_id = 'mensagens' and not exists (select 1 from public.message_attachments a where a.storage_path = o.name))
       or (o.bucket_id = 'relatorios' and not exists (
             select 1 from public.work_reports w, jsonb_array_elements(w.attachments) e where e->>'path' = o.name)));
$$;

-- Prévia: quanto sai em cada tipo de limpeza
create or replace function public.storage_cleanup_preview(p_kind text, p_days int default 90)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_lim timestamptz := now() - make_interval(days => greatest(coalesce(p_days, 90), 0));
        v_n bigint; v_bytes bigint := 0; v_arq bigint := 0;
begin
  if not private.is_ti() then raise exception 'Apenas o TI pode limpar o armazenamento' using errcode = '42501'; end if;
  if p_kind = 'avisos_lidos' then
    select count(*) into v_n from public.notifications where read_at is not null and created_at < v_lim;
  elsif p_kind = 'mensagens_antigas' then
    select count(*) into v_n from public.messages where created_at < v_lim;
    select count(*), coalesce(sum(size_bytes), 0) into v_arq, v_bytes from public.message_attachments a
      join public.messages m on m.id = a.message_id where m.created_at < v_lim and a.kind = 'file';
  elsif p_kind = 'anexos_mensagens' then
    select count(*), coalesce(sum(size_bytes), 0) into v_n, v_bytes from public.message_attachments a
      join public.messages m on m.id = a.message_id where m.created_at < v_lim and a.kind = 'file';
    v_arq := v_n;
  elsif p_kind = 'arquivos_soltos' then
    select count(*), coalesce(sum(s.bytes), 0) into v_n, v_bytes from private.arquivos_soltos() s;
    v_arq := v_n;
  else
    raise exception 'Tipo de limpeza inválido' using errcode = 'P0001';
  end if;
  return jsonb_build_object('itens', v_n, 'arquivos', v_arq, 'bytes', v_bytes);
end;
$$;

-- Limpa os registros e devolve os arquivos que a tela apaga no Storage
create or replace function public.storage_cleanup(p_kind text, p_days int default 90)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_lim timestamptz := now() - make_interval(days => greatest(coalesce(p_days, 90), 0));
        v_n bigint := 0; v_paths jsonb := '[]'::jsonb;
begin
  if not private.is_ti() then raise exception 'Apenas o TI pode limpar o armazenamento' using errcode = '42501'; end if;
  perform set_config('app.actor_id', auth.uid()::text, true);

  if p_kind = 'avisos_lidos' then
    with d as (delete from public.notifications where read_at is not null and created_at < v_lim returning 1)
    select count(*) into v_n from d;

  elsif p_kind = 'mensagens_antigas' then
    select coalesce(jsonb_agg(jsonb_build_object('bucket', 'mensagens', 'path', a.storage_path)), '[]'::jsonb) into v_paths
      from public.message_attachments a join public.messages m on m.id = a.message_id
     where m.created_at < v_lim and a.kind = 'file';
    with d as (delete from public.messages where created_at < v_lim returning 1)
    select count(*) into v_n from d;
    delete from public.notifications n
     where n.category = 'MENSAGEM' and n.created_at < v_lim;

  elsif p_kind = 'anexos_mensagens' then
    with d as (
      delete from public.message_attachments a using public.messages m
       where m.id = a.message_id and m.created_at < v_lim and a.kind = 'file'
      returning a.storage_path)
    select count(*), coalesce(jsonb_agg(jsonb_build_object('bucket', 'mensagens', 'path', storage_path)), '[]'::jsonb)
      into v_n, v_paths from d;

  elsif p_kind = 'arquivos_soltos' then
    select count(*), coalesce(jsonb_agg(jsonb_build_object('bucket', s.bucket, 'path', s.path)), '[]'::jsonb)
      into v_n, v_paths from private.arquivos_soltos() s;

  else
    raise exception 'Tipo de limpeza inválido' using errcode = 'P0001';
  end if;

  perform private.write_audit('CLEANUP', 'armazenamento', p_kind, null,
                              jsonb_build_object('tipo', p_kind, 'dias', p_days, 'itens', v_n, 'arquivos', jsonb_array_length(v_paths)));
  return jsonb_build_object('itens', v_n, 'arquivos', v_paths);
end;
$$;

revoke all on function public.storage_overview() from public, anon;
revoke all on function public.storage_cleanup_preview(text, int) from public, anon;
revoke all on function public.storage_cleanup(text, int) from public, anon;
grant execute on function public.storage_overview() to authenticated;
grant execute on function public.storage_cleanup_preview(text, int) to authenticated;
grant execute on function public.storage_cleanup(text, int) to authenticated;

-- ================================================= mensagens: carga incremental
drop function if exists public.list_messages(uuid, int);
create function public.list_messages(
  p_conv uuid, p_limit int default 50, p_after timestamptz default null, p_before timestamptz default null
)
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
           and (p_after is null or m.created_at > p_after)
           and (p_before is null or m.created_at < p_before)
         order by m.created_at desc
         limit greatest(1, least(coalesce(p_limit, 50), 500))
      ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_messages(uuid, int, timestamptz, timestamptz) from public, anon;
grant execute on function public.list_messages(uuid, int, timestamptz, timestamptz) to authenticated;

create or replace function public.unread_messages_count()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(count(*), 0)::int
    from public.conversations c
    join public.messages m on m.conversation_id = c.id and m.sender_id <> auth.uid()
    left join public.conversation_reads r on r.conversation_id = c.id and r.user_id = auth.uid()
   where private.can_see_conversation(c.id)
     and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz);
$$;
revoke all on function public.unread_messages_count() from public, anon;
grant execute on function public.unread_messages_count() to authenticated;
