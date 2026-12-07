# Aura Player — App Self Checklist (preparação para o LG Seller Lounge)

> **Importante:** a LG exige o **modelo oficial vigente** do App Self Checklist
> (e do UX Scenario), baixado da página oficial ou do Seller Lounge na data da
> submissão; versão antiga pode ser rejeitada sem QA. O modelo oficial é um
> arquivo compactado (`documents_for_app_qa.zip`) que não pôde ser baixado
> neste ambiente, então esta tabela recria fielmente as seções publicadas na
> página oficial para **transferir** ao modelo oficial antes de enviar:
> https://webostv.developer.lge.com/distribute/app-self-checklist
>
> App: Aura Player 2.0.0 (`com.amaxsilva.aura.player`) · Branch:
> `feature/versao-final-grade-lg` (base 1.1.4 em grade do dono + correções da branch LG)
> Aparelho de teste pretendido do dono: LG UHD 60 polegadas, ano provável
> 2024/2025 (modelo exato e webOS ainda não informados).
> Itens marcados como testados pelo dono foram relatados por ele na TV LG
> real sobre a base 1.1.4; a base mesclada ainda precisa de reteste.
>
> Resumo: 21 Pass · 2 N/A · 9 Pendente — testar na TV (total 32).

| Seção | Item | Resultado | Evidência / observação |
|---|---|---|---|
| Conteúdo | Sem descrições sexualmente ofensivas ou apresentação injusta de sexualidade/gêneros | Pass | App sem conteúdo embutido; disclaimer de player neutro na tela inicial (app/index.html). PIN parental com ocultar categorias adultas portado; validar na TV real. |
| Conteúdo | Sem violência realista, armas, crueldade animal ou apologia a crimes | Pass | Nenhum conteúdo, imagem ou texto desse tipo no app; conteúdo vem só da fonte do usuário. |
| Conteúdo | Sem discriminação contra regiões, gêneros, gerações, religiões ou etnias | Pass | Textos da interface revisados; nenhum conteúdo embutido. |
| Conteúdo | Sem incentivo a crime, fumo/bebida para jovens ou drogas ilícitas | Pass | Nenhum conteúdo embutido; player neutro sem listas. |
| Conteúdo | Sem jogos de azar, compra/saque de moeda de jogo ou compensação | N/A | O app não tem jogo, moeda virtual nem apostas. |
| Conteúdo | Sem temas contra religião ou nacionalidade específica | Pass | Nenhum conteúdo embutido. |
| UX obrigatório | Teclas de navegação (4 direções, OK, Voltar) operam todos os elementos selecionáveis | Pass | Testado pelo dono na TV LG real (base 1.1.4 em grade): setas, OK e Voltar OK. |
| UX obrigatório | Cursor de tela (Magic Remote) opera os elementos selecionáveis com OK | Pendente — testar na TV | Suporte a cursor previsto no código; falta validar com Magic Remote real. |
| UX obrigatório | Voltar na página de entrada exibe a Home (webOS 23–25) / comportamento da plataforma | Pass | Testado pelo dono na TV LG real: Voltar na tela inicial OK. Modelo/webOS exatos ainda não informados. |
| UX obrigatório | Todo objeto selecionável mostra efeito de seleção | Pass | app/styles.css: .btn.focused, .nav-item.focused, .cell.focused e campos .focused com destaque/escala/borda. |
| UX recomendado | Resolução suportada (1920x1080 recomendado) | Pass | app/appinfo.json: resolution 1920x1080; layout base 1920x1080 em app/styles.css. |
| UX recomendado | Botões no tamanho mínimo recomendado (75x75 em 1920x1080) | Pendente — testar na TV | Botões principais têm 72px de altura e itens de menu 80px; conferir visualmente na TV e ajustar se necessário. |
| UX recomendado | Fonte no tamanho mínimo recomendado (20px em 1920x1080) | Pass | Menores textos principais em app/styles.css têm 20px ou mais (dicas/rótulos). |
| UX recomendado | Estados de UI visualmente reconhecíveis | Pass | Estados focused/active/selected distintos em app/styles.css. |
| UX recomendado | Indicação visual durante carregamento | Pass | Spinner nas telas de fileiras/grade/player (app/index.html, .spinner). |
| UX recomendado | Roda do Magic Remote rola listas na direção esperada | Pendente — testar na TV | Falta validar com Magic Remote real. |
| UX recomendado | Teclado virtual LG opera conforme o recomendado | Pass | Testado pelo dono na TV LG real: teclado virtual OK. |
| UX recomendado | Controle de reprodução com menu em tela (OSD) | Pendente — testar na TV | OSD implementado (app/index.html #p-osd); falta validar reprodução real. |
| UX recomendado | Play/Pause alternam entre reproduzir e pausar | Pendente — testar na TV | Controles implementados; falta validar com mídia real do provedor de teste. |
| Privacidade e credenciais | Código-fonte sem informação privada/credencial embutida | Pass | Avaliação do repo sem segredos; teste automatizado varre site/ contra segredo (tests/run.js). Chave publishable do Supabase é pública por design. |
| Privacidade e credenciais | Nome de arquivo sem expor credencial | N/A | Nenhum arquivo nomeado com senha/token/credencial. |
| Privacidade e credenciais | Credenciais do provedor do usuário ficam só na TV | Pass | Tela 'Conectar meu serviço' informa e o desenho guarda localmente; não vão ao banco do dono. |
| Privacidade e credenciais | Política de privacidade acessível | Pass | Dentro do app e pública em https://aura-player-alpha.vercel.app/privacidade.html |
| Pacote e função | appinfo.json consistente (id, versão, ícones) | Pass | id com.amaxsilva.aura.player, versão 2.0.0 igual ao APP_VERSION, icon/largeIcon/splash da base em grade. |
| Pacote e função | Compatibilidade ES5 para webOS antigos e sem id/termo antigo | Pass | Base ES5; termo antigo removido da interface/id (restam nomes internos legados de armazenamento/sync). |
| Pacote e função | Busca e séries (lógica) | Pass | Busca global (filmes/séries/canais), EPG agora/a seguir na grade e no banner do player; lógica coberta por testes automatizados. |
| Pacote e função | Detecção de categoria adulta para controle parental | Pass | PIN parental portado: ocultar categorias adultas, desbloquear/bloquear/remover; testes automatizados de detecção e filtro. Validar na TV real. |
| Pacote e função | Modo demonstração para QA sem provedor | Pass | Botão 'Ver demonstração', catálogo fictício rotulado, streams abertos/públicos de teste, dados isolados pelo sourceId demo e sem sincronização. |
| Pacote e função | Reprodução de mídia (ao vivo, filme, série) sem erros | Pendente — testar na TV | Dono reproduziu série real na TV LG OK; ao vivo/filme e demonstração ainda a testar nesta base mesclada. |
| Pacote e função | Desempenho e memória em catálogos grandes | Pendente — testar na TV | Dono relatou desempenho OK na TV, com leve travamento ocasional entre capas; otimizações de capas aplicadas; tela inicial otimizada (uma categoria por tipo, sem catálogo inteiro) e selo de episódio novo adicionados, retestar nesta base. |
| Pacote e função | Premium: login, sincronização e retorno ao Local ao expirar | Pendente — testar na TV | Premium portado (login/cadastro/recuperação/exclusão, entitlement 12 meses no servidor, sync favoritos/progresso, expirou volta ao Local sem apagar a TV) e coberto por testes; falta testar ponta a ponta na TV com conta/admin reais. |
| Pacote e função | Pacote .ipk gerado e instalável | Pendente — testar na TV | .ipk gerado com ares-package nesta mescla; instalação na TV pelo dono pendente. |

Fontes oficiais: App Self Checklist, App Approval Process e appinfo.json em webostv.developer.lge.com.
