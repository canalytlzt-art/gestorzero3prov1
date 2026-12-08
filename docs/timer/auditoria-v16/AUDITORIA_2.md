# Auditoria 2 — depois da V1.6 (relatório final)

- **Data:** 08/12/2026, por volta de 15:00 UTC. Linha de base: [AUDITORIA_1.md](AUDITORIA_1.md), na revisão `bff39d4`.
- **Branch e remoto:** branch `feat/zero3-timer` em `e20d71a26db82cc9e300b60e8c0d41c639ec86b1`. O remoto `teste` aponta para o mesmo SHA.
- **Publicação:** Worker de teste `gestorzero3prov1` (id `64bb5084…`), em `https://gestorzero3prov1.canalytlzt.workers.dev`, com D1 `zero3-pro-gestao-db-teste`.
- **Versão publicada:** confere com `e20d71a`. O `timer-module` servido tem 356.863 B, igual ao build local (356,86 kB), e referencia os chunks sob demanda `campaigns-panel` e `campaign-overlay`.
- **Produção:** Worker `zero3-gestor` e D1 `zero3-pro-gestao-db` não foram alterados. Só houve leituras agregadas (`rows_written: 0`), sem migration e sem deploy.

**Commits da rodada:**

| SHA | Seção |
|---|---|
| `c865586` | Seção 2: só "Iniciar" dispara o tempo; corrige 10:00 → 09:50 |
| `6d07421` | Seção 3: EMOM em sequência, Tabata, For Time |
| `c87cfc9` | Seção 4: presença por ocorrência e observações técnica/operacional (migration 0013) |
| `f0e4728` | Seção 5: briefing diário em PDF, só Gestor |
| `cbdea2d` | PDF e imagens marcados como binários no git |
| `2c9b540` | Seção 6: campanhas de imagem e YouTube na TV (migration 0014) |
| `e20d71a` | Seção 7: painel de campanhas sob demanda |

## Resultado

| Item | Esperado | Observado antes | Observado depois | Evidência | Ambiente | Situação |
|---|---|---|---|---|---|---|
| Escolher a próxima etapa | Preparação parada até "Iniciar" | Preparação corria e o AMRAP partia sozinho; 10:00 aparecia como 9:50 | Etapa selecionada fica parada; só o comando Iniciar dispara o tempo | `repro-0950.ts`; testes do motor | Local + teste | OK |
| Pular a preparação | Treino parado até "Iniciar" | Treino corria | Treino parado | Testes do motor (92/92) | Local | OK |
| EMOM em sequência | A/B/C alternados, descanso, prévia da grade | Não existia | A prévia mostra "20:00 · 7 voltas · A×7, B×7, C×6 · 6 descansos"; na TV, minuto 19 = A e 20 = B | `evidencias/s3-emom-sequencia-20min.jpg` | Demo local | OK |
| For Time / AMRAP / Tabata | Cap, concluir, último descanso | Parcial | "Tempo realizado" ou "Time cap atingido"; Tabata sem o último descanso | `sequence-v16.test.ts` | Local | OK |
| Presença por ocorrência | +/−, capacidade, conflito, rascunho | Só inscritos | O card mostra "15 presentes · 18 vagas · 83,3%"; conflito devolve 409 com o valor atual; rascunho local | `evidencias/s4-presenca-celular.jpg`; `timer-v16.workers.test.ts` | Demo + Worker local | OK |
| Briefing PDF | Só para o Gestor; texto selecionável; cabeçalho repetido | Não existia | Coach e TV recebem 403; sem login, 401 no publicado; amostra de 3 páginas | `evidencias/s5-briefing-amostra.pdf`, `s5-briefing-pagina2.jpg` | Local + publicado (401) | OK |
| Imagem de 15 s em uma sala | Exibe 15 s sem distorção e não repete | Não existia | Exibida com `object-contain`; início e fim registrados com cerca de 16 s de intervalo; não repetiu após recarregar | `evidencias/s6-imagem-sala2.jpg` | Demo local | OK |
| Trailer até o fim | Encerra no evento ENDED do player | Não existia | Caminho implementado (`onStateChange` ENDED → `end`), mas não reproduzido até o fim no painel | — | — | **Pendente na TV real** |
| Trailer cortado pela janela | Corta no fim da janela | Não existia | `cut_by_window` às 11:34:00 de Brasília, no horário exato | Registro da campanha | Demo local | OK |
| Autoplay bloqueado | Tenta sem som, registra e mostra fallback | Não existia | Caminho implementado (`autoplay_muted` → `autoplay_blocked` + fallback de 5 s). O painel permitia som, então não foi forçado | — | — | **Pendente na TV real** |
| Vídeo privado ou inválido | Fallback e registro de erro | Não existia | Erro 150 → título por 5 s → `error` registrado | Registro da campanha | Demo local | OK |
| Cancelar durante a exibição | Some em até 10 s | Não existia | Removido em 7 s, com `cancelled` registrado | Registro da campanha | Demo local | OK |
| Duas campanhas sobrepostas | Ordem determinística | Não existia | A e depois B (início, criação, id) | `campaigns-v16.test.ts` | Local | OK |
| Duas TVs em salas diferentes | Cada sala vê só o que é dela | Não existia | A TV do Box Principal exibiu só A; a da Sala 2 exibiu A e B; registros separados por sala | Registro por sala | Demo local | OK |
| Vídeo de 20 s durante o AMRAP com a opção marcada | Vídeo exibido sem parar o cronômetro | Não existia | Faixa "AMRAP · REGRESSIVO 11:40" → 11:33 durante o vídeo; depois, 11:14 contínuo | `evidencias/s6-video-durante-amrap.jpg` | Demo local | OK |
| Sem a opção | Não interrompe o treino | — | A imagem aguardou o momento livre | — | Demo local | OK |
| "Testar vídeo e som" | Resultado legível e registrado | Não existia | "Som: liberado · Vídeo: … código 150" e evento `test` registrado | — | Demo local | OK |
| Rotas novas sem sessão | 401/403 | — | `/api/timer/campaigns` 401; `/api/timer/briefing.pdf` 401; `/api/timer/display/campaigns` 401 | `curl` | Publicado | OK |
| Migrations 0013/0014 | Aplicadas no D1 de teste | Até 0012 | 0013 às 14:13:48 e 0014 às 14:38:55 | `d1_migrations` | D1 teste | OK |
| Instalação limpa | 14 migrations sem erro | — | OK | `scratchpad/audit/upgrade.mjs` (SQLite em memória) | Local | OK |
| Atualização | Dados preservados e padrões novos | — | Linha anterior intacta; `present_count` nulo, `attendance_rev` 0, nota com `kind` = operacional | Idem | Local | OK |
| Compatibilidade de reversão | Código antigo grava no schema novo | — | Insert no formato antigo (sem as colunas novas) aceito; tabelas novas são ignoradas pelo código antigo | Idem | Local | OK |
| Fluxo autenticado no app publicado | Gestor, Coach e TV no Worker de teste | — | Não exercido: sem sessão Clerk no navegador de teste | — | — | **Pendente (login)** |

## Agregados: antes × depois

| Base | Métrica | Auditoria 1 | Auditoria 2 | Δ |
|---|---|---|---|---|
| Produção | `sales` / `sales_history` / `products` / `idempotency_keys` | 265 / 321 / 32 / 145 | 265 / 321 / 32 / 145 | 0 |
| Produção | Vendas ativas, bruto (centavos) | 39.828.751 | 39.828.751 | 0 |
| Produção | Estornos | 0 | 0 | 0 |
| Produção | `occupancy_records` / `occupancy_history` | 598 / 1.996 | 598 / 1.996 | 0 |
| Produção | Ocupação de 2026-10 (presenças / capacidade) | 2.185 / 3.836 | 2.185 / 3.836 | 0 |
| Produção | Acima da capacidade / presença zero | 2 / 36 | 2 / 36 | 0 |
| Produção | Tabelas `timer_*` | 0 | 0 | 0 |
| Teste | Grade / aulas / programas / salas / membros | 35 / 8 / 3 / 1 / 1 | 35 / 8 / 3 / 1 / 1 | 0 |
| Teste | Sessões / auditoria / configurações | 6 / 70 / 2 | 6 / 70 / 2 | 0 |
| Teste | Campanhas / notas / presença informada (nova coluna) | — | 0 / 0 / 0 | Tabelas e colunas novas, vazias |

## Medições (local, 30 amostras, workerd)

| Operação | p50 antes → depois | p95 antes → depois | Resposta (B) |
|---|---|---|---|
| GET grade do dia | 18 → 17 ms | 25 → 21 ms | 2.695 → 2.771 |
| GET grade da semana | 18 → 18 ms | 50 → 22 ms | 13.251 → 13.327 |
| PATCH presença | 24 → 25 ms | 35 → 30 ms | 446 → 522 |
| POST comando | 12 → 12 ms | 16 → 16 ms | 2.929 → 2.943 |
| GET estado da sala | 7 → 7 ms | 12 → 10 ms | 2.898 → 2.912 |

As respostas cresceram cerca de 76 B por aula, com os campos de presença. A latência ficou estável.

## Bundle de produção

| Arquivo | Antes | Depois (sem lazy) | Depois (seção 7) |
|---|---|---|---|
| `index` | 1.547,53 kB / gzip 455,62 | — | 1.547,58 kB / gzip 455,63 |
| `timer-module` (Coach, TV, gestão) | 322,15 kB / gzip 90,77 | 367,48 kB / gzip 103,66 | **356,86 kB / gzip 100,85** |
| `campaigns-panel` (só administrador) | — | dentro do `timer-module` | 11,34 kB / gzip 4,23, sob demanda |
| `campaign-overlay` (player do YouTube, TV) | — | 4,07 kB, sob demanda | 4,07 kB, sob demanda |
| PDF do briefing | — | fora do cliente (gerado no Worker) | fora do cliente |
| `occupancy-charts-page` | 606,45 kB | 606,45 kB | 606,45 kB |
| CSS | 190,39 kB | 193,83 kB | 193,83 kB |

Os +34,7 kB do `timer-module` vêm dos editores de sequência, da presença e da TV com campanhas.

## Testes

| Suíte | Resultado |
|---|---|
| Typecheck | Limpo |
| Motor (`node:test`, 6 arquivos) | 92 de 92 passaram |
| Worker (`vitest-pool-workers`, 8 arquivos) | 38 de 38 passaram |
| Bench | Passou |

As 4 falhas de exportação XLSX por `python3`, já conhecidas, ficam fora desta suíte.

## Pendências

1. **Trailer até o fim e autoplay bloqueado:** validar numa TV real (Smart TV ou navegador com autoplay restrito), na tela "Testar vídeo e som" e com uma campanha de vídeo sem duração.
2. **Fluxo autenticado no Worker de teste:** Gestor (campanhas e briefing), Coach (presença) e TV pareada. Requer login Clerk de um ID em `ZERO3_ALLOWED_USER_IDS`.
3. **Restauração do ponto de recuperação em cópia:** não executada. O hook bloqueia D1 `--remote`; os comandos estão abaixo.

## Rollback (somente teste)

**1. Código:** voltar o Worker de teste para a revisão anterior à V1.6.

```powershell
git push teste bff39d4:refs/heads/feat/zero3-timer --force-with-lease
```

- Alternativa sem reescrever a branch: no painel Cloudflare → Workers → `gestorzero3prov1` → Deployments, fazer rollback para a versão anterior.
- O código antigo funciona com o schema novo: colunas aditivas com padrão e tabelas novas ignoradas (verificado localmente).

**2. Dados:** em geral não é necessário, porque as migrations 0013 e 0014 são aditivas. Se for preciso voltar o D1 de teste ao estado anterior:

```powershell
npx wrangler d1 time-travel restore zero3-pro-gestao-db-teste --timestamp 2026-12-08T13:50:07Z --config wrangler.test.jsonc
```

- O comando exige aprovação explícita e é bloqueado pelo hook.
- Depois dele, remover as linhas `0013_*` e `0014_*` de `d1_migrations`, ou reimplantar uma revisão anterior.

**3. Produção:** nada a reverter. Não foi alterada.
