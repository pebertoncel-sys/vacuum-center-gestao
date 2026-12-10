-- =============================================================================
-- Migration 0027: excluir equipamento pela tela de Equipamentos.
-- Quem tem equipment.write já podia cadastrar e editar (RLS); faltava excluir.
-- Exclui junto as leituras e dispositivos do equipamento. Se ele já tem custos
-- lançados em ordens de produção, não exclui (o histórico de custo continua
-- valendo): nesse caso a tela orienta a mudar o status para "Parada".
-- =============================================================================

create or replace function public.delete_equipment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_custos int;
begin
  if not private.has_permission('equipment.write') then
    raise exception 'Você não tem permissão para excluir equipamentos' using errcode = '42501';
  end if;
  if not exists (select 1 from public.equipment where id = p_id) then
    raise exception 'Equipamento não encontrado' using errcode = 'P0002';
  end if;
  select count(*) into v_custos from public.production_cost_entries where equipment_id = p_id;
  if v_custos > 0 then
    raise exception 'Este equipamento tem % custo(s) lançado(s) em ordens de produção e não pode ser excluído. Mude o status para "Parada".', v_custos
      using errcode = 'P0001';
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  delete from public.equipment where id = p_id;
end;
$$;
revoke all on function public.delete_equipment(uuid) from public, anon;
grant execute on function public.delete_equipment(uuid) to authenticated;
