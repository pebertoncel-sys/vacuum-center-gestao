-- =============================================================================
-- Migration 0013: exclusão definitiva de materiais.
--
-- remove_material(id, modo):
--   modo 'DESATIVAR' -> active = false (histórico preservado). Requer inventory.write.
--   modo 'EXCLUIR'   -> apaga o material e, se houver, o histórico dele
--                       (stock_movements e stock_request_items).
--                       Sem histórico: requer inventory.write.
--                       Com histórico: requer settings.manage (administrador).
--
-- As movimentações continuam imutáveis para todos os outros caminhos: a única
-- exceção é a exclusão feita por esta função, liberada por uma marca local à
-- transação (app.purge_material_id). Clientes não têm DELETE em
-- stock_movements, e todas as linhas apagadas ficam registradas em audit_logs
-- pelos triggers de auditoria (que continuam ativos).
-- =============================================================================

create or replace function private.movements_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and old.material_id::text = coalesce(current_setting('app.purge_material_id', true), '') then
    return old;
  end if;
  raise exception 'Movimentações de estoque não podem ser alteradas; lance um AJUSTE' using errcode = 'P0001';
end;
$$;

drop function if exists public.remove_material(uuid);

create or replace function public.remove_material(p_material_id uuid, p_modo text default 'EXCLUIR')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_has_history boolean;
begin
  if not private.has_permission('inventory.write') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if p_modo not in ('EXCLUIR', 'DESATIVAR') then
    raise exception 'Modo inválido: use EXCLUIR ou DESATIVAR' using errcode = '22023';
  end if;

  perform 1 from public.materials where id = p_material_id for update;
  if not found then
    raise exception 'Material não encontrado' using errcode = 'P0001';
  end if;

  if p_modo = 'DESATIVAR' then
    update public.materials set active = false where id = p_material_id;
    return 'DESATIVADO';
  end if;

  v_has_history :=
       exists (select 1 from public.stock_movements     where material_id = p_material_id)
    or exists (select 1 from public.stock_request_items where material_id = p_material_id);

  if v_has_history then
    if not private.has_permission('settings.manage') then
      raise exception 'Somente administradores podem excluir materiais com histórico. Use Desativar.'
        using errcode = 'P0001';
    end if;
    perform set_config('app.purge_material_id', p_material_id::text, true);
    delete from public.stock_request_items where material_id = p_material_id;
    delete from public.stock_movements     where material_id = p_material_id;
    perform set_config('app.purge_material_id', '', true);
  end if;

  delete from public.materials where id = p_material_id;
  return 'EXCLUIDO';
end;
$$;
revoke all on function public.remove_material(uuid, text) from public, anon;
grant execute on function public.remove_material(uuid, text) to authenticated;
