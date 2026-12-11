-- Totens de ponto: tablets fixos que mostram os dois QR codes SEM login de ninguém.
-- O aparelho guarda uma chave própria (só o resumo dela fica no banco). Essa chave só
-- serve para ver os QR codes da hora: não abre o sistema, não marca ponto, não muda nada.
-- Administração/TI criam, renomeiam e desativam totens a qualquer momento.

create table public.ponto_totens (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 2 and 60),
  chave_hash bytea not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  visto_em timestamptz,
  desativado_em timestamptz,
  desativado_por uuid references public.profiles(id) on delete set null
);
alter table public.ponto_totens enable row level security;
revoke all on public.ponto_totens from public, anon, authenticated;

-- Lista para a Administração/TI
create or replace function public.ponto_totens_lista()
returns table (id uuid, nome text, created_at timestamptz, visto_em timestamptz, desativado_em timestamptz, criado_por text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
    select t.id, t.nome, t.created_at, t.visto_em, t.desativado_em, p.full_name
      from public.ponto_totens t left join public.profiles p on p.id = t.created_by
     order by (t.desativado_em is not null), t.created_at desc;
end $$;

-- Cria um totem e devolve a chave UMA vez (para ativar o aparelho)
create or replace function public.ponto_totem_criar(p_nome text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_chave text; v_id uuid;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Só a Administração ou a TI podem criar totens.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Dê um nome ao totem (ex.: Entrada da fábrica).'; end if;
  v_chave := 'VCT1-' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ponto_totens (nome, chave_hash, created_by)
  values (trim(p_nome), extensions.digest(v_chave, 'sha256'), auth.uid())
  returning id into v_id;
  perform private.write_audit('CREATE', 'ponto_totens', v_id::text, null, jsonb_build_object('nome', trim(p_nome)));
  return jsonb_build_object('id', v_id, 'chave', v_chave);
end $$;

create or replace function public.ponto_totem_renomear(p_id uuid, p_nome text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_antes text;
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Dê um nome ao totem.'; end if;
  select nome into v_antes from public.ponto_totens where id = p_id;
  if not found then raise exception 'Totem não encontrado.'; end if;
  update public.ponto_totens set nome = trim(p_nome) where id = p_id;
  perform private.write_audit('UPDATE', 'ponto_totens', p_id::text, jsonb_build_object('nome', v_antes), jsonb_build_object('nome', trim(p_nome)));
end $$;

-- Desativar: o aparelho para de mostrar os QR codes na hora (no próximo minuto)
create or replace function public.ponto_totem_desativar(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.has_permission('timeclock.manage') then raise exception 'Acesso negado' using errcode = '42501'; end if;
  update public.ponto_totens set desativado_em = now(), desativado_por = auth.uid()
   where id = p_id and desativado_em is null;
  if not found then raise exception 'Totem não encontrado ou já desativado.'; end if;
  perform private.write_audit('DELETE', 'ponto_totens', p_id::text, null, jsonb_build_object('desativado', true));
end $$;

-- Chamado pelo próprio tablet, sem login: só devolve os QR codes da hora.
create or replace function public.ponto_totem_qr(p_chave text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_t public.ponto_totens; v_h bigint := private.ponto_hora_atual();
begin
  if p_chave is null or p_chave !~ '^VCT1-[0-9a-f]{64}$' then
    raise exception 'Este aparelho não é um totem ativo.' using errcode = '28000';
  end if;
  select * into v_t from public.ponto_totens where chave_hash = extensions.digest(p_chave, 'sha256');
  if not found or v_t.desativado_em is not null then
    raise exception 'Este totem foi desativado. Peça à Administração ou à TI para ativar de novo.' using errcode = '28000';
  end if;
  if v_t.visto_em is null or v_t.visto_em < now() - interval '50 seconds' then
    update public.ponto_totens set visto_em = now() where id = v_t.id;
  end if;
  return jsonb_build_object(
    'nome', v_t.nome,
    'trabalho', private.ponto_codigo('T', v_h),
    'intervalo', private.ponto_codigo('I', v_h),
    'valido_ate', to_timestamp((v_h + 1) * 3600),
    'agora', now());
end $$;

revoke all on function public.ponto_totens_lista() from public, anon;
revoke all on function public.ponto_totem_criar(text) from public, anon;
revoke all on function public.ponto_totem_renomear(uuid, text) from public, anon;
revoke all on function public.ponto_totem_desativar(uuid) from public, anon;
revoke all on function public.ponto_totem_qr(text) from public;
grant execute on function public.ponto_totens_lista() to authenticated;
grant execute on function public.ponto_totem_criar(text) to authenticated;
grant execute on function public.ponto_totem_renomear(uuid, text) to authenticated;
grant execute on function public.ponto_totem_desativar(uuid) to authenticated;
grant execute on function public.ponto_totem_qr(text) to anon, authenticated;
