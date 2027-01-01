-- Uma reprodução coordenada por Conta Aura + serviço, independente do perfil.
-- Não guarda URL, usuário/senha IPTV, token de autenticação ou título assistido.
begin;
create table if not exists public.aura_playback_leases (
  user_id uuid not null references auth.users(id) on delete cascade,
  source_id text not null check (length(source_id) between 1 and 128),
  owner_device text, owner_session uuid, owner_name text, owner_platform text,
  owner_profile text, heartbeat_at timestamptz, expires_at timestamptz,
  pending_device text, pending_session uuid, pending_name text, pending_platform text,
  pending_profile text, pending_at timestamptz,
  primary key(user_id, source_id)
);
alter table public.aura_playback_leases enable row level security;
revoke all on public.aura_playback_leases from public, anon, authenticated;

create or replace function public.aura_playback_control(
  p_source_id text, p_device_id text, p_session_id uuid,
  p_device_name text, p_platform text, p_profile text, p_action text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  u uuid := auth.uid();
  t timestamptz := clock_timestamp();
  r public.aura_playback_leases%rowtype;
  mine boolean;
  waiting boolean;
  state text;
begin
  if u is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_source_id is null or p_source_id !~ '^[A-Za-z0-9:._-]{1,128}$'
     or p_device_id is null or length(p_device_id) not between 1 and 100
     or p_session_id is null or p_action is null
     or p_action not in ('status','claim','takeover','heartbeat','release','cancel') then
    raise exception 'Invalid playback request' using errcode='22023';
  end if;
  insert into public.aura_playback_leases(user_id, source_id) values(u,p_source_id)
    on conflict(user_id,source_id) do nothing;
  select * into r from public.aura_playback_leases
    where user_id=u and source_id=p_source_id for update;
  if r.pending_at < t - interval '60 seconds' then
    r.pending_device:=null; r.pending_session:=null; r.pending_name:=null;
    r.pending_platform:=null; r.pending_profile:=null; r.pending_at:=null;
  end if;
  mine := r.owner_session=p_session_id and r.owner_device=p_device_id;
  if (p_action='release' and coalesce(mine,false)) or r.expires_at <= t then
    r.owner_device:=null; r.owner_session:=null; r.owner_name:=null;
    r.owner_platform:=null; r.owner_profile:=null; r.heartbeat_at:=null; r.expires_at:=null;
  end if;
  -- Cancelar uma espera não pode soltar a reprodução de outro aparelho.
  if p_action='cancel' and r.pending_session=p_session_id and r.pending_device=p_device_id then
    r.pending_device:=null; r.pending_session:=null; r.pending_name:=null;
    r.pending_platform:=null; r.pending_profile:=null; r.pending_at:=null;
  end if;
  if r.owner_session is null and r.pending_session is not null then
    r.owner_device:=r.pending_device; r.owner_session:=r.pending_session;
    r.owner_name:=r.pending_name; r.owner_platform:=r.pending_platform; r.owner_profile:=r.pending_profile;
    r.heartbeat_at:=t; r.expires_at:=t+interval '45 seconds';
    r.pending_device:=null; r.pending_session:=null; r.pending_name:=null;
    r.pending_platform:=null; r.pending_profile:=null; r.pending_at:=null;
  end if;
  mine := coalesce(r.owner_session=p_session_id and r.owner_device=p_device_id,false);
  if p_action in ('claim','takeover') and r.owner_session is null then
    r.owner_device:=p_device_id; r.owner_session:=p_session_id;
    r.owner_name:=left(coalesce(nullif(trim(p_device_name),''),'Aparelho Aura'),80);
    r.owner_platform:=left(coalesce(p_platform,'outro'),24); r.owner_profile:=left(coalesce(p_profile,''),80);
    r.heartbeat_at:=t; r.expires_at:=t+interval '45 seconds'; mine:=true;
  elsif p_action='takeover' and not mine and r.pending_session is null then
    r.pending_device:=p_device_id; r.pending_session:=p_session_id;
    r.pending_name:=left(coalesce(nullif(trim(p_device_name),''),'Aparelho Aura'),80);
    r.pending_platform:=left(coalesce(p_platform,'outro'),24); r.pending_profile:=left(coalesce(p_profile,''),80);
    r.pending_at:=t;
  end if;
  waiting := coalesce(r.pending_session=p_session_id and r.pending_device=p_device_id,false);
  if waiting and p_action in ('status','takeover') then r.pending_at:=t; end if;
  if mine and r.pending_session is not null then
    state:='stop_requested';
  elsif mine then
    state:='owned';
    if p_action in ('claim','heartbeat','takeover') then
      r.heartbeat_at:=t; r.expires_at:=t+interval '45 seconds';
      r.owner_profile:=left(coalesce(p_profile,''),80);
    end if;
  elsif waiting then state:='waiting';
  elsif r.owner_session is not null then state:='busy';
  else state:='free'; end if;
  update public.aura_playback_leases set
    owner_device=r.owner_device,owner_session=r.owner_session,owner_name=r.owner_name,
    owner_platform=r.owner_platform,owner_profile=r.owner_profile,
    heartbeat_at=r.heartbeat_at,expires_at=r.expires_at,
    pending_device=r.pending_device,pending_session=r.pending_session,pending_name=r.pending_name,
    pending_platform=r.pending_platform,pending_profile=r.pending_profile,pending_at=r.pending_at
    where user_id=u and source_id=p_source_id;
  return jsonb_build_object('state',state,'server_now',t,
    'owner',case when r.owner_session is null then null else jsonb_build_object(
      'name',r.owner_name,'device_id',r.owner_device,'platform',r.owner_platform,
      'profile',r.owner_profile,'last_seen_at',r.heartbeat_at,'expires_at',r.expires_at) end,
    'requested_by',case when r.pending_session is null then null else r.pending_name end);
end;
$$;
revoke all on function public.aura_playback_control(text,text,uuid,text,text,text,text) from public,anon;
grant execute on function public.aura_playback_control(text,text,uuid,text,text,text,text) to authenticated;
comment on table public.aura_playback_leases is
  'Coordenação cooperativa de versões atualizadas do Aura. Não controla clientes externos nem substitui o limite do provedor.';
notify pgrst,'reload schema';
commit;
