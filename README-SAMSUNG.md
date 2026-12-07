# Aura Player na TV Samsung (Tizen)

Esta branch (`feature/samsung-tizen`) reaproveita o mesmo
HTML/CSS/JS da base atual em grade (`feature/versao-final-grade-lg`:
tela inicial Início, Local/Premium, modo demonstração, EPG, PIN
parental, busca global, episódio assistido e selo de episódio novo)
e adiciona o que a Samsung pede:

- `app/config.xml` — manifesto Tizen TV (o LG continua lendo o
  `app/appinfo.json`; cada plataforma ignora o arquivo da outra);
- detecção de plataforma e teclas do controle Samsung
  (Return/Back, Play/Pause, Stop, avanço/retrocesso, CH+/CH− e
  numéricas), registradas com `tizen.tvinputdevice.registerKey`;
- player **AVPlay** (`webapis.avplay`) quando disponível — na
  Samsung o vídeo HTML5 não toca HLS/streaming adaptativo, por isso
  o AVPlay é o caminho principal lá. Sem AVPlay, o app cai para o
  vídeo HTML5 (mesmo player da LG);
- `scripts/build-tizen.sh` — monta o pacote `.wgt`.

> **Player neutro:** igual à versão LG, o Aura Player não fornece
> conteúdo, listas nem assinaturas. O usuário conecta a fonte do
> próprio provedor licenciado. Não há servidor pré-carregado.

> **Ainda não testado numa TV Samsung real.** O código foi escrito
> seguindo a documentação da Samsung e testado só com testes
> unitários locais. A primeira instalação numa TV de verdade é o
> teste que falta (ver "Limitações e testes pendentes").

## Equivalente ao ares da LG

Na LG você usa o ares CLI (via SSH) para enviar o `.ipk`. Na
Samsung o equivalente **não é SSH**: é a ferramenta **`sdb`**
(Smart Development Bridge), que vem com o Tizen Studio, mais a CLI
**`tizen`** para empacotar/assinar/instalar. O pacote da Samsung
chama-se **`.wgt`** (na LG é `.ipk`).

| LG webOS | Samsung Tizen |
|---|---|
| Developer Mode no app da TV | Developer Mode em Apps + `12345` |
| `ares-package app` | `sh scripts/build-tizen.sh` (ou `tizen package`) |
| `ares-install --device tv app.ipk` | `sdb connect <IP-da-TV>:26101` + `tizen install` |
| `ares-launch --device tv <id>` | `tizen run -p AuraPlayer.AuraPlayer` |
| Assinatura feita pela LG no processo da loja | Certificado seu, amarrado ao DUID da sua TV |

A diferença mais chata: **a Samsung exige pacote assinado com um
certificado seu**, e o certificado de distribuição fica amarrado
ao **DUID** (identificador único) da TV onde você vai instalar.
Um `.wgt` assinado para a sua TV não instala na TV de outra
pessoa. Guarde o certificado: atualizações futuras precisam do
mesmo certificado de autor, senão a TV trata como outro app.
**Nunca versione certificado, senha ou chave neste repositório.**

## Passo a passo: rodar na sua TV Samsung (Developer Mode)

Pré-requisitos: TV Samsung Smart TV (Tizen) e computador na
**mesma rede local**.

### 1. Ativar o Developer Mode na TV

1. Na TV, abra **Apps**.
2. Digite **`12345`** no controle (teclado numérico na tela, se o
   controle não tiver números). Abre a janela do Developer Mode.
   Em alguns modelos o caminho é Apps → configurações do app →
   `12345`; o código é o mesmo.
3. Ligue **Developer Mode: On**.
4. Em **Host PC IP**, informe o IP do seu computador na rede
   local (ex.: `192.168.0.25`). Não use `127.0.0.1`.
5. Confirme e **reinicie a TV**. Ao voltar, a tela de Apps mostra
   a indicação de Developer Mode.

Anote também o **IP da TV** (Configurações → Rede → Status da
rede → Configurações de IP).

### 2. Instalar o Tizen Studio no computador

1. Baixe o **Tizen Studio** no site Samsung Developers
   (developer.samsung.com) e instale.
2. Abra o **Package Manager** e instale, na aba de extensões:
   **TV Extensions** e **Samsung Certificate Extension**
   (além das ferramentas base/CLI do Tizen).
3. As ferramentas de linha de comando ficam em
   `~/tizen-studio/tools/` (`sdb`) e
   `~/tizen-studio/tools/ide/bin/` (`tizen`) no Linux/macOS, ou
   `C:\tizen-studio\tools\` no Windows. Elas **não** entram no
   PATH sozinhas: adicione essas pastas ao PATH ou use o caminho
   completo.

### 3. Criar o certificado Samsung (com o DUID da TV)

1. Conecte na TV para confirmar a comunicação e pegar o DUID:

   ```sh
   sdb connect <IP-da-TV>:26101
   sdb devices
   sdb -s <IP-da-TV>:26101 shell 0 getduid
   ```

2. No Tizen Studio, abra **Tools → Certificate Manager**.
3. Crie um perfil de certificado **Samsung** (não "Tizen"):
   - faça login com a sua conta Samsung quando pedido;
   - crie o certificado de **autor** (author);
   - crie o certificado de **distribuidor** (distributor)
     informando o **DUID** da sua TV.
4. Dê um nome ao perfil (ex.: `aura`) e deixe-o ativo. Confira:

   ```sh
   tizen security-profiles list
   ```

### 4. Empacotar, instalar e abrir

Na raiz deste repositório:

```sh
# 1) Empacota e assina com o seu perfil (gera dist/AuraPlayer.wgt)
TIZEN_PROFILE=aura sh scripts/build-tizen.sh

# 2) Conecta na TV (se ainda não conectou)
sdb connect <IP-da-TV>:26101
sdb devices

# 3) Instala e abre o app
tizen install -n AuraPlayer.wgt -s <IP-da-TV>:26101 -- dist
tizen run -p AuraPlayer.AuraPlayer -s <IP-da-TV>:26101
```

Sem `TIZEN_PROFILE`, o script gera um `.wgt` **não assinado**, só
para inspeção — ele **não instala** numa TV Samsung real.

Para atualizar depois de mudar o código, repita o passo 4 (mesmo
certificado). Se a instalação recusar por versão/assinatura,
desinstale a versão anterior na TV e instale de novo.

## Publicar na loja da Samsung (Samsung Apps TV)

A publicação é pelo **Samsung Apps TV Seller Office**
(developer.samsung.com → TV Seller Office), com conta Samsung:

1. Registre o aplicativo e envie o pacote **`.wgt` assinado com
   certificado Samsung** (autor + distribuidor da conta vendedora;
   pacote assinado com certificado de teste não é aceito).
2. Prepare os materiais da ficha: ícones nos tamanhos pedidos
   (incluindo imagem 1920×1080 para modelos 2016+), screenshots
   1280×720 ou 1920×1080, nome/descrição por idioma e o documento
   de descrição da interface (UI description, em PPTX no modelo
   da Samsung).
3. No upload roda um **pré-teste automático** do pacote; depois
   você informa país de serviço, cobrança, recursos e
   **informações de teste** para a equipe de certificação.
4. Solicite a publicação escolhendo o **grupo de modelos** de TV.
   A Samsung revisa e faz o teste de verificação; defeito encontrado
   precisa ser corrigido e reenviado. Aprovado, o app entra na
   loja daquele grupo de modelos e país.
5. Atualizações repetem o ciclo: novo pacote (suba a versão no
   `app/config.xml` — a loja recusa versão já vista), pré-teste e
   nova certificação.

### Alertas honestos sobre a loja Samsung

- **Vendedor público só distribui nos Estados Unidos.** Ao se
  cadastrar no Seller Office você vira "public seller" e só pode
  publicar para os EUA. Para publicar no **Brasil** (ou outros
  países) é preciso **solicitar parceria** e ter aprovação da
  Samsung (gerente de conteúdo). Isso torna a loja Samsung bem
  mais fechada que a da LG para um desenvolvedor individual
  brasileiro — considere isso antes de investir na certificação.
- **Risco de conteúdo:** o mesmo da LG. Player genérico passa por
  teste de conteúdo; posicione como player neutro sem conteúdo,
  sem lista/servidor embutido, screenshots limpas (sem marcas,
  pôsteres ou logos de terceiros) e forneça o **modo demonstração** do app ("Ver demonstração",
  catálogo de exemplo e streams públicos) para a equipe de
  certificação conseguir testar sem lista nem conta. Sem isso, a reprovação é provável. Não há garantia de
  aprovação.
- **Cobrança do Premium:** não está integrada. Na loja Samsung,
  qualquer cobrança precisa seguir as regras de billing da
  Samsung (Samsung Checkout) e os termos vigentes do Seller
  Office — valide antes de vender por lá; não use ativação manual
  para contornar o billing da loja.

## Limitações e testes pendentes

- **Sem teste em TV Samsung real ainda.** Falta validar, num
  modelo/ano/Tizen concreto: instalação com certificado, abertura
  do app, navegação pelo controle, login no serviço, reprodução
  ao vivo (HLS `.m3u8` e `.ts`), filme/série (mp4/mkv), retomada
  de progresso, próximo episódio, zapping e saída pelo Return.
- **Áudio e legendas no AVPlay ainda não estão ligados:** os
  botões Áudio/Legendas ficam ocultos no backend Samsung (na LG
  eles aparecem quando a TV expõe as faixas). Ligar isso pede
  `getTotalTrackInfo`/`setSelectTrack` do AVPlay e teste em TV
  real com conteúdo com várias faixas.
- **Formatos dependem da TV:** codec/container que a TV não
  decodifica continua não tocando, igual à LG. O app tenta
  recuperar e, em último caso, o vídeo HTML5; se nada funcionar,
  mostra o erro em português.
- **Ícone do pacote** é o `app/icon.png` atual (80×80). Para a
  loja serão necessários os tamanhos oficiais (ver acima).
- O `required_version` do `config.xml` está em `2.3` para cobrir
  TVs mais antigas; se o teste real mostrar problema em modelos
  velhos, suba esse mínimo e documente os modelos suportados.

## Testes locais (sem TV)

```sh
node --check app/app.js
npm test
sh scripts/build-tizen.sh   # .wgt não assinado, só inspeção
```
