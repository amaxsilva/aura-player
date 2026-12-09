# Aura Player para Android (TV, celular e tablet)

O mesmo Aura Player da LG/webOS, empacotado como APK Android instalável em
**Android TV / Google TV**, **celular** e **tablet**, com layout responsivo
para telas menores. Um único APK serve para os três: ele aparece no launcher
comum do celular/tablet e no launcher Leanback da Android TV.

- **Package:** `com.amaxsilva.aura.player` (o mesmo id da versão LG)
- **Versão:** 2.0.1 (versionCode 201)
- **Android mínimo:** 5.0 (API 21) · **target:** API 34
- **Orientação:** paisagem (sensorLandscape), tela cheia imersiva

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
    android.css             responsivo: amplia texto/toque em tablet e celular
    android.js              classifica o aparelho, gestos de toque, ponte nativa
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
  de teclas enquanto o teclado virtual está aberto) e `isTv()`.
- **Controle remoto:** a Activity traduz as teclas Android para os códigos
  que a base web já entende — D-pad (37–40), OK/Enter (13), Voltar do Android
  vira Escape (27: fecha player/modal e, na raiz, pergunta se quer sair),
  mídia play/pause/stop/FF/RW (415/19/179/413/417/412), canal +/− e
  PageUp/Down (33/34), números 0–9 (troca de canal digitando) e botões
  coloridos (403–406).
- **Toque:** tocar ativa itens (a base já trata clique), deslizar move o foco
  na direção do gesto (listas, grades e categorias) e tocar na área livre do
  player abre o OSD, como o OK do controle.

### Responsivo de verdade (não só encolher)

A base web desenha num palco de 1920×1080 escalado para a tela. Numa TV isso
é o ideal; num celular em paisagem a escala cai para ≈0,35 e texto/alvos de
toque ficariam ilegíveis. Por isso `android.js` classifica o aparelho e
`android.css` adapta:

| Classe | Quando | O que muda |
|---|---|---|
| `.and-tv` | Android TV (Leanback) | Nada: layout original 1920×1080 |
| `.and-tablet` | menor lado > 500px CSS | Tipografia e alvos ≈1,35×, dicas de controle ocultas |
| `.and-phone` | menor lado ≤ 500px CSS | Tipografia e alvos ≈1,8–2×, login simplificado (caixa maior, textos longos do rodapé ocultos — seguem em Configurações), menu/player/modal ampliados |

O palco também é **centralizado** quando a tela não é exatamente 16:9
(celulares 20:9 etc.), em vez de sobrar faixa só de um lado.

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
./build-apk.sh                                  # gera android/build/Aura_Player_Android_2.0.1_teste.apk
./build-apk.sh ~/Downloads/Aura_Player_Android_2.0.1_teste.apk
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
3. Instale e abra o **Aura Player**. Ele roda em paisagem.

### Celular/tablet/TV via adb

```bash
adb install -r Aura_Player_Android_2.0.1_teste.apk
adb shell am start -n com.amaxsilva.aura.player/.MainActivity
```

### Android TV / Google TV

- **Via adb pela rede:** ative Opções do desenvolvedor → Depuração USB/de
  rede na TV, depois:
  ```bash
  adb connect IP_DA_TV:5555
  adb install -r Aura_Player_Android_2.0.1_teste.apk
  ```
- **Manual:** copie o APK para um pendrive, abra com um gerenciador de
  arquivos na TV e instale (permita fontes desconhecidas se pedir).
- O app aparece na fileira de apps da TV com banner próprio (Leanback).

## Como testar

1. **Abertura/login:** logo de abertura, tela "Conectar meu serviço" legível,
   teclado virtual abre nos campos, olhinho mostra/oculta a senha,
   "Ver demonstração" entra sem servidor.
2. **Responsivo:** no celular (paisagem) o texto do login/home/grade deve
   estar legível sem zoom; no tablet, intermediário; na TV, igual à LG.
3. **Toque:** tocar em itens abre; deslizar move o foco nas fileiras/grades/
   categorias; tocar na área livre do player abre os controles.
4. **D-pad/controle (TV):** setas movem o foco, OK abre, Voltar fecha
   player/modal e na raiz pergunta "Sair do Aura Player?"; play/pause,
   canal +/− e números trocam de canal ao vivo.
5. **Voltar (celular):** botão/gesto Voltar fecha player e modais antes de
   sair; com teclado aberto, primeiro fecha o teclado.
6. **Reprodução:** demonstração (HLS público) toca; com o serviço do usuário,
   testar filme, série e canal ao vivo; sair e reabrir mantém login,
   favoritos e Continuar assistindo (localStorage).
7. **Premium (opcional):** login da Conta Aura Premium e sincronização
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

- **Paisagem apenas** (como os apps de streaming): em retrato o Android gira
  para paisagem.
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
- **Tela pequena/ilegível no celular** — confirme que está em paisagem e com
  o APK mais recente (a camada responsiva é injetada no build; APK antigo
  sem ela só encolhe o palco).
- **Login não persiste** — não limpe os dados do app; credenciais ficam no
  localStorage do WebView. Desinstalar apaga.
- **Teclado não abre / D-pad digita no campo** — toque no campo para focar;
  com campo focado o nativo para de interceptar teclas. Na TV, use o teclado
  virtual com o controle.
- **Vídeo sem som ou tela preta com som** — codec de áudio/vídeo não
  suportado pelo WebView do aparelho (ex.: AC3/HEVC); teste outro título/
  formato.
