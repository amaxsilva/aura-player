-- SOMENTE LEITURA. Substitua os quatro campos antes de executar.
with args as (
 select 'UUID_ORIGEM'::uuid as de, 'UUID_DESTINO'::uuid as para,
 'CATALOGO_ORIGEM'::text as fonte_de, 'CATALOGO_DESTINO'::text as fonte_para
), saves as (
 select 'origem' as lado, f.user_id,f.source_id,'favorito' as tipo,f.content_type,f.content_id,f.title,
 f.is_deleted,null::numeric as position_seconds,f.client_updated_at
 from public.favorites f,args a where f.user_id=a.de and f.source_id=a.fonte_de
 union all
 select 'destino',f.user_id,f.source_id,'favorito',f.content_type,f.content_id,f.title,f.is_deleted,null::numeric,f.client_updated_at
 from public.favorites f,args a where f.user_id=a.para and f.source_id=a.fonte_para
 union all
 select 'origem',h.user_id,h.source_id,'progresso',h.content_type,h.content_id,coalesce(h.series_title,h.title),null::boolean,h.position_seconds,h.client_updated_at
 from public.watch_history h,args a where h.user_id=a.de and h.source_id=a.fonte_de
 union all
 select 'destino',h.user_id,h.source_id,'progresso',h.content_type,h.content_id,coalesce(h.series_title,h.title),null::boolean,h.position_seconds,h.client_updated_at
 from public.watch_history h,args a where h.user_id=a.para and h.source_id=a.fonte_para
)
select * from saves order by lado,tipo,client_updated_at desc;
