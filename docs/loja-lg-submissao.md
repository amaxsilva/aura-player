# Aura Player — dados prontos para o LG Seller Lounge

Documento de preparação da **v6** (branch `feature/versao-final-grade-lg`,
HEAD `d645d8b`, testes automatizados 56/56). **Nada foi enviado à LG.**
Copie cada campo para o formulário vigente do Seller Lounge e revise antes
de submeter. Não envie login/senha da conta LG para ninguém; o
preenchimento final é feito pelo dono na própria conta, com revisão dele
antes do envio.

Teste real relatado por Amax em 2026-12-07 na LG UHD 60" 2024/2025
(modelo exato/webOS a confirmar): os itens pendentes de teste na TV
basicamente funcionaram. Checklist: **30 Pass · 2 N/A · 0 Pendente**
(`docs/loja-lg-checklist.md`/`.csv`), a transferir para o modelo oficial
vigente baixado no Seller Lounge.

## Identificação

- **Nome do app:** Aura Player
- **App ID (igual ao `appinfo.json`, definitivo):** `com.amaxsilva.aura.player`
- **Versão:** 2.0.0
- **Categoria sugerida:** Entretenimento (Entertainment)
- **Países:** Brasil (começar só pelo Brasil reduz atrito de idioma/suporte)
- **Idioma da ficha:** Português (Brasil)
- **Preço:** Grátis (plano Local). Premium é sincronização opcional;
  validar as regras de cobrança da LG antes de cobrar dentro da loja.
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
do seu serviço ficam somente nesta TV. Um serviço conectado por vez; sair
ou trocar de serviço apaga os dados de acesso salvos.

Recursos:

- Tela inicial (Início) com destaque, Continuar assistindo (filmes e
  séries), Favoritos, filmes/séries recentes e canais ao vivo, com atalhos
  diretos para Filmes, Séries e TV ao vivo;
- Filmes e séries organizados por categoria, com detalhes ricos quando o
  provedor fornece (nota, ano, duração, gênero, classificação, sinopse e
  elenco), temporadas e episódios, episódio assistido e aviso de novo
  episódio;
- TV ao vivo com grade de canais e guia de programação (agora/a seguir)
  quando o provedor oferece;
- Busca global em filmes, séries e canais;
- Favoritos e continuar assistindo de onde parou, com próximo episódio
  avisado a 2 minutos do fim;
- Configuração de legendas (ligar/desligar, idioma preferido, tamanho e
  fundo) e memória da faixa de áudio/legenda escolhida por título, quando
  o stream traz faixas;
- Controle parental com PIN e ocultação de categorias adultas;
- Abertura com logo e som original (desligável nas Configurações) e
  olhinho para mostrar/ocultar a senha nos campos de senha;
- Navegação completa pelo controle remoto, incluindo Magic Remote, teclas
  numéricas de canal, CH+/CH− e PageUp/PageDown.

Planos:

- **Local (grátis):** tudo fica salvo somente nesta TV. Nenhum dado sai do
  aparelho.
- **Premium (opcional):** conta Aura para sincronizar favoritos e
  progresso entre TVs, com **até 3 perfis** por conta (cada perfil com
  favoritos e Continuar assistindo próprios). Se o Premium expirar, o app
  volta ao modo Local sem apagar o que está na TV.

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

Prontas para upload na pasta de preparação do dono
(`your_files/aura-player/lg-submissao/`), sem conteúdo de terceiros, sem
logos e sem dados pessoais, com dados fictícios ("Canal Exemplo",
"Filme Exemplo") e a identidade atual do app:

- `icon-400x400.png` — 400×400 (ícone enviado no Seller Lounge);
- `splash-1920x1080.png` — 1920×1080;
- `screenshot-01-conectar-1920x1080.png`;
- `screenshot-02-inicio-1920x1080.png`;
- `screenshot-03-tv-ao-vivo-1920x1080.png`;
- `screenshot-04-perfis-1920x1080.png`.

Confirmar no formulário vigente quantidades/tamanhos aceitos. Se a LG pedir
capturas reais do aparelho, recapturar as mesmas telas na TV com a conta de
teste legal.

## UX Scenario (roteiro para o QA da LG)

Transferir para o modelo oficial vigente do UX Scenario antes do envio.

1. **Abertura:** logo Aura Player com som curto original (desligável em
   Configurações → Abertura). Sem provedor, tela "Conectar meu serviço"
   com o aviso de reprodutor neutro e olhinho no campo de senha. Para
   testar sem provedor, tocar em **Ver demonstração**: catálogo fictício
   rotulado como demonstração, com filmes abertos e streams públicos de
   teste. Com provedor próprio, informar URL/usuário/senha e tocar em
   Conectar; servidor HTTP mostra aviso de conexão sem criptografia.
2. **Início:** abre no Início quando conectado (e na demonstração):
   destaque no topo, Continuar assistindo como primeira fileira quando há
   itens, Favoritos, recentes e canais ao vivo; atalhos Filmes/Séries/TV
   ao vivo/Favoritos no topo (seta para cima da primeira fileira). Setas
   navegam, OK abre, "Ver todos" abre a grade da seção.
3. **Filmes e séries:** fileiras/grade por categoria; detalhes com nota,
   ano, duração, gênero, classificação, sinopse e elenco quando o
   provedor fornece; assistir/continuar, favoritar, temporadas e
   episódios, marcar episódio assistido, selo "Novo episódio" e próximo
   episódio com contagem regressiva a partir de 2 minutos.
4. **Player:** OK/setas mostram o menu em tela (OSD); esquerda/direita
   busca; Play/Pause alternam; legendas conforme Configurações → Legendas
   quando o stream traz faixas; Voltar fecha o menu e depois sai do
   player.
5. **TV ao vivo:** grade de canais com guia agora/a seguir quando o
   provedor oferece; OK reproduz; CH+/CH−, setas e teclas numéricas
   trocam de canal; banner mostra número, nome e programação.
6. **Busca:** busca global (filmes, séries, canais); digitar filtra sem
   acentos; Voltar limpa e retorna.
7. **Favoritos:** grade com filtros Todos/Filmes/Séries/Canais.
8. **Perfis (Premium):** com Premium ativo, abre em "Quem está
   assistindo?" (até 3 perfis, favoritos/Continuar assistindo separados);
   trocar pelo menu ou Configurações. Sem Premium, abre direto no Início,
   sem tela de perfis.
9. **Configurações:** plano Local/Premium (bloco do plano focável acima do
   e-mail), conta Aura opcional (entrar, criar, recuperar senha, excluir
   conta, olhinho de senha), perfis, legendas, controle parental com PIN,
   som de abertura, cache, política de privacidade, suporte e versão.
   Setas percorrem todos os itens, inclusive saindo de e-mail/senha.
10. **Voltar na raiz:** comportamento da plataforma (Home/popup de saída
    conforme a versão do webOS).
11. **Sem Premium:** nenhum dado sai da TV. **Com Premium ativo:**
    favoritos/progresso sincronizam por perfil; ao expirar, volta ao
    Local sem perder dados locais.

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
> polegadas, 2024/2025 (modelo/webOS a confirmar), teste real relatado em
> 2026-12-07.

## Pacote .ipk

Gerado com `ares-package` a partir da v6 e pronto para upload como
**`Aura_Player_2.0.0_v6.ipk`** (nome com underline, sem espaços) na pasta
de preparação do dono. App ID `com.amaxsilva.aura.player`, versão 2.0.0.
Cada submissão/atualização precisa de versão maior que a anterior.

## O que ainda falta antes do envio final

- [ ] Confirmar modelo exato/webOS da LG UHD 60" 2024/2025 (não inventar);
- [ ] Baixar os modelos oficiais vigentes de Self Checklist e UX Scenario
      no Seller Lounge e transferir `docs/loja-lg-checklist.md` (30 Pass ·
      2 N/A · 0 Pendente) e o roteiro acima;
- [ ] Confirmar classificação etária no formulário (suporte já definido:
      costac404@gmail.com);
- [ ] Confirmar no formulário vigente quantidades/tamanhos de imagens e
      se capturas compostas são aceitas ou se exigem capturas reais;
- [ ] Validar regras de cobrança da LG antes de cobrar o Premium na loja
      (primeira versão grátis/Local; Premium opcional);
- [ ] Entrar no Seller Lounge pela conta do dono (login seguro, nunca
      senha pelo chat), preencher com os dados acima, revisar tudo com o
      dono e só então enviar com o ok dele. Aprovação não é garantida:
      player genérico pode ser recusado no teste de conteúdo.
