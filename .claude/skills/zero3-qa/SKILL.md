---
name: zero3-qa
description: Use ao testar, validar ou revisar mudanças no Gestor Zero3 PRO ou no Timer — testes unitários, testes do Worker/Durable Object, regressão do Gestor, prévia visual e checklist de aceite.
---

# QA Zero3 PRO

## Suítes
| Comando | O que cobre |
|---|---|
| `npx pnpm@10.26.1 run typecheck` | todos os workspaces |
| `npx pnpm@10.26.1 --filter @workspace/zero3-pro-vendas run test` | lógica do Gestor + motor do Timer + helpers de acesso |
| `npx pnpm@10.26.1 --filter @workspace/zero3-pro-vendas run test:workers` | Worker real (workerd) com D1 e Durable Object locais |
| build (ver CLAUDE.md) | bundle de produção sem código de demonstração |

## Regras
- Relógios controláveis nos testes do motor; nada de `sleep` para validar tempo.
- Separar falha pré-existente de regressão: compare com a linha de base em `docs/timer/CHECKLIST_TESTES.md`.
- Nunca alterar scripts ou asserts só para "passar". Relatar o resultado real.
- Testes de integração chamam `routeTimer` com ator injetado (como os testes existentes fazem com `AuthContext`).

## Prévia visual
`node scripts/dev/timer-demo.mjs` → `/demo/timer` (Gestor) e `/demo/tv` (TV) em abas separadas (sincronizam via BroadcastChannel). Tamanhos: 1440×900, 1920×1080, 390×844, 768×1024. Verificar console sem erros e ausência de rolagem horizontal.

## Checklist funcional
Seguir `docs/timer/CHECKLIST_TESTES.md` (30 itens obrigatórios + casos extremos).
