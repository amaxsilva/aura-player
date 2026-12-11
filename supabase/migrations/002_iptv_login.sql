-- Execute depois do esquema original. Não altera dados existentes.
begin;
create schema if not exists aura_private;
revoke all on schema aura_private from public, anon, authenticated;
create table if not exists aura_private.login_limits_v2 (
  key text not null,
  bucket bigint not null,
  attempts integer not null,
  primary key(key,bucket)
);
create or replace function public.aura_login_budget_v2(p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare b bigint := floor(extract(epoch from now()) / 60); n integer; g integer;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false; end if;
  insert into aura_private.login_limits_v2 as a(key,bucket,attempts) values('global',b,1)
  on conflict(key,bucket) do update set attempts = least(a.attempts+1,100000)
  returning attempts into g;
  if g > 120 then return false; end if;
  insert into aura_private.login_limits_v2 as a(key,bucket,attempts) values(p_key,b,1)
  on conflict(key,bucket) do update set attempts = least(a.attempts+1,100000)
  returning attempts into n;
  delete from aura_private.login_limits_v2 where bucket < b-10;
  return n <= 10;
end $$;
revoke all on function public.aura_login_budget_v2(text) from public, anon, authenticated;
grant execute on function public.aura_login_budget_v2(text) to service_role;
commit;
