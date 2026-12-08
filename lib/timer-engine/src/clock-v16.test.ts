import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyClock, compileTimeline, displaySeconds, formatClock, initialClock, position, programContentSchema, tvPanel, type ClockState, type Segment } from "./index";

/**
 * V1.6 — "selecionar a próxima etapa deixa a preparação congelada; pular a preparação deixa o
 * workout congelado; somente um comando de iniciar dispara o tempo". Relógio controlado.
 */
const T0 = Date.UTC(2026, 11, 9, 9, 0, 0);
const S = 1000;
const MIN = 60 * S;
let n = 0;
const tl = (blocks: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  compileTimeline(programContentSchema.parse({ defaultPrepSec: 10, ...extra, blocks: blocks.map((b) => ({ id: `b${++n}`, category: "wod", ...b })) }));

class Coach {
  clock: ClockState = initialClock();
  constructor(readonly segs: Segment[]) {}
  send(at: number, command: Parameters<typeof applyClock>[2]) {
    const r = applyClock(this.segs, this.clock, command, T0 + at);
    assert.equal(r.ok, true, `${JSON.stringify(command)} recusado: ${r.message}`);
    this.clock = r.state;
    return r;
  }
  /** O que Coach e TV exibem: mesma função pura, inclusive após "recarregar" (estado serializado). */
  shown(at: number) {
    const p = position(this.segs, JSON.parse(JSON.stringify(this.clock)), T0 + at);
    return { text: formatClock(displaySeconds(p) * 1000), phase: p.phase, kind: p.segment?.kind ?? null, armed: p.armed, pos: p };
  }
}

const amrap10 = [{ name: "AMRAP", timer: { format: "amrap", durationSec: 600 } }];

describe("V1.6 — prova do erro 10:00 → 09:50", () => {
  it("t=0 inicia 00:10 de preparação; t=10 → 10:00; t=11 → 09:59; t=610 → encerrado em 00:00", () => {
    const c = new Coach(tl(amrap10));
    c.send(0, { action: "start" });
    assert.equal(c.shown(0).text, "0:10");
    assert.equal(c.shown(0).phase, "preparing");
    assert.deepEqual([c.shown(10 * S).text, c.shown(10 * S).kind], ["10:00", "work"]);
    assert.equal(c.shown(11 * S).text, "9:59");
    assert.equal(c.shown(610 * S).text, "0:00");
    assert.equal(c.shown(610 * S).phase, "finished");
    assert.equal(c.shown(700 * S).text, "0:00", "nunca negativo");
  });

  it("selecionar a etapa congela a preparação em 00:10; 30 s depois continua 00:10; Iniciar dispara uma única vez", () => {
    const c = new Coach(tl([{ category: "briefing", name: "Briefing", timer: { format: "none" } }, ...amrap10]));
    c.send(0, { action: "start" });
    c.send(60 * S, { action: "stepNext", expectSegment: 0 });
    for (const at of [60, 70, 80, 90]) {
      const v = c.shown(at * S);
      assert.deepEqual([v.text, v.kind, v.armed], ["0:10", "prep", true], `t=${at}`);
    }
    assert.equal(tvPanel(c.shown(90 * S).pos, T0 + 90 * S).detail, "Aguardando o coach iniciar");
    c.send(90 * S, { action: "resume" }); // Iniciar preparação
    assert.equal(c.shown(95 * S).text, "0:05");
    assert.equal(c.shown(100 * S).text, "10:00", "workout parte com a duração integral");
    assert.equal(c.shown(101 * S).text, "9:59");
  });

  it("pular a preparação (parada ou em curso) congela o workout; esperar 30 s mantém 10:00; For Time mostra 00:00", () => {
    // Parada (recém-selecionada).
    const a = new Coach(tl([{ category: "briefing", timer: { format: "none" } }, ...amrap10]));
    a.send(0, { action: "start" });
    a.send(5 * S, { action: "stepNext" });
    a.send(8 * S, { action: "skipPrep" });
    assert.deepEqual([a.shown(8 * S).text, a.shown(38 * S).text, a.shown(38 * S).armed], ["10:00", "10:00", true]);
    a.send(40 * S, { action: "resume" }); // Iniciar workout
    assert.equal(a.shown(40 * S).text, "10:00");
    assert.equal(a.shown(41 * S).text, "9:59");
    // Em curso.
    const b = new Coach(tl(amrap10));
    b.send(0, { action: "start" });
    b.send(4 * S, { action: "skipPrep" });
    assert.equal(b.shown(34 * S).text, "10:00");
    // For Time.
    const f = new Coach(tl([{ timer: { format: "for_time", capSec: 720 } }]));
    f.send(0, { action: "start" });
    f.send(2 * S, { action: "skipPrep" });
    assert.equal(f.shown(32 * S).text, "0:00");
    f.send(32 * S, { action: "resume" });
    assert.equal(f.shown(95 * S).text, "1:03");
  });

  it("10:05 com pausa de 20 s, retomada e recarga da TV; virada de minuto", () => {
    const c = new Coach(tl([{ timer: { format: "amrap", durationSec: 605 } }], { defaultPrepSec: 0 }));
    c.send(0, { action: "start" });
    assert.equal(c.shown(0).text, "10:05");
    assert.equal(c.shown(5 * S).text, "10:00");
    assert.equal(c.shown(5 * S + 500).text, "10:00", "segundo cheio até passar o segundo inteiro");
    assert.equal(c.shown(6 * S).text, "9:59", "virada de minuto");
    c.send(30 * S, { action: "pause" });
    assert.equal(c.shown(50 * S).text, "9:35");
    c.send(50 * S, { action: "resume" });
    assert.equal(c.shown(51 * S).text, "9:34", "período pausado excluído da conta");
    // "Recarregar a TV": shown() usa o estado serializado — mesmo valor.
    assert.equal(c.shown(80 * S).text, "9:05");
    assert.equal(c.shown(625 * S).text, "0:00");
  });

  it("pausar e retomar também na preparação", () => {
    const c = new Coach(tl(amrap10));
    c.send(0, { action: "start" });
    c.send(3 * S, { action: "pause" });
    assert.equal(c.shown(30 * S).text, "0:07");
    c.send(30 * S, { action: "resume" });
    assert.equal(c.shown(37 * S).text, "10:00");
  });
});

describe("V1.6 — reiniciar fase e editar tempo", () => {
  it("reiniciar a fase volta ao valor inicial congelado, preservando as etapas anteriores", () => {
    const segs = tl([{ timer: { format: "countdown", durationSec: 60 }, prepSec: 0 }, { timer: { format: "emom", intervalSec: 60, intervals: 5, labels: [] } }]);
    const c = new Coach(segs);
    c.send(0, { action: "start" });
    c.send(60 * S, { action: "next" }); // segura no fim → confirmar entra congelado
    c.send(61 * S, { action: "resume" });
    c.send(65 * S, { action: "pause" });
    c.send(70 * S, { action: "resetPhase" });
    assert.deepEqual([c.shown(80 * S).text, c.shown(80 * S).kind], ["0:10", "prep"]);
    c.send(80 * S, { action: "resume" });
    assert.equal(c.shown(90 * S + 150 * S).pos.segment?.round, 3);
    c.send(240 * S, { action: "resetPhase" });
    const p = c.shown(260 * S);
    assert.deepEqual([p.text, p.pos.segment?.round, p.armed], ["1:00", 1, true], "workout recomeça no primeiro intervalo");
    assert.equal(c.clock.completedMs[0], 60 * S, "etapa anterior preservada");
  });

  it("editar tempo: rodando continua rodando; congelado continua congelado; For Time altera o limite", () => {
    const c = new Coach(tl(amrap10, { defaultPrepSec: 0 }));
    c.send(0, { action: "start" });
    c.send(120 * S, { action: "setTime", valueMs: 5 * MIN });
    assert.equal(c.shown(120 * S).text, "5:00");
    assert.equal(c.shown(121 * S).text, "4:59");
    assert.equal(c.shown(121 * S).phase, "running");

    const d = new Coach(tl([{ category: "briefing", timer: { format: "none" } }, ...amrap10]));
    d.send(0, { action: "start" });
    d.send(5 * S, { action: "stepNext" });
    d.send(6 * S, { action: "skipPrep" });
    d.send(7 * S, { action: "setTime", valueMs: 12 * MIN });
    assert.deepEqual([d.shown(60 * S).text, d.shown(60 * S).armed], ["12:00", true]);

    const f = new Coach(tl([{ timer: { format: "for_time", capSec: 720 } }], { defaultPrepSec: 0 }));
    f.send(0, { action: "start" });
    f.send(100 * S, { action: "setTime", valueMs: 15 * MIN });
    assert.equal(f.shown(800 * S).phase, "running", "limite novo de 15:00");
    assert.equal(f.shown(900 * S).phase, "finished");
  });

  it("EMOM: editar só o intervalo atual ou também os futuros; total recalculado", () => {
    const c = new Coach(tl([{ timer: { format: "emom", intervalSec: 60, intervals: 4, labels: [] } }], { defaultPrepSec: 0 }));
    c.send(0, { action: "start" });
    c.send(30 * S, { action: "setTime", valueMs: 45 * S, futureMs: 90 * S });
    assert.equal(c.shown(30 * S).text, "0:45");
    assert.equal(c.shown(75 * S).pos.segment?.round, 2);
    assert.equal(c.shown(75 * S).text, "1:30");
    assert.equal(c.shown(75 * S + 3 * 90 * S).phase, "finished", "75 s + 3 × 90 s");
    assert.equal(c.shown(75 * S + 3 * 90 * S - S).phase, "running");
  });

  it("congelar não vale para etapas livres; comandos inválidos não alteram o estado", () => {
    const c = new Coach(tl([{ timer: { format: "amrap", durationSec: 60 }, prepSec: 0 }, { category: "volta_calma", timer: { format: "none" } }]));
    c.send(0, { action: "start" });
    c.send(10 * S, { action: "stepNext" });
    assert.equal(c.shown(20 * S).phase, "running", "etapa livre segue o relógio de Brasília");
    assert.equal(applyClock(c.segs, c.clock, { action: "skipPrep" }, T0 + 21 * S).ok, false);
    assert.equal(applyClock(c.segs, c.clock, { action: "setTime", valueMs: 1000 }, T0 + 21 * S).code, "no_duration");
  });
});
