# Ícones e artes — Aura Play

## Arquivos prontos

| Uso | Arquivo | Dimensão | Formato |
|---|---|---|---|
| LG, ícone do pacote | app/icon.png | 80 × 80 | PNG RGB |
| LG, ícone maior do pacote | app/largeIcon.png | 130 × 130 | PNG RGB |
| LG, abertura do sistema | app/splash.png | 1920 × 1080 | PNG RGB |
| LG Seller Lounge, ícone separado | lojas/lg/icone-400x400.png | 400 × 400 | PNG RGB |
| Samsung, camada de marca | lojas/samsung/logo-1920x1080.png | 1920 × 1080 | PNG RGBA, transparente |
| Samsung, fundo separado | lojas/samsung/fundo-1920x1080.jpg | 1920 × 1080 | JPG RGB |
| Samsung, ícone adicional | lojas/samsung/icone-512x423.png | 512 × 423 | PNG RGB |

Os três arquivos de envio Samsung acima estão abaixo de 300 KB e com densidade de 72 DPI. A composição mantém margens ao redor do símbolo. O PNG transparente e o fundo são arquivos distintos, como pede o portal.

**previa-composicao.jpg é só uma prévia:** não substitui o PNG transparente de marca no formulário. Não use capturas da apresentação com os quatro conceitos como ícone final.

## Materiais de marca

A pasta marca contém o original PNG gerado, a marca transparente em 1024 px e versões quadradas de 512/1024 px. Esses arquivos maiores servem como matrizes e material de divulgação; não substituem os tamanhos específicos da tabela.

A pasta app/assets tem uma versão leve da marca, carregada localmente pela aplicação. Não depende de acesso à internet para mostrar o ícone.

O arquivo marca/arquivos.json registra dimensões, canais e bytes dos arquivos exportados. O desenho foi finalizado com a ferramenta de imagem integrada; scripts/export-brand.cjs apenas faz as exportações de tamanho, composição e formato com Sharp. O símbolo escolhido foi preservado nos diferentes usos.

## Publicação

Esta entrega prepara a identidade visual. Não realiza envio, aprovação ou publicação nas lojas. Quando formos publicar, os ícones devem ser anexados nos campos correspondentes do LG Seller Lounge ou Samsung TV Seller Office.

O app Samsung continua sendo uma etapa própria de adaptação/teste/assinatura. Os arquivos de arte não tornam o IPK da LG instalável na Samsung.

As capturas exigidas pelos portais devem mostrar o aplicativo real na plataforma correspondente. Não foram criadas capturas fictícias para substituir essa etapa.

## Referências oficiais conferidas em 01/12/2026

- LG: https://webostv.developer.lge.com/develop/getting-started/app-resources
- LG, metadados: https://webostv.developer.lge.com/develop/references/appinfo-json
- Samsung: https://developer.samsung.com/smarttv/design/app-icons-and-screenshots.html

Os portais podem atualizar requisitos. Os formatos acima foram conferidos nas páginas oficiais nesta data; a análise visual e aprovação continuam sendo feitas pelas lojas.
