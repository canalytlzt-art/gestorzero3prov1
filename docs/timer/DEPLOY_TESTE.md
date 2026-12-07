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

Toda publicação de teste usa **sempre** `wrangler.test.jsonc`. Os scripts `deploy:cloudflare` e `deploy:cloudflare:test` têm nomes parecidos: o primeiro publica a produção e não deve ser usado nesta fase.

## 2. Comandos oficiais do ambiente de teste (na raiz do repositório)

| Comando | O que faz |
|---|---|
| `pnpm run cf:test:build` | Typecheck de todo o monorepo, trava de isolamento e build **só** do Gestor (`zero3-pro-vendas`). O `mockup-sandbox` não é compilado. |
| `pnpm run cf:test:dry-run` | Trava de isolamento e empacotamento do Worker, sem publicar. Usa o `dist` já gerado e não recompila. |
| `pnpm run cf:test:deploy` | Trava de isolamento, migrações no D1 de teste e publicação do Worker `gestorzero3prov1`. Usa o `dist` já gerado e não recompila. |

**Trava de isolamento** (`artifacts/zero3-pro-vendas/scripts/check-test-env.mjs`): interrompe o build ou o deploy se:
- o Worker for `zero3-gestor`;
- o D1 for o de produção ou ainda o placeholder;
- faltar o Durable Object `TIMER_ROOM` ou a migração `timer-v1`;
- houver rota ou domínio próprio;
- a chave do Clerk não for `pk_test_`;
- o proxy do Clerk não for `https://gestorzero3prov1.<subdominio>.workers.dev/api/__clerk`;
- `VITE_ZERO3_DEMO` estiver definido.

**Build sem dependências de desenvolvimento** (`vite.config.ts`):
- `PORT` só é exigido no servidor de desenvolvimento; no build tem um valor padrão.
- `BASE_PATH` tem padrão `/` (o Worker serve o app na raiz).
- Os plugins do Replit (overlay de erro, cartographer, dev-banner) e a prévia com login e dados fictícios ficam fora do build.
- Um build com `VITE_ZERO3_DEMO` é recusado.
- No `mockup-sandbox`, `PORT` e `BASE_PATH` também deixaram de ser obrigatórios no build. Com isso, o `pnpm run build` da raiz volta a funcionar, embora não seja usado na publicação.

**Scripts de instalação bloqueados pelo pnpm:** `workerd` e `@clerk/shared` foram revisados e seguem sem rodar (declarados em `ignoredBuiltDependencies`).
- `workerd`: o binário chega pela dependência de plataforma.
- `@clerk/shared`: o script só imprime o aviso de telemetria.

## 3. Validado localmente (sem Cloudflare), em clone limpo
- `pnpm install --frozen-lockfile` limpo, sem aviso de scripts bloqueados.
- `pnpm run build` da raiz, sem `PORT` nem `BASE_PATH`, passou com todos os pacotes. Era o comando que falhava na Cloudflare.
- `pnpm run cf:test:build` passou: typecheck de todo o monorepo e build do Gestor.
  - O `dist` não contém o backend de demonstração nem os shims do Clerk.
  - O `dist` traz o proxy do Clerk do Worker de teste.
- `pnpm run cf:test:dry-run` passou: 683 KiB, com os bindings `TIMER_ROOM` (Durable Object), `DB` (`zero3-pro-gestao-db-teste`) e `ASSETS`.
- A trava recusou, como esperado:
  - build sem variáveis;
  - chave `pk_live_`;
  - proxy apontando para `zero3-gestor`;
  - `database_id` da produção;
  - build com `VITE_ZERO3_DEMO=1`.
- As 11 migrações (`0001`–`0011`) foram aplicadas do zero num D1 local, sem erro.
- Testes:
  - Workers 30/30;
  - node 197 aprovados, 1 ignorado e 4 falhas antigas (exportação XLSX chama `python3`, ausente no Windows).
- Prévia local: Lançamentos, Scoreboard, Gráficos, Ocupação, Calendário, Biblioteca e Coach abriram, sem erros no console.

## 4. Configuração do Workers Builds
Caminho no painel da Cloudflare: Workers → `gestorzero3prov1` → Settings → Build.

| Campo | Valor |
|---|---|
| Git repository | `canalytlzt-art/gestorzero3prov1` |
| Branch do build | `feat/zero3-timer` |
| Root directory | `/` (raiz do repositório) |
| Build command | `pnpm run cf:test:build` |
| Deploy command | `pnpm run cf:test:deploy` |
| Deploy de outras branches | desligado |

**Nunca** use `npx wrangler deploy` sem `--config wrangler.test.jsonc` no deploy command. Na pasta do app, sem esse parâmetro, ele usaria o `wrangler.jsonc` da produção. O `cf:test:deploy` já passa o arquivo certo e roda a trava antes.

**Bindings** (vêm do `wrangler.test.jsonc`; não é preciso criar no painel):
- `DB` → D1 `zero3-pro-gestao-db-teste` (`df0caf69-35d2-4648-a90d-0722ed54ce17`);
- `TIMER_ROOM` → Durable Object `TimerRoom` (migração `timer-v1`);
- `ASSETS` → `dist/public`.

**Variáveis do build** (Settings → Build → Variables and secrets), usadas pelo Vite:
- `VITE_CLERK_PUBLISHABLE_KEY` = `pk_test_…` (Clerk *Development*)
- `VITE_CLERK_PROXY_URL` = `https://gestorzero3prov1.<subdominio>.workers.dev/api/__clerk`

**Variáveis e secrets do Worker** (Settings → Variables and Secrets). O usuário digita os valores e marca como *Secret*:
- `CLERK_SECRET_KEY` (`sk_test_…`), `CLERK_JWT_KEY` e `CLERK_ISSUER`;
- `CLERK_AUTHORIZED_PARTIES` = `https://gestorzero3prov1.<subdominio>.workers.dev`;
- `ZERO3_ALLOWED_EMAILS` = os e-mails liberados, separados por vírgula.

`wrangler.test.jsonc` tem `"keep_vars": true`: o deploy **não apaga** as variáveis cadastradas no painel. Os secrets já são sempre preservados.

**Banco:** as migrações rodam dentro do deploy command e só atingem o banco de teste (`df0caf69-…`). São aditivas, e as que já foram aplicadas são puladas.

**Dados reais do Gestor no teste:** opcional, ver `COPIA_DADOS_TESTE.md`.

## 4.1 Clerk Development reutilizável (todas as versões de teste)
Crie **uma** aplicação no Clerk só para desenvolvimento, por exemplo "Zero3 PRO — Desenvolvimento", e use a instância *Development* dela em todas as versões de teste. Ela nunca é usada na produção.

| Onde achar (painel Clerk → Development → API keys) | Vai para | Formato |
|---|---|---|
| Publishable key | `VITE_CLERK_PUBLISHABLE_KEY` (build) | `pk_test_…` |
| Secret key | `CLERK_SECRET_KEY` (secret do Worker) | `sk_test_…` |
| JWT public key (PEM) | `CLERK_JWT_KEY` (secret) | `-----BEGIN PUBLIC KEY-----…` |
| Frontend API URL | `CLERK_ISSUER` | `https://<slug>.clerk.accounts.dev`, só a origem, sem caminho |

- **Mesma instância em tudo:** as 4 chaves precisam vir da mesma instância Development. Misturar com a produção dá `clerk_instance_mismatch` ou `session_invalid`.
- **Nova versão de teste** (outro Worker):
  - reutilize as mesmas 4 chaves;
  - troque só `VITE_CLERK_PROXY_URL` e `CLERK_AUTHORIZED_PARTIES` pela URL do novo Worker. `CLERK_AUTHORIZED_PARTIES` aceita várias origens separadas por vírgula.
- **Usuários (teste, decisão de 2026-12-07): autorização por Clerk User ID**
  - Os usuários são cadastrados manualmente no painel do Clerk Development (Users → Create user), **sem verificação de e-mail**.
  - Cada ID (`user_…`, em Users → usuário) entra em `ZERO3_ALLOWED_USER_IDS`, separados por vírgula.
  - Com essa variável definida:
    - o Worker autoriza pelo ID e não exige e-mail verificado;
    - a sessão continua validada por assinatura, emissor, validade e origem;
    - quem não está na lista recebe 403;
    - um ID mal formado bloqueia todo mundo (`admin_user_ids_invalid`).
  - E-mail não verificado nunca é usado como identidade.
  - Usuários da lista entram como administradores, inclusive no Timer.
  - O perfil de coach por e-mail (Timer → Administração) só vale para quem tem e-mail verificado.
  - A produção não define `ZERO3_ALLOWED_USER_IDS` e mantém a regra antiga: e-mail verificado em `ZERO3_ALLOWED_EMAILS`.
- **Proxy:** o Clerk suporta proxy também em instâncias Development. O Worker atende em `/api/__clerk` e repassa para a Frontend API.
  - Na primeira entrada, confirme que o login conclui.
  - Se o Worker responder `session_invalid` por emissor, confira o `CLERK_ISSUER` com o `iss` do token de sessão. Este ponto só se confirma no login real.
- **A trava de isolamento recusa o build se:**
  - a chave não for `pk_test_`;
  - o proxy não for `https://gestorzero3prov1.<subdominio>.workers.dev/api/__clerk`.

## 5. Depois do primeiro build verde
Abra `https://gestorzero3prov1.<subdominio>.workers.dev` e faça o roteiro do coach (ver `V15_ENTREGA.md` §6):
- login;
- Timer → Administração: criar salas e coaches de teste;
- parear a TV em outra aba ou aparelho;
- testar o comando no celular.

**Alternativa manual, sem Git** (PowerShell, na pasta do app):
1. Rodar o build com as variáveis `VITE_*` e mais `PORT=5173`, `BASE_PATH=/` e `NODE_ENV=production`.
2. Publicar com o wrangler, sempre com `--config wrangler.test.jsonc`.

## 6. Reversão
- **Worker de teste:** `npx wrangler delete --name gestorzero3prov1`. Não afeta a produção.
- **Banco de teste:** `npx wrangler d1 delete zero3-pro-gestao-db-teste`. Apagar só esse nome, nunca `zero3-pro-gestao-db`.
- Os dois comandos de exclusão estão bloqueados pelo guarda do projeto; o usuário roda manualmente.

## 7. Depois, se for para produção (não agora)
Exige plano próprio:
- backup do D1 de produção;
- aplicar `0009`–`0011` na produção;
- adicionar o binding e a migração do Durable Object em `wrangler.jsonc`;
- aprovação específica.
