import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyClock, brasiliaTime, compileTimeline, initialClock, paginateDescription, position, programContentSchema, tvPanel, type ClockState, type Segment } from "./index";

const T0 = Date.UTC(2026, 11, 8, 21, 0, 0); // 18:00:00 em Brasília
const S = 1000;
let n = 0;
const prog = (timer: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  compileTimeline(programContentSchema.parse({ blocks: [{ id: `b${++n}`, category: "wod", timer, ...extra }] }));
function run(segs: Segment[], steps: Array<[number, Parameters<typeof applyClock>[2]]>): ClockState {
  let clock = initialClock();
  for (const [at, cmd] of steps) {
    const r = applyClock(segs, clock, cmd, at);
    assert.equal(r.ok, true);
    clock = r.state;
  }
  return clock;
}

describe("painel de tempo da TV (V1.5)", () => {
  it("sem sessão: relógio de Brasília com segundos", () => {
    assert.equal(brasiliaTime(T0 + 7 * S), "18:00:07");
    const p = tvPanel(null, T0 + 7 * S);
    assert.equal(p.mode, "clock");
    assert.equal(p.value, "18:00:07");
  });

  it("preparação de 10 s: 'Começa em' com pulso; depois AMRAP regressivo", () => {
    const segs = prog({ format: "amrap", durationSec: 600 });
    const clock = run(segs, [[T0, { action: "start" }]]);
    const prep = tvPanel(position(segs, clock, T0 + 3 * S), T0 + 3 * S);
    assert.equal(prep.mode, "prep");
    assert.equal(prep.heading, "Começa em");
    assert.equal(prep.value, "0:07");
    assert.equal(prep.pulse, true);
    const amrap = tvPanel(position(segs, clock, T0 + 70 * S), T0 + 70 * S);
    assert.equal(amrap.mode, "amrap");
    assert.equal(amrap.value, "9:00");
    assert.equal(amrap.direction, "down");
    assert.equal(amrap.pulse, false);
  });

  it("EMOM mostra intervalo atual/total; Tabata trabalho/descanso e rodada", () => {
    const emom = prog({ format: "emom", intervalSec: 60, intervals: 10, labels: [] }, { prepSec: 0 });
    const c1 = run(emom, [[T0, { action: "start" }]]);
    const p1 = tvPanel(position(emom, c1, T0 + 125 * S), T0 + 125 * S);
    assert.equal(p1.mode, "emom");
    assert.equal(p1.detail, "Intervalo 3/10");

    const tabata = prog({ format: "tabata", workSec: 20, restSec: 10, rounds: 8 }, { prepSec: 0 });
    const c2 = run(tabata, [[T0, { action: "start" }]]);
    const work = tvPanel(position(tabata, c2, T0 + 35 * S), T0 + 35 * S);
    assert.equal(work.heading, "Trabalho");
    assert.equal(work.detail, "Rodada 2/8");
    const rest = tvPanel(position(tabata, c2, T0 + 52 * S), T0 + 52 * S);
    assert.equal(rest.heading, "Descanso");
  });

  it("For Time progressivo com limite; pausado congela o valor", () => {
    const segs = prog({ format: "for_time", capSec: 720 }, { prepSec: 0 });
    const clock = run(segs, [[T0, { action: "start" }], [T0 + 65 * S, { action: "pause" }]]);
    const p = tvPanel(position(segs, clock, T0 + 300 * S), T0 + 300 * S);
    assert.equal(p.mode, "paused");
    assert.equal(p.heading, "Pausado");
    assert.equal(p.value, "1:05");
    assert.match(p.detail ?? "", /For Time · Limite 12:00/);
    assert.equal(p.direction, "up");
  });

  it("etapa livre (sem cronômetro) mostra o relógio de Brasília", () => {
    const segs = prog({ format: "none" });
    const clock = run(segs, [[T0, { action: "start" }]]);
    const p = tvPanel(position(segs, clock, T0 + 42 * S), T0 + 42 * S);
    assert.equal(p.mode, "clock");
    assert.equal(p.value, "18:00:42");
  });

  it("descrição longa é paginada sem perder texto", () => {
    const text = Array.from({ length: 14 }, (_, i) => `Linha ${i + 1} com movimento`).join("\n");
    const pages = paginateDescription(text, 6, 40);
    assert.equal(pages.length, 3);
    assert.equal(pages.join("\n").split("\n").length, 14);
    const long = paginateDescription("palavra ".repeat(30).trim(), 10, 20);
    assert.ok(long[0].split("\n").every((l) => l.length <= 20));
  });
});
