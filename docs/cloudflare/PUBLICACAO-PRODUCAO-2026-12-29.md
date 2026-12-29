# Publicação na produção (`zero3-gestor`) — roteiro de 29/12/2026

Versão validada: branch `feat/zero3-timer`, commit `340d125` (typecheck, 335 testes Node com 1 pulado, 67/67 Workers, build ok; no ar no teste `gestorzero3prov1`).

## Por que não basta um `git push`
| Ponto | Situação na produção | Risco se publicar só o código |
|---|---|---|
| Código | `origin/main` está em `d169220` (03/11/2026), 106 commits atrás | — |
| Banco D1 `zero3-pro-gestao-db` | sem as migrations `0009`–`0025` (15 arquivos, todas aditivas) | telas do Gestor que usam colunas novas (ex.: ocupação por agregador, 0021) e todo o Timer dão erro |
| `wrangler.jsonc` | sem o Durable Object `TIMER_ROOM` (`TimerRoom`, migração `timer-v1`) | Coach, TV e cronômetro ao vivo não funcionam |
| Secrets/variáveis | `ZERO3_TIMER_MEMBER_IDS` e chaves de TV não configuradas | head coach/coach sem acesso |
| Push | o remoto `origin` tem push bloqueado de propósito (`BLOQUEADO-zero3-gestor-producao-somente-leitura`) | — |

## Ordem segura (feita pelo responsável, com acesso à Cloudflare)
1. **Anotar a versão ativa** em Workers & Pages → `zero3-gestor` → Deployments (para voltar se precisar).
2. **Backup do banco de produção:**
   `pnpm --filter @workspace/zero3-pro-vendas exec wrangler d1 export zero3-pro-gestao-db --remote --output backup-producao-2026-12-29.sql --config artifacts/zero3-pro-vendas/wrangler.jsonc`
3. **Conferir quais migrations já estão aplicadas:**
   `... wrangler d1 migrations list zero3-pro-gestao-db --remote --config artifacts/zero3-pro-vendas/wrangler.jsonc`
4. **Aplicar as migrations** (só aditivas; as já aplicadas são puladas):
   `... wrangler d1 migrations apply zero3-pro-gestao-db --remote --config artifacts/zero3-pro-vendas/wrangler.jsonc`
5. **Adicionar no `wrangler.jsonc` de produção** o Durable Object igual ao `wrangler.test.jsonc` (`durable_objects.bindings` `TIMER_ROOM` → `TimerRoom` e `migrations` com a tag `timer-v1` / `new_sqlite_classes: ["TimerRoom"]`), mantendo nome, D1 e rotas de produção.
6. **Secrets/variáveis do Worker de produção:** `ZERO3_ALLOWED_USER_IDS` / `ZERO3_ALLOWED_EMAILS` (já existentes), `ZERO3_TIMER_MEMBER_IDS` (Clerk ID → profissional) e `CLERK_SECRET_KEY` (já existente; usada também para o login do aluno).
7. **Levar o código para `main`** (merge de `feat/zero3-timer`) e publicar o Worker (Workers Builds na `main` ou `wrangler deploy --config artifacts/zero3-pro-vendas/wrangler.jsonc`).
8. **Testar na URL real:** Lançamentos, Scoreboard (PDF), Gráficos, Ocupação, Timer (Coach e link da TV) e app do aluno. Registrar em `docs/cloudflare/ESTADO.md` e `ACEITE.md`.

**Voltar atrás:** reativar a versão anotada no passo 1. As migrations são aditivas: o código antigo continua funcionando com as colunas novas.
