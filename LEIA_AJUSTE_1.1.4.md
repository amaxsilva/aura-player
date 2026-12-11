# Aura Player 1.1.4 — Espaço entre capa e título

A margem dos nomes na grade passou de 12 para 28 pixels. O espaço é fixo para evitar saltos ao mudar o foco. As oito colunas, a navegação, os ícones e a sincronização foram preservados. Mantém a abertura leve da versão 1.1.3.

Não rode SQL: esta atualização não altera o banco.

Na pasta app, gere o pacote:

```sh
ares-package .
ares-install --device tv com.iptvpremium.player_1.1.4_all.ipk
ares-launch --device tv com.iptvpremium.player
```

Instale como atualização, sem desinstalar o aplicativo anterior. Não foi testado em uma TV física. O ajuste de espaço não é uma correção específica para o ícone antigo do launcher.
