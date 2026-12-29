# Auditoria geral e brief — 28/12/2026

**Escopo:** os dois meses de projeto (30/11 a 28/12). Entraram:
- cerca de 80 pedidos do responsável nas conversas, inclusive os enviados no meio de tarefas;
- o código inteiro do app e do Worker;
- as rotas, os menus e os testes;
- o build de produção.

**Objetivo:** apontar regras abertas ou confusas, réplicas e sobras, o que foi pedido e ainda falta, e a ordem sugerida para continuar.

> Como ler: a seção 3 traz as **decisões que dependem do responsável**. Para cada item há uma recomendação; basta responder "ok" ou ajustar. A seção 5 é a lista completa de pedidos, com a situação de cada um.

## 1. Verificação técnica (feita agora)
| Verificação | Resultado |
|---|---|
| Typecheck (todos os pacotes) | Limpo |
| Testes do Gestor e do motor do Timer (node) | 288 testes: 287 aprovados, 0 falhas, 1 pulado (integração A+B+C, como antes) |
| Testes do Worker (D1 e Durable Object locais) | 52 de 52 |
| Build de produção | Ok, com CSS legado gerado |
| Menus × rotas | Todos os itens de menu levam a uma tela existente; nenhuma rota órfã |
| Front × Worker | Toda rota do Worker tem quem a chame. As exceções são o webhook do Clerk (externo) e o estado da TV por HTTP, que agora é o plano B da TV |
| Marcadores TODO/FIXME | Nenhum |

## 2. Corrigido nesta auditoria (publicado no site de teste)
| Problema encontrado | Correção | Commit |
|---|---|---|
| TVs antigas (Samsung/LG de 2019 a 2021, Chromium 64 a 98) descartariam todo o CSS do app (`@layer`), e a tela ficaria sem estilo | CSS alternativo gerado no build, baixado só por esses navegadores; JS rebaixado e polyfills. Conferido: 568 elementos em 4 telas, posição idêntica | b92e9d4 |
| A TV podia ficar parada para sempre se o Wi-Fi caísse sem aviso (conexão meio-aberta) | A conexão é vigiada: sem nenhuma mensagem por 70 s, ela é refeita | d233fa9 |
| Rede ou proxy que bloqueia WebSocket deixava a TV sem atualização | Plano B: depois de 3 falhas, a TV busca o estado por HTTP a cada 4 s | d233fa9 |
| TV 24 h sem autorrecuperação | Recarrega sozinha quando fica presa sem conexão por 5 min, quando sai publicação nova e de madrugada, sempre sem treino rodando. Erro de tela recarrega em 8 s, sem tela branca | d233fa9 |
| A TV baixava o app inteiro (2 MB de JS: vendas, Scoreboard, login) | Entrada própria e leve: cerca de 450 KB, 4,5× menos | d233fa9 |
| Publicação nova apagava pedaços do app aberto ("tela quebrada" até recarregar) | Recarga automática quando um pedaço não carrega | b92e9d4 |
| Réplica: verificação de conflitos de agenda no servidor e no calendário; a do servidor ficava sem uso no app | Removida a chamada sem uso no app (o calendário continua mostrando "Conflito") | d233fa9 |
| Sobra: logo antigo em texto (`public/logo.svg`), substituído pelos oficiais desde a V1.2 | Removido | d233fa9 |
| Cores de reserva antigas nos avisos com avatares | Paleta atual (#04BEDF / #8455EA) | d233fa9 |
| Calendário do aluno todo branco | Azul (concluído), cinza (em andamento, só do dia em diante), vermelho claro (não concluído); tocar no dia abre o treino | 89c07f4, 8e46b8f |

Testes novos: conversor de CSS legado (5), conexão da TV com rede e relógio simulados (5), autorrecuperação (6), regra do calendário do aluno.

## 3. Regras abertas ou confusas: decisões do responsável
> **28/12/2026:** o responsável aprovou todas as recomendações abaixo ("seguir as recomendações"). A D2 foi substituída por pedido direto: o código de pareamento saiu e a TV abre só pelo link da sala (ver a linha D2).

| # | Assunto | O que acontece hoje | Recomendação |
|---|---|---|---|
| D1 | **Login do aluno no site de teste** | O app do aluno vincula a conta pelo **e-mail verificado** (proteção: ninguém se cadastra com o e-mail de outro aluno). No teste, decidimos que a equipe não verifica e-mail. Se o Clerk de teste não exigir verificação, o aluno não entra | Manter a verificação de e-mail **só para alunos** (no Clerk: exigir verificação no cadastro). Alternativa: vincular o aluno pelo ID do Clerk manualmente, como a equipe |
| D2 | **Pareamento por código × link fixo da TV** | **Decidido em 28/12/2026: só link.** O código foi retirado (tela da TV, Administrativo e rotas). A TV guarda o link, volta sozinha ao ser reativada e aceita o link alternativo com `?tv=` | Falta testar numa TV real |
| D3 | **Avisos com Gabriel e Guilherme** | Publicados, mas o módulo vem **desligado** | Ligar no teste e decidir se ficam junto com o mascote 03 no cabeçalho da TV ou só nos avisos |
| D4 | **Duas famílias de mascote** (Gabriel/Guilherme e "03 Corte ciano") | As duas aparecem: avatares nos avisos, 03 no cabeçalho, metas, check-in e Scoreboard | Manter assim: avatares = avisos, 03 = presença fixa |
| D5 | **Fonte dos números do cronômetro** | Barlow Condensed (estreita, cabe mais). A V7 pede Montserrat ExtraBold | Montserrat ExtraBold **só no cronômetro da TV e do timer do aluno** (anel grande); Barlow nos números pequenos |
| D6 | **Cor progressiva da TV (V7)**: "finalidade azul" | Pedido: roxo, azul ou cinza, escolhido na gestão | Roxo = começa azul e termina roxo (padrão da V7). Azul = começa roxo e termina azul. Cinza = fundo fixo. Escolha por sala |
| D7 | **Link temporário da TV do aluno** | Pedido: cerca de 3 h, só quando o aluno inicia o timer | Vale 3 h a partir do "Esperar a TV"; fecha antes se o aluno encerrar o timer; pode renovar |
| D8 | **Carga sugerida pelo PR** | Arredondamento não definido | Arredondar para o múltiplo de 1 kg mais próximo (opção 0,5 kg ou 2,5 kg no perfil); em kg, com libras como opção |
| D9 | **Comentários do treino** | Não podem ser editados nem apagados (sem moderação) | Autor apaga o próprio em até 10 min; coach/admin apaga qualquer um |
| D10 | **Retenção de dados** | Proposta sem aprovação (programações 12 meses, sessões 90 dias) | Aprovar como está |
| D11 | **Webhook do Clerk** | O cadastro pendente funciona pela primeira sessão; o webhook precisa do segredo | Configurar o segredo no Worker de teste (pedido explícito) |
| D12 | **Produção** | Nada do Timer foi publicado no `zero3-gestor` | Publicar só depois do teste na TV real e da autorização de imagem e marca dos avatares |
| D13 | **Música na TV** | Uso em academia exige ECAD; Spotify não serve para uso comercial | Fora do escopo até definir o provedor licenciado |
| D14 | **Pattern "army" e fonte Neutra** | O pattern só existe em .ai/.pdf; a Neutra é comercial | Pedir o SVG do pattern ao designer; ficar com Montserrat até confirmar a licença web da Neutra |
| D15 | **Limites das "ações sugeridas" do Dashboard** | Fixos: aula lotada ≥ 90% e vazia < 50%; agregadores ≥ 40% das presenças; origem desconhecida ≥ 20%; estornos ≥ 5%; um produto ≥ 50% do líquido | Conferir com a operação; se precisar, viram configuração no Administrativo |
| D16 | **Kanban dos lançamentos** | Só para leitura (não muda a situação arrastando) | Manter só leitura; arrastar para mudar a situação pode vir depois, com confirmação |

## 4. Réplicas e sobras
| Item | Situação | Recomendação |
|---|---|---|
| **Backend de demonstração do Timer** (`demo-backend.ts`, 1.199 linhas) repete a lógica do Worker para a prévia local | Toda função nova é escrita duas vezes, e a prévia pode divergir do site | Etapa futura: a prévia passa a usar a lógica real do Worker, como já acontece com vendas e ocupação (`dev/demo-api-plugin.ts`). Até lá, manter |
| **API Express/PostgreSQL do Replit** (`artifacts/api-server`, `lib/db`) e `artifacts/mockup-sandbox` | Mantidos por paridade com o Worker; não recebem o Timer nem os campos por plataforma do check-in | Remover depois que a produção estiver só na Cloudflare (decisão do responsável) |
| **44 componentes de interface sem uso** (`src/components/ui/*`: accordion, carousel, sidebar…) e o hook `use-mobile` | Sobra do modelo do Replit; não entram no app publicado | Remover junto com as dependências, depois que a sessão de vendas terminar (ela pode usar algum) |
| Imagens de evidência duplicadas (`docs/gestor/abertura/evidencias/teste/`) | 3 PNGs iguais aos da pasta acima | Remover na próxima limpeza de documentação |
| Duas entradas da TV (`tv-entry.tsx` para o link direto, rota dentro do Gestor para quem navega pelo menu) | Intencional | Manter |
| Aviso no build: `'use client'` em 3 componentes | Inofensivo | Manter |

## 5. Todos os pedidos e a situação de cada um
**Legenda:** ✅ feito e publicado no teste · 🟡 parcial · ⏳ pedido e ainda não feito · 🔀 em outra sessão agora

### Timer, Coach e TV
| Pedido | Situação |
|---|---|
| Timer V1 a V1.6: motor, Central do Coach, programação diária, principal/opcional, Biblioteca e "Vincular treino", grade, cronômetro rápido, EMOM/Tabata/For Time, presença e ocupação, briefing em PDF, campanhas na TV | ✅ |
| "Só Iniciar dispara o tempo"; preparação congelada; 10:00 exibido certo | ✅ |
| TV em duas colunas sem sobreposição (1080 e retrato) | ✅ |
| Tela da TV por link fixo da sala (sem código, revogável, várias TVs) | ✅. Código de pareamento retirado em 28/12/2026; falta testar numa TV real |
| Campanhas na TV com vídeo do **YouTube, TikTok e Instagram** pelo link, tempo na tela de 5/10/15/20 s ou personalizado (até 6 h) | ✅ (28/12/2026). TikTok toca sozinho; o Instagram não deixa o Reel iniciar sozinho fora do app (mostra o post pelo tempo escolhido) |
| TV funcional 24 h: compatibilidade com TVs antigas, reconexão, plano B, autorrecuperação, tela cheia, redimensionamento | ✅ (hoje). Falta a TV real |
| Avisos com Gabriel e Guilherme animados | ✅ (módulo desligado, D3) |
| Mascote 03 nas metas, check-in, Scoreboard e TV | ✅ |
| **Repaginada visual V7 da TV**: cor progressiva pela etapa, grafismo 03, anel do cronômetro, grade de cargas por % | ⏳ (D5, D6) |
| **Seleção da cor da TV na gestão** (roxo / azul / cinza) | ⏳ (D6) |
| **Sugestão de troca de aula no app do coach** ("Agora é a aula das 07:00 — carregar" e "atenção, aula diferente"), troca manual e opcional | ⏳ |

### Alunos
| Pedido | Situação |
|---|---|
| Cadastro por e-mail, grupos, envio de treino, treino do dia, "Não fez" no Gestor | ✅ (D1) |
| Calendário do aluno com cores e lista do mês | ✅ (hoje) |
| Treino em modo tablet, comentários gerais e por etapa (etiqueta azul) | ✅ (D9) |
| Biblioteca de vídeos e link roxo-claro com vídeo por cima | ✅ |
| **Barra inferior com o botão "03"** (Treino/Calendário, Timer, PR, Perfil) | ⏳ |
| **Timer do aluno** (EMOM, Tabata, For Time, AMRAP, tempo): puxa o treino do dia, mostra ou esconde o treino, mesmo visual do timer da TV | ⏳ |
| **"Esperar a TV"**: link temporário de cerca de 3 h | ⏳ (D7) |
| **PR**: catálogo de musculação, LPO e ginástico; histórico e progressão; calculadora de %; carga sugerida no treino | ⏳ (D8) |
| **Perfil do aluno** com configurações | ⏳ |

### Gestor (vendas, Scoreboard, ocupação, gráficos)
| Pedido | Situação |
|---|---|
| Abertura pública nova e resumo do mês na home | ✅ |
| PDFs em retrato, com marca e opções | ✅ |
| Mês do Scoreboard lembrado por 3 h | ✅ |
| Exportação XLSX sem Python | ✅ |
| **Lançamentos**: busca por cliente (sem acento), filtro e subtotal por mês, Kanban (só leitura) e nova aba **Clientes** | ✅ (eaa4814) |
| **Scoreboard** mais organizado: busca, filtro de mês, "% do líquido", melhor e pior mês | ✅ |
| **Check-in com agregadores** TotalPass, Gympass e ClassPass, refletidos nos gráficos e relatórios (registros antigos: "agregador sem detalhe") | ✅ (migration 0021) |
| **Gráficos** mais legíveis e **Dashboard** da operação (dias e horários mais e menos efetivos, origem dos alunos, arrecadação do mês, ações sugeridas) | ✅ (D15) |

### Identidade, ambiente e organização
| Pedido | Situação |
|---|---|
| Logos oficiais, avatar azul-roxo, paleta #04BEDF / #8455EA, Montserrat | ✅ |
| Repositório de teste, deploy automático, Clerk Development, D1 de teste | ✅ |
| Pasta "Zero3 PRO" organizada; WildZone separada | ✅ |
| Trabalho do Orca juntado | ✅ |

## 6. Brief: ordem sugerida para continuar
1. **Responder as decisões D1, D5, D6, D7 e D8** (as outras podem esperar).
2. **Testar o link da TV numa TV real** (qualquer navegador de Smart TV): abrir o link da sala, tocar em "Ativar som e tela cheia" e mandar um comando pelo celular. Se aparecer algo estranho, anotar a marca e o ano da TV. A TV agora guarda a compatibilidade sozinha.
3. **TV V7 com a cor escolhida na gestão**, mais a sugestão de troca de aula no app do coach (mexem nos mesmos arquivos: fazer juntas).
4. **App do aluno:** barra com o "03", timer do aluno com o treino do dia e o link temporário da TV.
5. **PR:** catálogo, histórico, calculadora e carga sugerida no treino.
6. **Limpeza (seção 4)**, depois que a sessão de vendas terminar.
7. **Publicação em produção**, só com autorização (D12).
