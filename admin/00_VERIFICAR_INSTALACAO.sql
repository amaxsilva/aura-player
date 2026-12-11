-- Somente leitura. Execute após a migração 003.
select 'login_budget' as item, to_regprocedure('public.aura_login_budget_v2(text)') is not null as ok
union all select 'provision_budget', to_regprocedure('public.aura_provision_budget_v3(text)') is not null
union all select 'continue_preferences_rpc', to_regprocedure('public.sync_continue_preferences(jsonb)') is not null
union all select 'copy_saves', to_regprocedure('aura_private.copy_saves_v3(uuid,uuid,text,text,text)') is not null
union all select 'undo_copy', to_regprocedure('aura_private.undo_copy_v3(uuid)') is not null
union all select 'authenticated_sem_recuperacao', not has_function_privilege('authenticated','aura_private.copy_saves_v3(uuid,uuid,text,text,text)','EXECUTE')
union all select 'service_sem_recuperacao', not has_function_privilege('service_role','aura_private.copy_saves_v3(uuid,uuid,text,text,text)','EXECUTE');
select tablename, rowsecurity as rls_ativo from pg_tables
where schemaname='public' and tablename in ('favorites','watch_history','profiles','devices','continue_preferences') order by tablename;
