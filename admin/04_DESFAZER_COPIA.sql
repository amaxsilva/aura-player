-- OPCIONAL: somente se precisar desfazer uma cópia. Leia o guia antes.
-- Bloqueia se o destino mudou depois da recuperação.
select aura_private.undo_copy_v3('RECOVERY_ID_DA_COPIA'::uuid);
