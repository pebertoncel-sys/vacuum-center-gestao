-- Administração da trilha de auditoria (somente quem tem settings.manage).
-- A auditoria continua sem UPDATE e sem TRUNCATE. Exclusão só pela função
-- purge_audit_logs, que sempre deixa um registro "audit_purge" dizendo quem
-- excluiu, quando, quantos registros e com qual filtro.

create or replace function private.audit_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'A trilha de auditoria é imutável' using errcode = 'P0001';
end;
$$;

create or replace function public.purge_audit_logs(
  p_ids      bigint[]    default null,
  p_resource text        default null,
  p_actor    text        default null,
  p_from     timestamptz default null,
  p_to       timestamptz default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.has_permission('settings.manage') then
    raise exception 'Apenas administradores podem excluir registros da auditoria.' using errcode = '42501';
  end if;

  if p_ids is null and p_resource is null and nullif(trim(p_actor), '') is null
     and p_from is null and p_to is null then
    raise exception 'Escolha os registros ou aplique um filtro antes de excluir.' using errcode = '22023';
  end if;

  perform set_config('app.audit_purge', 'on', true);

  delete from public.audit_logs a
   where (p_ids is null or a.id = any (p_ids))
     and (p_resource is null or a.resource_type = p_resource)
     and (nullif(trim(p_actor), '') is null or a.actor_email ilike '%' || trim(p_actor) || '%')
     and (p_from is null or a.occurred_at >= p_from)
     and (p_to is null or a.occurred_at <= p_to);
  get diagnostics v_count = row_count;

  perform set_config('app.audit_purge', '', true);

  perform private.write_audit(
    'audit_purge', 'audit_logs', null, null, null,
    jsonb_build_object(
      'excluidos', v_count,
      'ids', to_jsonb(p_ids),
      'filtro', jsonb_strip_nulls(jsonb_build_object(
        'recurso', p_resource, 'ator', nullif(trim(p_actor), ''), 'de', p_from, 'ate', p_to))
    )
  );

  return v_count;
end;
$$;

revoke all on function public.purge_audit_logs(bigint[], text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.purge_audit_logs(bigint[], text, text, timestamptz, timestamptz) to authenticated;
