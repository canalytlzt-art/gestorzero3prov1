# C — Mascote 03 Corte ciano

Branch local `canalytlzt-art/feat-timer-avatares-corte`, base `f98cb1b`, checkout `darter/gestorzero3prov1` ligado a `orca/projects/gestorzero3prov1`.

- `d94abed feat(mascote): animar as 14 poses Corte ciano e sincronizar o 03 com o relógio` inclui os 14 SVGs de `public/mascote/` e o componente, estilos, prévia, adaptador e testes de `src/features/mascote/`.
- `494e380 feat(gestor): montar o 03 nas metas, no check-in e no Scoreboard` altera `src/App.tsx`, `src/components/gestor-home-summary.tsx` e `src/components/occupancy-management.tsx`. Caminhos relativos a `artifacts/zero3-pro-vendas`.

## Comportamento

As poses derivam de Bonecos/v2-ciano/Estados. Os originais ficaram intactos. O 03 usa curvas, o número da contagem permanece em texto e as cores vêm dos tokens. O SVG decorativo acompanha as mensagens do Gestor. As animações CSS só rodam com `no-preference`.

Lançamentos compara centavos no mesmo mês e alvo. O alvo aparece na passagem de abaixo para pelo menos 100% enquanto o resumo está montado. Check-in anima após salvar contagens iguais de presenças e vagas, exceto edição já lotada ou percentual legado. Falha no formulário e consulta com erro, vazia ou demorando mais de 300 ms no Scoreboard têm poses próprias.

**Pendência de dados.** O Scoreboard desta base não fornece PR nem classificação. O ponto de montagem escuta eventos confirmados e mostra a mensagem por quatro segundos, tempo de exposição escolhido para a prévia. Nenhuma regra de recorde foi inferida. Para reproduzir em /scoreboard com dados fictícios, execute uma linha por vez.

```js
window.dispatchEvent(new CustomEvent('z3:conquista', {detail:{id:'teste-1',estado:'pr'}}))
window.dispatchEvent(new CustomEvent('z3:conquista', {detail:{id:'teste-2',estado:'ranking'}}))
```

## Patch sugerido para o integrador do Timer/TV

Em `src/features/timer/pages/tv-page.tsx`, acrescente o import e insira o segundo trecho como primeiro filho do fragmento de `overlay={<>…</>}` passado a TvStage, antes de NoticeOverlay. Preserve os demais filhos e os textos de fase. O teste de prioridade precisa estar nesta página porque o fragmento existe inclusive sem avisos.

```tsx
import { MascoteTimer } from '@/features/mascote/timer'
```

```tsx
{pos && !avatars.active && !campaigns.active && !activeNotice && (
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
| Worker local | 44/44 | 44/44 na repetição, primeiro teste de persistência excedeu 5 s na execução concorrente |
| npm run test | 258 passaram, 4 falhas, 1 pulado | mesmos números, quatro exportações XLSX sem python3 no Windows |

Para os testes novos, na pasta do app em PowerShell, use `$env:PORT='5197'` e `./node_modules/.bin/vitest.cmd run --config vite.config.ts src/features/mascote/mascote.test.ts`. Vite em desenvolvimento avisa sobre importação de public com ?raw. O SVG inline foi verificado no Chrome. O build registra avisos de mapas de origem em select e label e pacotes acima de 500 kB.

Na raiz execute `node scripts/dev/timer-demo.mjs 5197`. Chrome headless isolado mostrou 14 SVGs em cada prévia do Gestor. O Scoreboard exibiu as duas mensagens com eventos simulados.

- [Card branco, movimento reduzido, zero animações](C-card.png) em `/?mascote=card`.
- [Fundo grafite, movimento habilitado](C-tv.png) em `/?mascote=tv`.

As capturas mostram a galeria de desenvolvimento. Faltam validar a travessia da meta e a última vaga de ponta a ponta, ligar a origem dos eventos de conquista e testar o patch em TV física. Sem Cloudflare ou Clerk reais, deploy ou dados de produção.
