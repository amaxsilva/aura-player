# Configuração completa do Supabase — somente para projeto ainda não configurado

**Seu projeto já recebeu a 003 e a função retornou 200:** use COMECE_AQUI.md. Você só precisa da migração 004 para instalar a versão 1.1.0.

Este guia é uma referência para uma instalação completa em outro projeto.

## Banco

No SQL Editor do mesmo projeto, execute os arquivos completos nesta ordem:

1. supabase/migrations/001_initial_schema.sql
2. supabase/migrations/003_sync_v3.sql
3. supabase/migrations/004_continue_preferences.sql

A 003 já inclui o orçamento da 002. Não é necessário executar 002 separadamente. Não apague tabelas em uma atualização. A 004 deve ficar por último, pois atualiza as rotinas de recuperação.

Rode admin/00_VERIFICAR_INSTALACAO.sql apenas para conferir, sem alterar dados. As funções/permissões devem retornar true e as cinco tabelas devem ter RLS ativo.

## Autenticação e secret

Mantenha o provedor Email habilitado no Supabase Auth. O aplicativo não mostra formulário de e-mail/senha Supabase: a função cria/acessa uma conta técnica. Não é necessário habilitar login anônimo ou SMTP.

Em Edge Functions > Secrets, configure IPTV_IDENTITY_SECRET com um valor aleatório forte e privado, com pelo menos 32 caracteres. Se já existir, preserve o valor.

Para um projeto novo, você pode gerar 64 caracteres hexadecimais no terminal do computador que já tem Node.js:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copie o resultado somente para o campo Value do secret. Não envie esse valor em fotos ou mensagens. Guarde uma cópia privada: mudá-lo cria identidades diferentes, exigindo recuperação dos dados antigos.

SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são variáveis padrão no ambiente hospedado. A chave administrativa e o secret nunca devem entrar no app, no Git público ou no computador dos amigos.

## Função iptv-login

1. Crie a função com o nome exato **iptv-login** ou abra a existente.
2. No editor index.ts, cole TODO o conteúdo de **FUNCAO_PARA_COLAR.ts**, da raiz do pacote. Esse arquivo é completo; o index.ts curto da pasta functions depende dos outros módulos e não deve ser colado sozinho.
3. Faça Deploy e espere o sucesso.
4. Em Settings, deixe **Verify JWT with legacy secret desligado** e salve.
5. Use Test, método POST, e informe seu servidor/usuário/senha IPTV somente no painel. A resposta esperada é 200, identity_version: 3 e user.id. Os tokens na resposta são privados.

A função não consulta o provedor. A identidade de sincronização depende do conhecimento do mesmo servidor, usuário e senha, protegida por HMAC no servidor e RLS por UUID. Isso não comprova assinatura ativa ou titularidade validada pelo provedor e não serve como licença comercial.

O aplicativo continua validando a reprodução no provedor pela API Xtream, como antes.

## Aplicativo

No app/app.js, preencha SUPABASE_URL e SUPABASE_ANON_KEY com a URL e a chave PÚBLICA do projeto, se estiver usando um projeto diferente daquele já configurado no pacote.

Na sua pasta completa de empacotamento, substitua os QUATRO arquivos app.js, index.html, styles.css e appinfo.json da pasta app deste ZIP. Copie também os novos icon.png, largeIcon.png, splash.png e a pasta assets completa deste pacote. A versão atual é 1.1.2. Siga COMECE_AQUI.md para gerar o IPK e conferir os recursos na TV.

Use o mesmo projeto e exatamente as mesmas credenciais IPTV nas duas TVs. Se houver dados em uma identidade anterior, consulte RECUPERAR_DADOS.md para a cópia administrativa com backup. Não tente resolver apagando tabelas ou trocando o secret.
