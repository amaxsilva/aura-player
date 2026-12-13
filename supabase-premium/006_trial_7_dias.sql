-- =====================================================================
-- 006_trial_7_dias.sql — Aura Player: teste gratuito de 7 dias
-- ---------------------------------------------------------------------
-- NÃO aplicado automaticamente. Rode manualmente no SQL Editor do
-- projeto Supabase "Aura Player", DEPOIS de 001–005, com aprovação do
-- dono. Enquanto esta migration não for aplicada, o app detecta a
-- ausência da função (404) e continua funcionando como hoje (sem
-- bloqueio) — ou seja: aplique ANTES de distribuir a versão com trial.
--
-- Como funciona:
--   * Usuário novo ganha 7 dias completos a partir do PRIMEIRO registro
--     no servidor. O início fica gravado aqui, não no aparelho:
--     desinstalar e reinstalar não reinicia o teste.
--   * O teste é amarrado à conta Aura (quando logado) E/OU ao
--     identificador estável do aparelho (hash; no Android é o
--     ANDROID_ID, que sobrevive à reinstalação). Vale sempre o teste
--     que começou primeiro: trocar de conta no mesmo aparelho, ou de
--     aparelho na mesma conta, não ganha 7 dias novos.
--   * Quem tem Premium ativo não consome teste.
--   * Acabou o prazo sem Premium: o app para na tela de ativação, sem
--     apagar configurações/dados. Pagou: 12 meses de Premium (fluxo
--     atual do painel/código).
--
-- Também cria admin_generate_activation_code(): o dono (public.admins)
-- gera código de ativação pelo painel, sem SQL manual. O banco guarda
-- só o hash; o código em claro é retornado uma única vez.
--
-- Idempotente: pode rodar de novo sem apagar dados.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Registro do teste (uma linha por conta e/ou aparelho)
-- ---------------------------------------------------------------------
create table if not exists public.trial_grants (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid unique references auth.users (id) on delete set null,
  device_hash text unique check (device_hash is null or char_length(device_hash) = 64),
  platform    text check (platform is null or char_length(platform) <= 32),
  started_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  last_seen_at timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  check (user_id is not null or device_hash is not null)
);
create index if not exists idx_trial_grants_device on public.trial_grants (device_hash);
create index if not exists idx_trial_grants_user on public.trial_grants (user_id);

alter table public.trial_grants enable row level security;
revoke all on public.trial_grants from anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Começar/consultar o teste. O servidor é a autoridade: o app só
--    pergunta "quanto falta?" e obedece. p_device_id é o identificador
--    estável do aparelho (o banco guarda só o SHA-256 dele).
-- ---------------------------------------------------------------------
create or replace function public.start_or_get_trial(p_device_id text, p_platform text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_device_hash text;
  v_grant public.trial_grants%rowtype;
  v_premium boolean := false;
  v_premium_until timestamptz;
begin
  if p_device_id is null or char_length(btrim(p_device_id)) < 8
     or char_length(p_device_id) > 256 then
    raise exception 'invalid device' using errcode = '22023';
  end if;
  v_device_hash := encode(sha256(convert_to(btrim(p_device_id), 'UTF8')), 'hex');

  -- Premium ativo: não consome nem depende de teste.
  if v_uid is not null then
    select s.expires_at into v_premium_until
      from public.subscriptions s
     where s.user_id = v_uid and s.status = 'active'
       and s.starts_at <= now()
       and (s.expires_at is null or s.expires_at > now())
     order by s.expires_at desc nulls first
     limit 1;
    v_premium := found;
  end if;
  if v_premium then
    return jsonb_build_object(
      'premium_active', true, 'premium_until', v_premium_until,
      'trial_active', false, 'started_at', null, 'expires_at', null,
      'server_now', now(), 'days_left', null);
  end if;

  -- Teste existente da conta OU do aparelho: vale o que começou primeiro.
  select * into v_grant
    from public.trial_grants t
   where (v_uid is not null and t.user_id = v_uid)
      or t.device_hash = v_device_hash
   order by t.started_at asc
   limit 1
   for update;

  if not found then
    insert into public.trial_grants (user_id, device_hash, platform, started_at, expires_at)
    values (v_uid, v_device_hash, left(coalesce(p_platform, ''), 32), now(), now() + interval '7 days')
    on conflict do nothing
    returning * into v_grant;
    if v_grant.id is null then
      -- Corrida entre dois aparelhos/contas: relê o registro vencedor.
      select * into v_grant
        from public.trial_grants t
       where (v_uid is not null and t.user_id = v_uid)
          or t.device_hash = v_device_hash
       order by t.started_at asc
       limit 1;
    end if;
  else
    -- Amarra conta e aparelho ao mesmo teste (sem reiniciar o prazo).
    update public.trial_grants t
       set user_id = coalesce(t.user_id, v_uid),
           device_hash = coalesce(t.device_hash, v_device_hash),
           last_seen_at = now()
     where t.id = v_grant.id
       and ((t.user_id is null and v_uid is not null)
         or t.device_hash is null
         or t.last_seen_at < now() - interval '1 hour')
    returning * into v_grant;
    if v_grant.id is null then
      select * into v_grant from public.trial_grants t
       where (v_uid is not null and t.user_id = v_uid)
          or t.device_hash = v_device_hash
       order by t.started_at asc limit 1;
    end if;
  end if;

  -- Espelha o mesmo teste para a outra ponta (conta ou aparelho novo
  -- que acabou de usar este teste), com as MESMAS datas: assim, sair
  -- da conta nesse aparelho, ou entrar com outra conta nele, também
  -- não gera 7 dias novos.
  if v_uid is not null then
    insert into public.trial_grants (user_id, device_hash, platform, started_at, expires_at)
    values (v_uid, null, left(coalesce(p_platform, ''), 32), v_grant.started_at, v_grant.expires_at)
    on conflict do nothing;
  end if;
  insert into public.trial_grants (user_id, device_hash, platform, started_at, expires_at)
  values (null, v_device_hash, left(coalesce(p_platform, ''), 32), v_grant.started_at, v_grant.expires_at)
  on conflict do nothing;

  return jsonb_build_object(
    'premium_active', false, 'premium_until', null,
    'trial_active', v_grant.expires_at > now(),
    'started_at', v_grant.started_at,
    'expires_at', v_grant.expires_at,
    'server_now', now(),
    'days_left', greatest(0, ceil(extract(epoch from (v_grant.expires_at - now())) / 86400))::int);
end;
$$;

revoke all on function public.start_or_get_trial(text, text) from public;
grant execute on function public.start_or_get_trial(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Gerar código de ativação pelo painel (só admin). Retorna o código
--    em claro UMA vez; no banco fica só o hash (activation_codes, 002).
-- ---------------------------------------------------------------------
create or replace function public.admin_generate_activation_code(
  p_duration_days integer default 365,
  p_code_expires_days integer default 90,
  p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raw text;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'not admin' using errcode = '42501';
  end if;
  if p_duration_days is null or p_duration_days < 1 or p_duration_days > 3650 then
    raise exception 'invalid duration' using errcode = '22023';
  end if;

  -- 20 caracteres hexadecimais aleatórios, formatados em 4 blocos.
  v_raw := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20));
  v_code := substr(v_raw, 1, 5) || '-' || substr(v_raw, 6, 5) || '-'
         || substr(v_raw, 11, 5) || '-' || substr(v_raw, 16, 5);

  insert into public.activation_codes (code_hash, plan, duration_days, expires_at, note)
  values (
    encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'),
    'premium',
    p_duration_days,
    case when p_code_expires_days is null or p_code_expires_days <= 0
         then null else now() + make_interval(days => p_code_expires_days) end,
    left(coalesce(p_note, 'gerado no painel'), 200));

  return jsonb_build_object(
    'code', v_code,
    'duration_days', p_duration_days,
    'code_expires_at', case when p_code_expires_days is null or p_code_expires_days <= 0
                            then null else now() + make_interval(days => p_code_expires_days) end);
end;
$$;

revoke all on function public.admin_generate_activation_code(integer, integer, text) from public, anon;
grant execute on function public.admin_generate_activation_code(integer, integer, text) to authenticated;
