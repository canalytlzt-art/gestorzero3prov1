# Zero3 PRO Timer — Arquitetura

## Visão geral
```
Celular (Central de Comando) ──┐  WebSocket (cookie Clerk)          ┌── D1 (programação, aulas, grade,
Computador (Gestor)  ──────────┼──► Worker /api/timer/* ──► DO TimerRoom ┤    perfis, TVs, biblioteca, sessões)
TV (modo TV)  ─────────────────┘  WebSocket (sessão do link da sala) └── storage do DO (estado ao vivo)
```
- **Motor puro** (`lib/timer-engine`): modelo de blocos, linha do tempo, máquina de estados, avisos, sala autoritativa, protocolo, permissões, agenda (America/Sao_Paulo), interpretador de WOD e catálogo de movimentos. Sem React/DOM/Workers; testado com relógio controlado.
- **Worker** (`src/worker/timer`): `routes.ts` (REST + encaminhamento ao DO), `access.ts` (perfis e cookies), `display-links.ts` (link fixo da TV por sala), `store.ts` (SQL D1), `room-do.ts` (Durable Object), `runtime-types.ts`.
- **UI** (`src/features/timer`): `TimerBackend` (HTTP ou demo), hooks de sala/relógio (`live/`), áudio Web Audio (`audio/`), páginas, palco da TV, editor de blocos, música abstrata.

## Fluxo de uma aula
1. Head coach cria a **programação diária** (rascunho) → publica (agora ou agendado).
2. A **grade semanal** gera aulas virtuais por data; ao abrir uma aula ela é materializada (`ensureClass`, idempotente) e vinculada à programação única do dia.
3. O coach pode **adaptar só a sua aula** (`override_json`). Outras aulas e a base não mudam.
4. Na Central de Comando, `session.loadClass`: o DO lê a aula no D1 (nunca confia no cliente), congela um **snapshot** e compila a timeline.
5. Comandos (`clock`, `clock.adjust`, `session.*`, `display.set`, `audio.set`) chegam por WebSocket (fallback HTTP idempotente). O DO valida permissão, versão e duplicidade, persiste e transmite o estado completo.
6. TV e celular calculam o tempo localmente: `position(timeline, clock, serverNow)`. Nenhuma requisição por segundo.
7. Início/fim são registrados no D1 (`timer_sessions`, status da aula). Resultados de atletas não são coletados.

## Precisão temporal e recuperação
- Âncoras absolutas (ms do servidor); offset estimado por ping/pong (amostra de menor RTT) + âncora `performance.now()` (imune a mudança do relógio do sistema).
- Reamostragem ao voltar a aba (`visibilitychange`), a cada 30 s e após reconexão.
- Reconexão com backoff exponencial + jitter; ao reconectar o cliente recebe o estado completo; estados com versão menor são ignorados.
- Sem rede a TV continua contando a partir do último estado e exibe "Sem internet".
- Avisos sonoros: janela curta a partir de "agora" (nunca toca alertas antigos) + deduplicação por chave persistida na `sessionStorage`.
- Comandos de etapa levam `expectSegment` (não pula etapa errada se a preparação terminou durante o envio).

## Durable Object
SQLite-backed (disponível no plano Free), WebSocket Hibernation (`acceptWebSocket`, `serializeAttachment`), heartbeat por `setWebSocketAutoResponse` (não acorda o objeto), sem `setInterval`/alarms (o objeto pode hibernar). Um DO por sala (`idFromName(roomId)`): várias salas no futuro = vários objetos, sem mudança de código.

## Perfis
| Perfil | Origem | Pode |
|---|---|---|
| Administrador | allowlist `ZERO3_ALLOWED_EMAILS` (existente) | tudo do Timer + módulos atuais |
| Head Coach | `timer_members.role=head_coach` | programar, publicar, modelos, atribuir aulas, assumir sessões, Área do profissional (alunos e treinos de aluno) |
| Coach | `timer_members.role=coach` | ver publicadas, adaptar/operar a própria aula, cronômetro rápido, biblioteca própria (sem Área do profissional desde 29/12/2026) |
| TV | link fixo da sala (`/tv?sala=…#tv=…`, trocado por sessão HttpOnly; desativar/trocar no Gestor) | somente leitura de conteúdo público da sua sala |
| TV do aluno | link temporário de 3 h (`/tv/aluno?tela=…#t=…`, HMAC do id da tela, sem segredo guardado) | somente leitura do cronômetro que o aluno abriu; consulta `POST /api/timer/screen/view` a cada 2 s |

## Modelo de dados (migration 0009, aditiva)
`timer_members`, `timer_rooms`, `timer_class_slots` (grade), `timer_programs` (programação diária, `revision`), `timer_class_instances` (aula: `override_json`, `started_snapshot_json`, `revision`, único por slot+data), `timer_sessions`, `timer_templates` (biblioteca opcional), `timer_devices` e `timer_pairing_codes` (do pareamento por código, retirado em 28/12/2026; tabelas mantidas porque as migrations são só aditivas), `timer_settings`. Link da TV: `timer_display_links` (migration 0016). App do aluno: PR em `timer_student_prs` (carga em gramas) e telas temporárias da TV do aluno em `timer_student_screens` (migration 0023; estado validado pelo motor, versão para a TV só baixar o que mudou).
Concorrência otimista por `revision`; exclusão/edição de uma aula nunca toca outras aulas.

## Integrações futuras (contratos, não implementadas)
- **Ocupação/modalidades:** `timer_class_slots.title` pode referenciar `occupancy_modalities.id` (coluna futura); check-in permanece no módulo de ocupação.
- **Alunos/unidades/Tecnofit/Zero3 Games:** adaptadores separados; sem integração fictícia nesta versão.
- **Música:** `MusicProvider` (ver MUSICA.md).
