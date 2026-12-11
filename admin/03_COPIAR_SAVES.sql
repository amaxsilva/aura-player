-- ALTERA O DESTINO. Leia RECUPERAR_DADOS.md e confira com 02 antes.
-- O UUID é o ID de sincronização; catálogo é source_id, não a URL.
-- Execute como administrador postgres no SQL Editor. Não informe senhas.
select aura_private.copy_saves_v3(
 p_from => 'UUID_ORIGEM'::uuid,
 p_to => 'UUID_DESTINO'::uuid,
 p_from_source => 'CATALOGO_ORIGEM',
 p_to_source => 'CATALOGO_DESTINO',
 p_reason => 'Recuperação administrativa após troca da senha IPTV, titular conferido'
) as resultado;
