import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptRoomState,
  applyClock,
  compileTimeline,
  displaySeconds,
  formatClock,
  initialClock,
  initialRoom,
  position,
  programContentSchema,
  tvPanel,
  type ClockState,
  type Segment,
} from "./index";

/**
 * Operação 23/12 (Tarefa A) — regressão das correções do cronômetro já pedidas, num só lugar.
 * Relógio controlado (sem esperas reais). O que a TV/celular mostra = position() do estado
 * serializado (como depois de uma recarga ou reconexão).
 */
const T0 = Date.UTC(2026, 11, 23, 9, 0, 0);
const S = 1000;
const MIN = 60 * S;
let n = 0;
const tl = (blocks: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  compileTimeline(programContentSchema.parse({ defaultPrepSec: 10, ...extra, blocks: blocks.map((b) => ({ id: `op${++n}`, category: "wod", ...b })) }));

class Op {
  clock: ClockState = initialClock();
  constructor(readonly segs: Segment[]) {}
  send(sec: number, command: Parameters<typeof applyClock>[2]) {
    const r = applyClock(this.segs, this.clock, command, T0 + sec * S);
    assert.equal(r.ok, true, `${JSON.stringify(command)} recusado em t=${sec}: ${r.message}`);
    this.clock = r.state;
    return r;
  }
  at(sec: number) {
    const p = position(this.segs, JSON.parse(JSON.stringify(this.clock)), T0 + sec * S);
    return { text: formatClock(displaySeconds(p) * 1000), phase: p.phase, kind: p.segment?.kind ?? null, block: p.segment?.blockIndex ?? null, round: p.segment?.round ?? null, part: p.segment?.part ?? null, armed: p.armed, pos: p };
  }
}

const total = (segs: Segment[], kind?: Segment["kind"]) => segs.filter((s) => !kind || s.kind === kind).reduce((acc, s) => acc + (s.durationMs ?? 0), 0);

describe("Operação A — preparação e largada", () => {
  it("preparação congelada até Iniciar; pular a preparação deixa o workout congelado (não inicia sozinho)", () => {
    const op = new Op(tl([{ category: "aquecimento", timer: { format: "countdown", durationSec: 60 }, prepSec: 0 }, { timer: { format: "amrap", durationSec: 600 } }]));
    op.send(0, { action: "start" });
    op.send(60, { action: "stepNext", expectSegment: op.at(60).pos.segmentIndex });
    for (const sec of [60, 90, 300]) assert.deepEqual([op.at(sec).text, op.at(sec).kind, op.at(sec).armed], ["0:10", "prep", true], `prep congelada t=${sec}`);
    op.send(300, { action: "skipPrep" });
    for (const sec of [300, 400, 1000]) assert.deepEqual([op.at(sec).text, op.at(sec).kind, op.at(sec).armed, op.at(sec).phase], ["10:00", "work", true, "paused"], `workout congelado t=${sec}`);
    assert.equal(tvPanel(op.at(1000).pos, T0).detail, "Aguardando o coach iniciar");
    op.send(1000, { action: "resume" });
    assert.equal(op.at(1001).text, "9:59");
  });

  it("Iniciar 10:00 com preparação de 10 s nunca mostra 09:50 (regressão do commit c865586)", () => {
    const op = new Op(tl([{ category: "briefing", timer: { format: "none" } }, { timer: { format: "amrap", durationSec: 600 } }]));
    op.send(0, { action: "start" });
    op.send(30, { action: "stepNext" });
    op.send(45, { action: "resume" }); // Iniciar preparação 15 s depois de selecionar a etapa
    assert.equal(op.at(50).text, "0:05");
    assert.deepEqual([op.at(55).text, op.at(55).kind], ["10:00", "work"]);
    assert.notEqual(op.at(55).text, "9:50");
    assert.equal(op.at(56).text, "9:59");
    assert.equal(op.at(655).phase, "finished");
  });
});

describe("Operação A — pausa, retomada, edição de tempo e reinício", () => {
  it("pausa e retomada não perdem nem ganham tempo; editar tempo pausado continua pausado", () => {
    const op = new Op(tl([{ timer: { format: "amrap", durationSec: 600 } }]));
    op.send(0, { action: "start" });
    op.send(70, { action: "pause" }); // 1:00 de workout
    assert.deepEqual([op.at(200).text, op.at(200).phase], ["9:00", "paused"]);
    op.send(200, { action: "setTime", valueMs: 12 * MIN });
    assert.deepEqual([op.at(260).text, op.at(260).phase], ["12:00", "paused"], "editar não dispara o tempo");
    op.send(260, { action: "resume" });
    assert.equal(op.at(261).text, "11:59");
    op.send(300, { action: "adjust", deltaMs: 30 * S });
    assert.equal(op.at(300).text, "11:50");
    assert.equal(op.at(300 + 710).phase, "finished");
  });

  it("reiniciar a aula volta ao estado de espera; nova largada repete 0:10 → 10:00", () => {
    const op = new Op(tl([{ timer: { format: "amrap", durationSec: 600 } }]));
    op.send(0, { action: "start" });
    op.send(200, { action: "reset" });
    assert.equal(op.at(500).phase, "waiting");
    op.send(500, { action: "start" });
    assert.equal(op.at(500).text, "0:10");
    assert.equal(op.at(510).text, "10:00");
    op.send(520, { action: "resetPhase" });
    assert.deepEqual([op.at(600).text, op.at(600).armed], ["10:00", true], "reiniciar a fase congela no valor inicial do workout");
  });
});

describe("Operação A — formatos", () => {
  it("EMOM A/B/C/D: sequência com 4 blocos, voltas e letras em ordem; termina sem cobrar o REST final", () => {
    const seq = [
      { name: "Row", kind: "work", durationSec: 60 },
      { name: "Thruster", kind: "work", durationSec: 60 },
      { name: "Pull-up", kind: "work", durationSec: 60 },
      { name: "REST", kind: "rest", durationSec: 60 },
    ];
    const segs = tl([{ timer: { format: "emom", intervalSec: 60, intervals: 1, sequence: seq, endMode: "rounds", rounds: 3 } }], { defaultPrepSec: 0 });
    const work = segs.filter((s) => s.kind !== "prep");
    assert.deepEqual(work.map((s) => s.part), ["A", "B", "C", "D", "A", "B", "C", "D", "A", "B", "C"], "sem descanso após a última volta");
    assert.equal(total(work), 11 * MIN);
    const op = new Op(segs);
    op.send(0, { action: "start" });
    assert.deepEqual([op.at(30).part, op.at(30).text], ["A", "0:30"]);
    assert.deepEqual([op.at(200).part, op.at(200).phase], ["D", "resting"]);
    assert.deepEqual([op.at(250).part, op.at(250).round], ["A", 2]);
    assert.equal(tvPanel(op.at(610).pos, T0).detail, "Bloco C · Volta 3/3");
    assert.equal(op.at(660).phase, "finished");
  });

  it("AMRAP regressivo até 0:00; For Time sem cap progressivo e aberto; com cap encerra no limite", () => {
    const amrap = new Op(tl([{ timer: { format: "amrap", durationSec: 300 } }], { defaultPrepSec: 0 }));
    amrap.send(0, { action: "start" });
    assert.deepEqual([amrap.at(1).text, amrap.at(299).text, amrap.at(300).text, amrap.at(300).phase], ["4:59", "0:01", "0:00", "finished"]);

    const open = new Op(tl([{ timer: { format: "for_time", capSec: null } }], { defaultPrepSec: 0 }));
    open.send(0, { action: "start" });
    assert.deepEqual([open.at(1800).text, open.at(1800).phase], ["30:00", "running"], "sem cap: aberto até o coach concluir");
    open.send(1805, { action: "finish" });
    assert.equal(open.at(4000).text, "30:05");

    const capped = new Op(tl([{ timer: { format: "for_time", capSec: 720 } }], { defaultPrepSec: 0 }));
    capped.send(0, { action: "start" });
    assert.equal(capped.at(65).text, "1:05", "progressivo");
    assert.equal(capped.at(719).phase, "running");
    assert.equal(capped.at(720).phase, "finished");
    assert.equal(tvPanel(capped.at(719).pos, T0).mode, "for_time");
  });

  it("Tabata padrão: 8 × (20 s + 10 s) sem o último descanso = 3:50; termina num trabalho", () => {
    const segs = tl([{ timer: { format: "tabata", workSec: 20, restSec: 10, rounds: 8 } }], { defaultPrepSec: 0 });
    assert.equal(total(segs), 230 * S);
    assert.equal(segs.filter((s) => s.kind === "rest").length, 7);
    assert.equal(segs[segs.length - 1].kind, "work");
    const op = new Op(segs);
    op.send(0, { action: "start" });
    assert.deepEqual([op.at(25).phase, op.at(25).text], ["resting", "0:05"]);
    assert.deepEqual([op.at(215).round, op.at(215).kind], [8, "work"]);
    assert.equal(op.at(230).phase, "finished");
  });

  it("Intervalos: trabalho/descanso repetidos, sem o descanso depois da última repetição", () => {
    const segs = tl([{ timer: { format: "intervals", steps: [{ label: "Corrida", kind: "work", durationSec: 90 }, { label: "Caminhada", kind: "rest", durationSec: 30 }], repeat: 3 } }], { defaultPrepSec: 0 });
    assert.deepEqual(segs.map((s) => s.kind), ["work", "rest", "work", "rest", "work"]);
    assert.equal(total(segs), 5.5 * MIN);
    const op = new Op(segs);
    op.send(0, { action: "start" });
    assert.deepEqual([op.at(100).phase, op.at(100).text], ["resting", "0:20"]);
    assert.deepEqual([op.at(130).phase, op.at(130).text], ["running", "1:20"]);
    assert.equal(op.at(329).phase, "running");
    assert.equal(op.at(330).phase, "finished");
  });
});

describe("Operação A — estado recebido pelos clientes", () => {
  it("acceptRoomState: nunca regride a versão; outra sala sempre substitui", () => {
    const a = { ...initialRoom("r1", "Sala 1", T0), version: 5 };
    assert.equal(acceptRoomState(null, a), true);
    assert.equal(acceptRoomState(a, { ...a, version: 4 }), false);
    assert.equal(acceptRoomState(a, { ...a, version: 5 }), true, "mesma versão (reenvio ao reconectar)");
    assert.equal(acceptRoomState(a, { ...a, version: 6 }), true);
    assert.equal(acceptRoomState(a, { ...initialRoom("r2", "Sala 2", T0), version: 1 }), true);
  });
});
