# Aura Player

Reprodutor de mídia para TVs LG webOS, feito para navegar pelo controle remoto
(inclusive Magic Remote). HTML/CSS/JS puro em ES5, sem dependências, pensado
para rodar bem também em TVs mais fracas (webOS 3.x+).

> **Player neutro:** o Aura Player não fornece conteúdo, canais, filmes,
> séries, listas nem assinaturas. O usuário conecta a fonte do seu próprio
> provedor licenciado (painel compatível com Xtream Codes) e é responsável
> por ter direitos sobre o conteúdo que acessa. Não há nenhuma lista ou
> servidor pré-carregado no aplicativo.

## Planos: Local (grátis) x Premium (pago)

| | Local (grátis) | Premium (pago) |
|---|---|---|
| Reprodução, favoritos, progresso | ✅ nesta TV | ✅ |
| Conta necessária | Não | Sim (conta Aura) |
| Sincronização entre TVs | Não — nada sai da TV | Sim — progresso e favoritos |
| Ativação | — | Código de ativação do responsável |

- O plano **Local é o padrão** e funciona 100% sem conta e sem rede para a nuvem.
- O **Premium** só sincroniza com assinatura ativa **verificada no servidor**
  (Supabase: RPC `my_entitlement` + RLS exigindo entitlement nas tabelas de sync).
  Sem assinatura ativa, o app volta ao Local sem apagar nada; ao ativar, os
  dados que estão na TV sobem para a nuvem.
- **A cobrança ainda não está integrada** (sem Pix/checkout/webOS Pay). A
  ativação é por código de uso único gerado pelo responsável
  (ver `supabase/002_premium_entitlements.sql`). Na loja da LG, qualquer
  cobrança precisa seguir as regras de billing da LG — valide os termos
  vigentes no Seller Lounge antes de vender por lá; não use código de
  ativação para contornar o billing da loja.

## Funcionalidades

- Filmes e séries em fileiras com destaque, "Continuar assistindo" e "Minha lista"
- TV ao vivo em grade com categorias, EPG agora/a seguir (quando o painel oferece),
  zapping com CH+/CH−, setas e teclas numéricas
- Busca global (filmes, séries e canais) e busca por seção, sem acentos
- Vários provedores salvos na TV, troca rápida em Configurações
- Controle parental com PIN local e ocultação de categorias adultas
- Player com retomada, próximo episódio com contagem, seek acumulado,
  faixas de áudio/legenda quando a TV expõe, recuperação automática de falhas
- Aviso quando o servidor do provedor usa HTTP sem criptografia;
  sem esquema informado, o app tenta HTTPS antes de cair para HTTP
- Política de privacidade dentro do app (Configurações → Privacidade)
  e versão pública em `docs/privacidade.html`

## Estrutura

```
app/            aplicativo webOS (index.html, styles.css, app.js, appinfo.json, ícones)
supabase/       SQL do backend Premium (001 base, 002 entitlements) — aplicar manualmente
docs/           política de privacidade pública e guia da loja LG (docs/loja-lg.md)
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

## Backend Premium (Supabase)

1. Crie um projeto Supabase **dedicado** para comercializar (o projeto
   configurado hoje no `app.js` é o pessoal do dono, chamado internamente
   "Pronto iptv" e hospedado em outra conta Supabase, separada da conta de
   outros projetos dele; esse nome interno não aparece para o usuário nem
   para a loja, mas para comercializar vale avaliar projeto dedicado e/ou
   renomear a exibição interna. A chave no código é a pública/publishable,
   quem autoriza é o RLS — nunca coloque `service_role` no app).
2. Aplique manualmente, no SQL Editor: `supabase/001_initial_schema.sql` e
   depois `supabase/002_premium_entitlements.sql`. Nada é aplicado automaticamente.
3. Conceda o Premium para você mesmo e gere códigos de ativação seguindo os
   exemplos no fim do arquivo 002.
4. Troque `SUPABASE_URL` e `SUPABASE_ANON_KEY` no início do `app.js` pelos do
   projeto dedicado antes de distribuir/vender.

## Privacidade

Resumo: no Local, tudo fica na TV (provedores salvos com credenciais do
provedor, progresso, favoritos, PIN). No Premium, sincronizam e-mail da conta,
progresso, favoritos e um identificador aleatório da TV — nunca a senha do
provedor de conteúdo. Detalhes em `docs/privacidade.html` e dentro do app.

As credenciais do provedor ficam no armazenamento local da TV
(`localStorage`), que **não é um cofre**: quem tem acesso físico ou de
desenvolvedor à TV pode lê-las. O PIN parental é um dissuasor doméstico,
não segurança forte.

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
