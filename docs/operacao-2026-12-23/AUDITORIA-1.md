# Auditoria 1 — integração A+B+C (Operação 23/12/2026)

Branch local `canalytlzt-art/integracao-operacao-20261223`, base `origin/feat/zero3-timer` = `f98cb1b` (conferido por `git ls-remote` em 23/12). Sem push.

Merges `--no-ff`, sem squash, autoria preservada: B (`64cd680`), C (`949d9f2`), A (`cc52f11`, versão revisada; os antigos `ba3a13f`/`2020fa9` foram reescritos por A e não entram). Patch do mascote na TV em commit separado (`023a94e`). Correções da revisão final em commits separados: coluna da etapa sem corte em retrato (`b8cad24`) e galeria do mascote fora do build (`930817c`).

**Legenda.** *Comprovado*: teste ou print rodado nesta integração. *Parcial*: só parte do requisito tem prova, ou a prova é simulada. *Pendente*: sem prova, ou depende de decisão ou de ambiente que não existe aqui.

Tudo é local:
- prévia com a mesma config e env de `scripts/dev/timer-demo.mjs`, mas sem HMR nem observação de arquivos (`evidencias-E/demo-sem-hmr.mjs`), para medições estáveis (backend demo, BroadcastChannel entre abas);
- `workerd` + D1 + Durable Object locais (vitest).

Nada foi testado em TV física, Cloudflare real ou Clerk real.

## Números desta integração

| Verificação | Comando (em `artifacts/zero3-pro-vendas`, salvo indicação) | Referência | Resultado |
|---|---|---|---|
| Typecheck | `npx pnpm@10.26.1 run typecheck` (raiz) | — | passou |
| Build | `PORT=5173 BASE_PATH=/ NODE_ENV=production … run build` (PowerShell), com `dist` apagado antes | — | passou; sem `previa-*`, `tv-lab` ou demo no `dist` |
| Motor + acesso | `./node_modules/.bin/tsx --test ../../lib/timer-engine/src/*.test.ts src/worker/timer/timer-access.test.ts` | ≥117 (A) | 117/117 |
| Worker | `./node_modules/.bin/vitest run --config vitest.config.ts` | ≥46 (A) | 46/46 (11 arquivos) |
| Suíte completa | `npm run test` | 0 falhas XLSX (B) | 271 ok, 0 falhas, 1 pulado |
| Mascote | `PORT=5197 ./node_modules/.bin/vitest run --config vite.config.ts src/features/mascote/mascote.test.ts` | 17 (C) | 18/18 (+1 regra de convivência na TV) |
| E2E mascote (C) | `node src/features/mascote/gatilhos.e2e.cjs <porta>` (prévia nova, playwright-core isolado em %TEMP%) | 2 fluxos | 2/2 (meta no centavo exato; lotação) |
| E2E 03 na TV (laboratório) | `node docs/operacao-2026-12-23/evidencias-E/tv-mascote-check.cjs <porta>` | — | 84/84 (1920×1080, 1280×720, 1080×1920, 3840×2160 × 21 casos), com asserções de nada cortado na coluna da etapa (`descriçãoCortada=0px`) e de pelo menos 1 linha de descrição visível em todos os 72 casos com coluna da etapa (`descriçãoVisível≥1`) |
| E2E 03 na TV real (2 abas) | `node docs/operacao-2026-12-23/evidencias-E/tv-mascote-previa.cjs <porta>` | — | 11/11, repetido 4 vezes (esperas por condição, não por tempo) |

Notas:
- O build gera os avisos já conhecidos (pacote > 500 kB).
- Laboratório da TV e galeria do mascote não entram no bundle de produção (conferido no `dist`: nenhum arquivo `previa-*`/`lab`/`demo` e nenhuma ocorrência de `TvLab`, `tv-lab` ou `ajuste=` nos JS).
- O E2E de C regrava `C-meta.png`/`C-lotado.png`. As versões de C foram restauradas.

## Requisitos

| Requisito | Status | Evidência |
|---|---|---|
| Sobreposições da TV (1920×1080) | Comprovado (prévia) | A (`cc52f11`): duas colunas, avisos só sobre a coluna esquerda e botões da TV numa faixa própria abaixo do cabeçalho (`docs/timer/operacao-2026-12-23/evidencias/depois/*.webp`). Integração: `tv-mascote-check.cjs` mede os retângulos. Não acha sobreposição do 03 com painel de tempo, “Próxima etapa”, avisos, sequência, faixa de botões, aviso de conexão nem itens do cabeçalho (`evidencias-E/tv-mascote-resultado.txt`). |
| Outras resoluções, textos longos e estados | Parcial | 4 resoluções × preparação, contagem, andamento (curto e longo), descanso, último round, concluído, pausa, rápido, transição, avisos (faixa, lateral, tela cheia), espera, com e sem botões e offline (`evidencias-E/*.jpg`). Título do cabeçalho sem truncar em nenhum caso. Corrigido em `b8cad24`: em 1080×1920 a coluna da etapa transbordava (descrição cortada no meio da linha com botões e aviso; com texto longo, 104 px sem botões e 266 px com eles, cortando título e RX/Scaled). Agora o palco cede espaço por linhas inteiras e a medição dá 0 px cortado em todos os casos. Em `c61cc66` a ordem mudou para a descrição nunca sumir: em retrato o título vai a 2 e 1 linha (reticências; completo no rodapé) antes de a descrição paginar de 9 até 1 linha por página ("Parte x de y" a cada 8 s), RX/Scaled entram nas páginas e, por último, some a linha "Etapa N/M · tipo". Texto longo em retrato com botões e aviso: 1 linha por página, 15 páginas (`1080x1920-andamento-longo*.jpg`). Em paisagem o título e RX/Scaled ficam como antes; só a página longa que quebra em mais linhas visuais é repaginada (9 → 6 linhas). |
| Preparação congelada | Comprovado | `operacao-a.test.ts`: “preparação congelada até Iniciar…”. Worker `timer-sync`: “fluxo completo de 10 min… troca de etapas congelada até Iniciar”. |
| Pular preparação | Comprovado | `operacao-a.test.ts` (mesmo teste: pular deixa o workout congelado, não inicia sozinho). |
| 10:00 sem descontar os 10 s | Comprovado | `operacao-a.test.ts`: “Iniciar 10:00 com preparação de 10 s nunca mostra 09:50”. Prévia: cronômetro rápido 10:00 com largada 10 s. A TV marca 9:49 depois de 10 s de preparação e ~11 s de trabalho (`previa-resultado.txt`). |
| Pausa | Comprovado | `operacao-a.test.ts`: “pausa e retomada não perdem nem ganham tempo”. Prévia: a pausa no Coach chega à TV e o relógio para (9:49 → 9:49, `previa-4-pausa.jpg`). |
| Retomada | Comprovado | Mesmo teste do motor. Prévia: a retomada volta ao esforço (`previa-5-retomada.jpg`). |
| Edição de tempo | Comprovado | `operacao-a.test.ts`: “editar tempo pausado continua pausado”. |
| Reinício | Comprovado | `operacao-a.test.ts`: “reiniciar a aula volta ao estado de espera; nova largada repete 0:10 → 10:00”. |
| EMOM A/B/C/D | Comprovado | `operacao-a.test.ts`: “EMOM A/B/C/D… termina sem cobrar o REST final”. |
| AMRAP | Comprovado | `operacao-a.test.ts`: “AMRAP regressivo até 0:00…”. Laboratório: estado andamento. |
| For Time | Comprovado | `operacao-a.test.ts` (sem cap, progressivo e aberto; com cap, encerra no limite). |
| Tabata | Comprovado | `operacao-a.test.ts`: “8 × (20 s + 10 s) sem o último descanso = 3:50”. Laboratório: descanso e último round. |
| Intervalos | Parcial | `operacao-a.test.ts` cobre trabalho/descanso sem descanso final. A opção “incluir último descanso” é decisão de produto (pendência). |
| Sync Coach/PC/TV com reconexão | Parcial | Worker `timer-sync.workers.test.ts`: “três aparelhos com relógios desalinhados… queda do WebSocket no meio da aula reconecta” (workerd local, relógio simulado). Prévia: 2 abas; a TV recarregada volta ao mesmo relógio pausado. Sem Cloudflare real nem rede real. |
| Mascote: estados e animações | Comprovado | `mascote.test.ts` 18/18 (14 poses, durações, movimento reduzido e regra de convivência na TV). Galeria de C: `C-card.png`, `C-tv.png`. E2E de C na Ocupação e nas metas: meta no centavo exato e aula lotada. |
| Mascote: convivência com avatares, campanhas, avisos e alertas | Comprovado (regra) / Parcial (avatar e campanha na tela) | `mascoteTvVisivel` com teste unitário. Laboratório: some com aviso em faixa, lateral e tela cheia, e com “Próxima etapa”. Prévia: some com o aviso “Hidratação” (`previa-3a-aviso.jpg`). Avatar e campanha não foram exibidos na prévia; só a regra testada os cobre. |
| Mascote na TV | Comprovado (prévia) | Commits `023a94e`, `b8cad24` e `c61cc66`. O 03 fica no fluxo do cabeçalho, ao lado do selo de fase, e não usa a posição absoluta sugerida em C-MASCOTE.md (`right-[3vw] top-[12vh]`), que cairia sobre o canto do painel de tempo de 34vw. Em retrato fica na linha do selo e não aumenta o cabeçalho (273 px com ou sem o 03). Resultados: 84/84 no laboratório, 11/11 na TvPage real (4 rodadas). Leitura a 5 m e TV física: pendentes. |
| XLSX portátil | Comprovado | Suíte completa com 0 falhas: as 4 falhas por `python3` sumiram com B, que valida ZIP/Open XML em Node. Worker: “imports synthetic CSV and multi-sheet XLSX”. |
| Favicon, idioma e metadados | Comprovado | `dist/public/index.html`: `lang="pt-BR"`, título “Zero3 PRO Gestor”, descrição, favicons de 16 a 512 + SVG + apple-touch (B). |
| Grade | Comprovado | Worker v14: “cria grade mensal sem duplicar…”. v15: “grade seg/qua sem professor…”. Suíte: “grade V1.5”, “grade mensal seg–sex”. |
| Check-in | Parcial | Worker v14: “visão geral usa presenças reais do Check-in…” (o Timer lê a contagem do check-in do Gestor). Worker v16: “capacidade herdada; zero ≠ não informado; coach só na própria aula; conflito não sobrescreve…” (presença confirmada pelo coach). Worker runtime: “persists the sales, refunds, products, goals, and occupancy Worker routes in D1”. Sem E2E da tela de check-in nesta integração; o E2E “aula lotada” de C é da Ocupação e prova o gatilho do mascote, não o check-in. |
| Permissões | Comprovado | Suíte: “matriz de permissões não concede módulos administrativos a coach ou TV” e `timer-access.test.ts`. Worker: “perfil TV e usuários sem cadastro não acessam…”, “coach só edita as próprias aulas”. |
| PDF diário | Comprovado (local) | Worker v16: “somente Gestor; PDF real com fichas por treino distinto, presença e consolidado”. |
| Clerk | Parcial (simulado) | Worker: “rejects API access without a Clerk session”, “webhook assinado cria pendência idempotente” e `access-status` com tokens de teste. A prévia usa backend demo sem Clerk. Login Clerk real não testado. |
| Excel (exportação) | Comprovado | Suíte: “financial exports keep user text inert in XLSX…”, “occupancy exports keep formula-like text inert…”, “exports every matching record beyond a 500-row screen page”. |

## Pendências reais

1. **Q1–Q5** (`docs/timer/V15_ENTREGA.md` §8), todas sem decisão:
   - Q1: aula sem treino em datas passadas;
   - Q2: divulgação agendada conta como treino;
   - Q3: anexos em R2;
   - Q4: alerta após 60:00;
   - Q5: coach adicionar horário avulso.
2. **Música/ECAD**: a licença de execução pública não foi decidida, e o provedor de música real não está ligado.
3. **PR e ranking sem fonte**: não há evento confirmado de recorde pessoal nem de subida de posição (C-MASCOTE.md). As poses existem, mas sem produtor automático.
4. **Último descanso em Intervalos**: hoje não há descanso final (igual ao Tabata). A opção é decisão de produto.
5. **TV física**: leitura a 5 m, duração percebida das animações e posição do 03. Só verificados em Chrome headless.
6. **Cloudflare real**: sem deploy, D1 remoto ou Durable Object real. A sincronização só foi testada em workerd local.
7. **`ZERO3_TIMER_MEMBER_IDS`**: precisa ser configurada no Worker de teste (JSON Clerk User ID → `timer_members`) para head coach e coach.
8. **`CLERK_WEBHOOK_SIGNING_SECRET`**: precisa existir no ambiente de teste para o webhook de cadastro. Sem ela, só vale o registro na primeira sessão.
9. **Retrato com texto longo**: nada é cortado e a descrição sempre aparece, mas pode cair a 1 linha por página (até 15 páginas de 8 s) com título em 1 linha. Mais espaço (painel de tempo menor em retrato) é decisão de layout, a validar em TV física.
10. **Mascote no painel do coach**: o patch de C também sugere o 03 junto ao rótulo da fase na Central de Comando. Não foi aplicado, porque esta tarefa pede só a TV.

## Conferência do diff

`git diff origin/feat/zero3-timer...HEAD --stat`: 99 files changed, 2711 insertions(+), 281 deletions(-). Desses, 38 não são imagens; o restante são prints de A (WebP), de C (PNG) e desta tarefa (JPG). Não entraram `.agents/`, `.codex/`, `AGENTS.md`, `.env*`, `.dev.vars`, bancos locais nem segredos (conferido por `git diff --name-only`).
