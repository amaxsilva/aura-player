# Aura Player

Reprodutor de mídia para LG webOS (ES5, 1920x1080), player neutro sem
conteúdo embutido: o usuário conecta a fonte licenciada do próprio serviço
("Conectar meu serviço") ou usa o modo demonstração com conteúdo de exemplo.

## Base desta branch (`feature/versao-final-grade-lg`)

- Base: versão 1.1.4 do dono (layout em grade, iconografia nova, fileiras +
  grade virtualizada, busca, favoritos, continuar assistindo, próximo episódio).
- Correções da branch `feature/versao-final-loja-lg` aplicadas: id
  `com.amaxsilva.aura.player`, versão 2.0.0, modo Local (grátis) padrão sem
  chamadas ao Supabase, modo demonstração "Ver demonstração", labels
  "Conectar meu serviço" / "Conta Aura Premium (opcional)", disclaimer de
  player neutro, privacidade pública e suporte costac404@gmail.com,
  docs/checklist de submissão LG em `docs/`, site/painel em `site/`.
- Performance de capas: decode assíncrono, pré-carga das próximas linhas da
  grade e composição (`will-change`) no foco/grade, sem mudar o visual.

## Ainda não portado para esta base

- Conta Aura Premium (login/sync 12 meses no Supabase dedicado
  `supabase-premium/` + painel): o motor de sync antigo desta base
  (`supabase/`, função legada) está desligado por configuração vazia;
  favoritos/progresso ficam só na TV (Local).
- EPG agora/a seguir, PIN parental, perfis múltiplos e busca global da
  branch LG antiga.
- Billing/Pix/webOS Pay não integrados; preço Premium não definido.

## Testes e pacote

```sh
npm install
npm test
ares-package app -o .
ares-install com.amaxsilva.aura.player_2.0.0_all.ipk
```

Binários (ícones/splash/marca/lojas) estão na árvore local; o conector
GitHub de snapshot só sobe texto UTF-8, então PNG/JPG não vão no commit.
