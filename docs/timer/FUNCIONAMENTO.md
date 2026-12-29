# Zero3 PRO Timer — Como funciona (guia de uso)

## Para o Head Coach
1. **Timer → Calendário** (mensal/semanal/diária) ou **Programação semanal**.
2. Clique no dia → **Criar programação** → monte os blocos (Briefing, Aquecimento, Mobilidade, Skill, Força, WOD…). Cada bloco tem formato de cronômetro, tempos, rounds, movimentos (com sugestões, aceita nomes livres), cargas, versões RX/Scaled/Iniciante, notas privadas e alertas.
3. **Colar WOD em texto** transforma o texto em blocos; revise as sugestões antes de salvar.
4. **Prévia na TV** mostra exatamente o que a TV exibirá (sem notas privadas).
5. **Salvar rascunho** → **Publicar agora** ou **Agendar divulgação**.
6. **Vincular a todas as aulas do dia** usa a programação como base de cada horário.
7. Semana pronta? **Duplicar para a próxima semana** (gera rascunhos).

## Para o Coach
1. **Visão geral** mostra suas aulas de hoje.
2. Na aula: **Adaptar** muda só aquele horário (descrição, movimentos, tempos, descansos, RX/Scaled).
3. **Central de Comando** (celular): carregar a aula → **Iniciar** → pausar/continuar, avançar etapa, ±10 s/±1 min, marcar rounds, mensagem na TV, painel da TV, silenciar, alerta.
4. **Cronômetro rápido**: escolha o tipo, ajuste e **Iniciar na TV** — sem cadastrar aula.

## Na TV
1. Um administrador abre **Configurações → Salas e TVs**, toca em **Tela da TV** na sala desejada e copia o link fixo da sala. Não há código nem login na TV.
2. Cole o link no navegador da TV. A tela abre e fica ligada até o link ser desativado; se a TV desligar, basta abrir o mesmo link de novo.
3. Toque em **Ativar som e tela cheia** uma vez (exigência dos navegadores).
   - Perdeu o controle do link? Em **Tela da TV**, **desative** ou **gere um link novo**: o antigo para na hora.
   - A cor de fundo da TV (termina no roxo, no azul ou sempre cinza) é escolhida por sala no Coach, em **Cor da TV**.
4. Ociosa, a TV mostra a aula do horário/próxima aula, avisos e mensagem institucional; atualiza sozinha na virada do dia; nunca inicia aula sozinha.

## Prévia local (sem login)
```powershell
node scripts/dev/timer-demo.mjs
```
- **Gestor completo:** http://127.0.0.1:5173/ — Lançamentos, Check-in, Scoreboard, Gráficos e Timer com o design real.
  A API local (`artifacts/zero3-pro-vendas/dev/demo-api-plugin.ts`) roda a **lógica real do Worker** sobre SQLite em memória (`node:sqlite`, migrations reais) com dados fictícios recriados a cada início; o Clerk é substituído por um usuário fictício (`dev/clerk-shim.tsx`). Nada disso entra no build de produção.
- **Timer isolado:** http://127.0.0.1:5173/demo/timer · **TV:** http://127.0.0.1:5173/demo/tv (abas do mesmo navegador sincronizam). O seletor "Perfil simulado" alterna Administrador/Head Coach/Coach.

## V1.4 — fluxo operacional
1. **Gestão de treinos / Calendário:** o primeiro treino da data é o *principal* e vale para todas as aulas. Treinos extras são *alternativos*. A ficha (clique no treino) mostra etapas, aulas vinculadas e publicação, e permite Editar, Prévia TV, Definir principal e Ativar (aula ou sala).
2. **Biblioteca (Configurações):** modelos reutilizáveis. "Vincular treino" no editor copia etapas (nova etapa, importar todas, substituir) e registra a origem.
3. **Gestão de professores:** "Gerenciar grade" cria horários recorrentes na grade oficial com prévia; férias/afastamentos com substituto; ações por aula com alcance (esta / seguintes / todas).
4. **Aula:** "Treino desta aula" ativa alternativos; "Ações da aula" altera/cancela/exclui; "Participação" registra capacidade e inscritos.
5. **Visão geral:** relógio de Brasília, treino principal, totais, próximas aulas com capacidade/inscritos/presentes/vagas (presentes vêm da Ocupação).
6. **Avisos institucionais:** aparecem na TV pela regra de intervalo/frequência, sem pausar o cronômetro.
7. **Coach → TV:** a Central carrega a aula da grade; a TV volta à espera quando a sessão termina e indica separadamente "sem aula" e "reconectando/sem internet".
