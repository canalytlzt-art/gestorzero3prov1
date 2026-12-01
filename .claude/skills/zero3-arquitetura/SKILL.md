---
name: zero3-arquitetura
description: Use ao criar ou alterar estrutura de pastas, módulos, rotas do Worker, integração de um novo módulo ao Gestor Zero3 PRO ou ao mexer em App.tsx/index.ts do Worker. Garante modularidade, compatibilidade com Cloudflare Workers e preservação dos módulos existentes.
---

# Arquitetura Zero3 PRO

## Princípios
1. **Um app, módulos independentes.** O Timer vive em `src/features/timer/` (UI), `src/worker/timer/` (API/DO) e `lib/timer-engine/` (motor puro). Novos módulos seguem o mesmo padrão: pasta própria, carregamento `lazy()`, sem tocar a lógica de vendas/ocupação.
2. **Motor puro separado da interface.** Regras esportivas, tempo e permissões ficam em `lib/timer-engine` (sem React, DOM ou APIs Workers) e são reutilizadas pelo Worker, pelo Durable Object e pelo backend de demonstração.
3. **Contrato único no cliente.** Telas usam `TimerBackend` (`backend/types.ts`); há implementação HTTP (Worker) e demo. Não chamar `fetch` direto das páginas.
4. **Worker com roteamento explícito.** Novas raízes entram em `API_ROOTS` (`src/worker/index.ts`). Rotas públicas (TV) ficam antes da autenticação Clerk; rotas de perfil do Timer antes do bloqueio da allowlist; vendas/ocupação continuam exigindo `auth.authorized`.
5. **Estado ao vivo no Durable Object; persistência no D1.** Nunca gravar cada segundo no D1; só marcos (início/fim).
6. **Menu do Gestor:** abas definidas em `Workspace` (`App.tsx`); para um módulo novo adicione item em `allTabs`, o cálculo de `tab`, a rota em `Router` e o render `lazy`.

## Checklist antes de concluir
- [ ] `npx pnpm@10.26.1 run typecheck` sem erros.
- [ ] Nenhum import do motor depende de DOM/React.
- [ ] Rotas novas cobertas por teste `*.workers.test.ts`.
- [ ] Nenhuma alteração em `wrangler.jsonc` de produção.
- [ ] Documentar decisão em `docs/timer/DECISOES.md` quando houver escolha arquitetural.
