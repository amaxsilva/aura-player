-- Aura 1.0.3. Execute integralmente no SQL Editor após o esquema 001.
-- Inclui os limites da 002. Não apaga usuários, favoritos ou histórico.
begin;
create schema if not exists aura_private;
revoke all on schema aura_private from public, anon, authenticated, service_role;
create table if not exists aura_private.login_limits_v2 (
  key text not null, bucket bigint not null, attempts integer not null,
  primary key(key,bucket)
);
alter table aura_private.login_limits_v2 enable row level security;
revoke all on aura_private.login_limits_v2 from public, anon, authenticated, service_role;
create or replace function public.aura_login_budget_v2(p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare b bigint := floor(extract(epoch from now()) / 60); n integer; g integer;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false; end if;
  insert into aura_private.login_limits_v2 as a(key,bucket,attempts) values('global',b,1)
  on conflict(key,bucket) do update set attempts = least(a.attempts+1,100000) returning attempts into g;
  if g > 120 then return false; end if;
  insert into aura_private.login_limits_v2 as a(key,bucket,attempts) values(p_key,b,1)
  on conflict(key,bucket) do update set attempts = least(a.attempts+1,100000) returning attempts into n;
  delete from aura_private.login_limits_v2 where bucket < b-10;
  return n <= 10;
end $$;
revoke all on function public.aura_login_budget_v2(text) from public, anon, authenticated;
grant execute on function public.aura_login_budget_v2(text) to service_role;

create table if not exists aura_private.provision_limits_v3 (
  key text not null, bucket bigint not null, attempts integer not null,
  primary key(key,bucket)
);
alter table aura_private.provision_limits_v3 enable row level security;
revoke all on aura_private.provision_limits_v3 from public, anon, authenticated, service_role;
create or replace function public.aura_provision_budget_v3(p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare b bigint := floor(extract(epoch from now()) / 86400); n integer; g integer;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false; end if;
  insert into aura_private.provision_limits_v3 as a(key,bucket,attempts) values('global',b,1)
  on conflict(key,bucket) do update set attempts = least(a.attempts+1,100000) returning attempts into g;
  if g > 300 then return false; end if;
  insert into aura_private.provision_limits_v3 as a(key,bucket,attempts) values(p_key,b,1)
  on conflict(key,bucket) do update set attempts = least(a.attempts+1,100000) returning attempts into n;
  delete from aura_private.provision_limits_v3 where bucket < b-2;
  return n <= 5;
end $$;
revoke all on function public.aura_provision_budget_v3(text) from public, anon, authenticated;
grant execute on function public.aura_provision_budget_v3(text) to service_role;

-- Backups de recuperação. Privados, sem endpoint disponível ao aplicativo.
create table if not exists aura_private.recovery_runs_v3 (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null, to_user uuid not null,
  from_source text not null, to_source text not null,
  reason text not null, created_at timestamptz not null default now(),
  performed_by text not null default current_user,
  source_backup jsonb not null, target_before jsonb not null,
  target_after jsonb, result jsonb, restored_at timestamptz
);
alter table aura_private.recovery_runs_v3 enable row level security;
revoke all on aura_private.recovery_runs_v3 from public, anon, authenticated, service_role;

create or replace function aura_private.snapshot_saves_v3(p_user uuid, p_source text)
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object(
    'favorites', coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from public.favorites f where f.user_id=p_user and f.source_id=p_source), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from public.watch_history h where h.user_id=p_user and h.source_id=p_source), '[]'::jsonb));
$$;
revoke all on function aura_private.snapshot_saves_v3(uuid,text) from public, anon, authenticated, service_role;

create or replace function aura_private.copy_saves_v3(
  p_from uuid, p_to uuid, p_from_source text, p_to_source text, p_reason text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare run_id uuid; nf integer; nh integer; out_result jsonb;
begin
  if p_from is null or p_to is null or p_from=p_to then raise exception 'Escolha dois usuários diferentes.'; end if;
  if p_from_source is null or length(p_from_source) not between 1 and 64 or
     p_to_source is null or length(p_to_source) not between 1 and 64 then raise exception 'source_id inválido.'; end if;
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'Informe o motivo (mínimo 10 caracteres).'; end if;
  if not exists(select 1 from auth.users where id=p_from) or not exists(select 1 from auth.users where id=p_to)
    then raise exception 'Usuário de origem ou destino não existe no Auth.'; end if;
  -- Bloqueia escrita durante a cópia e garante snapshot consistente. Transação curta.
  lock table public.favorites, public.watch_history in share row exclusive mode;
  if not exists(select 1 from public.favorites where user_id=p_from and source_id=p_from_source)
    and not exists(select 1 from public.watch_history where user_id=p_from and source_id=p_from_source)
    then raise exception 'Nenhum save encontrado na origem. Confira UUID e source_id.'; end if;
  insert into aura_private.recovery_runs_v3(from_user,to_user,from_source,to_source,reason,source_backup,target_before)
  values(p_from,p_to,p_from_source,p_to_source,p_reason,
    aura_private.snapshot_saves_v3(p_from,p_from_source), aura_private.snapshot_saves_v3(p_to,p_to_source)) returning id into run_id;

  insert into public.favorites as dest(user_id,source_id,content_type,content_id,title,poster_url,container_ext,is_deleted,client_updated_at)
  select p_to,p_to_source,content_type,content_id,title,poster_url,container_ext,is_deleted,client_updated_at
  from public.favorites where user_id=p_from and source_id=p_from_source
  on conflict(user_id,source_id,content_type,content_id) do update set
    title=excluded.title,poster_url=excluded.poster_url,container_ext=excluded.container_ext,
    is_deleted=excluded.is_deleted,client_updated_at=excluded.client_updated_at
  where dest.client_updated_at < excluded.client_updated_at;
  get diagnostics nf = row_count;

  insert into public.watch_history as dest(user_id,source_id,content_type,content_id,series_id,season_number,episode_number,
    position_seconds,duration_seconds,completed,title,series_title,poster_url,container_ext,client_updated_at)
  select p_to,p_to_source,content_type,content_id,series_id,season_number,episode_number,
    position_seconds,duration_seconds,completed,title,series_title,poster_url,container_ext,client_updated_at
  from public.watch_history where user_id=p_from and source_id=p_from_source
  on conflict(user_id,source_id,content_type,content_id) do update set
    series_id=excluded.series_id,season_number=excluded.season_number,episode_number=excluded.episode_number,
    position_seconds=excluded.position_seconds,duration_seconds=excluded.duration_seconds,completed=excluded.completed,
    title=excluded.title,series_title=excluded.series_title,poster_url=excluded.poster_url,container_ext=excluded.container_ext,
    client_updated_at=excluded.client_updated_at,last_device_id=null
  where dest.client_updated_at < excluded.client_updated_at;
  get diagnostics nh = row_count;
  out_result := jsonb_build_object('recovery_id',run_id,'favorites_copied_or_updated',nf,'history_copied_or_updated',nh);
  update aura_private.recovery_runs_v3 set result=out_result,target_after=aura_private.snapshot_saves_v3(p_to,p_to_source) where id=run_id;
  return out_result;
end $$;
revoke all on function aura_private.copy_saves_v3(uuid,uuid,text,text,text) from public, anon, authenticated, service_role;

-- Desfaz UMA recuperação somente se o destino não mudou desde a cópia.
create or replace function aura_private.undo_copy_v3(p_run uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare r aura_private.recovery_runs_v3%rowtype;
begin
  select * into r from aura_private.recovery_runs_v3 where id=p_run for update;
  if not found or r.restored_at is not null then raise exception 'Recuperação inexistente ou já desfeita.'; end if;
  lock table public.favorites, public.watch_history in share row exclusive mode;
  if aura_private.snapshot_saves_v3(r.to_user,r.to_source) is distinct from r.target_after
    then raise exception 'Destino alterado após a cópia. Restauração automática bloqueada para preservar novos saves.'; end if;
  delete from public.favorites where user_id=r.to_user and source_id=r.to_source;
  delete from public.watch_history where user_id=r.to_user and source_id=r.to_source;
  insert into public.favorites select * from jsonb_populate_recordset(null::public.favorites,r.target_before->'favorites');
  insert into public.watch_history select * from jsonb_populate_recordset(null::public.watch_history,r.target_before->'history');
  update aura_private.recovery_runs_v3 set restored_at=now() where id=p_run;
end $$;
revoke all on function aura_private.undo_copy_v3(uuid) from public, anon, authenticated, service_role;
commit;
