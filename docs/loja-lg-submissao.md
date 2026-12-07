# Aura Player — dados prontos para o LG Seller Lounge

Documento de preparação. **Nada foi enviado à LG.** Copie cada campo para o
formulário vigente do Seller Lounge e revise antes de submeter. Não envie
login/senha da conta LG para ninguém; o preenchimento final é feito pelo dono
na própria conta.

## Identificação

- **Nome do app:** Aura Player
- **App ID (igual ao `appinfo.json`, definitivo):** `com.amaxsilva.aura.player`
- **Versão:** 2.0.0
- **Categoria sugerida:** Entretenimento (Entertainment)
- **Países:** Brasil (começar só pelo Brasil reduz atrito de idioma/suporte)
- **Idioma da ficha:** Português (Brasil)
- **Preço:** Grátis (plano Local). Premium é sincronização opcional; validar
  as regras de cobrança da LG antes de cobrar dentro da loja.
- **URL da política de privacidade:**
  https://aura-player-alpha.vercel.app/privacidade.html
- **E-mail de suporte:** costac404@gmail.com
- **Site (opcional):** https://aura-player-alpha.vercel.app/

## Descrição curta (pt-BR)

Reprodutor de mídia neutro para a sua TV LG: conecte a sua própria fonte
licenciada e assista a filmes, séries e TV ao vivo com uma interface feita
para o controle remoto.

## Descrição longa (pt-BR)

O Aura Player é um reprodutor de mídia para TVs LG webOS. Ele **não fornece
conteúdo, listas, canais nem assinaturas**: você conecta a fonte do seu
próprio provedor licenciado, informando a URL, o usuário e a senha que ele
forneceu, e é responsável por ter direitos sobre essa fonte. As credenciais
do seu serviço ficam somente nesta TV.

Recursos:

- Filmes e séries organizados por categoria, com detalhes, temporadas e
  episódios;
- TV ao vivo com grade de canais e guia de programação (agora/a seguir)
  quando o provedor oferece;
- Busca global em filmes, séries e canais;
- Favoritos (Minha lista) e continuar assistindo de onde parou;
- Vários provedores salvos, para trocar de fonte sem redigitar;
- Controle parental com PIN e ocultação de categorias adultas;
- Navegação completa pelo controle remoto, incluindo Magic Remote, teclas
  numéricas de canal e CH+/CH−.

Planos:

- **Local (grátis):** tudo fica salvo somente nesta TV. Nenhum dado sai do
  aparelho.
- **Premium (opcional):** conta Aura para sincronizar favoritos e progresso
  entre TVs. Se o Premium expirar, o app volta ao modo Local sem apagar o
  que está na TV.

É necessário ter um serviço/provedor próprio compatível. O Aura Player não
vende nem inclui nenhum conteúdo.

## Classificação etária sugerida

**Sugerida: livre/geral para o app em si, com observação ao QA** — o app não
contém conteúdo próprio; o conteúdo exibido depende da fonte que o usuário
conecta. Como essa fonte pode incluir categorias adultas, o app oferece PIN
parental e ocultação dessas categorias. Se o formulário brasileiro exigir
faixa por conteúdo acessível via fonte do usuário, o dono deve confirmar a
faixa mais conservadora oferecida (ex.: 18 anos) antes de enviar, pois a
classificação final é responsabilidade do vendedor.

## Imagens

Geradas em `docs/loja-lg-assets/` (ver README da pasta e
`scripts/gerar-assets-lg.py`), sem conteúdo de terceiros, sem logos e sem
dados pessoais, com dados fictícios ("Canal Exemplo", "Filme Exemplo"):

- `icon-400x400.png` — 400×400 (ícone enviado no Seller Lounge);
- `splash-1920x1080.png` — 1920×1080;
- `screenshot-01-conectar-1920x1080.png`;
- `screenshot-02-filmes-1920x1080.png`;
- `screenshot-03-tv-ao-vivo-1920x1080.png`;
- `screenshot-04-configuracoes-1920x1080.png`.

Confirmar no formulário vigente quantidades/tamanhos aceitos. Se a LG pedir
capturas reais do aparelho, recapturar as mesmas telas na TV com a conta de
teste legal.

## UX Scenario (roteiro para o QA da LG)

Transferir para o modelo oficial vigente do UX Scenario antes do envio.

1. **Abertura sem provedor:** tela "Conectar meu serviço" com o aviso de
   reprodutor neutro. Para testar sem provedor, tocar em **Ver
   demonstração**: catálogo fictício rotulado como demonstração, com filmes
   abertos e streams públicos de teste. Com provedor próprio, informar
   URL/usuário/senha e tocar em Conectar; servidor HTTP mostra aviso de
   conexão sem criptografia.
2. **Filmes:** fileiras por categoria com destaque no topo. Setas navegam,
   OK abre detalhes, botão vermelho adiciona à Minha lista, Voltar retorna.
   "Ver todos" abre a grade da categoria.
3. **Séries e detalhes:** assistir/continuar, favoritar, temporadas e
   episódios; próximo episódio com contagem regressiva.
4. **Player:** OK/setas mostram o menu em tela; esquerda/direita busca;
   play/pause; Voltar fecha o menu e depois sai do player.
5. **TV ao vivo:** grade de canais com guia agora/a seguir quando o provedor
   oferece; OK reproduz; CH+/CH−, setas e teclas numéricas trocam de canal;
   banner mostra número, nome e programação.
6. **Busca:** ícone de busca abre a busca global (filmes, séries, canais);
   digitar filtra sem acentos; Voltar limpa e retorna.
7. **Favoritos:** grade com filtros Todos/Filmes/Séries/Canais.
8. **Configurações:** plano Local/Premium, conta Aura opcional (entrar,
   criar, recuperar senha, excluir conta), provedores salvos, controle
   parental com PIN, cache, política de privacidade e versão.
9. **Voltar na raiz:** comportamento da plataforma (Home/popup de saída
   conforme a versão do webOS).
10. **Sem Premium:** nenhum dado sai da TV. **Com Premium ativo:**
    favoritos/progresso sincronizam; ao expirar, volta ao Local sem perder
    dados locais.

## Instruções para o QA da LG (campo de informações de teste)

> O Aura Player é um reprodutor neutro e não inclui conteúdo, listas ou
> credenciais de provedor. **Para testar sem provedor, use o botão "Ver
> demonstração" na tela inicial:** ele abre um catálogo fictício rotulado
> como demonstração (canais/filmes/séries de exemplo) usando apenas filmes
> abertos da Blender Foundation (CC BY 3.0) e streams públicos de teste,
> permitindo navegar, buscar, favoritar e reproduzir. Sair da demonstração
> fica em Configurações → Sair da demonstração. O uso real exige a fonte
> licenciada do próprio usuário; nenhuma lista comercial ou sem direitos
> deve ser usada para teste. Aparelho de teste do dono: LG UHD 60
> polegadas, ano provável 2024/2025 (modelo/webOS a confirmar).

## Pacote .ipk

Não gerado neste ambiente (ferramenta `ares-package` indisponível). Gerar na
máquina com o webOS TV CLI instalado, a partir da raiz do repositório:

```sh
ares-package app -o .
```

Isso produz `com.amaxsilva.aura.player_2.0.0_all.ipk`. Instalar e testar via
Developer Mode na TV real antes de enviar; cada submissão precisa de versão
maior que a anterior.

## O que falta antes do envio final (só o dono resolve)

- [ ] Confirmar modelo exato/webOS da LG UHD 60" (2024/2025) e testar em TV real pelo modo demonstração
      (navegação, Magic Remote, Voltar, teclado, reprodução, desempenho);
- [ ] Baixar os modelos oficiais vigentes de Self Checklist e UX Scenario
      no Seller Lounge e transferir `docs/loja-lg-checklist.md` e o roteiro
      acima, atualizando os itens "Pendente" com os resultados reais;
- [ ] Confirmar classificação etária (e-mail de suporte definido: costac404@gmail.com);
- [ ] Gerar o `.ipk` com `ares-package app -o .` e validar a instalação;
- [ ] Criar a conta Aura do dono, marcá-lo como administrador e testar o
      Premium de ponta a ponta (se for declarar o Premium na ficha);
- [ ] Validar regras de cobrança da LG antes de cobrar o Premium na loja;
- [ ] Revisão final de todos os campos na própria conta LG Seller e envio
      pelo dono. Aprovação não é garantida: player genérico pode ser
      recusado no teste de conteúdo.
