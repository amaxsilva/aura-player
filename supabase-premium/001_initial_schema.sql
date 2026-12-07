-- =====================================================================
-- 001_initial_schema.sql  —  Aura Player (LG webOS)
-- ---------------------------------------------------------------------
-- Como usar: Supabase > SQL Editor > New query > colar tudo > Run.
-- O script é idempotente: pode ser executado de novo sem apagar dados.
-- Não remove tabelas nem registros. Os únicos "drop" são de TRIGGERS e
-- POLICIES com o mesmo nome, para recriá-los na versão atual.
--
-- Modelo de identidade:
--   * Identidade = Supabase Auth (auth.users.id). Não existe tabela users.
--   * Cada TV faz login (e-mail/senha do Supabase) com a MESMA conta.
--   * A chave anon/publishable vai no app; quem autoriza é o RLS.
--   * A service_role NUNCA vai para a TV.
--
-- Identificação de conteúdo (evita colisão entre provedores):
--   source_id    = hash(URL do servidor + usuário do provedor), gerado no app.
--                  Não contém senha nem URL.
--   content_type = movie | episode | live (histórico)
--                  movie | series  | live (favoritos)
--   content_id   = stream_id / series_id / episode id do painel Xtream.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Função genérica de updated_at
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. profiles  (1:1 com auth.users)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (display_name is null or char_length(display_name) <= 80),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Cria o profile automaticamente quando um usuário é criado no Auth.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Usuários que já existiam antes deste script.
insert into public.profiles (id)
select u.id from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 2. devices  (instalações / TVs do usuário)
--    device_key é um UUID aleatório gerado na TV. É só um rótulo:
--    NÃO serve como autorização (quem autoriza é o JWT + RLS).
-- ---------------------------------------------------------------------
create table if not exists public.devices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_key    text not null check (char_length(device_key) between 8 and 64),
  name          text check (name is null or char_length(name) <= 80),
  platform      text not null default 'webos' check (char_length(platform) <= 32),
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint devices_user_device_key_key unique (user_id, device_key)
);

-- ---------------------------------------------------------------------
-- 3. watch_history  (progresso de reprodução — 1 linha por conteúdo)
-- ---------------------------------------------------------------------
create table if not exists public.watch_history (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id          text not null check (char_length(source_id) between 1 and 64),
  content_type       text not null check (content_type in ('movie', 'episode', 'live')),
  content_id         text not null check (char_length(content_id) between 1 and 64),
  series_id          text check (series_id is null or char_length(series_id) <= 64),
  season_number      integer check (season_number is null or season_number >= 0),
  episode_number     integer check (episode_number is null or episode_number >= 0),
  position_seconds   numeric(10,1) not null default 0 check (position_seconds >= 0),
  duration_seconds   numeric(10,1) check (duration_seconds is null or duration_seconds >= 0),
  completed          boolean not null default false,
  title              text check (title is null or char_length(title) <= 300),
  series_title       text check (series_title is null or char_length(series_title) <= 300),
  poster_url         text check (poster_url is null or char_length(poster_url) <= 1000),
  container_ext      text check (container_ext is null or char_length(container_ext) <= 10),
  last_device_id     uuid references public.devices (id) on delete set null,
  client_updated_at  timestamptz not null default now(),   -- relógio da TV (usado no conflito)
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),   -- relógio do servidor
  constraint watch_history_unique_content unique (user_id, source_id, content_type, content_id),
  constraint watch_history_episode_needs_series check (content_type <> 'episode' or series_id is not null)
);

-- ---------------------------------------------------------------------
-- 4. favorites  (soft delete: is_deleted = true é um "tombstone",
--    necessário para que a remoção também sincronize entre as TVs)
-- ---------------------------------------------------------------------
create table if not exists public.favorites (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id          text not null check (char_length(source_id) between 1 and 64),
  content_type       text not null check (content_type in ('movie', 'series', 'live')),
  content_id         text not null check (char_length(content_id) between 1 and 64),
  title              text check (title is null or char_length(title) <= 300),
  poster_url         text check (poster_url is null or char_length(poster_url) <= 1000),
  container_ext      text check (container_ext is null or char_length(container_ext) <= 10),
  is_deleted         boolean not null default false,
  client_updated_at  timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint favorites_unique_content unique (user_id, source_id, content_type, content_id)
);

-- ---------------------------------------------------------------------
-- 5. Triggers de updated_at
-- ---------------------------------------------------------------------
drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_devices_updated_at on public.devices;
create trigger trg_devices_updated_at before update on public.devices
  for each row execute function public.set_updated_at();

drop trigger if exists trg_watch_history_updated_at on public.watch_history;
create trigger trg_watch_history_updated_at before update on public.watch_history
  for each row execute function public.set_updated_at();

drop trigger if exists trg_favorites_updated_at on public.favorites;
create trigger trg_favorites_updated_at before update on public.favorites
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 6. Índices (as constraints UNIQUE já criam índice para o upsert)
-- ---------------------------------------------------------------------
create index if not exists idx_watch_history_user_source_recent
  on public.watch_history (user_id, source_id, client_updated_at desc);
create index if not exists idx_watch_history_user_series
  on public.watch_history (user_id, source_id, series_id)
  where series_id is not null;
create index if not exists idx_favorites_user_source_recent
  on public.favorites (user_id, source_id, client_updated_at desc);
create index if not exists idx_devices_user
  on public.devices (user_id);
create index if not exists idx_watch_history_last_device
  on public.watch_history (last_device_id);

-- ---------------------------------------------------------------------
-- 7. RLS — cada usuário só enxerga e altera as próprias linhas.
--    "with check" impede que alguém troque o user_id para outro dono.
-- ---------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.devices       enable row level security;
alter table public.watch_history enable row level security;
alter table public.favorites     enable row level security;

-- profiles: ler e atualizar o próprio. Insert via trigger; delete via cascade.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- devices / watch_history / favorites: CRUD somente do próprio usuário.
drop policy if exists devices_select_own on public.devices;
create policy devices_select_own on public.devices
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists devices_insert_own on public.devices;
create policy devices_insert_own on public.devices
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists devices_update_own on public.devices;
create policy devices_update_own on public.devices
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists devices_delete_own on public.devices;
create policy devices_delete_own on public.devices
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists watch_history_select_own on public.watch_history;
create policy watch_history_select_own on public.watch_history
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists watch_history_insert_own on public.watch_history;
create policy watch_history_insert_own on public.watch_history
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists watch_history_update_own on public.watch_history;
create policy watch_history_update_own on public.watch_history
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists watch_history_delete_own on public.watch_history;
create policy watch_history_delete_own on public.watch_history
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists favorites_select_own on public.favorites;
create policy favorites_select_own on public.favorites
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists favorites_insert_own on public.favorites;
create policy favorites_insert_own on public.favorites
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists favorites_update_own on public.favorites;
create policy favorites_update_own on public.favorites
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists favorites_delete_own on public.favorites;
create policy favorites_delete_own on public.favorites
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------
-- 8. Permissões de tabela: anônimo não acessa nada.
-- ---------------------------------------------------------------------
revoke all on public.profiles, public.devices, public.watch_history, public.favorites from anon;
grant select, update                 on public.profiles      to authenticated;
grant select, insert, update, delete on public.devices       to authenticated;
grant select, insert, update, delete on public.watch_history to authenticated;
grant select, insert, update, delete on public.favorites     to authenticated;

-- ---------------------------------------------------------------------
-- 9. Funções de sincronização em lote (SECURITY INVOKER => RLS vale)
--
-- Regra de conflito: "última escrita vence" pelo client_updated_at,
-- mas só atualiza se o registro recebido for MAIS NOVO que o salvo.
--   * Reenvio do mesmo registro (retentativa) não altera nada.
--   * Gravação atrasada de uma TV que estava offline não sobrescreve
--     progresso mais recente de outra TV.
--   * O carimbo vindo da TV é limitado a now() + 5 min, para que uma
--     TV com relógio adiantado não "vença" para sempre.
-- Itens inválidos são ignorados (não derrubam o lote inteiro).
-- ---------------------------------------------------------------------
create or replace function public.sync_watch_history(p_items jsonb, p_device_key text default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_device uuid;
  v_count  integer := 0;
  r        record;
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

  for r in
    select * from jsonb_to_recordset(p_items) as x(
      source_id text, content_type text, content_id text, series_id text,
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

    insert into public.watch_history as w (
      user_id, source_id, content_type, content_id, series_id,
      season_number, episode_number, position_seconds, duration_seconds,
      completed, title, series_title, poster_url, container_ext,
      last_device_id, client_updated_at)
    values (
      v_uid, r.source_id, r.content_type, r.content_id, left(r.series_id, 64),
      greatest(r.season_number, 0), greatest(r.episode_number, 0),
      greatest(coalesce(r.position_seconds, 0), 0),
      case when r.duration_seconds is null then null else greatest(r.duration_seconds, 0) end,
      coalesce(r.completed, false),
      left(r.title, 300), left(r.series_title, 300), left(r.poster_url, 1000), left(r.container_ext, 10),
      v_device,
      least(coalesce(r.client_updated_at, now()), now() + interval '5 minutes'))
    on conflict (user_id, source_id, content_type, content_id) do update set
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
  v_uid   uuid := auth.uid();
  v_count integer := 0;
  r       record;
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

  for r in
    select * from jsonb_to_recordset(p_items) as x(
      source_id text, content_type text, content_id text,
      title text, poster_url text, container_ext text,
      is_deleted boolean, client_updated_at timestamptz)
  loop
    if r.source_id is null or r.content_id is null
       or r.content_type is null or r.content_type not in ('movie', 'series', 'live')
       or char_length(r.source_id) > 64 or char_length(r.content_id) > 64 then
      continue;
    end if;

    insert into public.favorites as f (
      user_id, source_id, content_type, content_id, title, poster_url,
      container_ext, is_deleted, client_updated_at)
    values (
      v_uid, r.source_id, r.content_type, r.content_id,
      left(r.title, 300), left(r.poster_url, 1000), left(r.container_ext, 10),
      coalesce(r.is_deleted, false),
      least(coalesce(r.client_updated_at, now()), now() + interval '5 minutes'))
    on conflict (user_id, source_id, content_type, content_id) do update set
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

-- handle_new_user só deve rodar pelo trigger.
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- =====================================================================
-- Fim. Validação sugerida (rodar no SQL Editor depois):
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public'
--      and tablename in ('profiles','devices','watch_history','favorites');
--   -> rowsecurity deve ser true nas 4.
-- =====================================================================
