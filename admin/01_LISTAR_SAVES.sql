-- Somente leitura, para o administrador reconhecer a origem.
with saves as (
 select user_id, source_id, 'favorito' as tipo, title, client_updated_at from public.favorites
 union all
 select user_id, source_id, 'progresso', coalesce(series_title,title), client_updated_at from public.watch_history
)
select user_id, source_id,
 count(*) filter(where tipo='favorito') as favoritos_incluindo_removidos,
 count(*) filter(where tipo='progresso') as registros_progresso,
 max(client_updated_at) as ultimo_save,
 (array_agg(title order by client_updated_at desc) filter(where title is not null))[1:5] as exemplos_titulos
from saves group by user_id,source_id order by ultimo_save desc;
