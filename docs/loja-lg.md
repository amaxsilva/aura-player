# Publicar o Aura Player na LG Content Store (LG Seller Lounge)

Guia de preparação. Nada foi submetido ainda. Fontes oficiais:
[processo de aprovação](https://webostv.developer.lge.com/distribute/app-approval-process),
[appinfo.json](https://webostv.developer.lge.com/develop/references/appinfo-json),
[botão Voltar](https://webostv.developer.lge.com/develop/guides/back-button),
[recursos do app](https://webostv.developer.lge.com/develop/getting-started/app-resources).

## Posicionamento (o ponto mais importante)

O Aura Player é um **reprodutor neutro sem conteúdo**: nenhuma lista, canal,
logo ou credencial embutida; o usuário conecta a fonte do próprio provedor
licenciado. Manter isso na descrição, nas screenshots e no UX Scenario.
Evitar termos como "canais liberados", nomes de emissoras/operadoras e
qualquer promessa de conteúdo. Mesmo assim, player genérico pode ser
recusado no teste de conteúdo da LG — não há garantia de aprovação.
Considere perguntar antes no 1:1 Q&A do Seller Lounge.

## Passo a passo

1. Criar conta **Individual Seller** no LG Seller Lounge
   (`seller.lgappstv.com`) com LG Account. Sem taxa relatada; confirmar nos
   termos vigentes. Brasil está no ecossistema da loja.
2. Registrar o app com o ID definitivo **`com.amaxsilva.aura.player`**
   (igual ao `appinfo.json`; depois de publicado não muda).
3. Gerar o `.ipk`: `ares-package app -o .` (versão 2.0.0; cada submissão
   precisa de versão maior que a anterior).
4. Testar em TV real via Developer Mode, no webOS mais antigo que pretende
   declarar e num atual: navegação, foco, Magic Remote, Voltar na raiz
   (webOS 6+ mostra popup de saída do sistema; 5 ou anterior abre a Home —
   o app usa `platformBack` quando disponível), teclado virtual, reprodução.
5. Preparar os documentos obrigatórios de QA, baixando os modelos atuais
   do Seller Lounge na data da submissão:
   - **UX Scenario** (roteiro abaixo);
   - **App Self Checklist** preenchido com testes reais. Sem ele, rejeição.
6. Ficha da loja: nome, categoria (Entretenimento), descrição neutra com o
   disclaimer de "sem conteúdo", países (começar só pelo Brasil reduz
   atrito), classificação etária, e-mail de suporte e **URL pública da
   política de privacidade** (`site/privacidade.html` publicada junto com o site/painel na Vercel,
   root directory `site/` — publicado em https://aura-player-alpha.vercel.app/privacidade.html).
7. Imagens (confirmar tamanhos no formulário vigente):
   - ícone 400×400 enviado no Seller Lounge (gerado em `docs/loja-lg-assets/`);
   - screenshots limpas, sem logos de canais/filmes de terceiros, usando
     conteúdo fictício (produzidas em `docs/loja-lg-assets/`);
   - splash 1920×1080 gerada em `docs/loja-lg-assets/` (hoje o app usa só `splashColor`).
   No pacote já existem `icon.png` 80×80 e `largeIcon.png` 130×130.
8. QA sem provedor: botão **Ver demonstração** na tela inicial, com
   catálogo fictício e streams abertos/públicos de teste. Nunca entregar
   lista comercial/pirata para teste.
9. Submeter, acompanhar o QA (pretest, function test, content test),
   corrigir e reenviar se necessário. Planejar 3–8 semanas; a LG não
   promete prazo. Atualizações passam por nova aprovação.
10. Monetização: primeira versão grátis (plano Local) reduz atrito.
    Premium pago exige validar billing (webOS Pay/regras da LG) antes de
    cobrar dentro da loja; código de ativação não deve contornar o billing
    da loja sem validar os termos vigentes.

## UX Scenario (roteiro para o QA)

1. **Abertura sem provedor:** tela de conexão com disclaimer de player
   neutro. Informar servidor/usuário/senha do provedor de teste e conectar.
   Servidor HTTP mostra aviso de conexão sem criptografia.
2. **Filmes/Séries:** fileiras por categoria com destaque no topo; setas
   navegam, OK abre detalhes, botão vermelho adiciona à Minha lista,
   Voltar retorna. "Ver todos" abre a grade da categoria.
3. **Detalhes:** assistir/continuar, favoritar, temporadas e episódios.
4. **Player:** OK/setas mostram OSD, esquerda/direita busca, play/pause,
   Voltar fecha OSD e depois sai do player. Próximo episódio com contagem.
5. **TV ao vivo:** grade de canais com EPG agora/a seguir quando o painel
   oferece; OK reproduz; CH+/CH−, setas e teclas numéricas trocam de canal;
   banner mostra número, nome e programação.
6. **Busca:** ícone de busca abre a busca global (filmes, séries, canais);
   digitar filtra sem acentos; Voltar limpa e retorna.
7. **Favoritos:** grade com filtros Todos/Filmes/Séries/Canais.
8. **Configurações:** plano Local/Premium, conta Aura (entrar, criar,
   recuperar senha, excluir conta), código de ativação Premium, provedores
   salvos (usar/excluir/adicionar), controle parental com PIN, cache,
   política de privacidade dentro do app, versão.
9. **Voltar na raiz** (menu lateral): comportamento da plataforma
   (popup de saída no webOS 6+, Home no 5 ou anterior).
10. **Sem Premium:** nenhum dado sai da TV. **Com Premium ativo:**
    progresso/favoritos sincronizam entre TVs; sem assinatura, volta ao
    Local sem perder dados locais.

## Checklist antes de submeter

- [ ] Conta Individual Seller criada e termos confirmados
- [ ] ID `com.amaxsilva.aura.player` registrado igual ao appinfo
- [ ] `.ipk` 2.0.0 gerado e testado em TV real (antiga e atual)
- [x] Ícone 400×400, splash 1920×1080 e screenshots limpas produzidos (`docs/loja-lg-assets/`)
- [x] Política de privacidade hospedada em URL pública estável
- [x] Modo demonstração para o QA testar sem provedor
- [ ] UX Scenario e Self Checklist atuais preenchidos com testes reais
- [ ] Descrição neutra + disclaimer, países e classificação (suporte: costac404@gmail.com; ver `docs/loja-lg-submissao.md`)
- [x] Backend Premium: projeto Supabase dedicado "Aura Player" criado,
      SQL 001+002+003 aplicados (2026-12-06, tabelas verificadas; banco
      antigo não tocado) e URL/chave novas no app e em `site/config.js`
- [ ] Conta Aura do dono criada, dono inserido em `public.admins` e com
      Premium concedido; site/painel publicado na Vercel
- [ ] Decisão de monetização validada contra as regras de billing da LG
