# Validação da animação de abertura

## Executado nesta versão

- Comparação com/sem animação: 32 execuções medidas em Chromium headless, oito por combinação de versão e CPU normal/desacelerada 4×. Duas execuções de aquecimento descartadas.
- Catálogo simulado de 1.500 títulos e atraso fixo na API local.
- Captura de prontidão da interface/catálogo, intervalos entre quadros, tarefas longas e tempo do processamento de tecla.
- As teclas continuaram levando o foco ao grid sem esperar o efeito terminar.
- Cenários adicionais de movimento reduzido e tela de entrada passaram com CPU desacelerada.
- Nenhum erro JavaScript nesse ensaio.
- Cinco testes específicos do código passaram: ES5/contrato, contagem aos 60 segundos, cancelamento, próximo imediato e suporte configurado.

Os números por execução e o método estão em avaliacao/medicoes.json e avaliacao/RESULTADO.md. As variações pequenas entre medianas não comprovam igualdade estatística nem ganho de velocidade.

## Escopo e limites

Não houve teste em TV LG física, uso de IPTV real, alteração no Supabase ou geração de IPK neste ambiente. A CPU desacelerada em computador não reproduz o hardware da TV. RequestAnimationFrame não mede diretamente o que o painel físico apresentou. Não foi medida a memória/GPU da LG.

Os recursos gráficos são os mesmos da 1.1.2. O efeito usa apenas opacidade e uma pequena translação na marca que já estava na tela; não adiciona vídeo, imagem, áudio ou dependência ao app.

O app permanece uma versão de teste para conferência na sua LG. As funções de reprodução/sincronização e o banco não foram alterados.

## Repetir

Na raiz, com Node.js 24+, Playwright e Chromium disponíveis:

```sh
npm install
node tests/startup.benchmark.cjs
```

O script aceita AURA_PLAYWRIGHT_MODULE e AURA_CHROMIUM_PATH. A pasta avaliacao/baseline-app contém a referência para que a comparação não dependa de outro ZIP.

Para repetir os cinco testes específicos:

```sh
node --test --test-name-pattern='app continua ES5|aviso começa|cancelar bloqueia|Próximo imediato|e-mail de suporte' tests/app.test.cjs
```
