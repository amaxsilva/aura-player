# Aura Player

Reprodutor de mídia para LG webOS (ES5, 1920x1080), player neutro sem
conteúdo embutido: o usuário conecta a fonte licenciada do próprio serviço
("Conectar meu serviço") ou usa o modo demonstração com conteúdo de exemplo.

## Base desta branch (`feature/versao-final-grade-lg`)

- Base: versão 1.1.4 do dono (layout em grade, iconografia nova, fileiras +
  grade virtualizada, busca, favoritos, continuar assistindo, próximo episódio).
- Correções da branch `feature/versao-final-loja-lg` aplicadas: id
  `com.amaxsilva.aura.player`, versão 2.0.0, modo Local (grátis) padrão sem
  chamadas ao Supabase sem Premium ativo, modo demonstração "Ver demonstração", labels
  "Conectar meu serviço" / "Conta Aura Premium (opcional)", disclaimer de
  player neutro, privacidade pública e suporte costac404@gmail.com,
  docs/checklist de submissão LG em `docs/`, site/painel em `site/`.
- Performance de capas: decode assíncrono, pré-carga das próximas linhas da
  grade e composição (`will-change`) no foco/grade, sem mudar o visual.
- Versão 2.0.1 (v7 de teste, pós-submissão LG da 2.0.0): hero da tela
  inicial usa a capa vertical na lateral direita quando o serviço não manda
  backdrop largo (Continuar assistindo/Favoritos), sem deformar nem flash;
  perfis Premium ganham avatares originais coloridos (SVG inline) além da
  inicial/cor. Sync do avatar entre TVs depende da migração
  `supabase-premium/005_avatar_perfil.sql` (não aplicada; sem ela o ícone
  fica nesta TV e o restante do sync segue normal).

## Portado para esta base (rodada Premium/EPG/PIN)

- Conta Aura Premium completa: login/cadastro/recuperação/exclusão,
  entitlement de 12 meses imposto no servidor (Supabase dedicado), sync de
  favoritos/progresso, Local grátis padrão sem chamadas, expirou volta ao
  Local sem apagar dados da TV, aviso de expiração (30 dias) e código de
  ativação de reserva. Painel do dono em `site/` (já publicado).
- EPG agora/a seguir na grade e no banner do player; PIN parental com
  ocultar categorias adultas; busca global; teclas numéricas de canal,
  CH+/CH- e PageUp/PageDown; marcar episódio como assistido (selo,
  sincroniza no Premium).
- Extras: remover de Continuar assistindo (preferência local), ordenação de
  favoritos (recentes/nome), limpar cache e testar conexão em Configurações.
- Um único serviço conectado por decisão do dono: "Sair / trocar de serviço"
  apaga URL/usuário/senha salvos na TV. Sem perfis de vários serviços.
- Ainda fora: M3U e cobrança (Pix/webOS Pay) não integrados; preço Premium
  não definido. Preferência de ocultar Continuar não sincroniza (exigiria
  tabela nova no banco dedicado).

## Tela inicial e episódio novo

- O app abre no **Início** (também na demonstração) e o menu lateral tem
  "Início" para voltar direto: destaque no topo + Continuar assistindo,
  Favoritos, Filmes recentes, Séries recentes e Canais ao vivo (máx. 15 por
  fileira, só fileiras com conteúdo). Recentes/ao vivo usam uma categoria por
  tipo (lançamentos, se houver) reaproveitando cache — sem baixar o catálogo
  inteiro. Sem fileira "porque você assistiu".
- **Selo "Novo episódio"**: para até 6 séries favoritadas/em andamento, o app
  compara a contagem de episódios com a última conhecida nesta TV (base local,
  verificação preguiçosa e sequencial). Abrir a série limpa o selo. Limitação:
  depende de o serviço listar os episódios no detalhe da série; na primeira
  observação não há selo (só cria a base).

## Detalhes, perfis Premium e legendas

- **Detalhes mais ricos**: nota, ano, duração formatada, gênero,
  classificação indicativa, país, sinopse, elenco/direção e tempo por
  episódio — somente quando o serviço fornece; campo ausente não aparece
  e nada é inventado. Hero usa o mesmo resumo, sem pesar a navegação.
- **Perfis de exibição Premium** (ideia do dono): até 3 perfis por conta,
  tela "Quem está assistindo?" ao abrir com Premium ativo, troca pelo menu
  lateral/Configurações, criar/editar/excluir (nome + cor). Cada perfil tem
  favoritos, Continuar assistindo, episódios assistidos e selo de episódio
  novo separados; os dados existentes são o perfil Principal. Local é um
  perfil só; Premium expirado volta ao Principal sem apagar os outros.
  Não confundir com serviço: continua um serviço conectado por vez.
  Na nuvem depende de `supabase-premium/004_perfis_premium.sql`
  (**preparada, ainda não aplicada** — aguardando aprovação): tabela
  `viewer_profiles`, `profile_id` em favoritos/histórico, backfill para o
  Principal, limite de 3 e RLS com entitlement no servidor. Sem a 004, os
  perfis funcionam nesta TV e o sync dos demais perfis aguarda, sem
  misturar com o Principal (mensagem nas Configurações).
- **Legendas**: em Configurações, ligada/desligada ao reproduzir, idioma
  preferido, tamanho e fundo (por perfil nesta TV), aplicados às faixas
  de texto do player HTML5 quando a TV as expõe; faixa de áudio/legenda
  escolhida fica lembrada por título. Sem faixa no stream, nada quebra.
  Sem "Minha lista": Favoritos é a única lista, por decisão do dono.

## Testes e pacote

```sh
npm install
npm test
ares-package app -o .
ares-install com.amaxsilva.aura.player_2.0.0_all.ipk
```

Binários (ícones/splash/marca/lojas) estão na árvore local; o conector
GitHub de snapshot só sobe texto UTF-8, então PNG/JPG não vão no commit.
