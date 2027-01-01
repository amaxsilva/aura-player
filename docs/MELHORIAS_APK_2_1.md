# Aura Player Android 2.1.0 — celular e tablet

## Mudanças

- Toque no fundo do vídeo só revela ou esconde os controles. O último botão focado não é reativado.
- Controles desaparecem após cinco segundos sem interação, inclusive com o vídeo pausado. Menus de áudio/legenda, erros e próximo episódio ficam protegidos.
- Arrastar o player não envia setas, avanço ou troca de canal.
- Fileiras e grade passam a usar rolagem nativa, mantendo carregamento sob demanda e reciclagem de células. O último card fica visível quando selecionado.
- Busca direta no início; a busca existente mantém texto/resultados ao voltar dos detalhes.
- “Continuar assistindo” permanece antes dos favoritos e ganha destaque na fileira, mantendo progresso e episódio já existentes.
- Botões do player com nomes acessíveis, alvos de toque e foco de teclado coerente.
- Seleção de áudio idempotente e troca de legenda agrupada em uma chamada final ao Media3.
- Mensagens de reprodução distinguem rede, acesso recusado, conteúdo ausente, limite de conexões e formato/decodificação, sem URLs ou credenciais.
- Fold aberto/tablet com largura mínima de 600 dp permite orientação por sensor fora do player; celular estreito continua em retrato e o player continua em paisagem.
- Tela permanentemente acesa apenas na reprodução no celular/tablet.
- Botão Mini player condicionado ao suporte a picture-in-picture (Android 8+ e recurso disponível). Entrada manual pelo botão; não há entrada automática ao pressionar Home.

## Isolamento da TV

Nenhum arquivo de `app/` foi alterado. O build injeta os novos arquivos apenas na cópia dos assets Android. A experiência de rolagem é instalada somente quando `isTv()` é falso; orientação e tela acesa da Android TV mantêm a política anterior. Não integrar esta branch nas branches de publicação LG/Samsung.

## Validação

- `node --test android/e2e/player-touch.test.cjs`: listeners reais com DOM/relógio simulados.
- `E2E_CHROME=/caminho/chromium node android/e2e/run.cjs`: navegador headless com provedor fictício e ponte Media3 simulada. Inclui toque real via CDP, Fold aberto/fechado, áudio/legendas, buffering, retorno, favoritos e verificação do caminho TV.
- `python3 android/tools/sync-web.py`: confirma aplicação exata dos patches na cópia Android.
- Java verificado quanto à sintaxe; compilação, decodificação Media3, orientação física e PiP exigem toolchain/aparelho Android.

## Antes de instalar

Gerar o APK com SDK/JDK e a mesma chave usada no APK instalado para permitir atualização sem apagar os dados locais. Esta alteração de código não instala nem publica uma nova versão automaticamente. O novo versionCode é 210 e o versionName é 2.1.0.
