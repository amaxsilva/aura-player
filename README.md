# Aura Player

Reprodutor de mídia para TVs LG webOS e Samsung Tizen, feito para navegar
pelo controle remoto (inclusive Magic Remote). HTML/CSS/JS puro em ES5, sem
dependências, pensado para rodar bem também em TVs mais fracas (webOS 3.x+).
Na Samsung, o player usa AVPlay quando disponível; ver
[README-SAMSUNG.md](README-SAMSUNG.md).

> **Player neutro:** o Aura Player não fornece conteúdo, canais, filmes,
> séries, listas nem assinaturas. O usuário conecta a fonte do seu próprio
> provedor licenciado (painel compatível com Xtream Codes) e é responsável
> por ter direitos sobre o conteúdo que acessa. Não há nenhuma lista ou
> servidor pré-carregado no aplicativo.

## Planos: Local (grátis) x Premium (pago)

| | Local (grátis) | Premium (pago) |
|---|---|---|
| Reprodução, favoritos, progresso | ✅ nesta TV | ✅ |
| Conta necessária | Não | Sim (Conta Aura Premium, opcional) |
| Sincronização entre TVs | Não — nada sai da TV | Sim — progresso e favoritos |
| Ativação | — | Responsável ativa pelo e-mail no painel (12 meses) ou código |

- O plano **Local é o padrão** e funciona 100% sem conta e sem rede para a nuvem.
- O **Premium** só sincroniza com assinatura ativa **verificada no servidor**
  (Supabase: RPC `my_entitlement` + RLS exigindo entitlement nas tabelas de sync).
  Sem assinatura ativa, o app volta ao Local sem apagar nada; ao ativar, os
  dados que estão na TV sobem para a nuvem.
- **A cobrança ainda não está integrada** (sem Pix/checkout/webOS Pay). O
  caminho principal é o **painel do dono** (`site/admin.html`): o cliente
  paga por fora, informa o e-mail da Conta Aura Premium e o responsável
  clica em ativar por 12 meses (se já ativo, soma 12 meses; sem renovação,
  volta ao Local). Código de ativação de uso único continua como reserva
  (ver `supabase/002_premium_entitlements.sql`). Na loja da LG, qualquer
  cobrança precisa seguir as regras de billing da LG — valide os termos
  vigentes no Seller Lounge antes de vender por lá; não use ativação
  manual para contornar o billing da loja.

### Duas contas diferentes (não confundir)

1. **Meu serviço** — URL, usuário e senha fornecidos por quem vende o
   serviço. O app conecta direto no servidor do vendedor; esses dados
   ficam **só na TV** e nunca vão para o banco do Aura Player.
2. **Conta Aura Premium (opcional)** — e-mail e senha criados no app, só
   para sincronizar favoritos e progresso no Premium. É esse e-mail que o
   responsável usa no painel para ativar os 12 meses.

## Funcionalidades

- Filmes e séries em fileiras com destaque, "Continuar assistindo" e "Minha lista"
- TV ao vivo em grade com categorias, EPG agora/a seguir (quando o painel oferece),
  zapping com CH+/CH−, setas e teclas numéricas
- Busca global (filmes, séries e canais) e busca por seção, sem acentos
- Vários serviços salvos na TV ("Conectar meu serviço"), troca rápida em Configurações
- Controle parental com PIN local e ocultação de categorias adultas
- Player com retomada, próximo episódio com contagem, seek acumulado,
  faixas de áudio/legenda quando a TV expõe, recuperação automática de falhas
- Episódio de série pode ser marcado/desmarcado manualmente como
  assistido (selo "✓ Assistido" na lista; seta → sobre o episódio),
  salvo na TV e sincronizado no Premium pelo campo `completed` já
  existente — sem migration nova
- Aviso quando o servidor do provedor usa HTTP sem criptografia;
  sem esquema informado, o app tenta HTTPS antes de cair para HTTP
- Política de privacidade dentro do app (Configurações → Privacidade)
  e versão pública em `site/privacidade.html` (cópia em `docs/privacidade.html`)
- Painel do dono para gerenciar clientes Premium (`site/admin.html`)

## Estrutura

```
app/            aplicativo (index.html, styles.css, app.js, appinfo.json LG,
                config.xml Samsung, ícones)
scripts/        build-tizen.sh — empacota o .wgt da Samsung
site/           site estático: página inicial, privacidade pública e painel do dono
supabase/       SQL do backend Premium (001 base, 002 entitlements, 003 painel) — já aplicados no banco novo
docs/           política de privacidade (cópia) e guia da loja LG (docs/loja-lg.md)
tests/          testes unitários (Node, sem dependências)
```

Identidade do app: `com.amaxsilva.aura.player`, versão 2.0.0
(`appinfo.json` e `APP_VERSION` no `app.js` devem andar juntos).
Ícones no pacote: `icon.png` 80×80 e `largeIcon.png` 130×130 (conferidos).
Falta gerar a imagem `splashBackground` 1920×1080 e o ícone 400×400 da loja
(ver `docs/loja-lg.md`).

## Como testar

Sem TV (só sintaxe e lógica pura):

```sh
node --check app/app.js
node --check site/admin.js && node --check site/admin-core.js && node --check site/config.js
node tests/run.js
```

Servindo localmente para abrir no navegador (a navegação por setas/Enter
funciona; reprodução depende de CORS do provedor):

```sh
cd app && python3 -m http.server 8000
# abra http://localhost:8000
```

Na TV (Developer Mode + ferramentas webOS CLI):

```sh
ares-package app -o .
ares-install --device <sua-tv> com.amaxsilva.aura.player_2.0.0_all.ipk
ares-launch --device <sua-tv> com.amaxsilva.aura.player
```

O `.ipk` gerado não deve ser versionado (já está no `.gitignore`).

## Backend Premium (Supabase) e painel do dono

> **Banco novo já montado (2026-12-06).** Foi criado um projeto Supabase
> dedicado chamado "Aura Player"
> (`https://mispwjrqhqpplokokalr.supabase.co`, organização do Conta Certa,
> região São Paulo) e os SQL `001` + `002` + `003` foram aplicados nele,
> nesta ordem, com as tabelas verificadas (`profiles`, `devices`,
> `watch_history`, `favorites`, `subscriptions`, `activation_codes`,
> `activation_attempts`, `admins`, `payments_manual`). O banco antigo do
> dono não foi tocado. O app (`app/app.js`) e o painel (`site/config.js`)
> já apontam para esse projeto novo, com a chave pública/publishable —
> quem autoriza é o RLS; nunca coloque `service_role` no app nem no site.
> O site em `site/` ainda não está hospedado.

Falta para funcionar de ponta a ponta:

1. Criar a conta Aura Premium do dono (no app da TV, em Configurações)
   com o e-mail dele.
2. Inserir o dono em `public.admins` uma única vez, com o exemplo
   comentado no fim do `003_admin_painel.sql` (insert pelo e-mail).
3. Publicar o site (abaixo) e entrar no painel com essa conta para ativar
   o Premium do dono e o dos clientes pelo e-mail, sempre por 12 meses.
4. Testar na TV real.

Se um dia trocar de projeto Supabase, reaplique os SQL 001+002+003 no
projeto novo e atualize `SUPABASE_URL`/`SUPABASE_ANON_KEY` no início do
`app.js` **e** em `site/config.js` antes de distribuir/vender.

### Onde o painel fica hospedado

Recomendado: **Vercel (plano gratuito)**, um projeto novo (ex.: `aura-player`)
importando este repositório com **Root Directory = `site/`**, sem build.
O mesmo site serve a página inicial, a política de privacidade pública
(`privacidade.html`, URL para a ficha da loja LG) e o painel
(`admin.html`). Domínio próprio é opcional e pode entrar depois.

A página do painel pode ser pública sem problema: ela não guarda segredo
(a chave em `site/config.js` é a publishable) e a segurança está no
**login + checagem de admin no banco** — toda função `admin_*` confere no
servidor se o usuário logado está em `public.admins`; quem não é admin é
recusado pelo banco, mesmo conhecendo o endereço. O painel lista clientes
com busca por e-mail, plano, vencimento e dias restantes (destaque para
vencendo em até 30 dias e vencidos), ativa/renova por 12 meses, cancela e
registra valor pago/observação no histórico manual.

## Privacidade

Resumo: no Local, tudo fica na TV (serviços salvos com as credenciais do
serviço, progresso, favoritos, PIN). No Premium, sincronizam e-mail da conta,
progresso, favoritos e um identificador aleatório da TV — nunca a senha do
serviço. O responsável pode registrar manualmente data/valor/observação do
pagamento Premium. Detalhes em `site/privacidade.html` e dentro do app.

As credenciais do serviço ficam no armazenamento local da TV
(`localStorage`), que **não é um cofre**: quem tem acesso físico ou de
desenvolvedor à TV pode lê-las. O PIN parental é um dissuasor doméstico,
não segurança forte.

## TV Samsung (Tizen)

Port para Samsung reaproveitando o mesmo código: Developer Mode,
certificado com DUID, envio por `sdb`/`tizen` CLI (equivalente ao
ares da LG, sem SSH), publicação no Seller Office e limitações
estão em [README-SAMSUNG.md](README-SAMSUNG.md). Ainda não testado
numa TV Samsung real.

## Loja LG

Passo a passo, UX Scenario e checklist de submissão em `docs/loja-lg.md`.
Resumo: conta Individual Seller no LG Seller Lounge, `.ipk` assinado pela LG
no processo, QA com teste de conteúdo — por isso o posicionamento de player
neutro, screenshots sem marcas de terceiros e lista de teste legal são
essenciais. Não há garantia de aprovação para player genérico.

## CI

O workflow de CI (`.github/workflows/ci.yml`: `node --check`, validação do
`appinfo.json` e `node tests/run.js`) está pronto, mas o conector GitHub
usado para montar esta branch não tem permissão de *workflows* neste
repositório (403 ao enviar o arquivo). Falta o dono adicionar esse arquivo
manualmente ou conceder a permissão e reenviar. Os testes rodam localmente
com `node tests/run.js`.

## Próximos passos conhecidos

- Cobrança de verdade (validar billing da LG / webOS Pay ou checkout próprio
  fora da loja, conforme os termos vigentes)
- Suporte a listas M3U (não implementado: preferimos não entregar pela metade;
  avaliar impacto na revisão da loja antes)
- Imagens da loja: ícone 400×400, splash 1920×1080, screenshots limpas
- Testes em TVs reais de várias versões de webOS

## Licença

Software proprietário — © Amax, todos os direitos reservados. Ver `LICENSE`.
