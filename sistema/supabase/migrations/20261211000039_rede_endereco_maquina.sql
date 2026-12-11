-- Rede de bancos: cada máquina informa o próprio endereço a cada troca com a principal
-- (o endereço pode mudar; é por ele que as filiais se acham quando a principal sai do ar).
create or replace function public.sync_node_url(p_node text, p_url text) returns void
language sql security definer set search_path = '' as $$
  update sync.nodes set url = nullif(rtrim(trim(p_url), '/'), '')
   where node = p_node and coalesce(p_url, '') ~ '^https?://[A-Za-z0-9.:-]+/?$';
$$;
revoke all on function public.sync_node_url(text, text) from public, anon, authenticated;
grant execute on function public.sync_node_url(text, text) to service_role;
