# Zero3 PRO Gestão — instruções para o Claude Code

Gestor administrativo (vendas, scoreboard, ocupação, relatórios, backups) + módulo **Zero3 PRO Timer** (programação de aulas de CrossFit, cronômetros, Central de Comando e modo TV).
Detalhes históricos e regras de domínio: @replit.md. Arquitetura do Timer: @docs/timer/ARQUITETURA.md.

## Regras inegociáveis
- Trabalhar na branch de feature indicada pelo usuário (Timer: `feat/zero3-timer`). Nunca alterar `main`.
- Sem `git push`, `merge`, deploy, `wrangler secret`, D1 `--remote` ou edição de `wrangler.jsonc` (produção) sem pedido explícito. O hook `.claude/hooks/guard.mjs` bloqueia esses comandos.
- Dados experimentais apenas locais/fictícios. Nunca copiar dados de produção.
- Preservar vendas, ocupação, scoreboard e importações: não reescrever lógica existente por estética.
- Migrations D1 só aditivas, numeradas `scripts/d1/migrations/NNNN_nome.sql`, testadas localmente.
- Valores financeiros em centavos inteiros; datas de negócio são datas civis (America/Sao_Paulo).
- Permissões sempre validadas no backend (`src/worker/timer/access.ts` + `can()` do motor).

## Mapa

No Worker de teste, autorize administradores exclusivamente por `ZERO3_ALLOWED_USER_IDS`.
Para head coach e coach, configure `ZERO3_TIMER_MEMBER_IDS` como objeto JSON que associa cada
Clerk User ID aprovado ao ID de um profissional ativo de `timer_members`. O perfil vem do D1.
O pareamento da TV continua específico da sala. O cadastro de um e-mail no Gestor, por si só,
não concede acesso ao teste. A cópia de dados reais exige aprovação específica da operação.
- `artifacts/zero3-pro-vendas/` — SPA React 19 + Vite **e** Cloudflare Worker (`src/worker/index.ts`, D1 `DB`, assets).
- `artifacts/zero3-pro-vendas/src/features/timer/` — UI do Timer (backends HTTP e demo, páginas, TV, áudio).
- `artifacts/zero3-pro-vendas/src/worker/timer/` — rotas `/api/timer/*`, Durable Object `TimerRoom`, acesso e D1.
- `lib/timer-engine/` — motor puro (modelo, timeline, máquina de estados, avisos, sala, protocolo, parser, catálogo).
- `artifacts/api-server/`, `lib/db/` — Express/Postgres legado do Replit (não recebe o Timer).
- `docs/timer/` — arquitetura, regras, decisões (ADR), testes, design system, música, deploy de teste.

## Comandos (Windows/PowerShell; pnpm via npx, sem instalação global)
```powershell
$env:PATH = "$env:ProgramFiles\Git\usr\bin;$env:PATH"   # 'sh' exigido pelo preinstall
npx pnpm@10.26.1 install
npx pnpm@10.26.1 run typecheck
npx pnpm@10.26.1 --filter @workspace/zero3-pro-vendas run test          # node:test (inclui motor do Timer)
npx pnpm@10.26.1 --filter @workspace/zero3-pro-vendas run test:workers  # workerd + D1 + Durable Object locais
node scripts/dev/timer-demo.mjs                                          # prévia: http://127.0.0.1:5173/demo/timer
```
Build: `$env:PORT=5173; $env:BASE_PATH='/'; $env:NODE_ENV='production'; npx pnpm@10.26.1 --filter @workspace/zero3-pro-vendas run build`.
Em 28/12/2026, a suíte do Gestor no Windows teve 287 aprovações, 0 falhas e 1 teste pulado (integração A+B+C); a dos Workers, 52 de 52. Os testes de exportação XLSX validam ZIP e XML diretamente no Node, sem Python.

## Skills do projeto
`zero3-arquitetura`, `zero3-design`, `zero3-timer`, `zero3-qa`, `zero3-seguranca`, `zero3-cloudflare` (em `.claude/skills/`). Carregue a skill do assunto antes de alterar a área correspondente.
