-- =====================================================================
-- 004_perfis_premium.sql — Aura Player: perfis de exibição do Premium
-- ---------------------------------------------------------------------
-- NÃO foi aplicado automaticamente. Rode manualmente no SQL Editor do
-- projeto Supabase dedicado "Aura Player", DEPOIS de 001, 002 e 003,
-- somente com aprovação do dono.
--
-- Modelo:
--   * Até 3 perfis de exibição por Conta Aura Premium (quem está
--     assistindo), cada um com favoritos e progresso próprios.
--   * NÃO são perfis de serviço: a credencial do serviço continua só
--     na TV e nunca entra neste banco.
--   * Os dados que já existiam viram o perfil padrão "Principal"
--     (backfill abaixo), sem apagar nada.
--   * Limite de 3 e Premium ativo impostos no servidor (trigger + RLS),
--     não só no app.
--   * Sem esta migração, o app degrada: perfis funcionam nesta TV e o
--     sync dos demais perfis aguarda, sem misturar com o Principal.
--
-- Idempotente: pode rodar de novo sem apagar dados. Os únicos "drop"
-- são de triggers/policies/constraints com o mesmo nome, recriados
-- em seguida na versão atual.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. viewer_profiles (perfis de exibição da conta)
-- ---------------------------------------------------------------------
create table if not exists public.viewer_profiles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null default 'Principal' check (char_length(name) between 1 and 30),
  color       text not null default '#3ee0c5' check (char_length(color) <= 16),
  is_default  boolean not null default false,
  sort_order  integer not null default 0 check (sort_order between 0 and 2),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- No máximo um perfil padrão por conta.
create unique index if not exists viewer_profiles_one_default
  on public.viewer_profiles (user_id) where is_default;
create index if not exists idx_viewer_profiles_user
  on public.viewer_profiles (user_id, sort_order, created_at);

drop trigger if exists trg_viewer_profiles_updated_at on public.viewer_profiles;
create trigger trg_viewer_profiles_updated_at before update on public.viewer_profiles
  for each row execute function public.set_updated_at();

-- Limite de 3 perfis por conta, imposto no servidor.
create or replace function public.enforce_viewer_profile_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serializa criações simultâneas da mesma conta (duas TVs ao mesmo tempo).
  perform pg_advisory_xact_lock(hashtext('viewer_profiles:' || new.user_id::text));
  if (select count(*) from public.viewer_profiles where user_id = new.user_id) >= 3 then
    raise exception 'viewer profile limit reached (max 3)' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_viewer_profile_limit() from public, anon, authenticated;

drop trigger if exists trg_viewer_profiles_limit on public.viewer_profiles;
create trigger trg_viewer_profiles_limit before insert on public.viewer_profiles
  for each row execute function public.enforce_viewer_profile_limit();

-- ---------------------------------------------------------------------
-- 2. Perfil padrão para quem já tem conta + backfill dos dados atuais
-- ---------------------------------------------------------------------
insert into public.viewer_profiles (user_id, name, color, is_default, sort_order)
select u.id, 'Principal', '#3ee0c5', true, 0
  from auth.users u
 where not exists (select 1 from public.viewer_profiles vp where vp.user_id = u.id);

-- Usuários novos também nascem com o perfil Principal.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  insert into public.viewer_profiles (user_id, name, color, is_default, sort_order)
  values (new.id, 'Principal', '#3ee0c5', true, 0)
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. profile_id em watch_history e favorites
--    Excluir um perfil apaga os dados dele na nuvem (cascade), como a
--    tela de exclusão avisa. Os outros perfis não são afetados.
-- ---------------------------------------------------------------------
alter table public.watch_history
  add column if not exists profile_id uuid references public.viewer_profiles (id) on delete cascade;
alter table public.favorites
  add column if not exists profile_id uuid references public.viewer_profiles (id) on delete cascade;

update public.watch_history w
   set profile_id = vp.id
  from public.viewer_profiles vp
 where vp.user_id = w.user_id and vp.is_default and w.profile_id is null;

update public.favorites f
   set profile_id = vp.id
  from public.viewer_profiles vp
 where vp.user_id = f.user_id and vp.is_default and f.profile_id is null;

-- Unicidade passa a ser por perfil (mesmo título em perfis diferentes
-- são registros diferentes).
alter table public.watch_history drop constraint if exists watch_history_unique_content;
alter table public.favorites     drop constraint if exists favorites_unique_content;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'watch_history_unique_profile_content') then
    alter table public.watch_history
      add constraint watch_history_unique_profile_content
      unique (user_id, profile_id, source_id, content_type, content_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'favorites_unique_profile_content') then
    alter table public.favorites
      add constraint favorites_unique_profile_content
      unique (user_id, profile_id, source_id, content_type, content_id);
  end if;
end;
$$;

create index if not exists idx_watch_history_user_profile_recent
  on public.watch_history (user_id, profile_id, source_id, client_updated_at desc);
create index if not exists idx_favorites_user_profile_recent
  on public.favorites (user_id, profile_id, source_id, client_updated_at desc);

-- ---------------------------------------------------------------------
-- 4. RLS: próprio usuário E Premium ativo (mesma regra do 002).
--    Sem Premium, a nuvem não responde; os perfis locais da TV ficam.
-- ---------------------------------------------------------------------
alter table public.viewer_profiles enable row level security;

drop policy if exists viewer_profiles_select_own on public.viewer_profiles;
create policy viewer_profiles_select_own on public.viewer_profiles
  for select to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists viewer_profiles_insert_own on public.viewer_profiles;
create policy viewer_profiles_insert_own on public.viewer_profiles
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists viewer_profiles_update_own on public.viewer_profiles;
create policy viewer_profiles_update_own on public.viewer_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement())
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists viewer_profiles_delete_own on public.viewer_profiles;
create policy viewer_profiles_delete_own on public.viewer_profiles
  for delete to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement() and not is_default);

revoke all on public.viewer_profiles from anon;
grant select, insert, update, delete on public.viewer_profiles to authenticated;

-- ---------------------------------------------------------------------
-- 5. RPCs de sync cientes de perfil.
--    profile_id ausente/inválido cai no perfil padrão (compatível com
--    versões antigas do app). SECURITY INVOKER: o RLS continua valendo.
-- ---------------------------------------------------------------------
create or replace function public.default_viewer_profile_id(p_user_id uuid default auth.uid())
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select vp.id from public.viewer_profiles vp
   where vp.user_id = p_user_id and vp.is_default
   limit 1;
$$;
revoke all on function public.default_viewer_profile_id(uuid) from public, anon;
grant execute on function public.default_viewer_profile_id(uuid) to authenticated;

create or replace function public.sync_watch_history(p_items jsonb, p_device_key text default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_device  uuid;
  v_default uuid;
  v_profile uuid;
  v_count   integer := 0;
  r         record;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a json array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'too many items (max 200)' using errcode = '22023';
  end if;

  if p_device_key is not null then
    select d.id into v_device from public.devices d
     where d.user_id = v_uid and d.device_key = p_device_key;
  end if;
  v_default := public.default_viewer_profile_id(v_uid);

  for r in
    select * from jsonb_to_recordset(p_items) as x(
      profile_id uuid, source_id text, content_type text, content_id text, series_id text,
      season_number integer, episode_number integer,
      position_seconds numeric, duration_seconds numeric, completed boolean,
      title text, series_title text, poster_url text, container_ext text,
      client_updated_at timestamptz)
  loop
    if r.source_id is null or r.content_id is null
       or r.content_type is null or r.content_type not in ('movie', 'episode', 'live')
       or (r.content_type = 'episode' and r.series_id is null)
       or char_length(r.source_id) > 64 or char_length(r.content_id) > 64 then
      continue;
    end if;

    -- Só aceita perfil da própria conta; senão, perfil padrão.
    select vp.id into v_profile from public.viewer_profiles vp
     where vp.id = r.profile_id and vp.user_id = v_uid;
    v_profile := coalesce(v_profile, v_default);

    insert into public.watch_history as w (
      user_id, profile_id, source_id, content_type, content_id, series_id,
      season_number, episode_number, position_seconds, duration_seconds,
      completed, title, series_title, poster_url, container_ext,
      last_device_id, client_updated_at)
    values (
      v_uid, v_profile, r.source_id, r.content_type, r.content_id, left(r.series_id, 64),
      greatest(r.season_number, 0), greatest(r.episode_number, 0),
      greatest(coalesce(r.position_seconds, 0), 0),
      case when r.duration_seconds is null then null else greatest(r.duration_seconds, 0) end,
      coalesce(r.completed, false),
      left(r.title, 300), left(r.series_title, 300), left(r.poster_url, 1000), left(r.container_ext, 10),
      v_device,
      least(coalesce(r.client_updated_at, now()), now() + interval '5 minutes'))
    on conflict (user_id, profile_id, source_id, content_type, content_id) do update set
      series_id         = excluded.series_id,
      season_number     = excluded.season_number,
      episode_number    = excluded.episode_number,
      position_seconds  = excluded.position_seconds,
      duration_seconds  = coalesce(excluded.duration_seconds, w.duration_seconds),
      completed         = excluded.completed,
      title             = coalesce(excluded.title, w.title),
      series_title      = coalesce(excluded.series_title, w.series_title),
      poster_url        = coalesce(excluded.poster_url, w.poster_url),
      container_ext     = coalesce(excluded.container_ext, w.container_ext),
      last_device_id    = coalesce(excluded.last_device_id, w.last_device_id),
      client_updated_at = excluded.client_updated_at
    where w.client_updated_at < excluded.client_updated_at;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.sync_favorites(p_items jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_default uuid;
  v_profile uuid;
  v_count   integer := 0;
  r         record;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a json array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'too many items (max 200)' using errcode = '22023';
  end if;

  v_default := public.default_viewer_profile_id(v_uid);

  for r in
    select * from jsonb_to_recordset(p_items) as x(
      profile_id uuid, source_id text, content_type text, content_id text,
      title text, poster_url text, container_ext text,
      is_deleted boolean, client_updated_at timestamptz)
  loop
    if r.source_id is null or r.content_id is null
       or r.content_type is null or r.content_type not in ('movie', 'series', 'live')
       or char_length(r.source_id) > 64 or char_length(r.content_id) > 64 then
      continue;
    end if;

    select vp.id into v_profile from public.viewer_profiles vp
     where vp.id = r.profile_id and vp.user_id = v_uid;
    v_profile := coalesce(v_profile, v_default);

    insert into public.favorites as f (
      user_id, profile_id, source_id, content_type, content_id, title, poster_url,
      container_ext, is_deleted, client_updated_at)
    values (
      v_uid, v_profile, r.source_id, r.content_type, r.content_id,
      left(r.title, 300), left(r.poster_url, 1000), left(r.container_ext, 10),
      coalesce(r.is_deleted, false),
      least(coalesce(r.client_updated_at, now()), now() + interval '5 minutes'))
    on conflict (user_id, profile_id, source_id, content_type, content_id) do update set
      title             = coalesce(excluded.title, f.title),
      poster_url        = coalesce(excluded.poster_url, f.poster_url),
      container_ext     = coalesce(excluded.container_ext, f.container_ext),
      is_deleted        = excluded.is_deleted,
      client_updated_at = excluded.client_updated_at
    where f.client_updated_at < excluded.client_updated_at;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.sync_watch_history(jsonb, text) from public, anon;
revoke all on function public.sync_favorites(jsonb) from public, anon;
grant execute on function public.sync_watch_history(jsonb, text) to authenticated;
grant execute on function public.sync_favorites(jsonb) to authenticated;

-- =====================================================================
-- Validação sugerida depois de aplicar (SQL Editor):
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public' and tablename = 'viewer_profiles';
--   -> rowsecurity = true.
--   select count(*) from public.watch_history where profile_id is null;
--   select count(*) from public.favorites     where profile_id is null;
--   -> 0 nos dois (backfill para o perfil Principal).
-- =====================================================================
