-- Prioridade entre quem está conectado e quem lançou sem conexão (28/12/2026)
--   1. ninguém mexeu enquanto o aparelho estava fora: o lançamento offline entra;
--   2. os dois são do mesmo setor: vale o de quem estava conectado;
--   3. setores diferentes: vale o de quem é do setor dono do dado (ou responsável por ele), conectado ou não;
--   4. nenhum dos dois é do setor dono, ou não se sabe quem mudou: vale o de quem estava conectado.
-- Para isso o banco anota quando alguém do setor (e alguém de fora dele) mudou cada registro estando conectado.
create table if not exists public.alteracoes_conectadas (
  tabela text not null,
  registro text not null,
  setor_em timestamptz,          -- última mudança de alguém do setor dono (ou responsável)
  outro_em timestamptz,          -- última mudança de alguém de outro setor
  outro_direto_em timestamptz,   -- a última que ele fez no próprio registro (não por consequência, como o saldo)
  outro_usuario uuid,            -- quem fez: recebe o aviso se a mudança for substituída
  primary key (tabela, registro)
);
alter table public.alteracoes_conectadas enable row level security;
revoke all on public.alteracoes_conectadas from anon, authenticated;

create or replace function private.offline_prioridade() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v jsonb := private.dados_offline();
  v_velho jsonb := to_jsonb(old); v_reg text; v_eu uuid := auth.uid(); v_minha smallint; v_em timestamptz; v_base timestamptz;
  v_ult public.offline_alteracoes; v_con public.alteracoes_conectadas; v_conectado timestamptz; v_direto boolean; v_nome text;
begin
  v_reg := coalesce(v_velho ->> 'id', v_velho ->> 'key', v_velho ->> 'employee_id');

  -- Quem está conectado: só anota se é do setor dono do dado.
  if v is null then
    if tg_op = 'UPDATE' and v_eu is not null and v_reg is not null then
      if private.prioridade_offline(v_eu, tg_table_name) >= 1 then
        insert into public.alteracoes_conectadas (tabela, registro, setor_em) values (tg_table_name, v_reg, now())
        on conflict (tabela, registro) do update set setor_em = excluded.setor_em;
      else
        insert into public.alteracoes_conectadas as c (tabela, registro, outro_em, outro_direto_em, outro_usuario)
        values (tg_table_name, v_reg, now(), case when pg_trigger_depth() = 1 then now() end, case when pg_trigger_depth() = 1 then v_eu end)
        on conflict (tabela, registro) do update set outro_em = excluded.outro_em,
          outro_direto_em = coalesce(excluded.outro_direto_em, c.outro_direto_em), outro_usuario = coalesce(excluded.outro_usuario, c.outro_usuario);
      end if;
    end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;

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
      select * into v_con from public.alteracoes_conectadas where tabela = tg_table_name and registro = v_reg;
      -- Só passa por cima quem é do setor, e se todas as mudanças conectadas depois do que ele viu são de fora do setor.
      if v_minha >= 1 and v_con.outro_em = v_conectado and coalesce(v_con.setor_em, '-infinity') <= v_base then
        v_nome := coalesce(v_velho ->> 'name', v_velho ->> 'code', v_velho ->> 'title', v_velho ->> 'description');
        if v_con.outro_direto_em > v_base and v_con.outro_usuario is distinct from v_eu then
          perform private.notify_user(v_con.outro_usuario, 'Sua alteração foi substituída',
            'Você alterou' || coalesce(' "' || left(v_nome, 80) || '"', ' um registro') ||
            ', mas quem é do setor responsável também tinha alterado, sem conexão, e tem prioridade.', 'GERAL', null);
        end if;
      else
        raise exception '%', case
            when v_minha = 0 and v_con.setor_em > v_base then 'Quem é do setor responsável alterou este registro e tem prioridade'
            when v_minha >= 1 then 'Alguém do mesmo setor, conectado ao banco, alterou este registro. Quem está conectado tem prioridade'
            else 'Uma máquina conectada ao banco alterou este registro antes de você se reconectar. Quem está conectado tem prioridade' end
          using errcode = 'VC002';
      end if;
    end if;
    if v_ult.direto_em > v_base and v_ult.direto_em <> now() and v_ult.usuario is distinct from v_eu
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
revoke all on function private.offline_prioridade() from public, anon;

do $$
begin
  -- As outras máquinas da rede de bancos também precisam saber.
  if to_regclass('sync.tracked') is not null then
    insert into sync.tracked (tbl, pk_cols, ignore_cols) values ('public.alteracoes_conectadas', array['tabela','registro'], '{}') on conflict do nothing;
    drop trigger if exists zz_sync_capture on public.alteracoes_conectadas;
    create trigger zz_sync_capture after insert or update or delete on public.alteracoes_conectadas
      for each row execute function sync.capture();
  end if;
end $$;
