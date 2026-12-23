# Operação 23/12/2026 — Tarefa A: TV 1920×1080, cronômetro e sincronização

- **Branch:** `canalytlzt-art/feat-timer-tv-1080` (worktree Orca `medaka`), base `f98cb1b` (`origin/feat/zero3-timer`).
- **Sem** push, merge, deploy, wrangler remoto, D1 remoto ou dados de produção. Dados das telas e testes são fictícios.
- **[V]** = verificado nesta tarefa (comando, teste ou print). **[H]** = hipótese ou não verificado.

## Commits

| Hash | Mensagem |
|---|---|
| `8d43772` | test(timer): sincronização Coach×PC×TV no TimerRoom com relógio simulado e regressão do cronômetro |
| `89627a0` | feat(timer): laboratório de layout da TV na prévia e controles da TV em componente próprio |
| `1e69272` | fix(timer): TV sem sobreposições a 1920×1080 e em retrato |
| `6132fc3` | fix(timer): título legível com os botões da TV, retrato sem transbordo e fallback 100vh (revisão) |
| `b56daa2` | test(timer): timeout de 20 s nos testes do Worker (lentidão do workerd no Windows) (revisão) |
| topo da branch | docs(timer): este relatório e 15 prints WebP |

Os dois commits locais da 1ª entrega que levavam 87 JPG (6,95 MB) foram reescritos antes de qualquer envio: a branch nunca foi publicada (`git ls-remote` só mostra `feat/zero3-timer`). Agora o repositório guarda só 15 prints WebP (≈1 MB).

## 1. Layout da TV

### Defeitos encontrados [V]
Os prints citados nesta lista estão no conjunto completo, fora do repositório (ver "Prints"). No repositório ficaram `antes/1920-andamento-aviso-side.webp` e `antes/1080x1920-andamento.webp`.
1. **"Testar vídeo e som" cobria "HORÁRIO DE BRASÍLIA"** (e "Ativar som e tela cheia" cobria a borda do painel) a 1920×1080. Os botões eram `absolute` em `top-[13vh]`/`top-[21vh]`, exatamente sobre o painel de tempo. → `tv-prints-v1-jpg/antes/1920-espera-aviso-side.jpg`, `tv-prints-v1-jpg/antes/1920-andamento.jpg`.
2. **Faixa "Aviso Zero3 PRO" (painel lateral) cobria a coluna direita** (Próxima aula, avisos e o próprio relógio). → `tv-prints-v1-jpg/antes/1920-sem-aula-aviso-side.jpg`.
3. Achados extras no mesmo teste:
   - Em aula, o aviso lateral **cobria o cronômetro** (`tv-prints-v1-jpg/antes/1920-andamento-aviso-side.jpg`). Isso contraria a regra "cronômetro sempre visível".
   - A faixa inferior cobria rounds e progresso do painel de tempo (`tv-prints-v1-jpg/antes/1920-andamento-aviso-band.jpg`). A faixa "Próxima etapa" tinha o mesmo problema.
   - **Retrato 1080×1920 quebrado**: palco 16:9 espremido no meio, com alturas em `vh` maiores que o palco (`tv-prints-v1-jpg/antes/1080x1920-andamento.jpg`).

### Correção (commit `1e69272`)
- **Botões de preparação no cabeçalho.** "Ativar som e tela cheia" e "Testar vídeo e som" (`TvSetupControls`) vão para `TvStage.headerActions`, numa faixa própria do cabeçalho.
  - Não cobrem mais o painel de tempo nem a coluna de avisos.
  - O resultado do teste aparece ao lado do botão (desde a revisão; antes ficava sob ele).
  - Somem após liberar o som, como antes.
- **Avisos e faixa "Próxima etapa" só na coluna esquerda.** O `TvStage` recebe `notice` e decide a posição (`NoticeDock`):
  - **duas colunas e espera:** faixa ou painel lateral só sobre a coluna esquerda (`right: 39.4vw` = 3vw + 34vw + 2,4vw). Painel de tempo, Horário de Brasília, Próxima aula e avisos nunca são cobertos.
  - **cronômetro máximo** (rápido de uma etapa): aviso e "Próxima etapa" entram no fluxo, abaixo do painel, que encolhe em vez de ser coberto.
  - **tela cheia e modal:** continuam cobrindo o palco. O motor só permite esses dois fora de atividade; em atividade eles viram faixa (`effectivePresentation`, sem mudança).
  - **Avatares** (Gabriel/Guilherme) já ficavam à esquerda e não foram alterados.
- **Retrato.**
  - `TvStage fit` (só a página da TV e o laboratório) detecta tela retrato.
  - Nesse caso o palco passa a ocupar a tela inteira e marca `data-tv-portrait`.
  - A variante Tailwind `tv-portrait:` (em `zero3-tokens.css`) empilha as colunas: painel de tempo em cima, etapa embaixo, rodapé em coluna.
  - As prévias (Central de Comando, avisos, programação) continuam 16:9.
- **O que não mudou:**
  - o layout de duas colunas do V1.5 (`426a1bd`): coluna direita de 34vw fixa e descrição paginada;
  - tokens e cores: nenhum hex novo, só `var(--z3-*)`;
  - a lógica de quando exibir avisos.

### Revisão (commit `6132fc3`)
Pontos da revisão e como ficaram [V = medido no Chrome headless; ver "Medição"]:

1. **Título e sala truncados com os botões visíveis.**
   - Os botões de preparação saíram da linha do cabeçalho e ficam numa **faixa própria logo abaixo** (`data-testid="tv-header-actions"`). Ela só existe enquanto o som não foi liberado.
   - O título e a sala usam a largura toda do cabeçalho. O título também ganhou `title` com o texto completo.
   - O aviso de conexão ("Sem internet"/"Reconectando…"), que antes ficava `absolute` em `top-[12.5vh]` sobre os botões, entra na mesma faixa, à esquerda. Sem a faixa, fica no topo do conteúdo, sem cobrir nada.
   - [V] Nenhum título ou sala truncado em 1920×1080, 1280×720, 1366×768, 3840×2160 e 1080×1920, em todos os estados (com aula ou não), com textos longos.
2. **Retrato 1080×1920.**
   - Cabeçalho: título e sala em linha própria; "AO VIVO" à esquerda e relógio à direita na linha de baixo.
   - A linha do painel de tempo agora tem a **altura do conteúdo** (`grid-rows-[auto_minmax(0,1fr)]`), em vez de 46%/54% fixos. Assim "AMRAP", o tempo, o progresso e os rounds não são mais cortados.
   - O aviso (faixa ou lateral) é desenhado **dentro da célula da etapa/programação** (`NoticeDock` `cell`), e não mais com altura percentual do conteúdo todo. Ele nunca alcança o painel, seja qual for a altura do painel. Na espera, o aviso também não corta mais o título "09:30 · CrossFit" no meio.
   - [V] Painel sem transbordo (`scrollHeight = clientHeight`) em todos os estados, inclusive andamento com textos longos (antes: 497 > 444). A página não rola (altura do documento = altura da tela).
3. **Fallback de `100dvh`.** Novas classes em `zero3-tokens.css`: `z3-tv-fill-h`, `z3-tv-min-h` e `z3-tv-frame`.
   - Cada uma declara primeiro `100vh` e depois `100dvh`. Navegador que não conhece `dvh` (TVs Tizen/webOS antigas) descarta a segunda declaração e fica com a primeira.
   - Usadas no palco em retrato, na moldura `TvViewport` e nas telas da TV (pareamento, link bloqueado e carregando).
   - [V] O CSS do build de produção mantém as duas declarações (`.z3-tv-fill-h{height:100vh;height:100dvh}`).
   - [H] Sem teste em TV física.
4. **Aviso × "Próxima etapa" no laboratório.**
   - **No app real não acontece** [V, pelo código]. `noticeAllowance` devolve `blocked` enquanto o aviso de transição aparece, e `useNoticeDisplay` recolhe o aviso nesse caso.
   - A sobreposição vinha só do laboratório, que forçava o aviso.
   - Mesmo assim, o `TvStage` agora também não desenha os dois juntos (`shownNotice = showWarning ? null : notice`). Isso protege qualquer chamador. [V] Nenhum caso medido tem aviso e "Próxima etapa" juntos.
5. **Achado da revisão sobre o cronômetro máximo:** ali, o aviso lateral vira faixa no fluxo, abaixo do painel. É intencional: não há coluna livre para um painel lateral sem cobrir o tempo.

### Laboratório de layout (commit `89627a0`)
- **Rota:** `/demo/tv-lab`, só na prévia local (`VITE_ZERO3_DEMO=1`).
- **Como monta os estados:** usa o motor real (`applyRoomCommand`), com relógio fixo em 23/12 09:30 de Brasília. Assim os prints se repetem.
- **Parâmetros:**
  - `estado` = `espera | sem-aula | preparacao | andamento | transicao | pausado | descanso | ultimo-round | concluido | rapido`
  - `longo=1`
  - `aviso` = `side | band | fullscreen | modal`
  - `controles=0`
  - `offline=1` (simula o aviso "Sem internet"; desde a revisão)
- **Fora da produção:** conferido que o build de produção não contém `tv-lab` [V].

### Prints [V]
**No repositório (15 WebP, ≈1 MB, em `evidencias/`):**

| Arquivo | O que mostra |
|---|---|
| `antes/1920-andamento-aviso-side.webp` | base: aviso lateral cobrindo o cronômetro |
| `antes/1080x1920-andamento.webp` | base: retrato com palco 16:9 espremido |
| `antes/v1-1920-andamento-longo.webp` | 1ª entrega: título truncado pelos botões no cabeçalho |
| `antes/v1-1080x1920-andamento-longo.webp` | 1ª entrega: retrato com título truncado e painel cortado |
| `depois/1920-andamento-longo-side.webp` | faixa de botões, título inteiro, aviso só na coluna da etapa |
| `depois/1920-transicao-longo-side.webp` | "Próxima etapa" sem aviso junto |
| `depois/1920-espera-longo-side.webp` | espera com aviso lateral; coluna direita livre |
| `depois/1920-andamento-offline.webp` | "Sem internet" na faixa, sem cobrir os botões |
| `depois/1920-andamento-sem-controles.webp` | após liberar o som (sem faixa) |
| `depois/1920-rapido-longo-side.webp` | cronômetro rápido (aviso no fluxo) |
| `depois/1280-andamento-longo-side.webp` | 1280×720 |
| `depois/1366-pausado-longo-side.webp` | 1366×768 pausado |
| `depois/3840-andamento-longo-side.webp` | 4K (reduzido para 1920 de largura) |
| `depois/1080x1920-andamento-longo-side.webp` | retrato em aula com aviso |
| `depois/1080x1920-espera-longo-side.webp` | retrato na espera com aviso |

**Fora do repositório** (pasta de rascunho do Orca desta tarefa):
- `tv-prints-v2/`: conjunto completo depois da revisão, 120 JPG. São 10 estados × 5 telas (1920, 1280, 1366, 3840 e retrato 1080×1920), curto e longo com aviso lateral, mais faixa, offline, sem controles e tela cheia.
- `tv-prints-v1-jpg/`: os 87 JPG da 1ª entrega (14 antes e 73 depois), retirados do histórico.
- `tv-prints/`: os PNG brutos originais.
- `tv-medicoes/`: script de medição e resultados em JSON.

**Como foram feitos:** Chrome headless com perfil temporário (`--user-data-dir` novo, apagado no fim), via DevTools Protocol, contra `node scripts/dev/timer-demo.mjs 5191`. Os WebP foram gerados com `sharp` (qualidade 70).

### Medição [V]
Um script (fora do repositório) abre cada caso no Chrome headless e mede:
- título e sala: `scrollWidth > clientWidth`;
- painel de tempo: `scrollHeight > clientHeight`;
- se a página rola;
- interseção entre painel de tempo, faixa de botões, aviso, "Próxima etapa", aviso de conexão, etapa e sequência.

Resultado: **120 + 70 casos, 0 problemas**.
- 70 casos: 5 telas × 7 estados × aviso lateral/faixa, com textos longos e offline.
- As únicas interseções são as previstas: o aviso ou "Próxima etapa" sobre a coluna da etapa, e o aviso de conexão contido na faixa.

### Limites e observações
- Enquanto o som não é liberado, a faixa de botões ocupa ≈6% da altura (cerca de 9% em retrato). O conteúdo encolhe nesse período e volta ao tocar "Ativar som".
- Título muito maior que o cabeçalho ainda pode truncar com reticências. O texto completo fica no `title`. Não aconteceu com os títulos longos de teste.
- O aviso na coluna esquerda cobre o fim da descrição da etapa enquanto dura (12 s por padrão). Isso é intencional: cobre a etapa, nunca o tempo.
- **[H] TV física não testada** (Tizen/webOS, overscan, navegador antigo). A variante retrato usa só `@media`/atributo e Tailwind padrão; não usa container queries, que não existem em navegadores de TV antigos.
- A paginação da descrição (9 linhas × 46 caracteres) pode cortar no meio de uma frase. É comportamento anterior e não foi alterado.

## 2. Cronômetro: regressão das correções pedidas

Arquivo novo: `lib/timer-engine/src/operacao-a.test.ts` (9 testes, incluído em `npm run test`) [V]. Cobre:

| Correção | Teste |
|---|---|
| Preparação congelada até "Iniciar" | troca de etapa → 0:10 congelado em t=60, 90 e 300 s |
| Pular preparação mantém o workout congelado | `skipPrep` → 10:00 parado em t=300, 400 e 1000 s; só `resume` dispara |
| 10:00 sem descontar os 10 s (bug 09:50, `c865586`) | Iniciar → 0:05 → **10:00** → 9:59 (nunca 9:50) |
| Pausa, retomada e edição de tempo | pausa sem perda; editar pausado continua pausado; `adjust` +30 s |
| Reinício | `reset` volta à espera; nova largada 0:10 → 10:00; `resetPhase` congela no valor inicial |
| EMOM A/B/C/D (4 blocos) | letras A–D em ordem, 3 voltas, sem REST final, "Bloco C · Volta 3/3" |
| AMRAP; For Time sem e com cap | regressivo até 0:00; sem cap aberto até concluir; cap encerra em 12:00 |
| Tabata (sem último descanso) | 8×(20+10) = 3:50, 7 descansos, termina em trabalho |
| Intervalos | trabalho/descanso × 3, sem descanso final (5:30) |

Os testes existentes do V1.6 (`clock-v16`, `sequence-v16`, `engine`) continuam passando.

**Achado (não alterado):** Intervalos, como o Tabata padrão, **não** têm descanso depois da última repetição. Está documentado no teste. Se o dono quiser uma opção "incluir último descanso" também em Intervalos, é decisão de produto (pendência).

## 3. Sincronização Coach (celular) × PC × TV

Arquivo novo: `src/worker/timer/timer-sync.workers.test.ts` (vitest + workerd + D1 + Durable Object `TimerRoom` locais) [V].

- **Relógio simulado:** `vi.setSystemTime` congela o `Date.now()` do isolate, que é o mesmo do DO local. O tempo só avança quando o teste manda.
- **Três clientes, cada um com o relógio local desalinhado de propósito** (−4 s, +1,5 s e +37 s). Todos corrigem a hora por ping/pong (`ClockOffsetEstimator`), como a interface:
  - celular: coach designado;
  - PC: administrador;
  - TV: pareada de verdade pelo fluxo código → claim → cookie `z3_device`.
- **Teste 1 — mesmo estado e reconexão:**
  - os três mostram a mesma versão, o mesmo relógio e o mesmo valor na tela em cada instante;
  - a TV cai aos 2:00 de aula e continua contando sozinha; ao reconectar 25 s depois, recebe o estado completo e a tela não salta;
  - o celular cai, o PC pausa e retoma nesse intervalo, e o celular reconecta já com o estado pausado na versão do PC;
  - um estado antigo que chegue atrasado é ignorado;
  - fim exato com a pausa fora da conta.
- **Teste 2 — fluxo completo de 10 min** (2:00 + 6:00 + 2:00, com preparação de 10 s):
  - largada;
  - fim de etapa em transição manual;
  - troca de etapa com a preparação congelada em 0:10 até "Iniciar";
  - WOD começando em **6:00** (não 5:50);
  - aviso rápido do coach na TV: o relógio não muda, a apresentação é compacta (faixa) e a tela cheia vira faixa em atividade;
  - aviso some após 12 s, com a TV na contagem exata da aula;
  - aviso bloqueado nos últimos 10 s;
  - pular a preparação da etapa 3 deixa 2:00 congelado;
  - fim com tempo esportivo de **10:00 exatos** e sessão encerrada no DO.
- **Correção junto (commit `8d43772`):** a regra de aceitar estado virou `acceptRoomState` no motor.
  - `useRoom` passa a aplicá-la também à **resposta do fallback HTTP**. Antes, essa resposta sobrescrevia o estado sem checar a versão e podia **regredir** a tela, se chegasse depois de um broadcast mais novo.
  - O teste do motor cobre a regra.
- **[H] Não testado:** Cloudflare real (workers.dev), WebSocket real com hibernação em produção, TV física e Clerk real. É simulação local.

## 4. Verificação final (Windows, Node 26)

| Comando | Antes (base f98cb1b) | Depois |
|---|---|---|
| `pnpm run typecheck` (raiz; `tsc --build` grava `dist`/`*.tsbuildinfo`, já no `.gitignore`) | não rodado na auditoria | **ok (exit 0)** |
| Motor: `tsx --test` nos testes de `lib/timer-engine/src` + `timer-access.test.ts` | 108/108 | **117/117** |
| Worker: `vitest run --config vitest.config.ts` | 44 (nesta máquina: 43/44, 1 timeout intermitente de 5 s em `timer-display-links`) | **46/46, 11 arquivos** |
| `npm run test` (suíte completa) | 258 ok / 4 falhas / 1 pulado | **267 ok / 4 falhas / 1 pulado** (as 4 são as de exportação XLSX que chamam `python3`, pré-existentes) |
| Build (`PORT=5173 BASE_PATH=/ NODE_ENV=production … run build`) | — | **ok**; `tv-lab` fora do bundle de produção; CSS com `100vh` antes de `100dvh` |

Números da coluna "Depois" medidos de novo após a revisão, no código do topo da branch.

**Timeout intermitente do Worker (revisão, commit `b56daa2`):**
- O timeout de 5 s apareceu uma vez em `timer-display-links` (aqui) e uma vez em `timer.workers.test.ts` › "aula das 06:00 adaptada…" (na revisão). Nas duas vezes, outros processos rodavam ao mesmo tempo.
- Duas execuções com `--reporter=verbose` e a máquina livre deram 46/46. Os testes de D1/DO levaram 1,0–2,2 s; o mais lento com timeout padrão (avatares) levou 3,5 s. Nenhuma asserção falhou.
- Os testes só fazem I/O local (D1/DO no workerd). Não há espera por evento que possa travar e ser "salva" pelo prazo maior.
- Conclusão [V para as medições, H para a causa]: é lentidão do workerd no Windows sob carga, não falha.
- Ajuste: `testTimeout: 20_000` em `vitest.config.ts`, com comentário. Um teste travado continua falhando, em 20 s. O `timer-bench` já tinha 120 s próprios.

## Arquivos alterados
- `lib/timer-engine/src/room.ts`: `acceptRoomState`.
- `lib/timer-engine/src/operacao-a.test.ts`: novo.
- `artifacts/zero3-pro-vendas/src/worker/timer/timer-sync.workers.test.ts`: novo.
- `artifacts/zero3-pro-vendas/package.json`: teste novo no `npm run test`.
- `artifacts/zero3-pro-vendas/src/features/timer/live/use-room.ts`: fallback HTTP sem regressão.
- `artifacts/zero3-pro-vendas/src/features/timer/components/tv-stage.tsx`: header actions, notice dock, retrato, `TvViewport`.
- `artifacts/zero3-pro-vendas/src/features/timer/components/notice-overlay.tsx`: `dock`.
- `artifacts/zero3-pro-vendas/src/features/timer/components/tv-setup-controls.tsx`: novo (extraído da página da TV).
- `artifacts/zero3-pro-vendas/src/features/timer/pages/tv-page.tsx` e `pages/notices.tsx`: usam `notice`/`headerActions`.
- `artifacts/zero3-pro-vendas/src/features/timer/tv-lab.tsx` e `demo-app.tsx`: laboratório só na prévia.
- `artifacts/zero3-pro-vendas/src/styles/zero3-tokens.css`: variante `tv-portrait`; classes com fallback `100vh` (revisão).
- `artifacts/zero3-pro-vendas/vitest.config.ts`: `testTimeout` de 20 s (revisão).
- `docs/timer/operacao-2026-12-23/`: este relatório e 15 prints WebP.

## Pendências
1. Validar em TV física (1080p e 4K), inclusive retrato, overscan e autoplay. [H]
2. Validar a sincronização no Worker de teste real (workers.dev) com 3 aparelhos. [H]
3. Decisão de produto: opção "último descanso" em Intervalos (hoje sem, como o Tabata padrão).
4. [H] Conferir em TV antiga (Tizen/webOS) o fallback `100vh` e a faixa de botões.
5. Q1–Q5 e música/licenças: fora do escopo, sem decisão.
