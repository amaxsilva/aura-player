# Aura Player para Android (TV, celular e tablet)

O mesmo Aura Player da LG/webOS, empacotado como APK Android instalável em
**Android TV / Google TV**, **celular** e **tablet**, com layout responsivo
para telas menores. Um único APK serve para os três: ele aparece no launcher
comum do celular/tablet e no launcher Leanback da Android TV.

- **Package:** `com.amaxsilva.aura.player` (o mesmo id da versão LG)
- **Versão:** 2.0.1 (versionCode 201)
- **Android mínimo:** 5.0 (API 21) · **target:** API 34
- **Orientação:** TV/TV Box sempre landscape; celular/tablet **portrait**
  na navegação/login e landscape só durante a reprodução

> Este é um APK de **teste** (assinatura debug). Não é build de loja:
> publicação na Play Store exige AAB assinado com chave de release própria
> (ver seção "Play Store").

## Objetivo

Reaproveitar 100% da base web canônica (`app/`, a mesma da branch
`feature/versao-final-grade-lg`) sem alterá-la, para que correções feitas
para a LG valham também no Android e vice-versa. A versão LG/webOS não é
tocada por nada desta pasta: a camada Android é isolada em `android/`.

## Arquitetura

```
app/                        base web canônica (LG/webOS) — NÃO alterada
android/
  build-apk.sh              gera o APK (aapt2 + javac + d8 + zipalign + apksigner)
  tools/sync-web.py         copia app/ p/ os assets e injeta a camada Android
  web-overlay/
    android.css             responsivo portrait + amplia texto/toque
    android.js              classifica aparelho, viewport, player, gestos, ponte
  app/src/main/
    AndroidManifest.xml     launcher celular + Leanback TV, banner, permissões
    java/com/amaxsilva/aura/player/MainActivity.java
    res/                    ícones (legado + adaptativo), banner TV, tema
    assets/www/             GERADO pelo sync-web.py (não versionado)
```

- **Activity única em Java puro** (sem AndroidX/Gradle): um `WebView` em tela
  cheia carrega `file:///android_asset/www/index.html`.
- O `sync-web.py` copia `index.html`, `styles.css`, `app.js` e `assets/` de
  `app/`, troca o viewport fixo 1920×1080 por `width=device-width` e injeta
  `android.css`/`android.js`. Nenhum arquivo de `app/` é modificado.
- **WebView configurado para o uso real:** JavaScript, `localStorage`/DOM
  storage (credenciais do serviço ficam só no aparelho, favoritos e
  progresso persistem), autoplay de vídeo sem gesto, conteúdo misto e HTTP
  liberados de forma consciente (ver "HTTP"), vídeo em tela cheia via
  `WebChromeClient`, tela sempre acesa durante o uso.
- **Ponte nativa mínima** (`window.AuraAndroid`): `exit()` (o `window.close()`
  da base web vira sair do app), `setInputFocused()` (pausa a interceptação
  de teclas enquanto o teclado virtual está aberto), `isTv()` e
  `setPlayerActive()` (estado real da tela de reprodução, para orientação).
- **Orientação dinâmica:** sem `screenOrientation` fixo no manifesto. A
  Activity detecta TV por UiMode television, Leanback, feature de TV ou
  TV Box sem touchscreen com D-pad (celular comum nunca entra nisso) e
  mantém landscape sempre. Celular/tablet fica em `sensorPortrait` fora do
  player e vai para `sensorLandscape` somente com `#screen-player.active`
  (filme, série/episódio, canal, próximo episódio e tela de erro); ao
  fechar/voltar/terminar, retorna ao portrait. `configChanges` completo
  evita recriar Activity/WebView na rotação, preservando login/foco/progresso.
- **Controle remoto:** a Activity traduz as teclas Android para os códigos
  que a base web já entende — D-pad (37–40), OK/Enter (13), Voltar do Android
  vira Escape (27: fecha player/modal e, na raiz, pergunta se quer sair),
  mídia play/pause/stop/FF/RW (415/19/179/413/417/412), canal +/− e
  PageUp/Down (33/34), números 0–9 (troca de canal digitando) e botões
  coloridos (403–406).
- **Toque:** tocar ativa itens (a base já trata clique), deslizar move o foco
  na direção do gesto (listas, grades e categorias) e tocar na área livre do
  player abre o OSD, como o OK do controle.

### Responsivo fluido em 100% da tela (sem palco fixo)

A v2 usava um palco lógico fixo escalado; num Galaxy Z Fold aberto (tela
quase quadrada) isso virava uma faixa ancorada à esquerda com área preta
à direita e embaixo. A v3 remove o palco: `#app` e as telas ocupam
**100% da largura e altura reais do WebView** em qualquer proporção, com
tamanhos em `clamp()`/`vw`/`vh`, breakpoints por largura e variáveis
`--app-w`/`--app-h` vindas do `visualViewport` (reagem na hora a
fold/unfold, rotação e teclado, sem reload nem perda de estado). Fundo
da interface cobre a viewport inteira; conteúdo largo tem largura
máxima centralizada, nunca ancorada num canto.

| Classe | Quando | O que muda |
|---|---|---|
| `.and-tv` | Android TV/TV Box | Landscape sempre, menu lateral, layout fluido |
| `.and-portrait` | celular/tablet fora do player | Login centralizado/rolável, hero compacto, categorias em faixa rolável |
| `.and-portrait` estreito (<700px) | celular, Fold fechado | Menu como barra inferior de toque |
| `.and-portrait.and-wide` (≥700px) | Fold aberto, tablet | Trilho lateral com rótulos, login em duas colunas ≥900px |
| `.and-player` | reprodução ativa | Landscape fullscreen, OSD tocável |
| `.and-keyboard` | campo focado | Login rolável na altura útil, campo trazido ao centro |

Cards de fileiras/grade usam `--card-zoom` calculado pela largura real:
a largura visual do card fica proporcional à tela e o número de colunas
recalcula sozinho (celular estreito, Fold aberto e TV têm colunas
diferentes, sem cortes). Com o teclado aberto, a altura útil
(`visualViewport`) encolhe o app e o formulário continua visível e
rolável, sem encolher para um canto.

Matriz de telas conferida em QA visual headless (login, home e grade):
360×800, 412×915, Fold fechado 344×882, Fold aberto 820×900 e 900×820,
tablet 800×1280 e 1280×800, TV 1920×1080 e 1280×720 — app preenchendo
a viewport inteira em todas.

## Requisitos para gerar o APK

- **JDK 17** (ex.: Eclipse Temurin) — variável `JAVA_HOME`.
- **Android SDK** com `platforms;android-34` e `build-tools;34.0.0` —
  variável `ANDROID_HOME` (ou `ANDROID_SDK_ROOT`).
- **Python 3** (para o `sync-web.py`) e `zip` no PATH.
- Não precisa de Gradle nem Android Studio para o APK de teste.

Instalação típica do SDK (com Android Studio ou command-line tools):

```bash
sdkmanager "platforms;android-34" "build-tools;34.0.0" "platform-tools"
```

## Como gerar o APK de teste (debug)

```bash
cd android
./build-apk.sh                                  # gera android/build/Aura_Player_Android_2.0.1_teste_v3.apk
./build-apk.sh ~/Downloads/Aura_Player_Android_2.0.1_teste_v3.apk
```

O script: sincroniza a base web, compila recursos/manifesto com `aapt2`,
compila o Java com `javac`, gera o dex com `d8`, alinha com `zipalign` e
assina com `apksigner`. Na primeira execução ele cria `android/debug.keystore`
(chave de debug local, **não versionada**). No fim ele imprime a verificação
de assinatura, o `aapt dump badging`, tamanho e SHA-256.

> Assinatura debug serve para instalar e testar. Aparelhos recusam atualizar
> um app debug com outro assinado por chave diferente (e vice-versa): se
> trocar de chave, desinstale antes.

## Instalar

### Celular/tablet (manual)

1. Copie o `.apk` para o aparelho (USB, Drive, WhatsApp, e-mail…).
2. Abra o arquivo e permita "instalar apps desconhecidos" para o app que
   abriu o arquivo, se o Android pedir.
3. Instale e abra o **Aura Player**. No celular/tablet ele abre em
   vertical; só gira ao reproduzir um título/canal.

### Celular/tablet/TV via adb

```bash
adb install -r Aura_Player_Android_2.0.1_teste_v3.apk
adb shell am start -n com.amaxsilva.aura.player/.MainActivity
```

### Android TV / Google TV

- **Via adb pela rede:** ative Opções do desenvolvedor → Depuração USB/de
  rede na TV, depois:
  ```bash
  adb connect IP_DA_TV:5555
  adb install -r Aura_Player_Android_2.0.1_teste_v3.apk
  ```
- **Manual:** copie o APK para um pendrive, abra com um gerenciador de
  arquivos na TV e instale (permita fontes desconhecidas se pedir).
- O app aparece na fileira de apps da TV com banner próprio (Leanback).

## Como testar

1. **Abertura/login (celular/tablet):** app abre em **vertical**; logo,
   tela "Conectar meu serviço" empilhada e legível, teclado virtual abre
   nos campos sem encolher tudo, olhinho mostra/oculta a senha,
   "Ver demonstração" entra sem servidor. Girar o aparelho fora do player
   mantém vertical.
2. **Responsivo portrait:** home/fileiras, menu inferior, busca, categorias
   (faixa horizontal rolável), grade, detalhes/episódios, favoritos, perfis
   e configurações legíveis sem zoom e sem cortes; rolagem por toque nas
   telas longas. No tablet, layout mais amplo, ainda vertical fora do player.
3. **Player:** tocar num filme/série/canal gira para **horizontal**
   fullscreen; OSD tocável; Voltar sai do player, volta à tela anterior e
   retorna à **vertical** sem perder login/foco. Repetir com episódio,
   próximo episódio e canal ao vivo. Na TV/TV Box, tudo já nasce horizontal
   e nunca gira para vertical.
4. **Toque:** tocar em itens abre; deslizar move o foco nas fileiras/grades;
   tocar na área livre do player abre os controles.
5. **D-pad/controle (TV):** setas movem o foco, OK abre, Voltar fecha
   player/modal e na raiz pergunta "Sair do Aura Player?"; play/pause,
   canal +/− e números trocam de canal ao vivo.
6. **Voltar (celular):** botão/gesto Voltar fecha player e modais antes de
   sair; com teclado aberto, primeiro fecha o teclado.
7. **Reprodução:** demonstração (HLS público) toca; com o serviço do usuário,
   testar filme, série e canal ao vivo; sair e reabrir mantém login,
   favoritos e Continuar assistindo (localStorage).
8. **Premium (opcional):** login da Conta Aura Premium e sincronização
   funcionam como na LG (mesmo Supabase), respeitando os 3 perfis.

## Limitações conhecidas

### Codecs, HLS e TS (importante)

A reprodução usa o **player HTML5 do WebView** (Chromium do aparelho), não o
ExoPlayer/Media3. Na prática:

- **HLS (.m3u8)** — o formato principal do app (TV ao vivo tenta `.m3u8`
  primeiro): o WebView do Android reproduz HLS nativamente na maioria dos
  aparelhos atuais. A demonstração usa HLS público e é o primeiro teste.
- **MPEG-TS (.ts)** — o app tenta `.ts` como alternativa quando o `.m3u8`
  falha, mas o WebView **geralmente não reproduz TS puro**. Se o serviço só
  entregar TS, o canal pode não abrir no Android mesmo funcionando na LG.
- **MP4/WebM** com H.264/AAC: ok. **MKV, HEVC/H.265, AC3/DTS, AV1** dependem
  do aparelho/WebView e frequentemente **não** tocam. Legendas embutidas e
  múltiplas faixas de áudio seguem a mesma limitação da base web.
- Se os testes mostrarem que TS/HEVC são necessários, o próximo passo é uma
  ponte **Media3/ExoPlayer** nativa por trás da mesma interface (o ExoPlayer
  lida com HLS/TS/MP4 e codecs do aparelho de forma muito mais ampla). Isso
  foi deixado fora deste primeiro APK para priorizar um teste funcional
  rápido, sem quebrar a base LG.

### HTTP

`usesCleartextTraffic=true` e conteúdo misto liberado são **conscientes**: o
servidor é do próprio usuário e muitas vezes só oferece HTTP. A tela de login
já avisa quando a URL é HTTP sem criptografia e recomenda HTTPS. Credenciais
do serviço continuam só no aparelho (localStorage), nunca no banco do Aura.

### Outros

- **Orientação:** celular/tablet navega em vertical e só reproduz em
  horizontal; TV/TV Box sempre horizontal. TV Box que se declare como
  celular com touchscreen e sem Leanback/UiMode TV pode ser tratada como
  tablet (portrait fora do player).
- **Assinatura debug**: não serve para loja nem para atualizar build release.
- Sem Android Auto, picture-in-picture, Chromecast ou busca por voz nesta
  versão.
- O desempenho de capas/grades depende do WebView do aparelho; TVs Android
  muito antigas (WebView desatualizado) podem ficar lentas.

## Release e Play Store (quando for a hora)

Publicar na Play Store exige mais do que este APK:

1. **Chave de release própria** (keystore guardado com backup; perder a chave
   impede atualizar o app) e assinatura release — nunca a debug.
2. **AAB (Android App Bundle)** em vez de APK. O caminho prático é migrar o
   build para **Gradle + Android Gradle Plugin** (ou gerar o bundle com
   `bundletool` a partir dos mesmos módulos), mantendo esta estrutura de
   fontes.
3. Conta de desenvolvedor Google Play, ficha da loja, política de
   privacidade pública (já existe), classificação etária, declaração de
   segurança de dados e revisão de conteúdo — reprodutor neutro, sem
   conteúdo/listas embutidos, como na submissão LG.
4. Para Android TV na Play: banner, Leanback e testes de qualidade de TV
   (já contemplados no manifesto).
5. Cobrança do Premium fora do app precisa respeitar as regras da Play
   (assinatura digital dentro do app tende a exigir Google Play Billing).

## Estrutura de pastas

Ver "Arquitetura" acima. Arquivos **gerados e não versionados**:
`android/build/`, `android/debug.keystore`, `*.apk`/`*.aab` e
`android/app/src/main/assets/www/` (cópia da base web; a fonte é `../app`).
Os PNGs de ícone/banner em `res/` são versionados; se o conector de envio não
aceitar binários, eles podem ser regenerados a partir de `marca/` e
`app/splash.png` (ícone 48–192px por densidade, adaptativo 432×432 com a
marca transparente centralizada em 300px, banner 320×180 do splash).

## Troubleshooting

- **`JDK 17 não encontrado` / `Android SDK não encontrado`** — defina
  `JAVA_HOME`/`ANDROID_HOME` ou instale nos caminhos que o script procura.
- **`INSTALL_FAILED_UPDATE_INCOMPATIBLE`** — já existe o app assinado com
  outra chave; desinstale e instale de novo.
- **App não aparece na TV** — confirme que instalou nesta TV (adb connect no
  IP certo) e procure na fileira de apps; o manifesto declara
  `LEANBACK_LAUNCHER` e banner.
- **Canal não abre, mas abre na LG** — provável formato: serviço entregando
  só `.ts`/HEVC (ver limitações). Teste a demonstração: se ela toca, o
  player está ok e o problema é o formato do serviço.
- **App abre horizontal no celular** — instale o APK v2 ou mais recente;
  a v1 forçava paisagem.
- **App ocupa só parte da tela (Fold/tablet)** — instale o APK v3 ou mais
  recente (`Aura_Player_Android_2.0.1_teste_v3.apk`); a v2 usava palco
  fixo escalado, que não preenchia telas quase quadradas.
- **TV Box abre vertical** — ela não se declarou como TV (sem Leanback/
  UiMode television e com touchscreen declarado); anote modelo/Android
  para ajustar a detecção.
- **Tela pequena/ilegível no celular** — confirme o APK mais recente (a
  camada responsiva portrait é injetada no build).
- **Login não persiste** — não limpe os dados do app; credenciais ficam no
  localStorage do WebView. Desinstalar apaga.
- **Teclado não abre / D-pad digita no campo** — toque no campo para focar;
  com campo focado o nativo para de interceptar teclas. Na TV, use o teclado
  virtual com o controle.
- **Vídeo sem som ou tela preta com som** — codec de áudio/vídeo não
  suportado pelo WebView do aparelho (ex.: AC3/HEVC); teste outro título/
  formato.
