-- =============================================================================
-- Migration 0012: remoção de materiais.
-- Sem histórico (nenhuma movimentação ou requisição) -> exclui de vez.
-- Com histórico -> desativa (active = false), preservando movimentações,
-- custos e auditoria, que são imutáveis. Pode ser reativado pela tela.
-- =============================================================================
create or replace function public.remove_material(p_material_id uuid)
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

  perform 1 from public.materials where id = p_material_id for update;
  if not found then
    raise exception 'Material não encontrado' using errcode = 'P0001';
  end if;

  v_has_history :=
       exists (select 1 from public.stock_movements     where material_id = p_material_id)
    or exists (select 1 from public.stock_request_items where material_id = p_material_id);

  if v_has_history then
    update public.materials set active = false where id = p_material_id;
    return 'DESATIVADO';
  end if;

  delete from public.materials where id = p_material_id;
  return 'EXCLUIDO';
end;
$$;
revoke all on function public.remove_material(uuid) from public, anon;
grant execute on function public.remove_material(uuid) to authenticated;
