-- =====================================================================
-- 002_premium_entitlements.sql — Aura Player: plano Local x Premium
-- ---------------------------------------------------------------------
-- NÃO foi aplicado automaticamente. Rode manualmente no SQL Editor do
-- projeto Supabase escolhido, DEPOIS do 001_initial_schema.sql.
--
-- Modelo:
--   * Local (grátis): o app não chama o Supabase; dados só na TV.
--   * Premium (pago): sincronização liberada somente com assinatura
--     ativa. A verificação é no servidor: RPC my_entitlement() para a
--     interface e RLS nas tabelas de sync exigindo entitlement ativo.
--   * Ativação por código de uso único: o banco guarda só o HASH
--     (SHA-256) do código normalizado (maiúsculas, sem separadores).
--   * Cobrança (Pix, checkout, webOS Pay) NÃO está integrada aqui.
--     Na loja da LG, billing precisa seguir as regras da LG; não use
--     código de ativação para contornar o billing da loja sem validar
--     os termos vigentes no Seller Lounge.
--
-- IMPORTANTE: ao aplicar, usuários existentes perdem a sincronização
-- até receberem uma assinatura (inclusive o dono). Conceda a sua com o
-- exemplo no fim deste arquivo.
--
-- Recomendação: para comercializar, use um projeto Supabase dedicado
-- (não o pessoal) e troque SUPABASE_URL/ANON_KEY no app.js.
-- Idempotente: pode rodar de novo sem apagar dados.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Assinaturas (entitlements)
-- ---------------------------------------------------------------------
create table if not exists public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  plan        text not null default 'premium' check (char_length(plan) <= 32),
  status      text not null default 'active' check (status in ('active', 'canceled', 'expired')),
  source      text check (source is null or char_length(source) <= 64),
  starts_at   timestamptz not null default now(),
  expires_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_subscriptions_user_active
  on public.subscriptions (user_id, status, expires_at);

drop trigger if exists trg_subscriptions_updated_at on public.subscriptions;
create trigger trg_subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 2. Códigos de ativação (só hash; uso único; com expiração do código)
-- ---------------------------------------------------------------------
create table if not exists public.activation_codes (
  id            uuid primary key default gen_random_uuid(),
  code_hash     text not null unique check (char_length(code_hash) = 64),
  plan          text not null default 'premium' check (char_length(plan) <= 32),
  duration_days integer not null default 365 check (duration_days between 1 and 3650),
  expires_at    timestamptz,
  redeemed_by   uuid references auth.users (id) on delete set null,
  redeemed_at   timestamptz,
  note          text check (note is null or char_length(note) <= 200),
  created_at    timestamptz not null default now()
);

-- Tentativas de resgate (rate limit simples contra força bruta).
create table if not exists public.activation_attempts (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists idx_activation_attempts_user_time
  on public.activation_attempts (user_id, attempted_at desc);

alter table public.subscriptions       enable row level security;
alter table public.activation_codes    enable row level security;
alter table public.activation_attempts enable row level security;

-- Assinatura: usuário só lê a própria. Escrita só via RPC/dono (SQL).
drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own on public.subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

-- Códigos e tentativas: nenhuma policy para authenticated/anon.
-- Acesso somente pelas funções SECURITY DEFINER abaixo e pelo dono.
revoke all on public.subscriptions, public.activation_codes, public.activation_attempts from anon;
revoke all on public.activation_codes, public.activation_attempts from authenticated;
grant select on public.subscriptions to authenticated;

-- ---------------------------------------------------------------------
-- 3. Verificação de entitlement (servidor é a autoridade)
-- ---------------------------------------------------------------------
create or replace function public.has_active_entitlement(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null and exists (
    select 1 from public.subscriptions s
     where s.user_id = p_user_id
       and s.status = 'active'
       and s.starts_at <= now()
       and (s.expires_at is null or s.expires_at > now())
  );
$$;

create or replace function public.my_entitlement()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sub record;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select s.plan, s.expires_at into v_sub
    from public.subscriptions s
   where s.user_id = v_uid
     and s.status = 'active'
     and s.starts_at <= now()
     and (s.expires_at is null or s.expires_at > now())
   order by s.expires_at desc nulls first
   limit 1;
  if not found then
    return jsonb_build_object('active', false, 'plan', 'local', 'expires_at', null);
  end if;
  return jsonb_build_object('active', true, 'plan', v_sub.plan, 'expires_at', v_sub.expires_at);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Resgate de código de ativação (uso único, estende se já ativo)
-- ---------------------------------------------------------------------
create or replace function public.redeem_activation_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_norm  text;
  v_hash  text;
  v_code  record;
  v_until timestamptz;
  v_tries integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  delete from public.activation_attempts
   where user_id = v_uid and attempted_at < now() - interval '1 day';
  select count(*) into v_tries from public.activation_attempts
   where user_id = v_uid and attempted_at > now() - interval '1 hour';
  if v_tries >= 10 then
    raise exception 'too many attempts, try again later' using errcode = '54000';
  end if;
  insert into public.activation_attempts (user_id) values (v_uid);

  v_norm := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  if char_length(v_norm) < 12 then
    raise exception 'invalid code' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(v_norm, 'UTF8')), 'hex');

  select * into v_code from public.activation_codes
   where code_hash = v_hash
   for update;
  if not found or v_code.redeemed_at is not null
     or (v_code.expires_at is not null and v_code.expires_at <= now()) then
    raise exception 'invalid code' using errcode = '22023';
  end if;

  -- Já tem Premium sem expiração: não consome o código.
  if exists (select 1 from public.subscriptions s
              where s.user_id = v_uid and s.status = 'active' and s.expires_at is null) then
    raise exception 'already premium without expiration' using errcode = '22023';
  end if;

  -- Estende a partir do fim da assinatura ativa atual, se houver.
  select max(s.expires_at) into v_until
    from public.subscriptions s
   where s.user_id = v_uid and s.status = 'active'
     and (s.expires_at is null or s.expires_at > now());
  if v_until is null then
    v_until := now() + make_interval(days => v_code.duration_days);
    insert into public.subscriptions (user_id, plan, status, source, expires_at)
    values (v_uid, v_code.plan, 'active', 'activation_code', v_until);
  else
    v_until := v_until + make_interval(days => v_code.duration_days);
    update public.subscriptions
       set expires_at = v_until, source = 'activation_code'
     where id = (
       select s.id from public.subscriptions s
        where s.user_id = v_uid and s.status = 'active'
          and (s.expires_at is null or s.expires_at > now())
        order by s.expires_at desc nulls first limit 1);
  end if;

  update public.activation_codes
     set redeemed_by = v_uid, redeemed_at = now()
   where id = v_code.id;

  return jsonb_build_object('active', true, 'plan', v_code.plan, 'expires_at', v_until);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Exclusão da própria conta (cascade apaga profile/dados/assinatura)
-- ---------------------------------------------------------------------
create or replace function public.delete_my_account()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  delete from auth.users where id = v_uid;
  return true;
end;
$$;

revoke all on function public.has_active_entitlement(uuid) from public, anon;
revoke all on function public.my_entitlement() from public, anon;
revoke all on function public.redeem_activation_code(text) from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.has_active_entitlement(uuid) to authenticated;
grant execute on function public.my_entitlement() to authenticated;
grant execute on function public.redeem_activation_code(text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------
-- 6. RLS das tabelas de sync: próprio usuário E Premium ativo.
--    Sem entitlement, select/insert/update/delete são negados pelo
--    servidor mesmo que o cliente tente (as RPCs sync_* são
--    SECURITY INVOKER, então o RLS vale para elas também).
-- ---------------------------------------------------------------------
drop policy if exists devices_select_own on public.devices;
create policy devices_select_own on public.devices
  for select to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists devices_insert_own on public.devices;
create policy devices_insert_own on public.devices
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists devices_update_own on public.devices;
create policy devices_update_own on public.devices
  for update to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement())
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists devices_delete_own on public.devices;
create policy devices_delete_own on public.devices
  for delete to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());

drop policy if exists watch_history_select_own on public.watch_history;
create policy watch_history_select_own on public.watch_history
  for select to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists watch_history_insert_own on public.watch_history;
create policy watch_history_insert_own on public.watch_history
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists watch_history_update_own on public.watch_history;
create policy watch_history_update_own on public.watch_history
  for update to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement())
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists watch_history_delete_own on public.watch_history;
create policy watch_history_delete_own on public.watch_history
  for delete to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());

drop policy if exists favorites_select_own on public.favorites;
create policy favorites_select_own on public.favorites
  for select to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists favorites_insert_own on public.favorites;
create policy favorites_insert_own on public.favorites
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists favorites_update_own on public.favorites;
create policy favorites_update_own on public.favorites
  for update to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement())
  with check ((select auth.uid()) = user_id and public.has_active_entitlement());
drop policy if exists favorites_delete_own on public.favorites;
create policy favorites_delete_own on public.favorites
  for delete to authenticated
  using ((select auth.uid()) = user_id and public.has_active_entitlement());

-- =====================================================================
-- Uso pelo dono (rodar manualmente no SQL Editor, ajustando valores):
--
-- 1) Conceder Premium direto para um e-mail (ex.: você mesmo):
--    insert into public.subscriptions (user_id, plan, status, source, expires_at)
--    select id, 'premium', 'active', 'manual', now() + interval '365 days'
--      from auth.users where email = 'SEU-EMAIL-AQUI';
--
-- 2) Gerar um código de ativação para entregar ao cliente:
--    - Gere um código longo e aleatório fora do banco, ex.:
--        openssl rand -hex 10   ->  20 caracteres hexadecimais
--      Entregue ao cliente formatado como quiser (hífens são ignorados).
--    - Guarde só o hash (troque CODIGO-GERADO pelo código, sem hífens):
--    insert into public.activation_codes (code_hash, plan, duration_days, expires_at, note)
--    values (encode(sha256(convert_to(upper(regexp_replace('CODIGO-GERADO','[^A-Za-z0-9]','','g')),'UTF8')),'hex'),
--            'premium', 365, now() + interval '90 days', 'venda manual');
--
-- 3) Revogar um Premium:
--    update public.subscriptions set status = 'canceled'
--     where user_id = (select id from auth.users where email = 'EMAIL-DO-CLIENTE');
--
-- Validação sugerida depois de aplicar:
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public'
--      and tablename in ('subscriptions','activation_codes','activation_attempts');
--   -> rowsecurity deve ser true nas 3.
-- =====================================================================
