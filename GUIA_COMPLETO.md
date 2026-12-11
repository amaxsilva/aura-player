> Para atualizar apenas a identidade na versão já configurada, siga COMECE_AQUI.md. Este é o guia completo dos recursos anteriores.

# Aura Player 1.1.2 — melhorias visuais e de uso na LG

Esta atualização parte da 1.0.4. Mantém o menu atual, a abertura na última seção utilizada, a grade de oito capas por linha e a autenticação/sincronização já configuradas. Não cria uma nova página inicial.

**Para o seu projeto, que já recebeu a 003 e retornou 200 na função:** execute apenas a **004**, atualize os quatro arquivos do app e gere o novo IPK. A função iptv-login e o secret não precisam ser alterados.

## O que entrou

| Recurso | Comportamento |
|---|---|
| Busca | Botão X para limpar tudo com controle ou ponteiro. Continua descendo direto aos resultados. |
| Contexto da busca | Cabeçalho informa a categoria pesquisada e mantém a quantidade de resultados. |
| Controle | Destaque mais claro da capa em foco e título completo em uma área acima da grade. |
| Categorias | Selecionada com destaque em verde; foco atual com fundo claro e contorno. |
| Capas | Coração em SVG para favoritos, barra de progresso mais legível e identificação do episódio nas séries com histórico. |
| Detalhes | Botão de continuar destacado; ações podem ocupar outra linha sem sair da tela e continuam acessíveis pelas setas. |
| Próximo episódio | Aviso faltando 60 segundos, contagem de 10 segundos e dois botões. |
| Continuar assistindo | Remover/restaurar filme ou série sem apagar a posição salva; escolha sincronizada entre TVs da mesma identidade. |
| Validade | Aviso uma vez por dia nos últimos cinco dias, ao abrir/retornar ao catálogo, quando o provedor informa a validade. |
| Suporte | Área em Configurações com costac404@gmail.com para suporte e sugestões. |

O contato de suporte já está configurado com o endereço informado por você: **costac404@gmail.com**.

## 1. Faça uma cópia de segurança

Guarde uma cópia da pasta completa do aplicativo atual e do IPK anterior. Não desinstale o app da TV nem limpe seus dados.

Se já há saves importantes no Supabase, guarde também seu backup/exportação. A migração nova não apaga usuários, favoritos nem histórico; backups continuam sendo recomendados antes de alterações no banco.

## 2. Banco: execute somente a migração 004

1. Extraia este ZIP no computador.
2. Abra **supabase/migrations/004_continue_preferences.sql** no VS Code.
3. Selecione todo o conteúdo e copie (Ctrl+A e Ctrl+C no Windows).
4. Entre no MESMO projeto Supabase usado pelo app.
5. Abra **SQL Editor → New query**, cole tudo e clique **Run**.
6. O esperado é **Success. No rows returned**.

Não apague as tabelas. Não execute os scripts da pasta admin para fazer esta atualização. Não precisa repetir 001, 002 ou 003 no seu projeto já configurado.

A 004 cria continue_preferences com RLS, a RPC de sincronização e atualiza as rotinas privadas de recuperação para incluir essas preferências. Não altera a senha de ninguém, os tokens ou a identidade dos usuários.

Se quiser conferir a instalação, admin/00_VERIFICAR_INSTALACAO.sql é somente leitura: as verificações de funções/permissões devem retornar true, e as cinco tabelas listadas devem estar com RLS ativo.

**Se você nunca configurou esse projeto:** a ordem de instalação completa é 001 → 003 → 004. Nesse caso, consulte CONFIGURAR_SUPABASE.md para a função de autenticação. Para a sua atualização atual, a função já configurada permanece como está.

Não reaplique a 003 isoladamente depois da 004: ela contém a versão anterior das rotinas de recuperação. Se reaplicar arquivos de instalação, termine sempre executando a 004 por inteiro.

## 3. E-mail de suporte já configurado

O contato **costac404@gmail.com** já foi preenchido no app/app.js:

```js
SUPPORT_EMAIL: 'costac404@gmail.com',
```

Você não precisa editar esse campo para instalar. Em Configurações, a área Suporte e sugestões mostra esse endereço e orientações para relatar problemas ou enviar ideias.

Não há envio automático pela TV. O usuário escreve pelo celular/computador; não depende de existir um aplicativo de e-mail na TV. Nunca coloque senha do e-mail, service_role ou secrets nesse campo.

Se quiser trocar o contato no futuro, altere apenas o endereço entre as aspas e gere uma nova atualização do aplicativo.

## 4. Atualize os quatro arquivos do aplicativo

Na pasta COMPLETA em que você já gera o IPK, substitua pelos arquivos da pasta app deste pacote:

- app.js
- index.html
- styles.css
- appinfo.json

Desta vez, HTML e CSS também precisam ser substituídos: há botão X, título selecionado, rótulos e estilos novos.

**Nesta versão os ícones novos já estão incluídos.** Copie também icon.png, largeIcon.png, splash.png e a pasta assets completa, substituindo os ícones anteriores. Siga COMECE_AQUI.md para a atualização de identidade.

A URL e a chave pública do seu projeto permanecem como na 1.0.4. Não preencha senha Supabase, service_role ou IPTV_IDENTITY_SECRET no aplicativo.

## 5. Gere e instale o IPK

No terminal, entre na pasta completa do seu app, onde estão appinfo.json, app.js e os ícones. Execute:

```sh
ares-package .
```

Depois, usando o alias da sua TV:

```sh
ares-install --device tv com.iptvpremium.player_1.1.2_all.ipk
ares-launch --device tv com.iptvpremium.player
```

Se o dispositivo não se chama tv, use o nome que já funciona no seu computador. Use o nome efetivamente gerado para o IPK caso seja diferente.

O ID segue com.iptvpremium.player e a versão é 1.1.2. Instale como atualização, sem desinstalar a versão anterior. Atualize as duas TVs LG para que ambas respeitem as remoções de Continuar assistindo.

Este ZIP contém código e instruções; não contém IPK compilado nem atualização Samsung.

## 6. Como usar a busca e o X

- Digite e conclua no teclado da TV.
- **Baixo** entra nos resultados, preservando o texto.
- No campo de busca, **Direita** leva ao X quando há texto. Se estiver editando com o cursor no meio, Direita continua movendo o cursor; no fim do texto pode sair para o X.
- **OK no X** limpa tudo e devolve o foco ao campo.
- **Esquerda no X** volta ao campo.
- O ponteiro da LG também pode clicar no X.
- Na primeira linha dos resultados, **Cima** volta ao campo sem apagar o texto; Voltar nas capas também preserva a pesquisa.
- Voltar no próprio campo continua limpando a pesquisa, como antes.

A busca continua dentro da categoria selecionada. Para pesquisar todo o catálogo, escolha Todos antes. Não houve mudança de protocolo IPTV ou de catálogo.

## 7. Remover de Continuar assistindo

Você tem dois caminhos:

1. Na categoria **Continuar assistindo**, destaque a capa e use o **botão amarelo** do controle.
2. Ou abra os detalhes do filme/série e selecione **Remover de Continuar assistindo**.

Confirme no aviso. O padrão da confirmação é Manter na lista, para evitar remoção acidental.

- A posição salva não é apagada e o conteúdo não é marcado como assistido por essa ação.
- Em séries, a remoção vale para a série toda nessa lista.
- Favoritos e presença no catálogo não mudam.
- Se quiser reverter sem começar a reprodução, abra os detalhes e use **Mostrar em Continuar assistindo**.
- Ao começar a assistir novamente, o título é restaurado automaticamente nessa lista, sujeito às regras normais de progresso mínimo/conclusão.
- A escolha entra na fila de sincronização. Com internet e sem erro, será aplicada às outras TVs com as mesmas credenciais.

Para conferir imediatamente: após remover no quarto, use Sincronizar agora e espere Pendências = 0; depois use Sincronizar agora na sala. Uma versão antiga do app ainda pode mostrar o título, pois não conhece a preferência nova.

## 8. Próximo episódio — comportamento combinado

Se existir um próximo episódio e a duração for válida:

1. Faltando **60 segundos**, aparece o aviso.
2. A contagem começa em **10 segundos**.
3. **Próximo episódio** pula imediatamente, sem esperar.
4. **Continuar neste episódio** ou Voltar cancela a contagem. Ela não reaparece nesse episódio, nem ao chegar ao final.
5. Se você não fizer nada, inicia o próximo ao terminar a contagem — normalmente ainda restam aproximadamente 50 segundos do episódio atual.
6. Pausar o vídeo pausa a contagem. Também não avança enquanto há buffering, aplicativo oculto ou modal aberto.
7. O botão normal de próximo episódio permanece nos controles do player.

Os 60 segundos são uma aproximação: não há detecção automática dos créditos. Pode haver cena nesse trecho. Por isso existe o botão de continuar. Vídeos de duração desconhecida ou muito curtos não recebem a antecipação; o término normal continua servindo como alternativa quando houver próximo episódio.

## 9. Validade e renovação

O aviso depende do exp_date informado pelo seu provedor. Sem uma data válida, não inventamos vencimento.

- Aparece uma vez por dia, por conta e TV, nos últimos cinco dias: 5, 4, 3, 2 e 1.
- Mostra a data e orienta procurar o provedor IPTV.
- Não interrompe o player. Pode aparecer ao abrir/voltar ao catálogo.
- Os dias são calculados pelo tempo restante; um dia significa até 24 horas.
- A validade é consultada no login/validação do app. Após renovar, feche e abra o app para atualizar a informação do provedor. Com a nova validade fora do período de aviso, os alertas param.
- O aplicativo precisa estar aberto. Não há envio de e-mail, mensagem ou notificação com a TV desligada.

## Conferência recomendada na sua LG

1. Confirme que a sincronização continua sem erro e os saves antigos aparecem.
2. Navegue por várias linhas em Filmes e Séries. Confira o destaque e o título acima das capas.
3. Faça uma busca e limpe pelo X com as setas e OK; repita pelo ponteiro.
4. Marque um favorito e confira o coração na capa.
5. Confira a barra e a identificação de temporada/episódio de uma série já iniciada.
6. Remova um filme e uma série de Continuar assistindo. Confirme que continuam no catálogo e que a posição permanece nos detalhes.
7. Sincronize as duas TVs e confira a remoção na outra. Teste a restauração.
8. Em um episódio com próximo disponível, avance para perto do final: teste a contagem, a pausa, o cancelamento e o avanço imediato.
9. Se configurou e-mail, confira Suporte e sugestões em Configurações.

Foram realizados testes automatizados e testes em navegador com mídia/catálogo simulados. A conferência no hardware LG real ainda é necessária. Consulte VALIDACAO.md para o alcance exato.

## Se precisar voltar à versão anterior

Use os arquivos da cópia de segurança e empacote novamente. Se o ares recusar uma versão menor, aumente somente a versão do appinfo.json do pacote de retorno; mantenha o ID. Não desinstale nem apague o banco como primeira tentativa.

A tabela nova pode permanecer no banco. O aplicativo antigo continua usando favoritos e histórico, mas ignora a preferência de ocultar títulos. Não é necessário remover a migração ou reverter o secret para voltar ao visual anterior.
