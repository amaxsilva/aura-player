# Imagens da loja LG — Aura Player

Imagens limpas, sem conteúdo de terceiros, sem logos de canais/filmes e sem
dados pessoais. Screenshots são composições fiéis à UI real
(`app/index.html` + `app/styles.css`, paleta aurora) com dados fictícios
("Canal Exemplo", "Filme Exemplo"). Geradas por
`scripts/gerar-assets-lg.py` (Pillow):

```sh
python3 scripts/gerar-assets-lg.py docs/loja-lg-assets
```

| Arquivo | Dimensões | Uso |
|---|---|---|
| `icon-400x400.png` | 400×400 PNG | Ícone enviado no LG Seller Lounge |
| `splash-1920x1080.png` | 1920×1080 PNG | Splash / fundo de abertura |
| `screenshot-01-conectar-1920x1080.png` | 1920×1080 PNG | Tela Conectar meu serviço + demonstração |
| `screenshot-02-filmes-1920x1080.png` | 1920×1080 PNG | Filmes (dados de exemplo) |
| `screenshot-03-tv-ao-vivo-1920x1080.png` | 1920×1080 PNG | TV ao vivo (canais de exemplo) |
| `screenshot-04-configuracoes-1920x1080.png` | 1920×1080 PNG | Configurações / planos |

Os PNG binários não são enviados pelo conector GitHub atual (snapshot só
aceita texto UTF-8); ficam na pasta de preparação do dono e o script acima
regenera todos. Confirmar quantidades/tamanhos no formulário vigente do
Seller Lounge. Se a LG exigir capturas reais do aparelho, recapturar as
mesmas telas na TV usando o modo demonstração.
