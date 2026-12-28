-- Uma mudança feita pelo banco por consequência (ex.: o saldo, depois de uma movimentação offline) não pode
-- esconder o que veio antes dela: nem a mudança de uma máquina conectada, nem a do responsável pelo setor.
-- Guarda separado quando foi a última mudança conectada e a última mudança offline feita direto no registro.
alter table public.offline_alteracoes add column if not exists conectado_em timestamptz;
alter table public.offline_alteracoes add column if not exists direto_em timestamptz;
alter table public.offline_alteracoes alter column prioridade drop not null;
alter table public.offline_alteracoes alter column lancado_em drop not null;

create or replace function private.offline_prioridade() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v jsonb := private.dados_offline();
  v_velho jsonb; v_reg text; v_eu uuid := auth.uid(); v_minha smallint; v_em timestamptz; v_base timestamptz;
  v_ult public.offline_alteracoes; v_conectado timestamptz; v_direto boolean;
begin
  if v is null then return case when tg_op = 'DELETE' then old else new end; end if;
  v_velho := to_jsonb(old);
  v_reg := coalesce(v_velho ->> 'id', v_velho ->> 'key', v_velho ->> 'employee_id');
  -- O relógio do aparelho não pode "vir do futuro" para ganhar de todos.
  v_em := least(coalesce((v ->> 'em')::timestamptz, now()), now());
  v_base := coalesce((v ->> 'base')::timestamptz, v_em);
  v_minha := private.prioridade_offline(v_eu, tg_table_name);
  -- Direto = o registro que a pessoa mudou; o resto o banco ajusta por consequência e não é conferido.
  v_direto := pg_trigger_depth() = 1 and tg_table_name = coalesce(v ->> 't', tg_table_name);

  select * into v_ult from public.offline_alteracoes where tabela = tg_table_name and registro = v_reg;
  -- Se a última mudança do registro não foi offline, foi de uma máquina conectada.
  v_conectado := case when v_ult.aplicado_em = old.updated_at then v_ult.conectado_em else old.updated_at end;

  if v_direto then
    if v_conectado > v_base then
      raise exception 'Uma máquina conectada ao banco alterou este registro antes de você se reconectar. Os dados do banco têm preferência'
        using errcode = 'VC002';
    elsif v_ult.direto_em > v_base and v_ult.direto_em <> now() and v_ult.usuario is distinct from v_eu
      and (v_ult.prioridade > v_minha or (v_ult.prioridade = v_minha and v_ult.lancado_em > v_em)) then
      raise exception '%', case when v_ult.prioridade > v_minha
          then 'O responsável pelo setor (ou alguém do setor) também alterou este registro sem conexão e tem prioridade'
          else 'Outra pessoa alterou este registro depois de você, também sem conexão' end
        using errcode = 'VC002';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  insert into public.offline_alteracoes as a (tabela, registro, usuario, prioridade, lancado_em, aplicado_em, conectado_em, direto_em)
  values (tg_table_name, v_reg, case when v_direto then v_eu end, case when v_direto then v_minha end,
          case when v_direto then v_em end, now(), v_conectado, case when v_direto then now() end)
  on conflict (tabela, registro) do update set
    aplicado_em = excluded.aplicado_em, conectado_em = excluded.conectado_em,
    usuario = case when v_direto then excluded.usuario else a.usuario end,
    prioridade = case when v_direto then excluded.prioridade else a.prioridade end,
    lancado_em = case when v_direto then excluded.lancado_em else a.lancado_em end,
    direto_em = case when v_direto then excluded.direto_em else a.direto_em end;
  return new;
end $$;
