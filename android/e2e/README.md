# E2E do Aura Player Android (sem aparelho)

Harness reproduzível que valida a camada Android (`android/web-overlay`)
sobre a base web, sem APK nem aparelho:

- **`mock-server.cjs`** — servidor Node sem dependências: mock Xtream
  (`player_api.php`: auth, categorias/streams/info de filmes e séries,
  episódios, canais ao vivo, `get_short_epg`) com catálogo fictício
  (Filme/Série/Canal "… Mock") + servidor estático dos assets www
  sincronizados (`android/app/src/main/assets/www`). Usuário `e2e`, senha
  `e2e123`. Também roda sozinho: `node mock-server.cjs [porta]`.
- **`native-stub.js`** — stub de `window.AuraAndroid` injetado via
  `addInitScript` antes do `android.js`: registra as chamadas
  (`playerLoad/Play/Pause/Seek/Stop/SelectAudio/SelectSubtitle/
  SetSubtitleStyle` + legados) em `window.__E2E_NATIVE__.calls` e emite
  eventos `window.__AuraNativePlayerEvent({type, position, duration,
  buffered, paused, errorCode, tracks})` com a posição avançando.
  Erro sob demanda: `__E2E_NATIVE__.failNextLoads = n`,
  `__E2E_NATIVE__.emitError(code)`, `__E2E_NATIVE__.emitEnded()`.
- **`run.cjs`** — os fluxos, com assertions por fluxo (falha de um não para
  os demais): login mock → Início; barra inferior de 5 itens (Início,
  Filmes, Séries, TV ao vivo, Mais) e folha Mais (Buscar/Favoritos/
  Perfis/Configurações); trilho largo (Fold aberto/tablet/TV); item ativo,
  geometria (nada cortado, sobreposto ou inalcançável no centro); busca e
  categorias; detalhe de filme/série e favoritar; reproduzir filme,
  episódio e canal pela ponte (URL, posição, pausar/retomar/seek, faixas,
  `ended`, Voltar); erro de reprodução + retry; Voltar em cada nível
  (player, detalhe, seção→Início, Início→confirmar sair, modal, folha
  Mais, teclado); resize 360x800, 412x915, 344x882, 820x900, 800x1280 e
  TV 1920x1080 com `?tv=1`. Rede externa é bloqueada (só 127.0.0.1).
  O Voltar é simulado como no aparelho: `keydown` com `keyCode 27`
  despachado no `document` (igual ao `sendJsKey` do MainActivity); com
  campo focado, o nativo intercepta e só fecha o teclado, então o harness
  apenas tira o foco do campo. O evento de faixas do stub traz
  `tracks:{audio,subtitles}` e também `audio`/`subtitles` no topo, como o
  MainActivity real emite.

## Como rodar

Pré-requisitos já presentes na máquina: Node, Python 3 e o
`playwright-core` + `chrome-headless-shell` em
`~/workspace/android-toolchain/qa` (sem baixar nada).

```sh
cd android/e2e
node run.cjs            # roda sync-web.py, sobe o mock e executa os fluxos
```

Saída: `PASS`/`FAIL` por fluxo com a mensagem da assertion, screenshots em
`shots/` (gitignored, junto de `shots/results.json` com o relatório).
Exit code: `0` tudo passou, `1` algum fluxo falhou, `2` erro de setup.

Opções por variável de ambiente:

- `E2E_NO_SYNC=1` — não roda `android/tools/sync-web.py` antes (usa o www
  já sincronizado).
- `E2E_ONLY=<trecho>` — roda só os fluxos cujo nome contém o trecho
  (ex.: `E2E_ONLY=menu-inferior node run.cjs`).
- `E2E_QA_DIR=<dir>` — onde está o `playwright-core` (padrão:
  `~/workspace/android-toolchain/qa`).
- `E2E_CHROME=<executável>` — Chromium a usar (padrão: o
  `chrome-headless-shell` dentro de `E2E_QA_DIR/browsers`).

> Falha de fluxo aqui é, por desenho, suspeita de bug do app (menu,
> ponte, Voltar) — o harness não corrige o app; o screenshot
> `shots/falha-<fluxo>.png` mostra o estado no momento da falha.
