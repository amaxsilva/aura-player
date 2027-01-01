# Aura Player 2.1.1 / Web 1.1.1 — navegação e reprodução

## Comportamento

- APK: botão Voltar no alto das telas internas, retornando pelo contexto existente. Na raiz fica oculto. No player fica no cabeçalho dos controles.
- Avisos informativos não interceptam cliques/toques: o toast de troca de áudio não cobre a ação Legendas.
- Web: botão de retorno preserva a History API, o contexto anterior e o uso por mouse/teclado.
- Android TV: mantém layout horizontal, foco e controle remoto. Voltar de uma seção retorna ao Início. Esta entrega não altera a base `app/` nem os pacotes LG/Samsung.
- Configurações → Reprodução do serviço: consulta limite simultâneo e conexões em uso (`user_info.max_connections` e `active_cons`). Não presume limite 1. Dados ausentes são diferentes de zero. O horário aparece após atualizar.
- Mesma Conta Aura Premium, perfis diferentes: a coordenação usa o usuário autenticado e o serviço IPTV, sem separar por perfil. O perfil aparece apenas para identificar a reprodução.
- Para serviços que informam exatamente uma conexão, versões atualizadas consultam a sessão antes de reproduzir. Um conflito permite solicitar “Assistir neste aparelho”. O aparelho anterior recebe o pedido, para o vídeo e confirma a liberação; o novo aparelho então inicia. Configurações também permite consultar e solicitar encerramento sem escolher um vídeo.
- Planos que informam mais de uma conexão continuam sem bloqueio exclusivo. O recurso não aumenta nem comprova o limite contratado do IPTV.

## Ativação do backend — pendente

Aplicar `supabase-premium/007_playback_coordination.sql` no projeto Supabase dedicado já configurado no Aura (o mesmo projeto da autenticação Premium). Uma cópia idêntica acompanha o repositório web em `supabase/007_playback_coordination.sql`.

A migração cria somente a tabela de leases e o RPC `aura_playback_control`. Não apaga dados existentes. Requer a estrutura `auth.users` e as funções de autenticação padrão do Supabase. O SQL foi validado em PostgreSQL local via PGlite; isso não significa que foi aplicado em produção.

O RPC deriva a conta de `auth.uid()`, trava a linha durante a alteração, separa conta/serviço e permite liberação somente pela sessão proprietária. A tabela não admite acesso direto por `anon`/`authenticated`. Não envia senha/URL IPTV ou título assistido. Não instalar chaves administrativas no cliente.

Sem a migração, o cliente informa indisponibilidade do controle e mantém a reprodução existente sob o limite do provedor. A nova interface não prova que o controle remoto já está ativo em produção.

## Limites do controle

Somente versões atualizadas do Aura conectadas ao backend recebem o pedido. Players externos e versões antigas (incluindo os pacotes LG/Samsung preservados nesta entrega) não podem ser encerrados por este mecanismo.

Heartbeat a cada 5 segundos, lease de 45 segundos e espera de até 55 segundos. Cancelar a espera não encerra o proprietário. No Android, a confirmação é emitida após `Media3.stop()` e `clearMediaItems()`; na web, após esvaziar o elemento de vídeo. Falha de comunicação durante uma reprodução coordenada encerra o player local. Um cliente congelado/sem comunicação depende de expiração; isso não garante encerramento do socket no provedor. O provedor pode demorar para liberar a conexão ou continuar recusando uma nova abertura. A API de assinante encontrada no projeto informa contagens, não permite matar arbitrariamente conexões externas.

## Validação

- Testes unitários: leitura dos limites 1/2, zero ativo e valores ausentes/inválidos; mensagens de reprodução e cache.
- PostgreSQL local: transferência entre perfis da mesma conta, isolamento por conta/serviço, sessão não proprietária, cancelamento, expiração e permissões.
- Cliente: parada nativa antes do ACK, encerramento por pedido remoto/falha de rede, plano com 2 conexões, migração ausente e cancelamento com resposta em trânsito.
- E2E: Voltar em celular 412×915 e Android TV 1280×720/1920×1080; transferência entre dois clientes Android simulados usando o SQL real em banco local, com perfis distintos; regressões de toque e navegação web.
- Web: layouts 390/820/1280/3440 px, busca preservada ao voltar, controles sem repetição de ação, auto-ocultação, teclado e consulta de conexões.

Os testes usam provedor fictício e ponte nativa simulada. Falta validação em aparelho Android TV real e no provedor do usuário. O limite real da conta não foi consultado.

## Entrega ao Muse

Gerar o APK a partir da branch `apk`, com a chave de assinatura original, versionName 2.1.1 / versionCode 211. O build executa `android/tools/sync-web.py`, que injeta os overlays na cópia dos assets sem editar `app/`. Nesta sessão não foi gerado APK instalável assinado.

Antes de anunciar o controle remoto como ativo: aplicar a migração, atualizar os dois aparelhos e testar a transferência com a mesma Conta Aura e o mesmo serviço. Para as novas suítes, instalar `@electric-sql/pglite`, `playwright-core` e disponibilizar Chromium; executar `node --test tests/playback-control.test.cjs` no web e `E2E_ONLY=transferencia-conta node android/e2e/run.cjs` no repositório APK.
