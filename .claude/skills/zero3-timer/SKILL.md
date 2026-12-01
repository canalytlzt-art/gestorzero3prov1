---
name: zero3-timer
description: Use ao alterar regras esportivas, formatos de cronômetro (AMRAP, For Time, EMOM, Tabata, intervalos, strength, MIX), máquina de estados, avisos sonoros, sincronização TV/celular ou o interpretador de WOD do Zero3 PRO Timer.
---

# Zero3 PRO Timer — motor e sincronização

Código: `lib/timer-engine/src/` (testes em `engine.test.ts`).

## Conceitos (não misturar)
Programação diária (base) · Instância de aula (execução por horário, adaptação própria) · Sessão ativa (snapshot congelado no Durable Object) · Modelo de biblioteca (só quando salvo explicitamente).

## Regras do motor
- Tempo é **função pura** `position(timeline, clock, agora)`; nunca decrementar contadores nem usar `setInterval` como fonte de tempo.
- Âncoras em ms do servidor; cliente usa `ServerClock` (offset NTP + `performance.now()`).
- Preparação padrão 10 s, não soma ao tempo esportivo (salvo `prepCountsAsSport`).
- Estados: waiting, running, paused, finished, cancelled; fases derivadas: preparing, resting, transition.
- Transições inválidas retornam `invalid_transition` sem alterar o estado; comandos duplicados (`commandId`) não reaplicam; `expectedVersion` evita conflitos; `expectSegment` impede pular etapa errada.
- Ajuste de tempo abaixo do já transcorrido encerra a etapa agora (`clamped_to_elapsed`).
- Rounds de AMRAP são marcados manualmente; nunca inferidos.
- Avisos: `dueCues(from=agora)` nunca retorna avisos passados; `CueDeduper` evita repetição. Um único dispositivo principal toca o som (TV).
- Parser de WOD preserva o texto original e só define tempos/cargas que aparecem no texto; inferências vão para `notes`.

## Ao adicionar um formato
1. `timerConfigSchema` (model.ts) com limites. 2. `coreSegments` (timeline.ts). 3. `estimateBlockSec`. 4. `timerSummary` (UI) e `TimerConfigEditor`. 5. Testes com relógio controlado (sem esperas reais).
