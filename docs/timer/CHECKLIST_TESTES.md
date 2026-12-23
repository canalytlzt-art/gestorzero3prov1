# Zero3 PRO Timer — Checklist de testes

Legenda: **A** automatizado (arquivo) · **V** verificado na prévia local · **—** pendente.

## Resultado atual

Em 23/12/2026, a suíte do Gestor no Windows teve 262 aprovações, 0 falhas e 1 teste pulado. Os testes de exportação XLSX validam ZIP e XML diretamente no Node, sem Python.

## Linha de base (antes do Timer, 2026-11-30, Windows)
- typecheck: OK · node:test: 142 testes, 137 ok, 1 pulado, 4 falhas de XLSX corrigidas em 23/12 · test:workers: 11/11 · build: OK.

## Resultado V1.2 (2026-12-01)
- typecheck OK · node:test 189 testes, 184 ok, 1 pulado, 4 falhas de XLSX corrigidas em 23/12 · test:workers 19/19 · build OK sem demonstração.
- Novos testes do motor: horários previstos/excedente, edição de duração por formato, inserir no início/entre/final, reordenar, transição `confirm`, `hold` (adiar), progresso da aula.
- Prévia verificada: logos oficiais (Gestor, TV, Central), seleção em roxo, editar duração mm:ss, inserir etapas, arrastar e soltar, aviso de transição no celular e na TV, telas de espera/preparação/WOD.

## Resultado após o Timer
- typecheck: OK · node:test: 184 testes, 179 ok, 1 pulado, 4 falhas de XLSX corrigidas em 23/12 · test:workers: 19/19 (inclui limite de pareamento: 429 após 5 códigos pendentes por origem) · build: OK (sem código de demonstração) · `wrangler deploy --dry-run --config wrangler.test.jsonc`: OK (bindings DB, TIMER_ROOM, ASSETS).

| # | Teste | Cobertura |
|---|---|---|
| 1 | Criar programação diária | A `timer.workers.test.ts` · V |
| 2 | Programação semanal (copiar dia/blocos, duplicar semana) | A `timer.workers.test.ts` |
| 3 | Manter rascunho | A (coach não vê rascunho) |
| 4 | Publicar (imediato e agendado) | A |
| 5 | Vincular programação a horários diferentes | A (ensureClass vincula a programação única do dia) |
| 6 | Editar 06:00 sem alterar 07:00 | A |
| 7 | Contagem de preparação | A `engine.test.ts` · V (TV em destaque) |
| 8 | Preparação fora do tempo esportivo | A |
| 9 | AMRAP | A |
| 10 | For Time com e sem cap | A |
| 11 | EMOM e intervalos personalizados (E2MOM, alternados) | A |
| 12 | Tabata | A · V |
| 13 | Sequência MIX (transição manual/auto) | A |
| 14 | Pausar e retomar | A · V (celular → TV) |
| 15 | Avançar etapas (com etapa esperada) | A · V |
| 16 | Alterar descrição durante a sessão | A (sala) |
| 17 | Alterar duração (±, redução abaixo do transcorrido) | A |
| 18 | Atualizar a interface (recarga mantém estado) | A (DO persiste; reconexão recebe estado) · V (demo persiste) |
| 19 | Desconexão e reconexão | A (novo socket recebe estado pausado) |
| 20 | Consistência entre duas telas | A (DO: relógio idêntico) · A (motor: offsets distintos) · V |
| 21 | Comandos concorrentes | A (versão: 409; transição inválida) |
| 22 | Bloquear usuário não autorizado | A (403 TV/coach; 401 sem sessão; vendas seguem protegidas) |
| 23 | TV sem dados privados | A (DO e /display/today sem notas) |
| 24 | Sons repetidos/duplicados | A (`CueDeduper`) |
| 25 | Notificações antigas não tocam | A (`dueCues` após reconexão) |
| 26 | Biblioteca sem salvamento automático | A |
| 27 | Celular | V 390×844 (Central de Comando) |
| 28 | 16:9 | V 1920×1080 (TV: espera, preparação, execução, pausado) |
| 29 | Estados vazios e erros | V (empty states, ErrorNote) |
| 30 | Regressão do Gestor | A suítes existentes inalteradas (mesmo placar) |

## Casos extremos
Duração zero/negativa/excessiva (A) · intervalos excessivos (A) · pausa na preparação (A) · fim simultâneo de etapas (A) · redução menor que o transcorrido (A) · mudança de dia na tela de espera (A `pickRelevantClass`) · múltiplas telas (A) · troca de coach / assumir sessão (A) · bloqueio de autoplay (botão "Ativar som" — V) · áudio indisponível (fallback silencioso, sem quebra — revisão de código).

## Não comprovado (exige infraestrutura real)
Login Clerk real com perfis de coach; WebSocket em `workers.dev`; TVs reais (Tizen/webOS/Android TV) com Wake Lock e autoplay; latência em rede móvel; carga com várias salas.

## V1.4 — auditorias (A = automatizado · V = verificado na prévia · P = pendente de infraestrutura real)
| # | Auditoria | Evidência |
|---|---|---|
| 1 | Configurações preservadas (Administrativo, Salas, Áudio, Biblioteca, Avisos/TV) | V (submenu Configurações) |
| 2 | Biblioteca: filtros, ver, editar, duplicar, excluir, usar | V |
| 3 | Vincular treino: nova etapa / importar todas / substituir com confirmação; modelo intacto | A `timer-v14.workers.test.ts` · V |
| 4 | Treino principal vale para todas as aulas do dia | A |
| 5 | Alternativo ativado em uma aula não altera as outras | A · V |
| 6 | Aula ao vivo exige confirmação para trocar | A (409 sem `force`) · V |
| 7 | Ficha do calendário não ativa nada ao abrir | V |
| 8 | Visão geral: totais, presentes da Ocupação, "Não informado" | A · V |
| 9 | Grade: prévia (dias, aulas, conflitos, férias, feriados) sem duplicar | A (22 dias / 110 aulas) · V |
| 10 | Alterar "somente esta" / "esta e seguintes" / "todas" | A |
| 11 | Excluir aula preserva o treino do dia e o passado | A |
| 12 | Férias com substituto e suspensão | A |
| 13 | Avisos: intervalo e frequência (3/h = 20 min, 4/h = 15 min) | A `engine.test.ts` |
| 14 | Aviso não altera o cronômetro; adiado em momentos críticos; faixa durante atividade | A · V |
| 15 | Sem acúmulo de avisos após reconexão | A |
| 16 | Permissões (coach não gerencia grade/avisos) | A |
| 17 | Cronômetro rápido independente | V |
| 18 | TV: "sem aula" × "conexão perdida" | V |
| 19 | Menu Gestor/Timer expansível, ativo em roxo, sem "Recepção" | V |
| 20 | Rotas antigas continuam funcionando | V |
| 21 | Módulos financeiros/administrativos inalterados | A suítes existentes |
| 22 | Build de produção sem código de demonstração | A |
| 23 | Cloudflare real (DO, D1 remoto, TVs reais) | P — aguardando aprovação |
