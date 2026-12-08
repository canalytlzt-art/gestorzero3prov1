import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyClock, attendanceSummary, consolidatedOccupancy, compileTimeline, estimateBlockSec, expandSequence, initialClock, position, programContentSchema, tvPanel } from "./index";

const S = 1000;
const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);
const steps = (...defs: Array<[string, "work" | "rest", number]>) => defs.map(([name, kind, durationSec]) => ({ name, instruction: "", kind, durationSec }));

describe("V1.6 — EMOM em sequência, Tabata e compatibilidade", () => {
  it("exemplo obrigatório: 20:00 com A 01:00, B 01:00, C/REST 01:00 → 6 voltas completas, A no minuto 19, B no 20", () => {
    const plan = expandSequence(steps(["Wall Ball", "work", 60], ["Burpee", "work", 60], ["REST", "rest", 60]), { mode: "total", totalSec: 1200 });
    assert.equal(plan.totalSec, 1200);
    assert.deepEqual(plan.countsByLetter, { A: 7, B: 7, C: 6 });
    assert.equal(plan.restCount, 6);
    const full = plan.items.filter((i) => i.round <= 6);
    assert.equal(full.reduce((s, i) => s + i.durationSec, 0), 1080, "6 voltas completas = 18:00");
    const tail = plan.items.slice(-2);
    assert.deepEqual(tail.map((i) => [i.letter, i.startSec / 60 + 1]), [["A", 19], ["B", 20]]);
    assert.equal(plan.items.some((i) => i.partial), false);
  });

  it("total que corta um bloco ao meio: último bloco parcial", () => {
    const plan = expandSequence(steps(["A", "work", 60], ["B", "work", 60]), { mode: "total", totalSec: 150 });
    assert.deepEqual(plan.items.map((i) => [i.letter, i.durationSec, i.partial]), [["A", 60, false], ["B", 60, false], ["A", 30, true]]);
  });

  it("quatro blocos com duração desigual, encerramento por voltas; descanso final opcional e nunca cobrado duas vezes", () => {
    const def = steps(["Row", "work", 90], ["Thruster", "work", 45], ["Pull-up", "work", 60], ["REST", "rest", 30]);
    const noRest = expandSequence(def, { mode: "rounds", rounds: 3, restAfterLast: false });
    assert.equal(noRest.totalSec, 3 * 225 - 30);
    assert.equal(noRest.restCount, 2);
    const withRest = expandSequence(def, { mode: "rounds", rounds: 3, restAfterLast: true });
    assert.equal(withRest.totalSec, 3 * 225);
    assert.equal(withRest.restCount, 3);
  });

  it("timeline e TV: bloco, trabalho/descanso, volta e restante; estimativa = timeline", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "e", category: "wod", name: "EMOM", timer: { format: "emom", intervalSec: 60, intervals: 1, sequence: steps(["Wall Ball", "work", 60], ["Burpee", "work", 60], ["REST", "rest", 60]), endMode: "total", totalSec: 1200 } }] });
    const segs = compileTimeline(content);
    assert.equal(segs.length, 20);
    assert.equal(estimateBlockSec(content.blocks[0], 0), 1200);
    let clock = initialClock();
    clock = applyClock(segs, clock, { action: "start" }, T0).state;
    const p = position(segs, clock, T0 + 150 * S); // minuto 3 → C (REST) da volta 1, 30 s restantes
    const panel = tvPanel(p, T0 + 150 * S);
    assert.deepEqual([panel.heading, panel.detail, panel.value], ["Descanso", "Bloco C · Volta 1/7", "0:30"]);
    const last = tvPanel(position(segs, clock, T0 + 1190 * S), T0 + 1190 * S);
    assert.deepEqual([last.heading, last.detail, last.value], ["Trabalho", "Bloco B · Volta 7/7", "0:10"]);
    assert.equal(position(segs, clock, T0 + 1200 * S).phase, "finished");
  });

  it("Tabata 8 × (20 s + 10 s) com último descanso incluído = 04:00; padrão antigo continua 03:50", () => {
    const tab = (lastRest?: boolean) => programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "t", category: "wod", timer: { format: "tabata", workSec: 20, restSec: 10, rounds: 8, ...(lastRest === undefined ? {} : { lastRest }) } }] });
    const withRest = compileTimeline(tab(true));
    assert.equal(withRest.reduce((s, x) => s + (x.durationMs ?? 0), 0), 240 * S);
    assert.equal(estimateBlockSec(tab(true).blocks[0], 0), 240);
    assert.equal(compileTimeline(tab()).reduce((s, x) => s + (x.durationMs ?? 0), 0), 230 * S, "treino antigo sem o campo");
  });

  it("EMOM antigo (sem sequência) continua igual", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "o", category: "wod", timer: { format: "emom", intervalSec: 60, intervals: 12, labels: ["A", "B"] } }] });
    const segs = compileTimeline(content);
    assert.equal(segs.length, 12);
    assert.equal(segs[1].label, "B");
    assert.equal(segs[0].part, undefined);
  });
});

describe("V1.6 — For Time e AMRAP", () => {
  it("For Time: progressivo desde zero; concluir mostra o tempo realizado; cap mostra 'Time cap atingido'", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "f", category: "wod", timer: { format: "for_time", capSec: 600 } }, { id: "z", category: "volta_calma", timer: { format: "countdown", durationSec: 60 } }] });
    const segs = compileTimeline(content);
    let clock = applyClock(segs, initialClock(), { action: "start" }, T0).state;
    assert.equal(tvPanel(position(segs, clock, T0), T0).value, "0:00");
    clock = applyClock(segs, clock, { action: "setTime", valueMs: 0 }, T0 + 437 * S).state; // "Concluir For Time"
    const done = tvPanel(position(segs, clock, T0 + 500 * S), T0 + 500 * S);
    assert.deepEqual([done.heading, done.value], ["Tempo realizado", "7:17"]);
    const capped = applyClock(segs, initialClock(), { action: "start" }, T0).state;
    const cap = tvPanel(position(segs, capped, T0 + 700 * S), T0 + 700 * S);
    assert.deepEqual([cap.heading, cap.value], ["Time cap atingido", "10:00"]);
  });

  it("AMRAP: janela fixa regressiva até zero, sem negativo", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "a", category: "wod", timer: { format: "amrap", durationSec: 600 } }, { id: "z", category: "volta_calma", timer: { format: "countdown", durationSec: 60 } }] });
    const segs = compileTimeline(content);
    const clock = applyClock(segs, initialClock(), { action: "start" }, T0).state;
    assert.equal(tvPanel(position(segs, clock, T0), T0).value, "10:00");
    assert.equal(tvPanel(position(segs, clock, T0 + 900 * S), T0 + 900 * S).value, "0:00");
  });
});

describe("V1.6 — presença e ocupação", () => {
  it("15 presentes · 18 vagas · 83,3%; zero ≠ não informado; sem capacidade não tem %; acima sinalizado", () => {
    assert.equal(attendanceSummary(15, 18).text, "15 presentes · 18 vagas · 83,3% de ocupação");
    assert.equal(attendanceSummary(0, 18).pct, 0);
    assert.equal(attendanceSummary(null, 18).state, "not_informed");
    assert.equal(attendanceSummary(12, null).pct, null);
    assert.equal(attendanceSummary(20, 18).over, true);
  });
  it("consolidada = Σ presentes / Σ capacidade das elegíveis, com contagem", () => {
    const r = consolidatedOccupancy([
      { present: 15, capacity: 18, status: "done" },
      { present: 0, capacity: 18, status: "done" },
      { present: null, capacity: 18, status: "done" },
      { present: 10, capacity: null, status: "done" },
      { present: 9, capacity: 12, status: "cancelled" },
    ]);
    assert.deepEqual([r.present, r.capacity, r.pct, r.included, r.total], [15, 36, 41.7, 2, 5]);
    assert.deepEqual(r.excluded, { cancelled: 1, notInformed: 1, noCapacity: 1 });
  });
});
