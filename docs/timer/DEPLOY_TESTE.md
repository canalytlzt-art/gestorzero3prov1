# Ambiente de teste na Cloudflare — gestorzero3prov1

O usuário autorizou a publicação em 2026-12-07.
- **Como sai o deploy:** pelo **Workers Builds** (GitHub → Cloudflare), no Worker `gestorzero3prov1` que o usuário criou no painel.
- **Feito por Claude:** o banco D1 de teste foi criado, e o `wrangler.test.jsonc` recebeu o nome do Worker e o id desse banco.

## 1. Separação dos ambientes

| | Produção (oficial) | Teste (desenvolvimento) |
|---|---|---|
| Repositório GitHub | `canalytlzt-art/zero3-gestor`, envio travado | `canalytlzt-art/gestorzero3prov1`, branch `feat/zero3-timer` |
| Configuração | `artifacts/zero3-pro-vendas/wrangler.jsonc`, intocada | `artifacts/zero3-pro-vendas/wrangler.test.jsonc` |
| Worker | `zero3-gestor` | `gestorzero3prov1` (só `workers.dev`, sem rota nem domínio próprio) |
| D1 | `zero3-pro-gestao-db` (`e2cf36df-…`) | `zero3-pro-gestao-db-teste` (`df0caf69-35d2-4648-a90d-0722ed54ce17`), criado em 2026-12-07, região ENAM |
| Durable Object | nenhum | `TIMER_ROOM` → `TimerRoom`, migração `timer-v1` |
| Login (Clerk) | instância de produção | instância de **desenvolvimento**, com chaves próprias |
| Dados | reais | só fictícios; nunca copiar dados da produção |

Nenhum recurso é compartilhado: nome do Worker, banco, Durable Object, chaves e URL são diferentes.

Toda publicação de teste usa **sempre** `--config wrangler.test.jsonc`. Os scripts `deploy:cloudflare` e `deploy:cloudflare:test` têm nomes parecidos: o primeiro publica a produção e não deve ser usado nesta fase.

## 2. Validado localmente (sem Cloudflare)
- As 11 migrações (`0001`–`0011`) foram aplicadas do zero num D1 local (`--local --config wrangler.test.jsonc`), sem erro.
- O build de produção do app passou.
- O empacotamento em modo de teste (dry-run, `wrangler.test.jsonc`) passou: 683 KiB, com os bindings `TIMER_ROOM` (Durable Object), `DB` (`zero3-pro-gestao-db-teste`) e `ASSETS`.
- Workers 30/30; node 197 aprovados (4 falhas antigas por falta do `python3`).

## 3. Configuração do Workers Builds
Caminho no painel da Cloudflare: Workers → `gestorzero3prov1` → Settings → Build.

O build padrão (`pnpm run build` na raiz) compila todos os pacotes e falha no `mockup-sandbox` por falta de `PORT`. Use exatamente:

| Campo | Valor |
|---|---|
| Git repository | `canalytlzt-art/gestorzero3prov1` |
| Branch do build | `feat/zero3-timer` |
| Root directory | `/` (raiz do repositório) |
| Build command | `pnpm --filter @workspace/zero3-pro-vendas run build:cloudflare:test` |
| Deploy command | `cd artifacts/zero3-pro-vendas && npx wrangler d1 migrations apply DB --remote --config wrangler.test.jsonc && npx wrangler deploy --config wrangler.test.jsonc` |
| Deploy de outras branches | desligado |

**Nunca** deixe o deploy command sem `--config wrangler.test.jsonc`. Na pasta do app, sem esse parâmetro, ele usaria o `wrangler.jsonc` da produção.

**Variáveis do build** (Settings → Build → Variables and secrets), usadas pelo Vite:
- `VITE_CLERK_PUBLISHABLE_KEY` = `pk_test_…` (Clerk *Development*)
- `VITE_CLERK_PROXY_URL` = `https://gestorzero3prov1.<subdominio>.workers.dev/api/__clerk`

**Variáveis e secrets do Worker** (Settings → Variables and Secrets). O usuário digita os valores e marca como *Secret*:
- `CLERK_SECRET_KEY` (`sk_test_…`), `CLERK_JWT_KEY` e `CLERK_ISSUER`;
- `CLERK_AUTHORIZED_PARTIES` = `https://gestorzero3prov1.<subdominio>.workers.dev`;
- `ZERO3_ALLOWED_EMAILS` = os e-mails liberados, separados por vírgula.

**Banco:** as migrações rodam dentro do deploy command e só atingem o banco de teste (`df0caf69-…`). São aditivas, e as que já foram aplicadas são puladas.

## 4. Depois do primeiro build verde
Abra `https://gestorzero3prov1.<subdominio>.workers.dev` e faça o roteiro do coach (ver `V15_ENTREGA.md` §6):
- login;
- Timer → Administração: criar salas e coaches de teste;
- parear a TV em outra aba ou aparelho;
- testar o comando no celular.

**Alternativa manual, sem Git** (PowerShell, na pasta do app):
1. Rodar o build com as variáveis `VITE_*` e mais `PORT=5173`, `BASE_PATH=/` e `NODE_ENV=production`.
2. Publicar com o wrangler, sempre com `--config wrangler.test.jsonc`.

## 5. Reversão
- **Worker de teste:** `npx wrangler delete --name gestorzero3prov1`. Não afeta a produção.
- **Banco de teste:** `npx wrangler d1 delete zero3-pro-gestao-db-teste`. Apagar só esse nome, nunca `zero3-pro-gestao-db`.
- Os dois comandos de exclusão estão bloqueados pelo guarda do projeto; o usuário roda manualmente.

## 6. Depois, se for para produção (não agora)
Exige plano próprio:
- backup do D1 de produção;
- aplicar `0009`–`0011` na produção;
- adicionar o binding e a migração do Durable Object em `wrangler.jsonc`;
- aprovação específica.
