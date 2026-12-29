import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyClock, compileTimeline, currentLoadIndex, displaySettingsSchema, emomRoundCount, formatLoadSequence, initialClock, loadStepSummary, parseLoadSequence,
  position, programContentSchema, roundNav, stepColorProgress, stepRemainingMs, tvBackgroundMix, type ClockState, type Segment,
} from "./index";

const T0 = Date.UTC(2026, 11, 28, 21, 0, 0);
const S = 1000;
let n = 0;
const content = (timer: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  programContentSchema.parse({ blocks: [{ id: `v7-${++n}`, category: "wod", timer, prepSec: 0, ...extra }] });
function run(segs: Segment[], steps: Array<[number, Parameters<typeof applyClock>[2]]>): ClockState {
  let clock = initialClock();
  for (const [at, cmd] of steps) {
    const r = applyClock(segs, clock, cmd, at);
    assert.equal(r.ok, true);
    clock = r.state;
  }
  return clock;
}

describe("TV V7 — cor progressiva pela etapa", () => {
  it("EMOM 8×2 min: o fundo segue o bloco inteiro e não volta ao azul a cada rodada", () => {
    const segs = compileTimeline(content({ format: "emom", intervalSec: 120, intervals: 8, labels: [] }));
    const clock = run(segs, [[T0, { action: "start" }]]);
    const at = (sec: number) => stepColorProgress(segs, position(segs, clock, T0 + sec * S));
    assert.equal(at(0), 0);
    assert.equal(at(240), 0.25); // início da rodada 3: não volta para 0
    assert.equal(at(480), 0.5);
    assert.ok(Math.abs(at(959)! - 959 / 960) < 1e-9);
    assert.equal(stepRemainingMs(segs, position(segs, clock, T0 + 480 * S)), 480 * S);
  });

  it("For Time com cap: decorrido/cap; sem cap: neutro (sem inventar porcentagem)", () => {
    const capped = compileTimeline(content({ format: "for_time", capSec: 600 }));
    const c1 = run(capped, [[T0, { action: "start" }]]);
    assert.equal(stepColorProgress(capped, position(capped, c1, T0 + 150 * S)), 0.25);
    const open = compileTimeline(content({ format: "for_time", capSec: null }));
    const c2 = run(open, [[T0, { action: "start" }]]);
    assert.equal(stepColorProgress(open, position(open, c2, T0 + 150 * S)), null);
    assert.equal(stepRemainingMs(open, position(open, c2, T0 + 150 * S)), null);
  });

  it("pausa congela; aguardando, etapa sem tempo e sem sessão ficam neutros", () => {
    const segs = compileTimeline(content({ format: "amrap", durationSec: 600 }));
    const paused = run(segs, [[T0, { action: "start" }], [T0 + 300 * S, { action: "pause" }]]);
    assert.equal(stepColorProgress(segs, position(segs, paused, T0 + 300 * S)), 0.5);
    assert.equal(stepColorProgress(segs, position(segs, paused, T0 + 500 * S)), 0.5);
    assert.equal(stepColorProgress(segs, position(segs, initialClock(), T0)), null);
    assert.equal(stepColorProgress(segs, null), null);
    const briefing = compileTimeline(content({ format: "none" }, { category: "briefing" }));
    const cb = run(briefing, [[T0, { action: "start" }]]);
    assert.equal(stepColorProgress(briefing, position(briefing, cb, T0 + 10 * S)), null);
  });

  it("mistura: roxo começa azul e termina roxo; azul inverte; cinza não mistura", () => {
    assert.deepEqual(tvBackgroundMix("roxo", 0), { blue: 1, purple: 0 });
    assert.deepEqual(tvBackgroundMix("roxo", 1), { blue: 0, purple: 1 });
    assert.deepEqual(tvBackgroundMix("azul", 0.25), { blue: 0.25, purple: 0.75 });
    assert.equal(tvBackgroundMix("cinza", 0.5), null);
    assert.equal(tvBackgroundMix("roxo", null), null);
    assert.equal(displaySettingsSchema.parse({}).colorFlow, "roxo");
    assert.equal(displaySettingsSchema.safeParse({ colorFlow: "verde" }).success, false);
  });
});

describe("TV V7 — sequência de cargas por %", () => {
  it("lê os formatos comuns e ignora o que não entende", () => {
    assert.deepEqual(parseLoadSequence("50%x2, 60%x2; 70% 2 reps\n75 x 3, 80%, lixo, 85%-1"), [
      { percent: 50, reps: "2" }, { percent: 60, reps: "2" }, { percent: 70, reps: "2" }, { percent: 75, reps: "3" }, { percent: 80, reps: "" }, { percent: 85, reps: "1" },
    ]);
    assert.deepEqual(parseLoadSequence("72.5% x 2"), [{ percent: 72.5, reps: "2" }]);
    assert.equal(formatLoadSequence([{ percent: 50, reps: "2" }, { percent: 60, reps: "" }]), "50% x2, 60%");
    assert.equal(parseLoadSequence(Array.from({ length: 40 }, () => "50%").join(",")).length, 30);
  });

  it("modelo antigo sem a sequência continua válido; cartão em destaque = rodada atual", () => {
    const old = programContentSchema.parse({ blocks: [{ id: "x", category: "tecnica", timer: { format: "emom", intervalSec: 120, intervals: 8, labels: [] }, prepSec: 0 }] });
    assert.deepEqual(old.blocks[0].loadSequence, []);
    const c = content({ format: "emom", intervalSec: 120, intervals: 8, labels: [] }, { loadSequence: parseLoadSequence("50%x2,60%x2,70%x2,75%x2,80%x2,85%x2,90%x2,95%x2") });
    const segs = compileTimeline(c);
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(currentLoadIndex(c.blocks[0], position(segs, clock, T0 + 5 * S), true), 0);
    assert.equal(currentLoadIndex(c.blocks[0], position(segs, clock, T0 + 490 * S), true), 4);
    assert.equal(currentLoadIndex(c.blocks[0], position(segs, clock, T0 + 490 * S), false), null);
  });
});

describe("TV V7 — EMOM com cargas por round", () => {
  const loads = parseLoadSequence("50%x2,60%x2,70%x2,75%x2,80%x2,85%x2,90%x2,95%x2");
  const emom = () => content({ format: "emom", intervalSec: 120, intervals: 8, labels: [] }, { loadSequence: loads });

  it("resumo amigável: intervalo, tempo total e repetições iguais", () => {
    const c = emom();
    assert.equal(loadStepSummary(c.blocks[0]), "A cada 2 min · 16 min · 2 repetições");
    assert.equal(emomRoundCount(c.blocks[0]), 8);
    const mixed = content({ format: "emom", intervalSec: 90, intervals: 4, labels: [] }, { loadSequence: parseLoadSequence("60%x3,70%x2,80%x1,85%x1") });
    assert.equal(loadStepSummary(mixed.blocks[0]), "A cada 1min 30s · 6 min");
    const single = content({ format: "emom", intervalSec: 60, intervals: 5, labels: [] }, { loadSequence: parseLoadSequence("80%x1,85%x1") });
    assert.equal(loadStepSummary(single.blocks[0]), "A cada 1 min · 5 min · 1 repetição");
    assert.equal(loadStepSummary(content({ format: "amrap", durationSec: 600 }).blocks[0]), null);
    assert.equal(emomRoundCount(content({ format: "amrap", durationSec: 600 }).blocks[0]), null);
    // EMOM montado como sequência de um intervalo só (padrão novo do editor) tem o mesmo resumo.
    const seq1 = content({ format: "emom", intervalSec: 120, intervals: 8, labels: [], sequence: [{ name: "", instruction: "", kind: "work", durationSec: 120 }], endMode: "total", totalSec: 960, rounds: null, restAfterLast: false }, { loadSequence: loads });
    assert.equal(loadStepSummary(seq1.blocks[0]), "A cada 2 min · 16 min · 2 repetições");
    assert.equal(emomRoundCount(seq1.blocks[0]), 8);
    // A/B: um round = uma volta; sem resumo "a cada".
    const ab = content({ format: "emom", intervalSec: 60, intervals: 10, labels: [], sequence: [{ name: "", instruction: "", kind: "work", durationSec: 60 }, { name: "", instruction: "", kind: "work", durationSec: 60 }], endMode: "total", totalSec: 600, rounds: null, restAfterLast: false });
    assert.equal(loadStepSummary(ab.blocks[0]), null);
    assert.equal(emomRoundCount(ab.blocks[0]), 5);
  });

  it("EMOM A/B: os botões andam um intervalo e o round é a volta", () => {
    const c = content({ format: "emom", intervalSec: 60, intervals: 10, labels: [], sequence: [{ name: "", instruction: "", kind: "work", durationSec: 60 }, { name: "", instruction: "", kind: "work", durationSec: 60 }], endMode: "total", totalSec: 600, rounds: null, restAfterLast: false });
    const segs = compileTimeline(c);
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.deepEqual(roundNav(segs, position(segs, clock, T0 + 10 * S)), { round: 1, total: 5, unit: "intervalo", part: "A", prev: false, next: true });
    assert.deepEqual(roundNav(segs, position(segs, clock, T0 + 70 * S)), { round: 1, total: 5, unit: "intervalo", part: "B", prev: true, next: true });
  });

  it("o round passa sozinho a cada intervalo e o cartão em destaque acompanha", () => {
    const c = emom();
    const segs = compileTimeline(c);
    const clock = run(segs, [[T0, { action: "start" }]]);
    for (const [sec, card] of [[1, 0], [119, 0], [121, 1], [241, 2], [841, 7], [959, 7]] as const) {
      assert.equal(currentLoadIndex(c.blocks[0], position(segs, clock, T0 + sec * S), true), card, `aos ${sec}s`);
    }
  });

  it("coach adianta e volta um round sem sair da etapa", () => {
    const c = emom();
    const segs = compileTimeline(c);
    let clock = run(segs, [[T0, { action: "start" }]]);
    const at = (ms: number) => position(segs, clock, ms);
    assert.deepEqual(roundNav(segs, at(T0 + 30 * S)), { round: 1, total: 8, unit: "round", part: null, prev: false, next: true });
    // "Próximo round" aos 30 s: round 2 começa agora, com o intervalo cheio.
    let r = applyClock(segs, clock, { action: "next", expectSegment: at(T0 + 30 * S).segmentIndex }, T0 + 30 * S);
    assert.equal(r.ok, true);
    clock = r.state;
    const p = at(T0 + 31 * S);
    assert.equal(p.segment?.round, 2);
    assert.equal(p.remainingMs, 119 * S);
    assert.equal(currentLoadIndex(c.blocks[0], p, true), 1);
    assert.deepEqual(roundNav(segs, p), { round: 2, total: 8, unit: "round", part: null, prev: true, next: true });
    // E segue sozinho: 2 min depois já é o round 3.
    assert.equal(at(T0 + 151 * S).segment?.round, 3);
    // "Round anterior" volta para o round 2 com o intervalo cheio.
    r = applyClock(segs, clock, { action: "prev", expectSegment: at(T0 + 160 * S).segmentIndex }, T0 + 160 * S);
    assert.equal(r.ok, true);
    clock = r.state;
    assert.equal(at(T0 + 161 * S).segment?.round, 2);
    // No último round não há "próximo round" (quem avança é a etapa).
    const last = run(segs, [[T0, { action: "start" }]]);
    assert.deepEqual(roundNav(segs, position(segs, last, T0 + 900 * S)), { round: 8, total: 8, unit: "round", part: null, prev: true, next: false });
    // Fora do EMOM, sem botões de round.
    const amrap = compileTimeline(content({ format: "amrap", durationSec: 600 }));
    assert.equal(roundNav(amrap, position(amrap, run(amrap, [[T0, { action: "start" }]]), T0 + 5 * S)), null);
  });
});
