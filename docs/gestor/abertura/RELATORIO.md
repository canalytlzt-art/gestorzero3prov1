# Abertura do Gestor Zero3 PRO — relatório

**Contexto**
- Data: 08/12/2026.
- Branch `feat/zero3-timer`, commit `4ad197c`, publicado no remoto `teste`.
- Worker de teste `gestorzero3prov1`: https://gestorzero3prov1.canalytlzt.workers.dev.
- Produção não foi alterada.

**Não foram alterados:** Clerk, regras de acesso, API, D1 e o fluxo de vendas.

## O que mudou

| Área | Arquivo | Mudança |
|---|---|---|
| Landing pública | `src/components/landing-hero.tsx`, `src/styles/abertura.css`, `public/brand/zero3-pro-abertura.webp` | Arte de fundo e logo oficial branco-azul. Título "Gestor Zero3 PRO" e o subtítulo pedido. CTA "Entrar no Gestor" levando ao login Clerk (`/sign-in`) e aviso "Acesso somente para convidados". Tokens da marca (`--z3-graphite`, `--z3-cyan`, `--z3-purple`); o branco gelo #E9E9ED é usado no texto. |
| Abertura | Mesmos arquivos | Faixa de chama azul com brasas que "queima" uma camada grafite em ~900 ms (máscara CSS + SVG). Detalhes abaixo. |
| Home autenticada | `src/components/gestor-home-summary.tsx`, `src/App.tsx` | Acima dos Lançamentos: resumo do mês, meta e progresso, últimas 5 vendas ativas e atalhos para Lançamentos e Scoreboard. Detalhes abaixo. |
| Prévia local | `dev/clerk-shim.tsx` | `?visitante=1` simula visitante sem sessão; `?visitante=0` volta ao usuário fictício. Só existe em desenvolvimento. |

**Abertura**
- Roda só na primeira visita da sessão (`sessionStorage`) e só depois que a arte carrega.
- A camada tem `pointer-events: none`: não bloqueia clique, rolagem nem foco.
- Sem som e sem clarão.
- Com `prefers-reduced-motion`, se a imagem falhar ou se a arte demorar mais de 1,5 s, mostra direto a versão final.

**Home autenticada**
- Usa as mesmas rotas e o mesmo cache do Scoreboard: `useGetSalesScoreboard` do mês, `useGetSalesGoals` e `useGetSalesHistory`.
- Sem meta cadastrada, mostra "Meta do mês não cadastrada" em vez de um número.
- Coaches com acesso só ao Timer não veem este painel.

**Mudança de destino do CTA:** o botão antigo, "Acessar o Zero3 PRO", ia para `/sign-up`. O novo, "Entrar no Gestor", vai para `/sign-in`. A tela de login mantém o link "Registre-se" para convidados criarem a conta, e o acesso continua dependendo da allowlist.

## Verificação

| Item | Local (prévia) | Teste publicado |
|---|---|---|
| Animação na 1ª visita, removida ao fim (~0,9 s) | OK | OK |
| Botão clicável durante a animação (`pointer-events: none`) | OK | OK |
| Não repete ao recarregar nem ao voltar pelo histórico | OK | OK |
| Movimento reduzido: versão final estática | OK | OK |
| Imagem bloqueada: texto e botão funcionam, sem animação | OK | OK |
| Teclado: logo → Entrar → Entrar no Gestor, com foco visível; Enter leva a `/sign-in` | OK | OK |
| Celular 390 px: sem rolagem horizontal, CTA visível | OK | OK |
| Landing sem dados privados | OK | OK (ver nota) |
| Login de convidado (Clerk, com link "Registre-se") | — | OK (`teste/login-convidado.png`) |
| Home autenticada: resumo, meta, últimas vendas | OK (dados fictícios) | **Não verificado** |
| Atalhos Lançamentos (âncora) e Scoreboard (rota) | OK | **Não verificado** |

**Landing sem dados privados:**
- Nenhuma requisição à API do Gestor e nenhum valor, R$ ou % na página.
- No teste publicado, as únicas chamadas `/api/` são do proxy Clerk (`/api/__clerk/...`: scripts e sessão).

**Home autenticada no teste publicado:** não foi verificada porque não há sessão Clerk no navegador de teste. Basta entrar com um ID em `ZERO3_ALLOWED_USER_IDS`.

**Testes:**
- Typecheck limpo.
- Worker: 38/38.
- Node: 248 passaram. As 4 falhas são as exportações XLSX via `python3`, já conhecidas.
- Build de produção sem erros. O `index` passou de 1.547,6 para 1.555,2 kB (+7,6 kB). A arte (webp de 100,8 kB) não entra no bundle.

**Evidências** (em `evidencias/`):
- `comparativo-antes-depois.png`: resumo visual;
- `antes-*` e `depois-*`: desktop e celular;
- `depois-abertura-quadro-*`: quadros pausados da animação;
- `depois-landing-movimento-reduzido.png`, `depois-landing-sem-imagem.png`, `depois-landing-foco-teclado.png`;
- `teste/`: capturas do app publicado;
- `validacao-*.json`: resultados das verificações.

**Observação:** no publicado, durante o carregamento do Clerk (~1–2 s), a página mostra "Preparando seu espaço…" antes da landing. Esse comportamento já existia e não foi alterado. Um Tab pressionado nesse intervalo volta ao início.

## Reverter

```powershell
git revert 4ad197c
```

```powershell
git push teste feat/zero3-timer
```
