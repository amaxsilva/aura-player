-- =====================================================================
-- 003_admin_painel.sql — Aura Player: painel do dono (clientes Premium)
-- ---------------------------------------------------------------------
-- NÃO foi aplicado automaticamente. Rode manualmente no SQL Editor do
-- projeto Supabase escolhido, DEPOIS de 001_initial_schema.sql e
-- 002_premium_entitlements.sql.
--
-- O que este arquivo cria:
--   * public.admins          — quem pode usar o painel (só o dono).
--   * public.payments_manual — histórico de pagamentos registrados à mão
--                              (valor, data, observação, quem registrou).
--   * Funções RPC usadas pelo painel (site/admin.html):
--       is_admin(), admin_list_customers(p_search),
--       admin_grant_premium(p_email, p_months, p_amount, p_note),
--       admin_cancel_premium(p_email)
--
-- Segurança: a página do painel pode ser pública. Quem barra o acesso é
-- o banco: toda função confere, no servidor, se o usuário logado está em
-- public.admins. Sem isso, a função recusa — mesmo que a pessoa conheça
-- o endereço do painel e tenha uma conta Aura comum.
--
-- Idempotente: pode rodar de novo sem apagar dados.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Administradores do painel
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  note       text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Pagamentos manuais (histórico; a cobrança em si é fora do sistema)
-- ---------------------------------------------------------------------
create table if not exists public.payments_manual (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  amount        numeric(12,2) check (amount is null or amount >= 0),
  note          text check (note is null or char_length(note) <= 500),
  paid_at       timestamptz not null default now(),
  registered_by uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists idx_payments_manual_user_time
  on public.payments_manual (user_id, paid_at desc);

-- RLS ligado e NENHUMA policy: ninguém lê/escreve direto nessas tabelas
-- pela API. O acesso é só pelas funções SECURITY DEFINER abaixo (que
-- conferem o admin) e pelo dono no SQL Editor.
alter table public.admins          enable row level security;
alter table public.payments_manual enable row level security;
revoke all on public.admins, public.payments_manual from anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. O usuário logado é admin?
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.admins a where a.user_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------
-- 4. Listar clientes (busca opcional por trecho do e-mail)
--    Retorna um JSON (array) com plano/status/vencimento de cada conta
--    Aura e o último pagamento manual registrado, se houver.
-- ---------------------------------------------------------------------
create or replace function public.admin_list_customers(p_search text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'not admin' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(c)::jsonb order by c.email), '[]'::jsonb)
    into v_result
    from (
      select
        u.id as user_id,
        u.email as email,
        u.created_at as user_created_at,
        exists (select 1 from public.admins a where a.user_id = u.id) as is_admin,
        s.plan as plan,
        s.status as sub_status,
        s.expires_at as expires_at,
        (s.id is not null and s.status = 'active'
          and s.starts_at <= now()
          and (s.expires_at is null or s.expires_at > now())) as premium_active,
        p.amount as last_payment_amount,
        p.paid_at as last_payment_at,
        p.note as last_payment_note
      from auth.users u
      left join lateral (
        select sub.*
          from public.subscriptions sub
         where sub.user_id = u.id
         order by (sub.status = 'active'
                   and sub.starts_at <= now()
                   and (sub.expires_at is null or sub.expires_at > now())) desc,
                  sub.expires_at desc nulls first,
                  sub.created_at desc
         limit 1
      ) s on true
      left join lateral (
        select pay.*
          from public.payments_manual pay
         where pay.user_id = u.id
         order by pay.paid_at desc, pay.created_at desc
         limit 1
      ) p on true
      where p_search is null
         or btrim(p_search) = ''
         or u.email ilike '%' || btrim(p_search) || '%'
    ) c;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Ativar/renovar Premium pelo e-mail da conta Aura do cliente.
--    - Sem Premium ativo: começa agora e vence em p_months meses.
--    - Com Premium ativo: soma p_months meses ao vencimento atual.
--    - Premium sem expiração: mantém como está (só registra o pagamento).
--    Valor e observação são opcionais e ficam no histórico manual.
-- ---------------------------------------------------------------------
create or replace function public.admin_grant_premium(
  p_email  text,
  p_months integer default 12,
  p_amount numeric default null,
  p_note   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_email  text;
  v_sub    record;
  v_until  timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'not admin' using errcode = '42501';
  end if;
  if p_months is null or p_months < 1 or p_months > 120 then
    raise exception 'invalid months' using errcode = '22023';
  end if;
  if p_amount is not null and p_amount < 0 then
    raise exception 'invalid amount' using errcode = '22023';
  end if;

  select u.id, u.email into v_uid, v_email
    from auth.users u
   where lower(u.email) = lower(btrim(coalesce(p_email, '')))
   limit 1;
  if v_uid is null then
    raise exception 'customer not found' using errcode = 'P0002';
  end if;

  select s.* into v_sub
    from public.subscriptions s
   where s.user_id = v_uid
     and s.status = 'active'
     and s.starts_at <= now()
     and (s.expires_at is null or s.expires_at > now())
   order by s.expires_at desc nulls first
   limit 1
   for update;

  if found and v_sub.expires_at is null then
    v_until := null; -- já é Premium sem expiração: não mexe no vencimento
  elsif found then
    v_until := v_sub.expires_at + make_interval(months => p_months);
    update public.subscriptions
       set expires_at = v_until, source = 'admin_panel'
     where id = v_sub.id;
  else
    v_until := now() + make_interval(months => p_months);
    insert into public.subscriptions (user_id, plan, status, source, expires_at)
    values (v_uid, 'premium', 'active', 'admin_panel', v_until);
  end if;

  if p_amount is not null or nullif(btrim(coalesce(p_note, '')), '') is not null then
    insert into public.payments_manual (user_id, amount, note, registered_by)
    values (v_uid, p_amount, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  end if;

  return jsonb_build_object(
    'email', v_email,
    'plan', 'premium',
    'active', true,
    'expires_at', v_until
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Cancelar o Premium de um cliente (volta ao plano Local).
--    Não apaga dados sincronizados nem o histórico de pagamentos.
-- ---------------------------------------------------------------------
create or replace function public.admin_cancel_premium(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_email text;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'not admin' using errcode = '42501';
  end if;

  select u.id, u.email into v_uid, v_email
    from auth.users u
   where lower(u.email) = lower(btrim(coalesce(p_email, '')))
   limit 1;
  if v_uid is null then
    raise exception 'customer not found' using errcode = 'P0002';
  end if;

  update public.subscriptions
     set status = 'canceled'
   where user_id = v_uid and status = 'active';
  get diagnostics v_count = row_count;

  return jsonb_build_object(
    'email', v_email,
    'plan', 'local',
    'active', false,
    'canceled', v_count
  );
end;
$$;

-- Só usuário logado pode chamar; a checagem de admin dentro de cada
-- função é quem realmente autoriza. Anônimo não chama nada.
revoke all on function public.is_admin() from public, anon;
revoke all on function public.admin_list_customers(text) from public, anon;
revoke all on function public.admin_grant_premium(text, integer, numeric, text) from public, anon;
revoke all on function public.admin_cancel_premium(text) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_list_customers(text) to authenticated;
grant execute on function public.admin_grant_premium(text, integer, numeric, text) to authenticated;
grant execute on function public.admin_cancel_premium(text) to authenticated;

-- =====================================================================
-- Uso pelo dono (uma única vez, depois de aplicar 001 + 002 + 003):
--
-- 1) Crie a sua conta Aura (no app da TV ou pelo painel) com o seu
--    e-mail. É essa conta que vai entrar no painel.
--
-- 2) Torne-se admin (troque pelo seu e-mail e rode no SQL Editor):
--
--    insert into public.admins (user_id, note)
--    select id, 'dono' from auth.users
--     where lower(email) = lower('SEU-EMAIL-AQUI')
--    on conflict (user_id) do nothing;
--
-- 3) Se você ainda não tem Premium, ative o seu pelo próprio painel
--    (digite o seu e-mail e clique em ativar) ou pelo exemplo do 002.
--
-- Validação sugerida depois de aplicar:
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public'
--      and tablename in ('admins','payments_manual');
--   -> rowsecurity deve ser true nas 2.
--   select count(*) from public.admins;  -> deve ser 1 (você).
-- =====================================================================
