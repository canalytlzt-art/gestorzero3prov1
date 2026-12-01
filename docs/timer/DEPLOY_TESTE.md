# Preparação futura do ambiente de testes Cloudflare (NÃO executado)

Nada disto foi feito nesta etapa. Requer autorização explícita.

1. **D1 de teste real:** `wrangler d1 create zero3-pro-gestao-db-teste` e trocar o `database_id` placeholder em `wrangler.test.jsonc`.
2. **Migrations no D1 de teste:** `wrangler d1 migrations apply DB --remote --config artifacts/zero3-pro-vendas/wrangler.test.jsonc` (inclui 0009, aditiva). Nunca na produção sem plano próprio.
3. **Durable Object:** já declarado em `wrangler.test.jsonc` (`TIMER_ROOM` → `TimerRoom`, migration `timer-v1` com `new_sqlite_classes`). Disponível no plano Free (somente SQLite).
4. **Secrets/variáveis (Clerk de desenvolvimento):** `CLERK_SECRET_KEY` (secret), `CLERK_JWT_KEY`, `CLERK_ISSUER`, `CLERK_AUTHORIZED_PARTIES` (URL do workers.dev de teste), `ZERO3_ALLOWED_EMAILS`; build com `VITE_CLERK_PUBLISHABLE_KEY` e `VITE_CLERK_PROXY_URL`.
5. **Build e dry-run:** `wrangler deploy --dry-run --config wrangler.test.jsonc` (já validado localmente).
6. **Publicar teste:** `deploy:cloudflare:test` (scripts em bash; no Windows usar Git Bash ou WSL).
7. **Validar:** login real; cadastrar coaches em Timer → Administração; parear TV; WebSocket em `workers.dev`; duas telas; rede móvel; Previews do Workers (suportam DO a partir do Wrangler 4.135, namespace isolado).
8. **Produção (etapa futura):** adicionar binding e migration do DO em `wrangler.jsonc`, aplicar 0009 no D1 de produção com backup prévio — exige plano e aprovação específicos.

Atualizar também `docs/cloudflare/ESTADO.md`/`ACEITE.md`, que ainda dizem que o teste usa o mesmo `database_id` da produção (hoje é placeholder).
