# Avisos da TV com Gabriel Lorenzetti e Guilherme Caixalto — relatório de teste

Branch `feat/zero3-timer`, somente ambiente de testes. Produção, D1 de produção, Clerk, login, permissões e regras de aula não foram alterados.

## O que foi entregue

| Commit | Conteúdo |
|---|---|
| `4b4148a` | Motor puro (`lib/timer-engine/src/avatar-notices.ts`): catálogo de quadros, elenco solo/dupla, presets, fallback, texto ≤ 85 sanitizado, recorrência em Brasília, janelas por fase da aula, adiamento na contagem crítica, fila deduplicada. 10 testes. |
| `0f8e406` | Migration **0015** aditiva (3 tabelas novas), store, rotas admin (`settings.manage`) e de TV, flag `timer_settings.avatar_notices`, registro. Teste de integração no workerd com cookie real de TV pareada. |
| `e80c4ba` | Painel **Administração → Avisos da TV** (lazy, só Gestor) + backends HTTP e demonstração. |
| `ead2046` | Overlay na TV (lazy, só CSS) com animações e fallbacks. |

**Fora do commit até a autorização de imagem e marca:** os 12 recortes em `artifacts/zero3-pro-vendas/public/avatars/` e as capturas em `docs/timer/avatares/evidencias/` (mostram as duas pessoas). Sem esses arquivos publicados, a TV de teste exibe o aviso **só em texto** (fallback automático, registrado como "falhou: imagem indisponível").

### O que é e o que não é o avatar
- São **quadros 2D (PNG→WebP)** recortados das pranchas `05-mapa-de-poses.png` (Gabriel) e `02-mapa-de-poses.png` (Guilherme), com borda suavizada. **Não há rig nem GLB**: nenhum modelo 3D foi gerado nem habilitado.
- O fundo das pranchas é escuro (não transparente); funciona sobre o grafite da TV, não sobre fundo claro.
- Combinações que existem: camiseta em pé (atenção, acenar, apontar ao lado); moletom sentado (neutro, apontar para baixo) e moletom em pé (comemorar). "Olhar o parceiro" e "acenar com a cabeça" reaproveitam o quadro de atenção com movimento leve. O resto cai para o neutro do **mesmo** avatar e figurino; nunca troca de pessoa.
- "Sentado no aviso" fica encostado na borda do card (sobreposição de 5%), não literalmente sobre ele.

## Gate de auditoria

| Item | Resultado | Evidência |
|---|---|---|
| Typecheck (workspace inteiro) | PASSOU | `pnpm run typecheck` |
| Testes do motor (novos) | PASSOU — 10/10 | `avatar-notices.test.ts` |
| Testes Node (suíte do app) | PASSOU — 258 ok; 4 falhas pré-existentes de XLSX/python3 | `pnpm run test` (263) |
| Testes Workers (D1 + DO locais) | PASSOU — 9 arquivos / 39 testes | `vitest` incl. `timer-avatars.workers.test.ts` |
| Build de produção | PASSOU — overlay 3,5 kB + CSS 4,3 kB, painel 17,8 kB, todos lazy | `vite build` |
| Flag desligada por padrão; desligar some da TV na hora | PASSOU | teste de integração |
| Perfil errado (coach) não administra nem liga a flag | PASSOU — 403 | teste de integração |
| Destino errado (outra sala/outra TV) não recebe nem confirma | PASSOU — 404 | teste de integração |
| Duplicado: "exibido" único por aviso+ocorrência+TV (retry/reload) | PASSOU — 2º registro ignorado (índice único) | teste de integração + capturas (2ª exibição bloqueada) |
| Enviar agora: exige flag e confirmação; replay cria nova ocorrência | PASSOU | teste de integração |
| Pausar / encerrar / editar encerrado / revisão concorrente | PASSOU — 409 sem sobrescrita | teste de integração |
| Texto escapado (`<script>`, `<b>`, bidi) | PASSOU — renderizado literal, bidi removido | teste + `1080-gabriel.png` |
| Registro sem token, com ator (usuário/TV) | PASSOU | teste de integração |
| Solo Gabriel / solo Guilherme / dupla | PASSOU (demo local) | `1080-gabriel.png`, `1080-guilherme.png`, `1080-dupla-6000ms.png` |
| 720p / 1080p / 4K (DPR 2) | PASSOU (demo local) | `720-dupla.png`, `4k-dupla.png` |
| Tela Livre × aula ativa (só janela permitida aparece) | PASSOU | `aula-rodando-1080-7000ms.png` (o aviso "Só Tela Livre" não aparece) |
| Cronômetro rodando × pausado | PASSOU — cronômetro segue contando; aviso não mexe no relógio | `aula-rodando…`, `aula-pausada-1080.png` |
| Contagem crítica (últimos 10 s): comum espera, alta passa | PASSOU | `aula-critica-1080.png`, `aula-critica-alta-1080.png` |
| Recorte: dígitos, barra, chip da etapa e progresso visíveis | PASSOU após ajuste (modo compacto acima do rodapé) | `aula-rodando-1080-7000ms.png` |
| Asset ausente | PASSOU — avatar some, texto fica, registro "falhou" | `sem-imagem.png` |
| Sem GPU | PASSOU — Chrome headless `--disable-gpu`; não há WebGL | todas as capturas |
| Reduzir movimento | PASSOU — 0 animações no overlay | `reduced-dupla.png` |
| Aba oculta | PASSOU — animações pausadas e **sem** "exibido" enquanto oculta | painel do navegador (aba em segundo plano) |
| Tela estreita (640 px) | PASSOU — só texto | `estreita-640.png` |
| Troca de etapa (gatilho por etapa) | NÃO TESTADO — a janela é por fase (preparação/durante/pós); não há gatilho por etapa específica | — |
| Duas TVs reais + admin com a aba fechada + refresh/reconexão no Worker de teste | NÃO TESTADO — precisa de TVs pareadas e sessão Clerk; o caminho do servidor foi coberto no workerd com 2 dispositivos | — |
| Painel e TV no Worker publicado | NÃO TESTADO — sem sessão Clerk nesta máquina | — |
| Carga | NÃO MEDIDO em campo. Estimativa: 1 GET a cada 15 s por TV com a flag ligada (1 consulta D1 da flag + até 3 com a flag ligada); com a flag desligada, 1 GET leve que só lê a flag. Overlay sem loop de render. | — |

**Sem afirmação de 100%:** os resultados acima vêm de testes locais (workerd, demo) e capturas; o comportamento em TVs reais na academia não foi observado.

## Rollback
1. **Imediato:** Administração → Avisos da TV → **Desligar** (ou `PUT /api/timer/avatar-notices/flag {"enabled":false}`). A TV some com o aviso na próxima consulta (≤ 15 s); nenhuma outra tela muda.
2. **Código:** reverter os 4 commits acima. As tabelas da 0015 podem ficar (ignoradas) ou ser removidas com `DROP TABLE`.

## Pendências que dependem de você
- Confirmar **autorização de uso de imagem** de Gabriel Lorenzetti e Guilherme Caixalto e **uso das marcas** visíveis (logo Zero3 PRO na roupa; tênis com marca de terceiros nas pranchas) antes de publicar os recortes no ambiente de teste.
- Produção: fora do escopo; exige autorização separada.

## Atualização: imagens publicadas no teste e coreografia 2D
- Em 08/12/2026 o responsável pelo app pediu no chat para integrar os personagens e enviar tudo ao teste. Isso foi tomado como autorização de imagem e marca **somente para o ambiente de teste**. Produção depende de autorização separada.
- Publicados: só os 12 quadros recortados (`public/avatars/*`, 6 por personagem). As fotos e pranchas de origem não foram publicadas nem usadas para voz.
- Animação: coreografia 2D por troca de quadros (não é rig 3D nem GLB).
  - Em pé: entra rolando pelo lado, acena, aponta o aviso (só quem está à esquerda, porque nada é espelhado), acena de novo na despedida.
  - Sentado: cai sobre o aviso, aponta para baixo, olha para o parceiro e levanta para comemorar no fim.
  - "Reduzir movimento": um quadro fixo, sem coreografia.
- Evidência local (demo, 1920×1080, aviso de 6 s): entrada, aceno/aponta, olhar e despedida. O texto não é coberto e o cronômetro fica livre.
