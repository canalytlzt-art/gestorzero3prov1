# C — Mascote 03 Corte ciano

Branch local `canalytlzt-art/feat-timer-avatares-corte`, base `f98cb1b`, checkout `darter/gestorzero3prov1` ligado a `orca/projects/gestorzero3prov1`.

- `d94abed feat(mascote): animar as 14 poses Corte ciano e sincronizar o 03 com o relógio` inclui os 14 SVGs agora em `src/features/mascote/poses/` e o componente, estilos, prévia, adaptador e testes de `src/features/mascote/`.
- `494e380 feat(gestor): montar o 03 nas metas, no check-in e no Scoreboard` altera `src/App.tsx`, `src/components/gestor-home-summary.tsx` e `src/components/occupancy-management.tsx`. Caminhos relativos a `artifacts/zero3-pro-vendas`.

- `d8ecaab` corrige o gatilho de lotação, retira a montagem de conquistas sem fonte e move as 14 poses para os fontes do componente. O build contém o mascote inline, sem arquivos SVG duplicados nem o listener de `z3:conquista`.

## Comportamento

As poses derivam de Bonecos/v2-ciano/Estados. Os originais ficaram intactos. O 03 usa curvas, o número da contagem permanece em texto e as cores vêm dos tokens. O SVG decorativo acompanha as mensagens do Gestor. As animações CSS só rodam com `no-preference`.

Lançamentos compara centavos no mesmo mês e alvo. O alvo aparece na passagem de abaixo para pelo menos 100% enquanto o resumo está montado. Check-in anima após salvar presenças iguais ou superiores à capacidade, exceto edição já lotada ou percentual legado. Falha no formulário e consulta com erro, vazia ou demorando mais de 300 ms no Scoreboard têm poses próprias.

**Pendência de dados.** A segunda verificação encontrou somente totais e agrupamentos por produto, mês, dia e semana em `lib/api-spec/openapi.yaml` (SalesScoreboard). Em `src/worker/sales.ts`, getScoreboard ordena os produtos por nome via localeCompare. Em `src/lib/sales-utils.ts`, getSalesGoalComparison compara receita líquida e alvo. Nenhum desses resultados identifica recorde pessoal ou posição anterior e atual de uma pessoa. As migrações e os tipos da API também não definem esses eventos. Por isso não há produtor automático de PR ou subida de posição nesta entrega. Vincular a uma fonte de conquistas confirmadas quando existir, com ID de evento e estado. O componente ConquistaScoreboard foi preservado e desmontado. Na prévia, disparar os dois eventos em /scoreboard não exibiu mensagens. A galeria continua disponível para revisar as poses de PR e ranking.

## Testes pela interface do Gestor

Commit `a02e09a` com o teste `src/features/mascote/gatilhos.e2e.cjs` e duas capturas. Os dois fluxos passaram em Chrome headless com perfil temporário e SQLite em memória. O teste preenche os formulários, espera a atualização das consultas e verifica os SVGs. Não dispara eventos artificiais de conquista nesses fluxos.

1. [Meta atingida](C-meta.png). Com saldo inicial de R$ 11.492,20 e alvo de R$ 22.000,00, uma venda de R$ 10.507,79 deixou R$ 0,01 pendente. A tela já arredondava para 100,0%, mas o 03 permaneceu oculto. Uma segunda venda de R$ 0,01 ativou o alvo. Recarregar a página não repetiu a conquista.
2. [Aula lotada](C-lotado.png). A criação da Turma Corte 03 com 17/18 não ativou o sinal. A edição para 18/18 mostrou a barra e a mensagem de lotação. Uma alteração posterior só no nome, mantendo 18/18, não repetiu a conquista. O teste também baixou a turma para 17 e confirmou o sinal ao passar diretamente para 19/18. A edição de 19 para 20 não repetiu o sinal. A criação de outra turma já com 20/18 exibiu o mascote.

Para repetir, inicie uma prévia nova na raiz com `node scripts/dev/timer-demo.mjs 5197`. Em outro PowerShell na raiz, use Chrome instalado e Playwright isolado do repositório. O teste exige a faixa de dados fictícios antes de preencher cada página e regrava os dois prints.

```powershell
$tools = Join-Path $env:TEMP 'zero3-mascote-e2e'
npm.cmd install --prefix $tools --no-save playwright-core@1.66.1
$env:NODE_PATH = Join-Path $tools 'node_modules'
node artifacts/zero3-pro-vendas/src/features/mascote/gatilhos.e2e.cjs 5197
```

## Patch sugerido para o integrador do Timer/TV

Revalidado no checkout desta branch, sem aplicação. Em `src/features/timer/pages/tv-page.tsx`, acrescente o import e insira o segundo trecho como primeiro filho do fragmento de `overlay={<>…</>}` passado a TvStage, antes de NoticeOverlay. Preserve os demais filhos e os textos de fase. O teste de prioridade precisa estar nesta página porque o fragmento existe inclusive sem avisos.

```tsx
import { MascoteTimer } from '@/features/mascote/timer'
```

```tsx
{pos && !warningShown && !avatars.active && !campaigns.active && !activeNotice && (
  <div className="pointer-events-none absolute right-[3vw] top-[12vh] w-[min(9vh,7vw)]">
    <MascoteTimer pos={pos} />
  </div>
)}
```

No painel do coach use o mesmo import e `{pos && <MascoteTimer pos={pos} />}` junto ao rótulo da fase. O adaptador recebe ClockPosition do motor. Preparação acima de 3 s alterna braços, depois usa o teto dos segundos restantes. Descanso e pausa manual são distintos. A bandeira ocupa os primeiros 900 ms de trabalho da última rodada numerada. O visto fica até sair da fase final. Validar canto, duração percebida e leitura a 5 m após integração. Nenhuma alteração no Timer, no motor ou nos avatares.

## Verificado localmente

| Verificação | Referência informada | Resultado |
|---|---|---|
| Typecheck e build Vite do Gestor | — | passaram |
| Mascote | — | 17/17 |
| Motor e acesso | 108/108 | 108/108 |
| Worker local | 44/44 | 44/44 na nova rodada |
| npm run test | 258 passaram, 4 falhas, 1 pulado | mesmos números, quatro exportações XLSX sem python3 no Windows |

Para os testes novos, na pasta do app em PowerShell, use `$env:PORT='5197'` e `./node_modules/.bin/vitest.cmd run --config vite.config.ts src/features/mascote/mascote.test.ts`. O SVG inline foi verificado no Chrome. O build registra avisos de mapas de origem em select e label e pacotes acima de 500 kB.

Na raiz execute `node scripts/dev/timer-demo.mjs 5197`. Chrome headless isolado mostrou 14 SVGs em cada prévia do Gestor. O primeiro ponto de carregamento usa o token ciano e opacidade mínima de 65%. O contraste estimado no centro do ponto sobre grafite passou de 1,49 para 4,06 no instante mais apagado, com base nos valores dos tokens.

- [Card branco, movimento reduzido, zero animações](C-card.png) em `/?mascote=card`.
- [Fundo grafite, movimento habilitado](C-tv.png) em `/?mascote=tv`.

As capturas mostram a galeria de desenvolvimento. Faltam ligar a origem dos eventos de conquista e testar o patch em TV física. Sem Cloudflare ou Clerk reais, deploy ou dados de produção.
