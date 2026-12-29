# Zero3 PRO Timer — Como funciona (guia de uso)

## Para o Head Coach
1. **Timer → Calendário** (mensal/semanal/diária) ou **Programação semanal**.
2. Clique no dia → **Criar programação** → monte os blocos (Briefing, Aquecimento, Mobilidade, Skill, Força, WOD…). Cada bloco tem formato de cronômetro, tempos, rounds, movimentos (com sugestões, aceita nomes livres), cargas, versões RX/Scaled/Iniciante, notas privadas e alertas.
   - **EMOM com % e repetições por round:** logo abaixo do tempo, em **Cargas por round na TV**, digite "50% x2, 60% x2, 70% x2…" ou ajuste cada cartão (Round 01, Round 02…). O editor confere com o número de rounds do EMOM e oferece **Repetir a última até o round N** ou **Tirar as cargas a mais**.
3. **Colar WOD em texto** transforma o texto em blocos; revise as sugestões antes de salvar.
4. **Prévia na TV** mostra exatamente o que a TV exibirá (sem notas privadas).
5. **Salvar rascunho** → **Publicar agora** ou **Agendar divulgação**.
6. **Vincular a todas as aulas do dia** usa a programação como base de cada horário.
7. Semana pronta? **Duplicar para a próxima semana** (gera rascunhos).

## Para o Coach
1. **Visão geral** mostra suas aulas de hoje.
2. Na aula: **Adaptar** muda só aquele horário (descrição, movimentos, tempos, descansos, RX/Scaled).
3. **Central de Comando** (celular): carregar a aula → **Iniciar** → pausar/continuar, avançar etapa, ±10 s/±1 min, marcar rounds, mensagem na TV, painel da TV, silenciar, alerta.
   - **EMOM com cargas (29/12/2026):** o round passa sozinho a cada intervalo; normalmente o coach só dá o início. O painel **Round 03 de 08** mostra as cargas (feitos em cinza com check, atual em azul) e tem **Round anterior** / **Próximo round** para adiantar ou voltar um round sem sair da etapa; a TV acompanha na hora. No EMOM A/B/C os botões andam um intervalo (**Próximo intervalo**).
4. **Cronômetro rápido**: escolha o tipo, ajuste e **Iniciar na TV** — sem cadastrar aula.
6. **Vincular treino** (painel principal do Coach, 29/12/2026): em cima aparece só o **treino de hoje**. Para mexer em outra coisa, abra **Outros horários e treinos**: a aba **Calendário** tem amanhã e os próximos dias (até 13) e **Ver treinos dos 14 dias anteriores**; a aba **Treinos de aluno** lista os treinos criados na Área do profissional → **Usar** num horário (com confirmação; entra só naquela aula e aparece na TV mesmo sem treino do dia; **Treino do dia** desfaz). Toque no treino → **Ver treino completo** mostra a ficha; em **Dia da aula** escolha o dia → **Vincular** no horário; a TV mostra o horário e o treino. O treino do próprio dia é o **padrão do dia** (em azul, automático). Treino de **outro dia** também vale: o painel pede **Confirmar troca** (sai o treino que estava, entra o escolhido) e **Padrão do dia** desfaz. No mesmo lugar: **Editar horário** (muda só aquele dia), **Descrição** opcional ("Turma das 7h", até 40 caracteres; **Só o horário** volta ao padrão) e **Outro horário** (cria um horário avulso e já vincula). Treino em rascunho não aparece na TV: o painel avisa e quem pode publica ali mesmo. O coach mexe só nas próprias aulas (e cria horário avulso só para ele); head coach e administrador, em qualquer uma.
   - **Treino nas aulas sem vínculo** (head coach/admin): **Automático** usa o treino principal do dia em todas as aulas; **Manual** mostra só o que o coach vincular. Sem treino, a TV mostra "Aguardando o treino" com a marca Zero3 PRO Timer.
8. **Trocar o horário da TV (29/12/2026):** carregar outro horário com uma aula na TV sempre pergunta **"Tem certeza de mudar o horário da TV?"**, explicando qual aula está lá e em que estado. Com a aula anterior em andamento ou pausada, **Sim, finalizar 06:00 e carregar 07:00** encerra a anterior (fica registrada) e deixa a nova pronta; o cronômetro só começa em **Iniciar**. Se o novo horário não tiver treino, o aviso pede para vincular antes. **Editar horário** no painel de vínculo também pergunta **"Tem certeza de mudar o horário?"** antes de salvar (muda só aquele dia).
5. **Sugestão de troca de aula:** pelo horário de Brasília da grade, o controle da TV avisa "Atenção: aula diferente" quando a aula do horário (ou a próxima, a até 10 min) não é a que está na TV. A troca é sempre manual: **Carregar** (ou **Trocar**, com confirmação, se houver aula no ar) ou **Agora não**.

## Na TV
1. Um administrador abre **Configurações → Salas e TVs**, toca em **Tela da TV** na sala desejada e copia o link fixo da sala. Não há código nem login na TV.
2. Cole o link no navegador da TV. A tela abre e fica ligada até o link ser desativado; se a TV desligar, basta abrir o mesmo link de novo.
3. Toque em **Ativar som e tela cheia** uma vez (exigência dos navegadores).
   - Perdeu o controle do link? Em **Tela da TV**, **desative** ou **gere um link novo**: o antigo para na hora.
   - A cor de fundo da TV (termina no roxo, no azul ou sempre cinza) é escolhida por sala no Coach, em **Cor da TV**.
4. Ociosa, a TV mostra a aula do horário/próxima aula, avisos e mensagem institucional; atualiza sozinha na virada do dia; nunca inicia aula sozinha. Sem treino para mostrar (sem aula no horário, aula sem vínculo, carregando ou conectando), aparece **Aguardando o treino**.
5. **Conexão (29/12/2026):** quedas curtas não aparecem na tela. O aviso **Reconectando…** só surge com treino rodando e depois de 10 s sem conexão. Tentativa de conexão presa por 12 s é refeita; com o WebSocket bloqueado, a TV busca o estado por HTTP a cada 4 s e segue normal; ao acordar a tela, reconecta na hora.
6. **EMOM com cargas:** a TV mostra um cartão por round com % e repetições: o atual em azul, os concluídos em cinza com check. O cronômetro em anel mostra "Round 03 / 08 · EMOM", o tempo do round e o tempo da etapa; o round muda sozinho a cada intervalo (ou quando o coach toca **Próximo round**).
7. **Fim do treino:** a TV mostra o nome da turma, **"Turma Winx" — concluiu o treino!**, com uma explosão de efeitos (sem a marca). O nome vem da **descrição** do horário que o coach colocou; sem descrição, "Turma das 6", "Turma das 7h30" etc. Cronômetro rápido mostra "Treino concluído".

## Menu lateral (29/12/2026)
- Gestor, Timer e **Treino dos alunos** ficam num menu à esquerda. **No computador ele fica escondido:** abre ao levar o mouse até a borda esquerda ou pela **setinha** no meio da borda; fecha ao tirar o mouse, clicar fora ou Esc. O **alfinete** deixa o menu fixo aberto (lembrado no navegador). No celular e no tablet abre na frente pelo botão ☰ ou **arrastando da borda esquerda** (arrastar para a esquerda, tocar fora ou Esc fecha).
- Os grupos abrem e fecham ao clicar: **Gestor** (Lançamentos até Ocupação), **Timer** (Visão geral até Configurações) e **Treino dos alunos**. O grupo da tela atual começa aberto; os outros ficam recolhidos (com um ponto roxo se a tela atual estiver ali).
- **Treino dos alunos:**
  - **Área do profissional** (`/timer/alunos`): treinos enviados, **treinos de aluno**, alunos, grupos e vídeos. Dá para editar no celular e no computador. **Só Head Coach e administrador** (29/12/2026): o coach comum não vê o grupo e o servidor recusa as rotas de alunos (`students.manage` saiu do perfil Coach).
  - **Treinos de aluno** (aba da Área do profissional, 29/12/2026): **Novo treino de aluno** já vem com Aquecimento, Parte principal e Volta à calma. Cada etapa tem tipo, formato (Livre, Tempo, AMRAP, For Time, EMOM), minutos e exercícios (um por linha); a duração total soma sozinha. **Salvar na biblioteca** grava na biblioteca geral com a categoria **Treino de aluno**. Nos cartões: **Enviar** (abre o envio com o treino já escolhido), **Editar**, **Duplicar** e **Excluir**.
  - **Visualizar como aluno** (`/timer/alunos/previa`): o app do aluno escolhido dentro de um celular. Fica **somente leitura**: o servidor recusa gravações feitas pela prévia (cabeçalho `x-zero3-student-preview`, exige `students.manage`).
  - **Login do aluno** (`/aluno/entrar`): página só de login, sem cadastro. O cadastro é feito pela equipe com o e-mail do aluno. Depois de entrar, o aluno vai para `/aluno` e abre o app.
  - **Acesso ao app** (Área do profissional → Alunos → Editar, 29/12/2026): a equipe cria o login do aluno no Clerk. O usuário é o e-mail do aluno e a senha já vem preenchida com **1234567890** (dá para trocar; mínimo de 8 caracteres). **Copiar usuário e senha** monta a mensagem com o link de entrada para enviar ao aluno. Se o e-mail já tiver conta, o botão vira **Trocar senha**. A senha não fica salva no Zero3 PRO nem na auditoria. O servidor precisa de `CLERK_SECRET_KEY`; sem ela, avisa que o login está indisponível. Rota: `POST /api/timer/students/:id/access` (exige `students.manage`).

## No app do aluno (celular)
O menu fica escondido no botão **03** no centro da barra inferior; ele abre quatro áreas:
1. **Treino:** WOD do dia como aparece na aula, calendário com os anteriores, marcar feito no próprio dia, comentários e vídeos. Se o treino tiver % de um movimento com PR registrado, aparece **Sua carga pelo PR** (ex.: Snatch 75% de 100 kg = 75 kg).
2. **Timer:** o mesmo motor e a mesma tela da TV, no tamanho do celular. Puxa um treino do calendário (hoje ou anteriores) ou monta um cronômetro rápido (Contagem, AMRAP, For Time, EMOM, Tabata). **Só o timer / Mostrar treino** alterna a tela. O cronômetro fica salvo no aparelho (sobrevive a recarregar).
   - **Esperar a TV:** gera um link temporário (**3 horas**) para abrir no navegador de uma TV, sem login e sem código. Cada comando no celular aparece na TV; **Desligar a TV**, **Gerar outro link** ou o fim das 3 h encerram a tela. O link só existe se o aluno iniciar o cronômetro e pedir a TV.
3. **PR:** catálogo de força, LPO, musculação e ginástica; registra carga × repetições (ou máximo de repetições na ginástica), mostra o melhor 1RM e a evolução; **calculadora** por porcentagem com arredondamento de 1 kg (padrão), 0,5 kg ou 2,5 kg.
4. **Perfil:** dados cadastrados pelo box, preferências do aparelho (arredondamento, cor do cronômetro, som) e sair.
- Comentários: o aluno apaga o próprio comentário em até **10 minutos**; coach e administrador apagam qualquer um (fica na auditoria).

## Prévia local (sem login)
```powershell
node scripts/dev/timer-demo.mjs
```
- **Gestor completo:** http://127.0.0.1:5173/ — Lançamentos, Check-in, Scoreboard, Gráficos e Timer com o design real.
  A API local (`artifacts/zero3-pro-vendas/dev/demo-api-plugin.ts`) roda a **lógica real do Worker** sobre SQLite em memória (`node:sqlite`, migrations reais) com dados fictícios recriados a cada início; o Clerk é substituído por um usuário fictício (`dev/clerk-shim.tsx`). Nada disso entra no build de produção.
- **Timer isolado:** http://127.0.0.1:5173/demo/timer · **TV:** http://127.0.0.1:5173/demo/tv · **App do aluno:** http://127.0.0.1:5173/demo/aluno (a TV do aluno abre em /demo/tv/aluno pelo link gerado no Timer) — abas do mesmo navegador sincronizam. O seletor "Perfil simulado" alterna Administrador/Head Coach/Coach.

## V1.4 — fluxo operacional
1. **Gestão de treinos / Calendário:** o primeiro treino da data é o *principal* e vale para todas as aulas. Treinos extras são *alternativos*. A ficha (clique no treino) mostra etapas, aulas vinculadas e publicação, e permite Editar, Prévia TV, Definir principal e Ativar (aula ou sala).
2. **Biblioteca (Configurações):** modelos reutilizáveis. "Vincular treino" no editor copia etapas (nova etapa, importar todas, substituir) e registra a origem.
3. **Gestão de professores:** "Gerenciar grade" cria horários recorrentes na grade oficial com prévia; férias/afastamentos com substituto; ações por aula com alcance (esta / seguintes / todas).
   - **Recorrência em grupo (29/12/2026):** os horários criados juntos no "Gerenciar grade" aparecem num cartão só ("Seg 11:30, 12:00 · Qua 11:30"). **Editar recorrência** muda o grupo inteiro de uma vez a partir da data escolhida: professor (ou sem escala), aula, duração, vagas, data final (atalhos 1 mês, 2 meses, 1 ano ou sem fim), tirar horários e adicionar outros (num dia ou **em todos os dias** do grupo). A prévia mostra quantos horários mudam, entram e saem e recusa sala ocupada por outra recorrência. **Excluir recorrência** encerra o grupo todo. Aulas anteriores, realizadas e o histórico não mudam. Rota: `POST /api/timer/series/:id` (exige `class.assign`). Horários antigos, criados antes dos grupos, aparecem cada um como um grupo próprio.
4. **Aula:** "Treino desta aula" ativa alternativos; "Ações da aula" altera/cancela/exclui; "Participação" registra capacidade e inscritos.
5. **Visão geral:** relógio de Brasília, treino principal, totais, próximas aulas com capacidade/inscritos/presentes/vagas (presentes vêm da Ocupação).
6. **Avisos institucionais:** aparecem na TV pela regra de intervalo/frequência, sem pausar o cronômetro.
7. **Coach → TV:** a Central carrega a aula da grade; a TV volta à espera quando a sessão termina e indica separadamente "sem aula" e "reconectando/sem internet".

## PDF do Gestor (ficha do período, 29/12/2026)
Os botões **PDF** do Scoreboard, de Gráficos (Faturamento, Check-in, Contratos) e do **Baixar relatório completo** geram uma ficha própria, igual no celular e no computador:
1. Escolha o período e os filtros na tela (o PDF usa exatamente o mesmo recorte).
2. Toque **PDF**, marque o que entra (gráfico, tabela, histórico, nomes) e **Gerar PDF**.
3. O arquivo PDF é baixado direto (aparece "Gerando PDF" por alguns segundos). Não abre a janela de impressão, então não entram margens nem o endereço do navegador.

Cada página é A4 preenchida de ponta a ponta: faixa preta no topo (logo, relatório e período) e no rodapé (Página X de Y), com o fechamento escuro na última página. A ficha tem capa preta com a logo, período e filtros, **resumo do período** com os mesmos indicadores do topo da tela, gráficos de barras feitos com os números e as tabelas com subtotais. Os totais são os mesmos do Scoreboard e dos gráficos no momento da geração.
