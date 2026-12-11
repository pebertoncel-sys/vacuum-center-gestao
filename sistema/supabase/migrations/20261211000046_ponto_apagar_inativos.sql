-- Apagar totens e etiquetas NFC desativados (11/12/2026)
-- Só o que já está DESATIVADO pode ser apagado (um ativo precisa ser desativado antes).
-- As marcações de ponto feitas com eles continuam guardadas; o apagamento fica no histórico (auditoria).

create function public.ponto_nfc_apagar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  delete from public.ponto_nfc where id = p_id and desativado_em is not null;
  if not found then raise exception 'Só dá para apagar uma etiqueta desativada.' using errcode = 'P0001'; end if;
end $$;

create function public.ponto_totem_apagar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_nome text;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  delete from public.ponto_totens where id = p_id and desativado_em is not null returning nome into v_nome;
  if not found then raise exception 'Só dá para apagar um totem desativado.' using errcode = 'P0001'; end if;
  perform private.write_audit('DELETE', 'ponto_totens', p_id::text, jsonb_build_object('nome', v_nome), jsonb_build_object('apagado', true));
end $$;

revoke all on function public.ponto_nfc_apagar(uuid) from public, anon;
grant execute on function public.ponto_nfc_apagar(uuid) to authenticated;
revoke all on function public.ponto_totem_apagar(uuid) from public, anon;
grant execute on function public.ponto_totem_apagar(uuid) to authenticated;
