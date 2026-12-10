-- Mensagens: apagar de vez e avisos mais claros.
-- 1) Aviso de mensagem: título "Mensagens" e o texto vem com quem mandou ("Ana: bom dia").
-- 2) delete_message: quem mandou (ou o TI) apaga a mensagem para todos, de vez:
--    some o texto, os anexos (a tela apaga os arquivos) e os avisos que mostravam o texto.
-- 3) existing_message_ids: a tela confere quais mensagens ainda existem (para sumir nos outros aparelhos).

CREATE OR REPLACE FUNCTION public.send_message(p_conv uuid, p_body text DEFAULT ''::text, p_links jsonb DEFAULT '[]'::jsonb, p_files integer DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_titulo := 'Mensagens';
  v_texto  := v_eu || case when c.kind = 'GERAL' then ' em ' || coalesce(c.title, 'Geral') else '' end || ': '
              || coalesce(nullif(left(v_body, 140), ''), case when v_links > 0 then '🔗 link' else '📎 arquivo' end);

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
$function$;

create or replace function public.delete_message(p_id uuid)
returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  m       public.messages%rowtype;
  v_link  text;
  v_paths text[];
  v_nome  text;
begin
  select * into m from public.messages where id = p_id;
  if not found then raise exception 'Mensagem não encontrada (talvez já tenha sido apagada)' using errcode = 'P0002'; end if;
  if m.sender_id is distinct from auth.uid() and not private.is_ti() then
    raise exception 'Só quem enviou a mensagem (ou o TI) pode apagá-la' using errcode = '42501';
  end if;

  select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}') into v_paths
    from public.message_attachments where message_id = p_id;

  -- Avisos que mostravam esta mensagem
  v_link := '/mensagens?c=' || m.conversation_id;
  select full_name into v_nome from public.profiles where id = m.sender_id;
  if btrim(m.body) <> '' then
    delete from public.notifications
     where link = v_link and category = 'MENSAGEM'
       and (message = left(m.body, 140) or message like '%: ' || left(m.body, 140));
  end if;

  delete from public.messages where id = p_id;   -- anexos saem junto (cascade)
  update public.conversations c
     set last_message_at = coalesce((select max(created_at) from public.messages where conversation_id = c.id), c.created_at)
   where c.id = m.conversation_id;

  -- Registro só de que algo foi apagado (sem o conteúdo, que foi apagado de vez)
  perform private.write_audit('DELETE', 'messages', p_id::text, null,
    jsonb_build_object('conversa', m.conversation_id, 'autor', v_nome, 'anexos', coalesce(array_length(v_paths, 1), 0)));
  return v_paths;
end;
$$;
revoke all on function public.delete_message(uuid) from public, anon;
grant execute on function public.delete_message(uuid) to authenticated;

create or replace function public.existing_message_ids(p_conv uuid, p_ids uuid[])
returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.id), '{}') from public.messages m
   where m.conversation_id = p_conv and m.id = any(p_ids) and private.can_see_conversation(p_conv);
$$;
revoke all on function public.existing_message_ids(uuid, uuid[]) from public, anon;
grant execute on function public.existing_message_ids(uuid, uuid[]) to authenticated;

-- Quem enviou o arquivo pode apagá-lo do armazenamento (o TI já pode tudo)
drop policy if exists mensagens_delete on storage.objects;
create policy mensagens_delete on storage.objects for delete to authenticated
  using (bucket_id = 'mensagens' and owner_id = (select auth.uid())::text);
