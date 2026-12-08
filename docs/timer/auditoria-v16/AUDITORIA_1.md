# Auditoria 1 — linha de base (antes das mudanças V1.6)

- **Data:** 08/12/2026, por volta de 13:50 UTC.
- **Revisão auditada:** `bff39d4` na branch `feat/zero3-timer`, igual ao remoto `teste`. Árvore limpa e sem commits novos da equipe.
- **Destinos confirmados** (em `wrangler.test.jsonc` e `wrangler.jsonc`, apenas leitura):

| Ambiente | Worker | D1 | Durable Object |
|---|---|---|---|
| Teste | `gestorzero3prov1` | `zero3-pro-gestao-db-teste` (`df0caf69…`) | `TIMER_ROOM` / `TimerRoom` |
| Produção | `zero3-gestor` | `zero3-pro-gestao-db` (`e2cf36df…`) | — |

- **As bases são separadas:** o D1 não é compartilhado entre teste e produção.
- **Consultas feitas:** na produção, apenas leituras agregadas (`changes: 0`, `rows_written: 0`) e sem dados pessoais; os ensaios de escrita ficam na base de teste e no D1 local.
- **Tarefas agendadas:** não há `crons` nem handler `scheduled` no Worker.

## Matriz de cobertura

| Módulo | Arquivos / rotas inspecionados | Tabelas | Verificações | Lacunas |
|---|---|---|---|---|
| Lançamentos (vendas) | `worker/sales.ts` (3.110 linhas): `/products`, `/sales`, `/sales/import*`, `/sales/pending`, `/sales/backup*`, `/sales/restore*`, `/sales/history`, `/sales/scoreboard`, `/sales-goals`, `/sales/active-contracts` | `sales`, `products`, `sales_history`, `sales_import_batches`, `sales_pending_drafts`, `sales_goals`, `active_contracts_monthly`, `idempotency_keys` | Contagens, mês × categoria × status, órfãos, duplicidade candidata | Fora do escopo desta rodada (só leitura) |
| Estornos | `/sales/refunds`, `/sales/refund-candidates` | `sales_refunds` | Contagem, órfãos, soma ativa | — |
| Relatórios / gráficos | `pages` `/graficos`, `/scoreboard`; `/occupancy/*` | `occupancy_*` | Agregados por mês | — |
| Check-in / ocupação (Gestor) | `worker/occupancy.ts` (2.645 linhas): `/occupancy`, `/occupancy/import*`, `/occupancy/modalities`, `/occupancy/monthly-*`, `/occupancy/backup*` | `occupancy_records` (presenças/capacidade por dia e horário), `occupancy_history`, `occupancy_modalities`, `occupancy_monthly_goals`, `occupancy_aggregator_adjustments` | Registros sem capacidade, acima da capacidade, presença zero | Fonte oficial de ocupação do Gestor |
| Membros / profissionais | `worker/timer/registry.ts`, `access.ts`, `/timer/members*`, `/timer/access-requests*`, `/timer/webhooks/clerk` | `timer_members`, `timer_access_requests`, `timer_webhook_events` | Contagens, vínculos | Webhook sem segredo no teste (503) |
| Salas / dispositivos | `/timer/rooms`, `/timer/devices`, `/timer/pairing/*`, `/timer/display/*` | `timer_rooms`, `timer_devices`, `timer_pairing_codes` | Órfãos | — |
| Grades / aulas | `/timer/slots`, `/timer/grade*`, `/timer/classes*`, `/timer/conflicts` | `timer_class_slots`, `timer_class_instances`, `timer_member_absences` | Sem sala, sem capacidade, duplicidade slot+data, órfãos | — |
| Treinos / biblioteca | `/timer/programs*`, `/timer/templates` | `timer_programs`, `timer_templates` | Programas órfãos | — |
| Sessões de timer | `room-do.ts`, `/timer/rooms/:id/{ws,state,command}`, motor `lib/timer-engine` | Durable Object + `timer_sessions` | Sessões abertas | Erro 09:50 (abaixo) |
| Observações | `/timer/classes/:id/notes` | `timer_class_notes` (texto livre) | Notas órfãs | Sem separação técnica × operacional |
| Mídias / avisos | `lib/timer-engine/src/notices.ts`, `/timer/settings` (chave de avisos) | `timer_settings` | — | Só texto recorrente; não há R2 nem tipo imagem/YouTube |
| Auditoria de ações | `/timer/audit` | `timer_audit_log` | Contagem | — |

## Base de dados (agregados)

### Produção `zero3-pro-gestao-db` (somente leitura, sem tabelas `timer_*`)

**Contagens:**
- `sales` 265; `sales_history` 321; `products` 32; `sales_refunds` 0; `sales_import_batches` 2; `sales_goals` 1;
- `active_contracts_monthly` 2; `idempotency_keys` 145;
- `occupancy_records` 598 (todos diários); `occupancy_history` 1.996; `occupancy_modalities` 4; `occupancy_aggregator_adjustments` 4.

**Lançamentos (centavos):**
- Bruto ativo: 39.828.751.
- Estornos ativos: 0.
- **Saldo líquido** (regra vigente: vendas ativas − estornos ativos): 39.828.751.

**Lançamentos por mês e categoria** (ativas; canceladas à parte):

| Mês | Categoria | Ativas (n / centavos) | Canceladas (n / centavos) |
|---|---|---|---|
| 2025-12 | sem modalidade | 2 / 59.400 | — |
| 2026-01 | sem modalidade | 21 / 1.436.600 | — |
| 2026-02 | sem modalidade · CF presencial | 8 / 403.400 · 1 / 119.700 | — |
| 2026-06 | CF online | 1 / 10.000 | — |
| 2026-07 | sem modalidade · online · presencial | 37 / 2.333.835 · 25 / 346.266 · 9 / 4.654.957 | — |
| 2026-08 | sem modalidade · presencial | 20 / 432.370 · 13 / 6.007.110 | — |
| 2026-09 | sem modalidade · online · presencial | 10 / 405.700 · 14 / 217.600 · 15 / 6.145.727 | presencial 1 / 245.000 |
| 2026-10 | sem modalidade · online · presencial | 9 / 353.400 · 18 / 224.400 · 19 / 7.847.906 | sem modalidade 1 / 300; presencial 3 / 206.800 |
| 2026-11 | sem modalidade · online · presencial · eventos | 2 / 194.400 · 15 / 236.600 · 16 / 7.115.380 · 1 / 1.284.000 | online 4 / 81.430 |

**Integridade:**
- **Sem produto:** 31 vendas antigas com `product_id` nulo. Não são referências quebradas: nenhum `product_id` aponta para um produto inexistente.
- **Duplicidade candidata:** 25 grupos (56 vendas) com mesma data, produto e total. Podem ser legítimos (vários alunos no mesmo plano); ficam preservados para revisão humana.
- **Estornos órfãos:** 0.

**Ocupação** (`occupancy_records`, fonte oficial de presença do Gestor):

| Mês | Registros | Presenças | Capacidade | Ocupação |
|---|---|---|---|---|
| 2026-06 | 14 | 6 | 252 | 2,4% |
| 2026-07 | 133 | 1.193 | 2.394 | 49,8% |
| 2026-08 | 122 | 1.270 | 2.196 | 57,8% |
| 2026-09 | 162 | 1.596 | 2.916 | 54,7% |
| 2026-10 | 167 | 2.185 | 3.836 | 57,0% |

- Sem capacidade: 0. Presença acima da capacidade: 2. Presença zero: 36.

### Teste `zero3-pro-gestao-db-teste`

**Contagens:**
- Financeiro: todas as tabelas financeiras e de ocupação estão vazias. O financeiro não foi copiado para o teste.
- Timer:

| Tabela | Registros |
|---|---|
| `timer_class_slots` | 35 |
| `timer_class_instances` | 8 (done 2 · live 1 · scheduled 5) |
| `timer_programs` | 3 |
| `timer_rooms` | 1 |
| `timer_members` | 1 |
| `timer_sessions` | 6 (2 abertas) |
| `timer_audit_log` | 70 |
| `timer_settings` | 2 |
| demais `timer_*` | 0 |

**Integridade:**
- Aulas ou grade sem sala: 0.
- Aulas sem capacidade: 1.
- Aulas com presença informada: 1.
- Órfãos de grade, programa ou coach: 0.
- Duplicidade (grade + data): 0.

### Duas representações de presença

| Representação | Uso | Situação |
|---|---|---|
| `occupancy_records` | Ocupação oficial do Gestor, por modalidade/dia/horário | Fonte oficial |
| `timer_class_instances.enrolled_count` | "Inscritos" por aula informados pelo Coach | Operacional, por ocorrência |

- As duas não se cruzam.
- A V1.6 mantém `occupancy_records` como fonte oficial dos relatórios do Gestor e registra a presença do Coach por ocorrência, sem gravar em `occupancy_records`, para não duplicar números.

## Erro relatado: 10:00 exibido como 09:50

- **Reprodução:** [`repro-0950.ts`](repro-0950.ts), com relógio controlado, motor em `bff39d4`.
- **Timeline:** briefing livre → preparação 10 s → AMRAP 600 s.

| Instante | Ação | Estado | Exibido |
|---|---|---|---|
| t = 0 | Coach toca Iniciar (Briefing livre) | `running`, etapa livre | 0:00 |
| t = 60 | Coach toca **Avançar etapa** (`stepNext`) | `running`, **preparação já contando** | 0:10 |
| t = 80 | Coach explicando o treino | AMRAP **começou sozinho** em t = 70 | **9:50** |
| t = 90 | Coach pronto para iniciar | AMRAP correndo | 9:40 |

- **Duração salva:** 600 s (`durationSec`), convertida para 600.000 ms no segmento. O valor salvo está correto.
- **Primeiro valor do AMRAP:** 10:00, exibido em t = 70 (`displaySeconds` arredonda para cima). A apresentação está correta.
- **Estado recebido pelo Coach e pela TV:** o mesmo `ClockState` (`status: running`, `segmentStartedAt = t60`), via Durable Object.
- **Causa demonstrada:** a regra do motor `applyClock → stepNext` entra na etapa nova preservando `running` ("mantendo o estado (rodando ou pausado)").
  - Ao selecionar a etapa, a preparação corre sem um comando de iniciar.
  - Quando ela termina, o AMRAP também parte sem comando.
  - O desconto não ocorre ao salvar, nem ao sincronizar, nem na apresentação: é a transição de fase.

## Medições (linha de base local)

**Ambiente de medição:**
- Windows 11, workerd local do Vitest (`@cloudflare/vitest-pool-workers`), D1 local e Durable Object locais.
- 30 amostras por operação. Teste: [`timer-bench.workers.test.ts`](../../../artifacts/zero3-pro-vendas/src/worker/timer/timer-bench.workers.test.ts).
- É medição local, não telemetria real: no workerd o relógio só avança em I/O, então os números medem sobretudo as idas ao D1 e ao DO.

| Operação | p50 | p95 | Resposta |
|---|---|---|---|
| GET grade do dia (7 aulas) | 18 ms | 25 ms | 2.695 B |
| GET grade da semana | 18 ms | 50 ms | 13.251 B |
| PATCH presença da aula | 24 ms | 35 ms | 446 B |
| POST comando do cronômetro | 12 ms | 16 ms | 2.929 B |
| GET estado da sala (TV reconectando) | 7 ms | 12 ms | 2.898 B |

**Bundle de produção** (Vite, `NODE_ENV=production`):

| Arquivo | Tamanho | gzip |
|---|---|---|
| `index` (carregado por todos) | 1.547,5 kB | 455,6 kB |
| `timer-module` (Coach, TV, gestão) | 322,2 kB | 90,8 kB |
| `occupancy-charts-page` | 606,5 kB | 152,5 kB |
| CSS | 190,4 kB | 32,2 kB |

**Não medido nesta revisão:**
- Abrir o painel no celular real, propagação à TV física, troca de mídia e consultas mais custosas do D1 publicado.
- Motivos: o painel do navegador do app estava oculto (animação suspensa), não há sessão Clerk no navegador de teste, e o painel de consultas do D1 não é acessível pela API disponível.

## Ponto de recuperação

- **Mecanismo:** o D1 tem Time Travel automático (30 dias).
- **Pontos de referência:** teste `2026-12-08T13:50:07Z`; produção `2026-12-08T13:49:53Z`.
- **Migrações:** as desta rodada são somente aditivas. A validação da restauração em cópia (`wrangler d1 time-travel restore` / `d1 export`) depende de comando remoto que o hook do projeto bloqueia. Fica como pendência de acesso, com comando documentado no relatório final.
