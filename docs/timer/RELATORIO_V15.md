# Relatório V1.5: cadastro, grade, montagem por etapas e TV

- **Branch:** `feat/zero3-timer` (remoto `teste`, repositório `gestorzero3prov1`). A `main` e o repositório oficial não foram alterados.
- **Commits:**
  - `2350c61`: cadastro, aprovação e permissões; sala como categoria; grade separada (T2–T4).
  - `cc0cb8e`: montagem por etapas (T5).
  - `426a1bd`: TV em duas colunas (T6).
  - O commit deste relatório vem em seguida.
- **Ambiente de teste:** Worker `gestorzero3prov1`, publicado pelo Workers Builds a cada push. Conferido em 08/12/2026:
  - o bundle no ar já continha `cc0cb8e`;
  - `426a1bd` ainda estava em build no momento da conferência.
- **Segredos:** nenhum valor de segredo aparece neste relatório nem no repositório.
- **Evidências:** `docs/timer/evidencias/v15/`.

## Tarefa 1: inventário de defeitos (estado inicial em 2350c61^)

| # | Tela | Comportamento observado | Estado inicial |
|---|---|---|---|
| 1 | Menu do Timer | Todos os itens aparecem para qualquer cargo; a URL digitada abre telas sem permissão. | Coach logado |
| 2 | Assistente de grade | A prévia é enviada sem horário marcado; o erro aparece em inglês ("Array must contain at least 1 element(s)"). | Assistente recém-aberto |
| 3 | Professores → trocar professor da série | A troca "desta em diante" ou "todas" não era gravada (coachId × defaultCoachId). | Grade semanal com professor |
| 4 | Administrativo | Não havia pendência de cadastro, aprovação, bloqueio, exclusão nem webhook do Clerk. | Conta nova no Clerk |
| 5 | Salas | Não havia como renomear a sala. | Sala cadastrada |
| 6 | Calendário | Não havia filtro por sala nem totais do mês (realizadas, restantes, em andamento). | Mais de uma sala |
| 7 | Programação 07/12 (teste) | O treino inteiro estava no nome da etapa e "Up" na descrição. Faltava separar título, tipo e descrição. | Programação copiada |
| 8 | TV | `/api/timer/display/today` respondia 404 antes de haver sala; o layout não tinha painel de tempo fixo. | TV sem sala |
| 9 | API | `/api/zero3/me` não existe; os equivalentes são `/api/timer/me` e `/api/access-status`. | Referência do briefing |

## Ajustes

| Tela | Como reproduzir | Esperado | Observado (após o ajuste) | Evidência | Situação |
|---|---|---|---|---|---|
| Cadastro / aprovação | Criar conta no Clerk e entrar | A conta aparece como pendente (nome, e-mail, usuário, data); o admin aprova e escolhe o cargo | Pendência registrada pela primeira sessão e pelo webhook (idempotente, fora de ordem, `profile_version`) | `timer-v15-cadastro-grade.workers.test.ts` | Feito; o webhook depende do segredo (ver pendências) |
| Bloquear / Excluir | Admin → Profissionais → Bloquear ou Excluir (digitar EXCLUIR) | Recusa imediata, inclusive com sessão aberta; autoria mantida; aviso de substituto | 403 `timer_access_blocked` / `timer_access_deleted`; sockets da sala fechados (4403); calendário mostra "Precisa de substituto" | testes de Worker | Feito |
| Atualizar perfil no Clerk | `user.updated` de um vínculo excluído | Não recria o vínculo | `upsertMember` não reativa; aprovar um vínculo excluído responde 409 | testes de Worker | Feito |
| Permissões | Perfil Coach → `/timer/admin` | Recusa | Menu reduzido e "Acesso restrito ao seu cargo"; servidor responde 403 / `timer_room_not_assigned` | `coach-recusa-admin.jpg` | Feito |
| Sala = categoria | Renomear sala | Vínculos preservados (mesmo ID) | Renomeia só `name`; aulas e TV continuam ligadas | testes de Worker | Feito |
| Calendário por sala | Calendário → "Box Principal" | Só as aulas da sala; totais do mês | Filtro por sala e lateral Realizadas / Restantes / Em andamento (fuso America/Sao_Paulo) | `grade-calendario-filtro-sala-totais.jpg` | Feito |
| Novo horário | Calendário → Novo horário | Data específica ou semanal, término opcional, professor "A definir", conflitos | Diálogo com conflitos de sala e de professor; sem data final, prévia de 12 semanas | `grade-v15.test.ts` | Feito |
| Remarcar | Professores → Remarcar aula | Aparece só na nova data; totais recalculados | Nova instância com `moved_from_id`; a original sai dos totais | testes de Worker | Feito |
| Montagem por etapas | Gestão de treinos → editar | Abas por etapa, Tipo separado do Formato, Descrição para a TV, Observações internas, etapa livre | Faixa de abas com problemas por etapa; salvar bloqueado com erro; prefixo de tipo não repetido | `grade-v15.test.ts` (stepTitle / contentIssues) | Feito |
| Vincular da Biblioteca | Editar etapas → Vincular treino da Biblioteca | Cópia por aula | Copia com IDs novos e registra a origem | typecheck + prévia | Feito |
| TV: espera | TV da sala sem aula | Estado "sem programação" e relógio de Brasília com segundos | Coluna direita com HH:MM:SS | `tv-1280-espera-sem-programacao.jpg` | Feito |
| TV: etapa livre | Iniciar aula com Briefing (sem cronômetro) | Relógio de Brasília | "Etapa livre · Horário de Brasília" | `tv-1280-etapa-livre.jpg` | Feito |
| TV: preparação | Avançar até uma etapa com preparação | 10 s, "Começa em", borda pulsando 1×/s; estática com movimento reduzido | Como esperado (`.z3-prep-pulse` com `prefers-reduced-motion`) | `tv-1280-preparacao.jpg` | Feito |
| TV: EMOM / Tabata / For Time / AMRAP | Testes do painel com relógio controlado | Intervalo atual/total; trabalho/descanso e rodada; progressivo com limite; regressivo | Conferido na prévia: EMOM "Intervalo 1/12"; demais formatos nos 6 testes | `tv-panel.test.ts` | Feito |
| TV: pausado e descrição longa | Pausar e aplicar descrição de 13 linhas | Valor congelado; texto pagina sem empurrar o relógio | "Pausado", "Parte 1 de 2"; painel com largura fixa (34vw) | `tv-1280-pausado-descricao-longa.jpg`, `tv-1920-pausado.jpg` | Feito (1280×720 e 1920×1080, sem rolagem horizontal) |
| TV: sincronização | Recarregar a TV durante a aula | Mesmo tempo após recarregar | O tempo é função pura dos timestamps (`position()`), coberto pelos testes do motor | `engine.test.ts` | Feito; a medição ao vivo na prévia ficou inconclusiva porque o painel do navegador estava oculto (animação suspensa) |

## Testes (em 426a1bd)

- **Typecheck:** sem erros.
- **`test` (node):** 223 aprovados e 4 falhas. As 4 são de exportação XLSX que chamam `python3` no Windows e já falhavam antes destas mudanças.
- **`test:workers`:** 34/34 (D1 local e Durable Object).

## Pendências do ambiente (ação do responsável)

1. **Webhook do Clerk:**
   - criar o endpoint no Clerk apontando para `/api/timer/webhooks/clerk`, com os eventos user.created, user.updated e user.deleted;
   - cadastrar o segredo `CLERK_WEBHOOK_SIGNING_SECRET` no Worker de teste;
   - até isso ser feito, a rota responde 503 `webhook_not_configured` (conferido no ar) e as pendências entram só pela primeira sessão.
2. **Conta canalytlzt@gmail.com:**
   - no Clerk Development só existe a conta `user_3N9…` (GabrielLorenzetti);
   - quando o e-mail entrar, ele aparece como pendente e o ID confirmado pode ser adicionado a `ZERO3_ALLOWED_USER_IDS` (apenas no teste);
   - nenhum usuário herda acesso pelo nome ou pelo e-mail.
3. **Aulas antigas sem sala:**
   - aparecem como "Sala não associada" no calendário;
   - a associação é manual, aula por aula; não existe associação em lote.
4. **Percurso no ar com contas reais** (Admin/Head Coach, Coach, TV de Bela Vista, TV de outra sala):
   - depende das contas aprovadas no Clerk;
   - o mesmo percurso foi feito na prévia local com perfis simulados.
