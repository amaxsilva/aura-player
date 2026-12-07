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

## Testes e pacote

```sh
npm install
npm test
ares-package app -o .
ares-install com.amaxsilva.aura.player_2.0.0_all.ipk
```

Binários (ícones/splash/marca/lojas) estão na árvore local; o conector
GitHub de snapshot só sobe texto UTF-8, então PNG/JPG não vão no commit.

## Samsung Tizen

A camada Samsung (config.xml, teclas, AVPlay e empacotamento `.wgt`)
fica na branch `feature/samsung-tizen`. Passo a passo de Developer
Mode, certificado/DUID, `sdb` e loja: ver `README-SAMSUNG.md`.
