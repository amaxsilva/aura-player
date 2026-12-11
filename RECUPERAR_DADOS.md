# Recuperar favoritos e continuar assistindo após troca de senha

Você não precisa criar uma tabela por pessoa nem copiar células manualmente. favorites e watch_history continuam únicas, com user_id identificando o dono e RLS isolando o acesso.

Este procedimento copia os saves entre dois UUIDs com autorização sua no SQL Editor. Não move sessões, senha, aparelhos ou o perfil. Não apaga a conta antiga. Não configura acesso para amigos ao seu painel.

## Antes da troca, se ainda tiver acesso

1. Na TV com a senha antiga, abra Configurações e pressione Sincronizar agora.
2. Espere Pendências = 0 e ausência de erro. Anote ID de sincronização e ID do catálogo. São identificadores, não senhas.
3. Guarde esses dois IDs de forma privada e identificada, por exemplo "meu quarto — conta antiga".
4. Troque a senha IPTV e faça login de novo no aplicativo. Anote os dois IDs da conta nova. Atualize também a outra TV para usar os mesmos dados novos.

Se já perdeu acesso e não anotou o ID antigo, você ainda pode localizar os registros no banco usando o passo seguinte. Se não conseguir confirmar a origem, não faça uma cópia para um usuário escolhido ao acaso.

## Localizar a conta antiga

1. No Supabase, SQL Editor > New query.
2. Abra admin/01_LISTAR_SAVES.sql, copie tudo e execute. É somente leitura.
3. O resultado agrupa os saves por user_id e source_id e mostra contagens e últimos títulos para ajudar você a reconhecer a conta antiga.
4. O UUID novo é o ID de sincronização mostrado na TV com o login novo. Se a conta nova ainda não tem saves, ela pode não aparecer nessa lista; isso é normal.
5. Confirme que a conta antiga e a nova pertencem à mesma pessoa. Compartilhar nome de usuário em servidores diferentes não basta para concluir isso.

## Conferir antes de copiar

Feche o aplicativo nas duas TVs durante a cópia para evitar gravações concorrentes. Faça backup/exportação dos dados importantes antes.

1. Abra admin/02_CONFERIR_ORIGEM_DESTINO.sql no VS Code.
2. Substitua os quatro campos marcados: UUID_ORIGEM, UUID_DESTINO, CATALOGO_ORIGEM, CATALOGO_DESTINO. Não coloque senha em SQL.
3. Rode no SQL Editor. Confira o conteúdo da origem e do destino. Não é uma alteração; mostra somente leitura.
4. Normalmente a mudança APENAS de senha conserva o ID do catálogo, embora o UUID mude. Se também mudou URL, porta ou usuário, o ID pode mudar.
5. Copiar para outro catálogo só faz sentido se os IDs de conteúdo do provedor ainda representarem os mesmos filmes e episódios. O script remapeia source_id; não descobre equivalência entre catálogos de provedores diferentes.

## Executar a recuperação

1. Abra admin/03_COPIAR_SAVES.sql.
2. Preencha os mesmos quatro campos e o motivo da recuperação.
3. Execute no SQL Editor com o papel administrador padrão (postgres). Não execute pelo app nem usando uma sessão de usuário final.
4. O resultado traz recovery_id e as contagens copiadas/atualizadas. Guarde o recovery_id.
5. A operação cria backup privado da origem e do destino e executa tudo em uma transação. Se falhar, a cópia e o registro parcial são revertidos juntos.
6. Em conteúdo repetido, prevalece o client_updated_at mais recente. A posição maior não é sempre a mais nova: alguém pode ter voltado o episódio de propósito. Empates preservam o destino. Favoritos removidos também são considerados para não ressuscitar remoções antigas.
7. Abra as duas TVs com a senha NOVA, pressione Sincronizar agora e confira os títulos e o progresso.

A operação não funde as contas de autenticação e não mantém um vínculo automático com a conta antiga. Após a cópia, as duas TVs devem usar as credenciais novas. Não continue usando uma TV com a senha antiga, pois ela seguirá no espaço antigo.

## Se a cópia foi para o destino errado

Feche os apps. Abra admin/04_DESFAZER_COPIA.sql, preencha o recovery_id e execute como administrador.

O desfazer restaura o destino para o estado anterior à cópia SOMENTE se ele não mudou desde a recuperação. Se houver novos favoritos/progresso depois da cópia, o procedimento bloqueia para não apagar essas novidades. Nesse caso, use os backups privados e faça uma análise específica; não force apagando dados.

Os backups ficam em aura_private.recovery_runs_v3, inacessíveis a anon, authenticated e service_role. Só o administrador SQL autorizado pode operar a recuperação. Não exponha o schema aura_private na API do projeto. Os backups não contêm senha IPTV ou tokens, mas contêm histórico de visualização e exigem proteção e uma política de retenção apropriada.

## Limites reais da recuperação

- Você só consegue copiar o que ainda existe no banco. Não há como garantir recuperar saves que nunca foram enviados, dados apagados sem backup ou armazenamento da TV já limpo.
- Perder a senha IPTV não permite usar o provedor; a cópia recupera dados do aplicativo, não a assinatura.
- O app guarda credenciais IPTV e sessão localmente para entrar automaticamente, como antes. localStorage não é um cofre contra alguém com acesso ao aparelho ou às ferramentas de desenvolvimento.
- A sessão antiga não é revogada automaticamente quando a senha IPTV muda, pois não há comunicação confiável de alteração com o provedor. Ela permanece no UUID antigo. A cópia não transfere acesso do UUID novo para a sessão antiga.
- Para um aplicativo comercial com recuperação autônoma do próprio cliente, considere futuramente conta própria verificável ou chave de recuperação. Esta entrega atende à recuperação administrativa que você solicitou.


## Atualização 1.1.0

Execute a migração 004 antes de usar o app 1.1.0. A rotina de recuperação mantém os mesmos nomes e passa a incluir também continue_preferences: a escolha de ocultar ou mostrar cada filme/série em Continuar assistindo. A cópia continua preservando a origem e os registros mais recentes.

Backups criados antes da 004 continuam reconhecidos pelo desfazer. Esses backups antigos não contêm preferências de ocultação; portanto, seu desfazer não apaga preferências que foram criadas depois. Novos backups incluem as preferências, e uma alteração delas após a cópia também bloqueia o desfazer automático.

Não reaplique a 003 depois da 004 isoladamente, pois a 003 contém a versão anterior das rotinas administrativas. Se fizer uma instalação completa, a ordem é 001 → 003 → 004. Reaplicar a 004 por inteiro é permitido.
