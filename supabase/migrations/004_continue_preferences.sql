-- Aura 1.1.0: ocultar/restaurar Continuar assistindo sem alterar progresso.
-- Execute após 003_sync_v3.sql. Não apaga saves existentes.
begin;
create table if not exists public.continue_preferences (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 source_id text not null check(length(source_id) between 1 and 64),
 content_type text not null check(content_type in ('movie','series')),
 content_id text not null check(length(content_id) between 1 and 64),
 is_hidden boolean not null default false,
 client_updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint continue_preferences_unique_content unique(user_id,source_id,content_type,content_id)
);
alter table public.continue_preferences enable row level security;
revoke all on public.continue_preferences from public, anon;
grant select,insert,update,delete on public.continue_preferences to authenticated;
drop policy if exists continue_preferences_own on public.continue_preferences;
create policy continue_preferences_own on public.continue_preferences to authenticated
 using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
drop trigger if exists continue_preferences_updated_at on public.continue_preferences;
create trigger continue_preferences_updated_at before update on public.continue_preferences
 for each row execute function public.set_updated_at();

create or replace function public.sync_continue_preferences(p_items jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); n integer:=0; r record;
begin
 if uid is null then raise exception 'not authenticated' using errcode='28000'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'p_items must be an array'; end if;
 if jsonb_array_length(p_items)>200 then raise exception 'too many items'; end if;
 for r in select * from jsonb_to_recordset(p_items) as x(source_id text,content_type text,content_id text,is_hidden boolean,client_updated_at timestamptz)
 loop
  if r.source_id is null or length(r.source_id) not between 1 and 64
   or r.content_id is null or length(r.content_id) not between 1 and 64
   or r.content_type is null or r.content_type not in ('movie','series') then continue; end if;
  insert into public.continue_preferences as c(user_id,source_id,content_type,content_id,is_hidden,client_updated_at)
  values(uid,r.source_id,r.content_type,r.content_id,coalesce(r.is_hidden,false),least(coalesce(r.client_updated_at,now()),now()+interval '5 minutes'))
  on conflict(user_id,source_id,content_type,content_id) do update set
   is_hidden=excluded.is_hidden,client_updated_at=excluded.client_updated_at
  where c.client_updated_at < excluded.client_updated_at;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.sync_continue_preferences(jsonb) from public, anon;
grant execute on function public.sync_continue_preferences(jsonb) to authenticated;

-- Recuperação administrativa inclui as preferências; backups antigos continuam válidos.
create or replace function aura_private.snapshot_saves_v3(p_user uuid, p_source text)
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object(
    'favorites', coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from public.favorites f where f.user_id=p_user and f.source_id=p_source), '[]'::jsonb),
    'continue_preferences', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from public.continue_preferences c where c.user_id=p_user and c.source_id=p_source), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from public.watch_history h where h.user_id=p_user and h.source_id=p_source), '[]'::jsonb));
$$;
revoke all on function aura_private.snapshot_saves_v3(uuid,text) from public, anon, authenticated, service_role;

create or replace function aura_private.copy_saves_v3(
  p_from uuid, p_to uuid, p_from_source text, p_to_source text, p_reason text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare run_id uuid; nf integer; nh integer; nc integer; out_result jsonb;
begin
  if p_from is null or p_to is null or p_from=p_to then raise exception 'Escolha dois usuários diferentes.'; end if;
  if p_from_source is null or length(p_from_source) not between 1 and 64 or
     p_to_source is null or length(p_to_source) not between 1 and 64 then raise exception 'source_id inválido.'; end if;
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'Informe o motivo (mínimo 10 caracteres).'; end if;
  if not exists(select 1 from auth.users where id=p_from) or not exists(select 1 from auth.users where id=p_to)
    then raise exception 'Usuário de origem ou destino não existe no Auth.'; end if;
  -- Bloqueia escrita durante a cópia e garante snapshot consistente. Transação curta.
  lock table public.favorites, public.watch_history, public.continue_preferences in share row exclusive mode;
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
  insert into public.continue_preferences as dest(user_id,source_id,content_type,content_id,is_hidden,client_updated_at)
  select p_to,p_to_source,content_type,content_id,is_hidden,client_updated_at from public.continue_preferences
   where user_id=p_from and source_id=p_from_source
  on conflict(user_id,source_id,content_type,content_id) do update set
   is_hidden=excluded.is_hidden,client_updated_at=excluded.client_updated_at
  where dest.client_updated_at < excluded.client_updated_at;
  get diagnostics nc = row_count;
  out_result := jsonb_build_object('recovery_id',run_id,'favorites_copied_or_updated',nf,'history_copied_or_updated',nh,'continue_preferences_copied_or_updated',nc);
  update aura_private.recovery_runs_v3 set result=out_result,target_after=aura_private.snapshot_saves_v3(p_to,p_to_source) where id=run_id;
  return out_result;
end $$;
revoke all on function aura_private.copy_saves_v3(uuid,uuid,text,text,text) from public, anon, authenticated, service_role;

create or replace function aura_private.undo_copy_v3(p_run uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare r aura_private.recovery_runs_v3%rowtype;
begin
  select * into r from aura_private.recovery_runs_v3 where id=p_run for update;
  if not found or r.restored_at is not null then raise exception 'Recuperação inexistente ou já desfeita.'; end if;
  lock table public.favorites, public.watch_history, public.continue_preferences in share row exclusive mode;
  if (case when r.target_after ? 'continue_preferences' then aura_private.snapshot_saves_v3(r.to_user,r.to_source)
    else aura_private.snapshot_saves_v3(r.to_user,r.to_source) - 'continue_preferences' end) is distinct from r.target_after
    then raise exception 'Destino alterado após a cópia. Restauração automática bloqueada para preservar novos saves.'; end if;
  delete from public.favorites where user_id=r.to_user and source_id=r.to_source;
  delete from public.watch_history where user_id=r.to_user and source_id=r.to_source;
  insert into public.favorites select * from jsonb_populate_recordset(null::public.favorites,r.target_before->'favorites');
  insert into public.watch_history select * from jsonb_populate_recordset(null::public.watch_history,r.target_before->'history');
  if r.target_before ? 'continue_preferences' then
    delete from public.continue_preferences where user_id=r.to_user and source_id=r.to_source;
    insert into public.continue_preferences select * from jsonb_populate_recordset(null::public.continue_preferences,r.target_before->'continue_preferences');
  end if;
  update aura_private.recovery_runs_v3 set restored_at=now() where id=p_run;
end $$;
revoke all on function aura_private.undo_copy_v3(uuid) from public, anon, authenticated, service_role;

commit;
