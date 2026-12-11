# Aura Player 1.1.3 — teste de abertura leve

Este pacote é uma versão para você conferir a animação na LG. A referência estável comparada foi a 1.1.2. O teste de navegador indicou custo pequeno; ainda não foi executado no hardware da sua TV.

## Como ficou

A marca surge suavemente durante 0,6 segundo, com uma leve subida de 8 pixels. Na tela de entrada, o nome também aparece suavemente. Se você já está conectado, o efeito aparece na marca do menu ao abrir o catálogo.

Os campos, o catálogo e as setas do controle continuam disponíveis enquanto o efeito acontece. A inicialização não espera os 0,6 segundo terminarem. A classe da animação é removida após 800 ms e não fica em repetição durante o uso.

Foi usado apenas CSS de opacidade/transform e um timer de limpeza. Nenhuma imagem, vídeo, fonte ou biblioteca foi acrescentada ao app. São aproximadamente **1,3 KB de código adicional**. Quando o navegador informa preferência por movimento reduzido, o efeito é desativado.

## Resultado resumido

Foram medidas 32 aberturas em Chromium, com catálogo fictício de 1.500 títulos. No cenário com CPU desacelerada 4×, o catálogo ficou pronto em mediana de 347,7 ms sem animação e 353,2 ms com animação: diferença aproximada de 5,5 ms. A cadência de quadros foi semelhante.

Isso não significa que o computador com CPU desacelerada seja igual a uma LG. A GPU, o compositor e o navegador da TV ainda podem se comportar de outra forma. Veja **avaliacao/RESULTADO.md** e **avaliacao/medicoes.json** para método e números completos.

## Como conferir na sua LG

1. Guarde uma cópia da sua pasta atual e do IPK anterior.
2. Extraia este ZIP.
3. Copie todo o conteúdo da pasta **app** para sua pasta de empacotamento, substituindo os arquivos correspondentes e mantendo recursos extras próprios.
4. Se já usa a 1.1.2, as mudanças de código estão somente em app.js, styles.css e appinfo.json. As imagens e o HTML são iguais; a pasta completa foi incluída para facilitar.
5. Entre no terminal na pasta **app**, onde fica appinfo.json, e execute:

```sh
ares-package .
ares-install --device tv com.iptvpremium.player_1.1.3_all.ipk
ares-launch --device tv com.iptvpremium.player
```

Use o alias da sua TV e o nome efetivamente gerado para o IPK se forem diferentes. Instale como atualização, sem desinstalar nem limpar dados.

**Não precisa alterar o Supabase, executar SQL, trocar secret ou substituir a função iptv-login se a versão anterior já estava configurada.** Favoritos, progresso, e-mail de suporte, ícones e o aviso de próximo episódio aos 60 segundos foram preservados.

A pasta avaliacao/baseline-app existe apenas para repetir o teste de desempenho. Não a empacote para a TV. As pastas de medições e de artes para as lojas não precisam entrar no IPK; empacote apenas app.

## O que observar na TV

- Abra conectado e confira a aparição suave da marca no menu.
- Use as setas assim que o catálogo aparecer: o controle deve responder durante o efeito.
- Confira que o catálogo não precisa esperar a marca terminar de aparecer.
- Se perceber engasgos ou lentidão de abertura em comparação à versão anterior, registre o modelo da TV e o comportamento para avaliarmos antes de adotar como versão principal.
- A tela de entrada também recebeu o efeito, mas não é necessário sair da conta apenas para testar a abertura do catálogo.

Este pacote não publica o aplicativo em loja e não modifica o pacote experimental Samsung.
