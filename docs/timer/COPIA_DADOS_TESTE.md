# Cópia dos dados do Gestor oficial para o ambiente de teste (V1.5)

> ⚠️ Exceção à regra do projeto «nunca copiar dados de produção» (CLAUDE.md), **pedida e confirmada pelo usuário** em 2026-12-07; vale só para o D1 de teste `zero3-pro-gestao-db-teste`.
> Os dados copiados são reais (vendas, clientes, check-ins). Quem tiver acesso ao Worker de teste vê esses dados, então mantenha o `ZERO3_ALLOWED_EMAILS` do teste restrito.

## Princípios
- **O banco oficial só é lido.** O único comando que toca `zero3-pro-gestao-db` é `d1 export` (somente leitura). Durante o export o D1 segura as demais requisições; com 2,48 MB isso leva segundos, mas prefira um horário sem uso.
- **Esquema vem das migrações do teste** (`0001`–`0011`). O export é só de dados (`--no-schema`).
- **Só tabelas do Gestor** (`0001`–`0008`):
  - ficam de fora `d1_migrations`, `sqlite_sequence`, `_cf_*` e a transitória `idempotency_keys`;
  - o Timer começa vazio.
- **Sem mesclagem silenciosa:**
  - `INSERT` simples, numa única transação;
  - uma linha duplicada derruba a importação inteira, sem gravar nada;
  - só se importa num banco de teste sem dados do Gestor.
- **Arquivos com dados reais** ficam em `.local/` (ignorado pelo Git) e são apagados ao final.

## Situação verificada (2026-12-07, só metadados)

| Banco | id | Tabelas | Tamanho | Escritas 24 h |
|---|---|---|---|---|
| `zero3-pro-gestao-db` (oficial) | `e2cf36df-…` | 15 | 2,48 MB | 0 |
| `zero3-pro-gestao-db-teste` | `df0caf69-…` | 0 | 12,3 kB | 0 |

São 15 tabelas: as 14 do Gestor (migrações `0001`–`0008`) mais `d1_migrations`. Ou seja, a produção não tem o Timer, o que é coerente com o histórico. O passo 1 abaixo confirma isso.

## Ensaio local (feito, só com dados fictícios)
1. Montado um D1 local "como a produção" (`0001`–`0008`), com linhas fictícias, incluindo textos com `;` e aspas.
2. Feito o export `--no-schema`, aplicado o filtro e montado um D1 local novo com `0001`–`0011`.
3. Resultados:
   - pré-checagem com 0 linhas;
   - importação com contagens idênticas ao export;
   - `foreign_key_check` vazio e 0 órfãos;
   - textos preservados;
   - Timer com 0 linhas;
   - **reimportação recusada** (`UNIQUE constraint failed`), sem gravar nada.

## Procedimento (o usuário executa; o guarda bloqueia `--remote` para o Claude)
Em PowerShell, na pasta `zero3-gestor\artifacts\zero3-pro-vendas`.

**1. Conferir migrações (só leitura):**
```powershell
npx wrangler d1 migrations list DB --remote --config wrangler.jsonc
```
```powershell
npx wrangler d1 migrations list DB --remote --config wrangler.test.jsonc
```
- **Oficial:** espera-se nada pendente até a `0008`. As `0009`–`0011` aparecem como pendentes e **não devem ser aplicadas aqui**.
- **Teste:** as 11 pendentes até o primeiro deploy.

**2. Esquema do teste:** o primeiro `pnpm run cf:test:deploy` (ou o build da Cloudflare) aplica as 11 migrações. Também dá para aplicar só as migrações:
```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.test.jsonc
```

**3. Export da produção (somente leitura):**
```powershell
New-Item -ItemType Directory -Force ..\..\.local\copia-teste | Out-Null
```
```powershell
npx wrangler d1 export zero3-pro-gestao-db --remote --no-schema --output ..\..\.local\copia-teste\export-producao.sql
```

**4. Filtrar e gerar as checagens (local, sem banco):**
```powershell
node ..\..\scripts\d1\copy-prod-to-test.mjs prepare ..\..\.local\copia-teste\export-producao.sql ..\..\.local\copia-teste\import-teste.sql
```
```powershell
node ..\..\scripts\d1\copy-prod-to-test.mjs checks ..\..\.local\copia-teste\checks.sql
```
Anote a tabela de linhas por tabela que o `prepare` imprime. O script recusa um export com esquema, com tabela desconhecida ou com `INSERT OR`.

**5. Pré-checagem do teste:** todas as contagens do Gestor precisam ser 0.
```powershell
npx wrangler d1 execute DB --remote --config wrangler.test.jsonc --file ..\..\.local\copia-teste\checks.sql
```

**6. Importar no teste** (o `--config wrangler.test.jsonc` garante o banco `df0caf69-…`):
```powershell
npx wrangler d1 execute DB --remote --config wrangler.test.jsonc --file ..\..\.local\copia-teste\import-teste.sql
```

**7. Validar:** rode de novo o comando do passo 5. Confira:
- contagens iguais às do passo 4;
- `foreign_key_check` vazio;
- órfãos = 0;
- `timer_classes` = 0.

**8. Apagar os arquivos com dados reais:**
```powershell
Remove-Item -Recurse -Force ..\..\.local\copia-teste
```

## Duplicidades e reexecução
- O banco de teste precisa estar sem dados do Gestor (passo 5). Se já tiver, a importação falha inteira e nada é gravado.
- Para **ressincronizar**, recrie o banco de teste e repita do passo 2:
  - excluir e recriar `zero3-pro-gestao-db-teste`;
  - atualizar o `database_id` no `wrangler.test.jsonc`;
  - a exclusão é feita pelo usuário (o guarda bloqueia).
- `created_by`, `updated_by` e `actor_id` guardam os ids de usuário do Clerk de produção. Eles são só histórico, sem chave estrangeira; o acesso ao Gestor é pelo e-mail (`ZERO3_ALLOWED_EMAILS`), então nada quebra no teste.

## Reversão
O banco oficial não é alterado em nenhum passo. Para descartar a cópia, recrie o banco de teste (ver acima).
