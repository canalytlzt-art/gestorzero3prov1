---
name: zero3-seguranca
description: Use ao mexer em autenticação Clerk, perfis/permissões do Timer, pareamento de TV, cookies, dados privados, separação de ambientes ou qualquer operação que possa afetar produção no Zero3 PRO.
---

# Segurança Zero3 PRO

## Autenticação e perfis
- Clerk continua sendo a única autenticação de pessoas. Admin = e-mail verificado em `ZERO3_ALLOWED_EMAILS` (inalterado).
- Perfis do Timer (`head_coach`, `coach`) vêm de `timer_members` (e-mail verificado). Eles **não** liberam vendas/financeiro/ocupação: essas rotas continuam exigindo `auth.authorized`.
- Matriz de permissões em `lib/timer-engine/src/permissions.ts`; validação no backend via `requirePermission`/guarda global em `routes.ts`. Ocultar botões é só conveniência.
- TV (`display`): cookie HttpOnly `z3_device` (SameSite=Strict, Path=/api/timer), token aleatório guardado só como SHA-256; código de pareamento de 6 caracteres, expira em 10 min, uso único, sem acesso administrativo; revogável. Rota pública limitada: no máximo 20 códigos pendentes no total e 5 por origem (IP guardado só como SHA-256) → 429 com `retry-after`.
- A TV recebe `publicRoomView`/`publicProgramContent`: sem notas privadas, sem rascunhos, sem e-mails.

## Ambientes
- Produção: `wrangler.jsonc` (não editar). Teste: `wrangler.test.jsonc` (D1 ainda placeholder; DO `TimerRoom` declarado apenas aqui).
- Nada de `--remote`, `deploy`, `secret put` sem autorização explícita (hook `guard.mjs`).
- Nunca registrar tokens, e-mails ou conteúdo privado em logs.

## Revisão
Para cada rota nova: perfil exigido, teste negativo (403/401), dados filtrados para a TV, idempotência/versão quando houver concorrência.
