---
name: zero3-cloudflare
description: Use ao alterar configuração Cloudflare (wrangler, D1, Durable Objects, assets, ambientes de teste/produção), validar localmente o Worker ou preparar o futuro staging do Zero3 PRO.
---

# Cloudflare — Zero3 PRO

## Estado
- Worker único serve SPA (`dist/public`) + `/api/*`; `run_worker_first: ["/api","/api/*"]`.
- D1 `DB`; migrations em `scripts/d1/migrations` (0009 = Timer, aditiva).
- Durable Object `TimerRoom` (SQLite, WebSocket Hibernation, heartbeat por `setWebSocketAutoResponse`, sem `setInterval`). Declarado **só** em `wrangler.test.jsonc` e no `vitest.config.ts`. Sem o binding, rotas ao vivo respondem 503 (produção segura).
- Docs: `docs/cloudflare/*` (histórico) e `docs/timer/DEPLOY_TESTE.md` (passos futuros).

## Validação local (permitida)
- `test:workers` (Miniflare/workerd, D1 e DO efêmeros).
- `wrangler deploy --dry-run --config wrangler.test.jsonc --outdir <tmp>` — só empacota.

## Proibido sem autorização
`wrangler deploy` real, `d1 ... --remote`, `secret put`, criar/excluir recursos, editar `wrangler.jsonc`.

## Preparação de staging (futuro)
Criar D1 de teste real e trocar o placeholder; aplicar migrations no D1 de teste; secrets Clerk de desenvolvimento; publicar o Worker de teste `gestorzero3prov1` (Workers Builds; ver `docs/timer/DEPLOY_TESTE.md`); testar pareamento da TV e WebSocket em `workers.dev`; só depois planejar a migration `new_sqlite_classes` em produção.
