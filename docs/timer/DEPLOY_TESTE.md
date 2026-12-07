# Ambiente de teste na Cloudflare — gestorzero3prov1 (NÃO publicado)

Publicação autorizada pelo usuário em 2026-12-07. Feito: banco D1 de teste criado e `wrangler.test.jsonc` apontado para ele. Os passos seguintes (migrações remotas, secrets, deploy) são bloqueados pelo guarda e rodados pelo usuário.

## 1. Separação dos ambientes

| | Produção (oficial) | Teste (desenvolvimento) |
|---|---|---|
| Repositório GitHub | `canalytlzt-art/zero3-gestor`, envio travado | `canalytlzt-art/gestorzero3prov1`, branch `feat/zero3-timer` |
| Configuração | `artifacts/zero3-pro-vendas/wrangler.jsonc`, intocada | `artifacts/zero3-pro-vendas/wrangler.test.jsonc` |
| Worker | `zero3-gestor` | `zero3-gestor-teste` (só `workers.dev`, sem rota nem domínio próprio) |
| D1 | `zero3-pro-gestao-db` (`e2cf36df-…`) | `zero3-pro-gestao-db-teste` (`df0caf69-35d2-4648-a90d-0722ed54ce17`), criado em 2026-12-07, região ENAM |
| Durable Object | nenhum | `TIMER_ROOM` → `TimerRoom`, migração `timer-v1` |
| Login (Clerk) | instância de produção | instância de **desenvolvimento**, com chaves próprias |
| Dados | reais | só fictícios; nunca copiar dados da produção |

Nenhum recurso é compartilhado: nome do Worker, banco, Durable Object, chaves e URL são diferentes.

Toda publicação de teste usa **sempre** `--config artifacts/zero3-pro-vendas/wrangler.test.jsonc`. Os scripts `deploy:cloudflare` e `deploy:cloudflare:test` têm nomes parecidos: o primeiro publica a produção e não deve ser usado nesta fase.

## 2. Validado localmente (sem Cloudflare)
- As 11 migrações (`0001`–`0011`) foram aplicadas do zero num D1 local, com `--local --config wrangler.test.jsonc`, sem erro.
- O build de produção do app passou.
- O empacotamento com `wrangler deploy --dry-run --config wrangler.test.jsonc` passou: 683 KiB, bindings `TIMER_ROOM` (Durable Object), `DB` (`zero3-pro-gestao-db-teste`) e `ASSETS`.
- Workers 30/30; node 197 aprovados (4 falhas antigas por falta do `python3`).

## 3. O que o usuário precisa fornecer antes de publicar
1. **Login na Cloudflare** nesta máquina (`npx wrangler login`), na conta onde o teste vai ficar.
2. **Clerk de desenvolvimento** (painel Clerk → instância *Development*):
   - Publishable key (`pk_test_…`), usada no build;
   - Secret key (`sk_test_…`), que vira secret do Worker de teste. **O próprio usuário digita**, nunca no chat;
   - JWT public key / issuer.
3. **E-mails liberados** no teste (`ZERO3_ALLOWED_EMAILS`), separados por vírgula.

## 4. Passos de publicação (só após autorização), em PowerShell, a partir de `zero3-gestor`
```powershell
cd artifacts/zero3-pro-vendas
npx wrangler whoami                                   # confirmar a conta
npx wrangler d1 create zero3-pro-gestao-db-teste      # cria o banco NOVO; anote o database_id
```
1. Trocar em `wrangler.test.jsonc` o `database_id` placeholder pelo id criado. Conferir que **não** é `e2cf36df-…`, o id da produção.
2. Aplicar as migrações e conferir o banco:
   ```powershell
   npx wrangler d1 migrations apply DB --remote --config wrangler.test.jsonc
   npx wrangler d1 execute DB --remote --config wrangler.test.jsonc --command "select count(*) from timer_rooms"
   ```
   As migrações vão para o banco de teste, que está vazio.
3. Secrets do Worker de teste (o usuário digita os valores):
   ```powershell
   npx wrangler secret put CLERK_SECRET_KEY --config wrangler.test.jsonc
   npx wrangler secret put CLERK_JWT_KEY --config wrangler.test.jsonc
   npx wrangler secret put CLERK_ISSUER --config wrangler.test.jsonc
   npx wrangler secret put ZERO3_ALLOWED_EMAILS --config wrangler.test.jsonc
   ```
   `CLERK_AUTHORIZED_PARTIES` só entra depois do primeiro deploy, com a URL `https://zero3-gestor-teste.<conta>.workers.dev`.
4. Build com as chaves de desenvolvimento e publicação:
   ```powershell
   $env:VITE_CLERK_PUBLISHABLE_KEY = "pk_test_..."
   $env:VITE_CLERK_PROXY_URL = "https://zero3-gestor-teste.<conta>.workers.dev/api/__clerk"
   $env:PORT = 5173; $env:BASE_PATH = '/'; $env:NODE_ENV = 'production'
   npx vite build --config vite.config.ts
   npx wrangler deploy --config wrangler.test.jsonc
   ```
5. Abrir a URL `workers.dev` e fazer o roteiro do coach (ver `V15_ENTREGA.md` §6):
   - login;
   - Timer → Administração: criar salas e coaches de teste;
   - parear a TV em outra aba ou aparelho;
   - testar o comando no celular.

## 5. Reversão
- **Worker de teste:** `npx wrangler delete --name zero3-gestor-teste`. Não afeta a produção.
- **Banco de teste:** `npx wrangler d1 delete zero3-pro-gestao-db-teste`. Apagar só esse nome; nunca `zero3-pro-gestao-db`.
- Os dois comandos de exclusão estão bloqueados pelo guarda do projeto e são executados manualmente pelo usuário.

## 6. Depois, se for para produção (não agora)
Exige plano próprio:
- backup do D1 de produção;
- aplicar `0009`–`0011` na produção;
- adicionar o binding e a migração do Durable Object em `wrangler.jsonc`;
- aprovação específica.
