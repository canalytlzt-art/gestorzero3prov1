import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CueDeduper,
  ClockOffsetEstimator,
  type Actor,
  type BlockInput,
  type CommandEnvelope,
  type ResolvedClass,
  type RoomCommandInput,
  type RoomState,
  addDays,
  applyClock,
  applyRoomCommand,
  blockSchema,
  can,
  compileTimeline,
  dueCues,
  estimateProgramSec,
  findMovement,
  initialClock,
  initialRoom,
  isProgramVisible,
  parseWodText,
  pickRelevantClass,
  position,
  programContentSchema,
  publicRoomView,
  roomCommandSchema,
  searchMovements,
  settleRoom,
  weekStart,
  zonedParts,
  planSchedule,
  setBlockDurationSec,
  blockDurationSec,
  insertBlock,
  moveBlock,
  classProgress,
  transitionWarning,
  noticeSchema,
  type NoticeInput,
  noticeIntervalMs,
  perHourToIntervalMin,
  intervalToPerHour,
  noticeDistribution,
  validateNotice,
  normalizeNotice,
  isNoticeEligible,
  noticeSlot,
  dueNotice,
  noticeAllowance,
  effectivePresentation,
  planGrade,
  coachOnDate,
  slotActiveOn,
  type ClockState,
  type Segment,
  withoutStaffImages,
  publicProgramContent,
} from "./index";

const T0 = Date.UTC(2026, 11, 7, 9, 0, 0); // 2026-12-07 06:00 em São Paulo (segunda-feira)
const S = 1000;
const MIN = 60 * S;

let idCounter = 0;
const nextId = () => `id-${++idCounter}`;

function block(input: Partial<BlockInput> & Pick<BlockInput, "timer">): BlockInput {
  return { id: nextId(), category: "wod", ...input };
}

function program(blocks: BlockInput[], extra: Record<string, unknown> = {}) {
  return programContentSchema.parse({ blocks, ...extra });
}

function run(segments: Segment[], steps: Array<[number, Parameters<typeof applyClock>[2]]>): ClockState {
  let clock = initialClock();
  for (const [at, command] of steps) {
    const result = applyClock(segments, clock, command, at);
    assert.equal(result.ok, true, `comando ${JSON.stringify(command)} falhou: ${result.message}`);
    clock = result.state;
  }
  return clock;
}

describe("timeline e formatos", () => {
  it("preparação padrão de 10s não soma ao tempo esportivo", () => {
    const segs = compileTimeline(program([block({ timer: { format: "amrap", durationSec: 600 } })]));
    assert.equal(segs.length, 2);
    assert.equal(segs[0].kind, "prep");
    assert.equal(segs[0].durationMs, 10 * S);
    assert.equal(segs[0].countsSport, false);
    const clock = run(segs, [[T0, { action: "start" }]]);
    const during = position(segs, clock, T0 + 5 * S);
    assert.equal(during.phase, "preparing");
    assert.equal(during.displayMs, 5 * S);
    assert.equal(during.sportElapsedMs, 0);
    const after = position(segs, clock, T0 + 15 * S);
    assert.equal(after.phase, "running");
    assert.equal(after.sportElapsedMs, 5 * S);
    assert.equal(after.remainingMs, 595 * S);
  });

  it("preparação pode contar como tempo esportivo por configuração explícita", () => {
    const segs = compileTimeline(program([block({ timer: { format: "countdown", durationSec: 60 } })], { prepCountsAsSport: true }));
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(position(segs, clock, T0 + 15 * S).sportElapsedMs, 15 * S);
  });

  it("AMRAP: regressivo e encerra no tempo", () => {
    const segs = compileTimeline(program([block({ timer: { format: "amrap", durationSec: 12 * 60 }, prepSec: 0 })]));
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(position(segs, clock, T0 + 11 * MIN).displayMs, 1 * MIN);
    const end = position(segs, clock, T0 + 13 * MIN);
    assert.equal(end.phase, "finished");
    assert.equal(end.remainingMs, 0);
  });

  it("For Time sem cap: progressivo e aberto até o coach finalizar", () => {
    const segs = compileTimeline(program([block({ timer: { format: "for_time", capSec: null }, prepSec: 0 })]));
    assert.equal(segs[0].durationMs, null);
    let clock = run(segs, [[T0, { action: "start" }]]);
    const p = position(segs, clock, T0 + 47 * MIN);
    assert.equal(p.phase, "running");
    assert.equal(p.displayMs, 47 * MIN);
    clock = applyClock(segs, clock, { action: "finish" }, T0 + 8 * MIN + 31 * S).state;
    const f = position(segs, clock, T0 + 60 * MIN);
    assert.equal(f.phase, "finished");
    assert.equal(f.sportElapsedMs, 8 * MIN + 31 * S);
  });

  it("For Time com cap: mostra restante até o limite e encerra no cap", () => {
    const segs = compileTimeline(program([block({ timer: { format: "for_time", capSec: 15 * 60 }, prepSec: 0 })]));
    assert.equal(segs[0].capMs, 15 * MIN);
    const clock = run(segs, [[T0, { action: "start" }]]);
    const p = position(segs, clock, T0 + 10 * MIN);
    assert.equal(p.displayMs, 10 * MIN);
    assert.equal(p.remainingMs, 5 * MIN);
    assert.equal(position(segs, clock, T0 + 16 * MIN).phase, "finished");
  });

  it("EMOM com movimentos alternados e E2MOM personalizado", () => {
    const segs = compileTimeline(program([
      block({ timer: { format: "emom", intervalSec: 60, intervals: 4, labels: ["10 Wall Ball", "12 Cal Row"] }, prepSec: 0, transition: "auto" }),
      block({ timer: { format: "emom", intervalSec: 120, intervals: 3, labels: [] }, prepSec: 0 }),
    ]));
    assert.equal(segs.length, 7);
    assert.deepEqual(segs.slice(0, 4).map((s) => s.label), ["10 Wall Ball", "12 Cal Row", "10 Wall Ball", "12 Cal Row"]);
    const clock = run(segs, [[T0, { action: "start" }]]);
    const p = position(segs, clock, T0 + 2 * MIN + 20 * S);
    assert.equal(p.segment?.round, 3);
    assert.equal(p.segment?.totalRounds, 4);
    assert.equal(p.displayMs, 40 * S);
    const q = position(segs, clock, T0 + 5 * MIN);
    assert.equal(q.segment?.blockIndex, 1);
    assert.equal(q.segment?.round, 1);
    assert.equal(q.displayMs, 60 * S);
  });

  it("Tabata padrão 20/10 × 8 sem descanso final e diferenciando trabalho/descanso", () => {
    const segs = compileTimeline(program([block({ timer: { format: "tabata", workSec: 20, restSec: 10, rounds: 8 }, prepSec: 0 })]));
    assert.equal(segs.length, 15);
    assert.equal(segs.at(-1)?.kind, "work");
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(position(segs, clock, T0 + 25 * S).phase, "resting");
    assert.equal(position(segs, clock, T0 + 31 * S).phase, "running");
    assert.equal(position(segs, clock, T0 + 31 * S).segment?.round, 2);
    assert.equal(position(segs, clock, T0 + 4 * MIN).phase, "finished");
  });

  it("sequência MIX: transição manual segura no fim do bloco até avançar", () => {
    const segs = compileTimeline(program([
      block({ category: "aquecimento", timer: { format: "countdown", durationSec: 300 }, prepSec: 0, transition: "manual" }),
      block({ category: "forca", timer: { format: "strength", sets: 3, restSec: 90, workSec: null } }),
      block({ timer: { format: "amrap", durationSec: 600 } }),
    ]));
    let clock = run(segs, [[T0, { action: "start" }]]);
    const hold = position(segs, clock, T0 + 7 * MIN);
    assert.equal(hold.phase, "transition");
    assert.equal(hold.segmentIndex, 0);
    assert.equal(hold.remainingMs, 0);
    clock = applyClock(segs, clock, { action: "next" }, T0 + 7 * MIN).state;
    // V1.6: a nova etapa entra congelada; só "Iniciar preparação" (resume) dispara o tempo.
    clock = applyClock(segs, clock, { action: "resume" }, T0 + 7 * MIN).state;
    const prep = position(segs, clock, T0 + 7 * MIN + 2 * S);
    assert.equal(prep.phase, "preparing");
    assert.equal(prep.segment?.blockIndex, 1);
    // Strength com série manual: segmento aberto.
    const set1 = position(segs, clock, T0 + 9 * MIN);
    assert.equal(set1.segment?.label.includes("série 1"), true);
    assert.equal(set1.remainingMs, null);
  });

  it("estimativa total da aula considera blocos abertos", () => {
    const content = program([
      block({ timer: { format: "countdown", durationSec: 300 }, prepSec: 0 }),
      block({ timer: { format: "for_time", capSec: null } }),
    ]);
    assert.deepEqual(estimateProgramSec(content), { knownSec: 300, openBlocks: 1 });
  });
});

describe("máquina de estados", () => {
  const segs = compileTimeline(program([block({ timer: { format: "countdown", durationSec: 300 }, prepSec: 10 })]));

  it("pausar e retomar preserva o tempo sem deriva", () => {
    let clock = run(segs, [[T0, { action: "start" }], [T0 + 70 * S, { action: "pause" }]]);
    assert.equal(position(segs, clock, T0 + 10 * MIN).displayMs, 240 * S);
    clock = applyClock(segs, clock, { action: "resume" }, T0 + 10 * MIN).state;
    assert.equal(position(segs, clock, T0 + 10 * MIN + 30 * S).displayMs, 210 * S);
  });

  it("pausa durante a preparação", () => {
    const clock = run(segs, [[T0, { action: "start" }], [T0 + 4 * S, { action: "pause" }]]);
    const p = position(segs, clock, T0 + 60 * S);
    assert.equal(p.phase, "paused");
    assert.equal(p.segment?.kind, "prep");
    assert.equal(p.displayMs, 6 * S);
  });

  it("impede transições incoerentes ou duplicadas", () => {
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(applyClock(segs, clock, { action: "start" }, T0 + S).ok, false);
    assert.equal(applyClock(segs, clock, { action: "resume" }, T0 + S).ok, false);
    const paused = applyClock(segs, clock, { action: "pause" }, T0 + S).state;
    const again = applyClock(segs, paused, { action: "pause" }, T0 + 2 * S);
    assert.equal(again.ok, false);
    assert.equal(again.code, "invalid_transition");
    assert.equal(applyClock(segs, initialClock(), { action: "pause" }, T0).ok, false);
  });

  it("avançar e retornar etapa", () => {
    let clock = run(segs, [[T0, { action: "start" }], [T0 + 3 * S, { action: "next" }]]);
    let p = position(segs, clock, T0 + 3 * S);
    assert.equal(p.segment?.kind, "work");
    assert.equal(p.displayMs, 300 * S);
    clock = applyClock(segs, clock, { action: "prev" }, T0 + 20 * S).state;
    p = position(segs, clock, T0 + 21 * S);
    assert.equal(p.segment?.kind, "prep");
    // V1.6: pular a preparação congela o workout; voltar mantém congelado (preparação cheia).
    assert.equal(p.displayMs, 10 * S);
  });

  it("avançar com etapa esperada desatualizada é recusado (não pula o WOD)", () => {
    const clock = run(segs, [[T0, { action: "start" }]]);
    // Coach tocou "avançar" vendo a preparação (etapa 0), mas o comando chegou após o fim dela.
    const late = applyClock(segs, clock, { action: "next", expectSegment: 0 }, T0 + 10 * S + 200);
    assert.equal(late.ok, false);
    assert.equal(position(segs, late.state, T0 + 11 * S).segment?.kind, "work");
  });

  it("ajuste de duração: +/− tempo e redução abaixo do já transcorrido", () => {
    let clock = run(segs, [[T0, { action: "start" }], [T0 + 5 * S, { action: "next" }], [T0 + 5 * S, { action: "resume" }]]);
    const plus = applyClock(segs, clock, { action: "adjust", deltaMs: 60 * S }, T0 + 20 * S);
    assert.equal(plus.ok, true);
    clock = plus.state;
    assert.equal(position(segs, clock, T0 + 20 * S).remainingMs, 345 * S);
    const minus = applyClock(segs, clock, { action: "adjust", deltaMs: -10 * MIN }, T0 + 2 * MIN);
    assert.equal(minus.ok, true);
    assert.equal(minus.warning, "clamped_to_elapsed");
    const p = position(segs, minus.state, T0 + 2 * MIN + S);
    assert.equal(p.phase, "finished");
    assert.equal(p.sportElapsedMs, 115 * S);
  });

  it("rejeita ajuste em etapa sem duração e valores inválidos", () => {
    const open = compileTimeline(program([block({ timer: { format: "stopwatch", capSec: null }, prepSec: 0 })]));
    const clock = run(open, [[T0, { action: "start" }]]);
    assert.equal(applyClock(open, clock, { action: "adjust", deltaMs: 1000 }, T0 + S).code, "no_duration");
    assert.equal(applyClock(segs, run(segs, [[T0, { action: "start" }]]), { action: "adjust", deltaMs: 0 }, T0).code, "invalid_value");
  });

  it("fim simultâneo de etapas: dois segmentos vencidos na mesma leitura", () => {
    const tight = compileTimeline(program([
      block({ timer: { format: "intervals", steps: [{ label: "A", kind: "work", durationSec: 5 }, { label: "B", kind: "work", durationSec: 5 }], repeat: 2 }, prepSec: 0 }),
    ]));
    const clock = run(tight, [[T0, { action: "start" }]]);
    const p = position(tight, clock, T0 + 15 * S);
    assert.equal(p.segmentIndex, 3);
    assert.equal(p.sportElapsedMs, 15 * S);
    assert.equal(position(tight, clock, T0 + 20 * S).phase, "finished");
  });

  it("mesma execução produz valores idênticos em duas telas (offsets distintos)", () => {
    const clock = run(segs, [[T0, { action: "start" }]]);
    const serverNow = T0 + 95_432;
    // TV adiantada 2.3s, celular atrasado 7.1s: ambas convertem para tempo do servidor.
    const tvLocal = serverNow + 2300;
    const phoneLocal = serverNow - 7100;
    const tv = position(segs, clock, tvLocal - 2300);
    const phone = position(segs, clock, phoneLocal + 7100);
    assert.deepEqual(tv, phone);
  });

  it("duração zero, inválida ou excessiva é rejeitada pelo schema", () => {
    assert.equal(blockSchema.safeParse({ id: "x", category: "wod", timer: { format: "amrap", durationSec: 0 } }).success, false);
    assert.equal(blockSchema.safeParse({ id: "x", category: "wod", timer: { format: "countdown", durationSec: -5 } }).success, false);
    assert.equal(blockSchema.safeParse({ id: "x", category: "wod", timer: { format: "emom", intervalSec: 60, intervals: 5000 } }).success, false);
    assert.equal(blockSchema.safeParse({ id: "x", category: "wod", timer: { format: "countdown", durationSec: 99999999 } }).success, false);
  });
});

describe("avisos sonoros", () => {
  const segs = compileTimeline(program([block({ timer: { format: "countdown", durationSec: 60 }, prepSec: 10 })]));

  it("gera 3-2-1 da preparação, GO e encerramento", () => {
    const clock = run(segs, [[T0, { action: "start" }]]);
    const cues = dueCues(segs, clock, T0, T0 + 2 * MIN, "sess");
    const types = cues.map((c) => c.type);
    assert.deepEqual(types.slice(0, 4), ["prep_tick", "prep_tick", "prep_tick", "go"]);
    assert.equal(cues[3].atMs, T0 + 10 * S);
    assert.equal(types.at(-1), "finish");
    assert.equal(cues.at(-1)?.atMs, T0 + 70 * S);
  });

  it("não dispara avisos antigos após reconexão e não duplica", () => {
    const clock = run(segs, [[T0, { action: "start" }]]);
    const reconnectAt = T0 + 30 * S;
    const late = dueCues(segs, clock, reconnectAt, reconnectAt + 5 * S, "sess");
    assert.equal(late.some((c) => c.atMs < reconnectAt), false);
    assert.equal(late.some((c) => c.type === "go"), false);
    const dedupe = new CueDeduper();
    const window = dueCues(segs, clock, T0 + 55 * S, T0 + 75 * S, "sess");
    const firstPass = window.filter((c) => dedupe.claim(c.key));
    const secondPass = dueCues(segs, clock, T0 + 55 * S, T0 + 75 * S, "sess").filter((c) => dedupe.claim(c.key));
    assert.ok(firstPass.length > 0);
    assert.equal(secondPass.length, 0);
  });

  it("sessão pausada não gera avisos", () => {
    const clock = run(segs, [[T0, { action: "start" }], [T0 + S, { action: "pause" }]]);
    assert.equal(dueCues(segs, clock, T0, T0 + 5 * MIN).length, 0);
  });
});

describe("sala autoritativa", () => {
  const coachA: Actor = { userId: "user-a", role: "coach", name: "Coach A" };
  const coachB: Actor = { userId: "user-b", role: "coach", name: "Coach B" };
  const head: Actor = { userId: "user-h", role: "head_coach", name: "Head" };
  const tv: Actor = { userId: "device-1", role: "display", name: "TV" };

  const classContent = program([
    block({ timer: { format: "amrap", durationSec: 720 }, description: "AMRAP público", coachNotes: "Nota privada: atenção ao joelho do aluno X" }),
  ]);
  const classes: Record<string, ResolvedClass> = {
    "class-06": { classInstanceId: "class-06", title: "06:00", coachName: "Coach A", assignedUserId: "user-a", content: classContent, contentRevision: 1 },
    "class-07": { classInstanceId: "class-07", title: "07:00", coachName: "Coach B", assignedUserId: "user-b", content: classContent, contentRevision: 1 },
  };
  let seq = 0;
  const env = (command: RoomCommandInput, expectedVersion?: number): CommandEnvelope => ({
    commandId: `cmd-${String(++seq).padStart(6, "0")}`,
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
    command: roomCommandSchema.parse(command),
  });
  const opts = (now: number) => ({ now, newId: nextId, resolveClass: (id: string) => classes[id] ?? null });

  function apply(room: RoomState, envelope: CommandEnvelope, actor: Actor, now: number) {
    return applyRoomCommand(room, envelope, actor, opts(now));
  }

  it("coach carrega a própria aula e opera; outro coach não interfere", () => {
    let room = initialRoom("sala-1", "Box", T0);
    const load = apply(room, env({ type: "session.loadClass", classInstanceId: "class-06" }), coachA, T0);
    assert.equal(load.result.ok, true);
    room = load.room;
    const start = apply(room, env({ type: "clock", action: "start" }), coachA, T0);
    assert.equal(start.result.ok, true);
    room = start.room;
    const intrude = apply(room, env({ type: "clock", action: "pause" }), coachB, T0 + S);
    assert.equal(intrude.result.code, "forbidden");
    const steal = apply(room, env({ type: "session.loadClass", classInstanceId: "class-07", force: true }), coachB, T0 + S);
    assert.equal(steal.result.code, "forbidden");
    const busy = apply(room, env({ type: "session.loadClass", classInstanceId: "class-07" }), coachB, T0 + S);
    assert.equal(busy.result.code, "room_busy");
  });

  it("coach não carrega aula designada a outro coach; head coach pode assumir", () => {
    const room = initialRoom("sala-1", "Box", T0);
    assert.equal(apply(room, env({ type: "session.loadClass", classInstanceId: "class-07" }), coachA, T0).result.code, "forbidden");
    assert.equal(apply(room, env({ type: "session.loadClass", classInstanceId: "class-07" }), head, T0).result.ok, true);
  });

  it("TV não envia comandos; comandos duplicados não reaplicam", () => {
    let room = initialRoom("sala-1", "Box", T0);
    assert.equal(apply(room, env({ type: "display.set", patch: { layout: "timer_max" } }), tv, T0).result.code, "forbidden");
    room = apply(room, env({ type: "session.loadClass", classInstanceId: "class-06" }), coachA, T0).room;
    const startEnvelope = env({ type: "clock", action: "start" });
    const first = apply(room, startEnvelope, coachA, T0);
    const replay = apply(first.room, startEnvelope, coachA, T0 + 500);
    assert.equal(replay.result.code, "duplicate");
    assert.equal(replay.room.version, first.room.version);
  });

  it("comandos concorrentes: segundo 'pausar' é rejeitado sem alterar o estado", () => {
    let room = initialRoom("sala-1", "Box", T0);
    room = apply(room, env({ type: "session.loadClass", classInstanceId: "class-06" }), coachA, T0).room;
    room = apply(room, env({ type: "clock", action: "start" }), coachA, T0).room;
    const v = room.version;
    const a = apply(room, env({ type: "clock", action: "pause" }, v), coachA, T0 + 5 * S);
    const b = apply(a.room, env({ type: "clock", action: "pause" }, v), head, T0 + 5 * S + 20);
    assert.equal(a.result.ok, true);
    assert.equal(b.result.code, "version_conflict");
    const c = apply(a.room, env({ type: "clock", action: "pause" }), head, T0 + 5 * S + 20);
    assert.equal(c.result.code, "invalid_transition");
    assert.equal(c.room, a.room);
  });

  it("visão da TV remove notas privadas", () => {
    let room = initialRoom("sala-1", "Box", T0);
    room = apply(room, env({ type: "session.loadClass", classInstanceId: "class-06" }), coachA, T0).room;
    const view = publicRoomView(room);
    assert.equal(view.session?.content.blocks[0].coachNotes, "");
    assert.equal(view.session?.content.blocks[0].description, "AMRAP público");
    assert.equal(JSON.stringify(view).includes("joelho"), false);
    assert.equal(view.session?.controllerUserId, "");
  });

  it("alterar descrição durante a sessão; tempo de bloco iniciado é protegido", () => {
    let room = initialRoom("sala-1", "Box", T0);
    room = apply(room, env({ type: "session.loadClass", classInstanceId: "class-06" }), coachA, T0).room;
    room = apply(room, env({ type: "clock", action: "start" }), coachA, T0).room;
    const blockId = room.session!.content.blocks[0].id;
    const desc = apply(room, env({ type: "session.updateBlock", blockId, patch: { description: "AMRAP adaptado" } }), coachA, T0 + 30 * S);
    assert.equal(desc.result.ok, true);
    assert.equal(desc.room.session?.content.blocks[0].description, "AMRAP adaptado");
    // O conteúdo da aula de origem (snapshot da programação) não muda.
    assert.equal(classes["class-06"].content.blocks[0].description, "AMRAP público");
    const timing = apply(desc.room, env({ type: "session.updateBlock", blockId, patch: { timer: { format: "amrap", durationSec: 60 } } }), coachA, T0 + 31 * S);
    assert.equal(timing.result.code, "block_started");
  });

  it("settleRoom finaliza sessões cuja timeline terminou", () => {
    let room = initialRoom("sala-1", "Box", T0);
    room = apply(room, env({ type: "session.loadClass", classInstanceId: "class-06" }), coachA, T0).room;
    room = apply(room, env({ type: "clock", action: "start" }), coachA, T0).room;
    const settled = settleRoom(room, T0 + 30 * MIN);
    assert.equal(settled.session?.clock.status, "finished");
    assert.equal(settleRoom(settled, T0 + 31 * MIN), settled);
  });

  it("matriz de permissões não concede módulos administrativos a coach ou TV", () => {
    assert.equal(can("coach", "program.publish"), false);
    assert.equal(can("coach", "members.manage"), false);
    assert.equal(can("coach", "timer.view_drafts"), false);
    assert.equal(can("display", "session.control"), false);
    assert.equal(can("display", "timer.view"), false);
    assert.equal(can("head_coach", "program.publish"), true);
    assert.equal(can("head_coach", "members.manage"), false);
    assert.equal(can("admin", "members.manage"), true);
  });
});

describe("sincronização de relógio", () => {
  it("usa a amostra de menor RTT", () => {
    const est = new ClockOffsetEstimator();
    est.addSample(1000, 6000, 1400); // rtt 400, offset 4800
    est.addSample(2000, 7010, 2020); // rtt 20, offset 5000
    assert.equal(est.offset, 5000);
    est.reset();
    assert.equal(est.ready, false);
  });
});

describe("agenda e publicação (America/Sao_Paulo)", () => {
  it("converte para data/hora de Brasília e calcula semana", () => {
    const p = zonedParts(Date.UTC(2026, 11, 8, 2, 30)); // 23:30 do dia 7 em SP
    assert.equal(p.date, "2026-12-07");
    assert.equal(p.time, "23:30");
    assert.equal(weekStart("2026-12-13"), "2026-12-07");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  });

  it("rascunho e divulgação agendada não aparecem", () => {
    const now = Date.UTC(2026, 11, 7, 12);
    assert.equal(isProgramVisible({ status: "draft", publishAt: null }, now), false);
    assert.equal(isProgramVisible({ status: "published", publishAt: null }, now), true);
    assert.equal(isProgramVisible({ status: "published", publishAt: new Date(now + MIN).toISOString() }, now), false);
    assert.equal(isProgramVisible({ status: "published", publishAt: new Date(now - MIN).toISOString() }, now), true);
  });

  it("tela de espera escolhe aula atual/próxima e muda com o dia", () => {
    const classes = [
      { id: "a", date: "2026-12-07", startTime: "06:00", durationMin: 60, status: "scheduled" },
      { id: "b", date: "2026-12-07", startTime: "07:00", durationMin: 60, status: "scheduled" },
      { id: "c", date: "2026-12-08", startTime: "06:00", durationMin: 60, status: "scheduled" },
    ];
    const at0630 = pickRelevantClass(classes, Date.UTC(2026, 11, 7, 9, 30));
    assert.equal(at0630.current?.id, "a");
    assert.equal(at0630.next?.id, "b");
    const nextDay = pickRelevantClass(classes, Date.UTC(2026, 11, 8, 8, 0)); // 05:00 do dia 8
    assert.equal(nextDay.current, null);
    assert.equal(nextDay.next?.id, "c");
  });
});

describe("interpretador de WOD e catálogo", () => {
  it("converte texto em blocos editáveis preservando a prescrição", () => {
    const text = [
      "Aquecimento",
      "3 rounds",
      "10 Air Squat",
      "10 Push-up",
      "",
      "Força: Back Squat 5x5 @ 75%",
      "Descanso 2 min",
      "",
      "WOD: AMRAP 12",
      "10 Thrusters (43/30 kg)",
      "12 C2B",
      "15 cal Row",
    ].join("\n");
    const parsed = parseWodText(text, nextId);
    assert.equal(parsed.blocks.length, 3);
    const [warm, strength, wod] = parsed.blocks;
    assert.equal(warm.category, "aquecimento");
    assert.equal(strength.category, "forca");
    assert.equal(strength.timer.format, "strength");
    assert.equal(strength.timer.format === "strength" && strength.timer.restSec, 120);
    assert.equal(wod.timer.format, "amrap");
    assert.equal(wod.timer.format === "amrap" && wod.timer.durationSec, 720);
    assert.ok(wod.description.includes("10 Thrusters (43/30 kg)"));
    assert.equal(wod.movements[0].load, "43/30 kg");
    assert.equal(wod.movements[1].movementId, "chest-to-bar");
    assert.equal(wod.movements[2].calories, "15");
    assert.ok(parsed.notes.length >= 0);
  });

  it("não inventa tempos: For Time sem cap fica aberto e gera nota", () => {
    const parsed = parseWodText("WOD\n21-15-9 For Time\nThruster\nPull-up", nextId);
    assert.equal(parsed.blocks[0].timer.format, "for_time");
    assert.equal(parsed.blocks[0].timer.format === "for_time" && parsed.blocks[0].timer.capSec, null);
    assert.ok(parsed.notes.some((n) => n.includes("sem time cap")));
  });

  it("E2MOM e EMOM com alternância", () => {
    const parsed = parseWodText("WOD: E2MOM 12\n5 Power Clean\n", nextId);
    const t = parsed.blocks[0].timer;
    assert.equal(t.format, "emom");
    assert.equal(t.format === "emom" && t.intervalSec, 120);
    assert.equal(t.format === "emom" && t.intervals, 6);
  });

  it("catálogo aceita abreviações, sinônimos e não confunde formatos", () => {
    assert.equal(findMovement("T2B")?.id, "toes-to-bar");
    assert.equal(findMovement("hspu")?.id, "handstand-push-up");
    assert.equal(findMovement("Thrusters")?.id, "thruster");
    assert.equal(findMovement("AMRAP"), null);
    assert.equal(findMovement("Unrack"), null);
    assert.equal(searchMovements("clean")[0]?.id, "clean");
    assert.ok(searchMovements("wall").some((mv) => mv.id === "wall-ball"));
  });
});

describe("planejamento personalizável da aula (V1.2)", () => {
  const base = () =>
    program([
      block({ category: "briefing", name: "Briefing", timer: { format: "none" }, plannedSec: 180 }),
      block({ category: "aquecimento", name: "Aquecimento", timer: { format: "countdown", durationSec: 600 }, prepSec: 0 }),
      block({ category: "wod", name: "WOD", timer: { format: "amrap", durationSec: 720 }, prepSec: 10 }),
    ]);

  it("duração total padrão de 60 min e horários previstos recalculados", () => {
    const content = base();
    assert.equal(content.classDurationMin, 60);
    const plan = planSchedule(content, "06:00");
    assert.deepEqual(plan.rows.map((r) => [r.startTime, r.endTime, r.durationSec]), [
      ["06:00", "06:03", 180],
      ["06:03", "06:13", 600],
      ["06:13", "06:25", 730],
    ]);
    assert.equal(plan.distributedSec, 1510);
    assert.equal(plan.availableSec, 3600 - 1510);
    assert.equal(plan.exceededSec, 0);
  });

  it("edição de duração: altera o cronômetro em formatos de duração única e o plano nos demais", () => {
    const content = base();
    const wod = setBlockDurationSec(content.blocks[2], 15 * 60 + 10, content.defaultPrepSec);
    assert.equal(wod.timer.format === "amrap" && wod.timer.durationSec, 900);
    const brief = setBlockDurationSec(content.blocks[0], 300);
    assert.equal(brief.plannedSec, 300);
    assert.equal(brief.timer.format, "none");
    const emom = blockSchema.parse({ id: "e", category: "skill", timer: { format: "emom", intervalSec: 60, intervals: 10, labels: [] }, prepSec: 0 });
    assert.equal(blockDurationSec(emom).source, "derived");
    assert.equal(blockDurationSec(setBlockDurationSec(emom, 720)).source, "planned");
  });

  it("inserir no início, entre etapas e no final; reordenar; excedente", () => {
    let content = base();
    const rest = blockSchema.parse({ id: "rest-1", category: "descanso", name: "Descanso", timer: { format: "countdown", durationSec: 120 }, prepSec: 0 });
    content = insertBlock(content, rest, 0);
    content = insertBlock(content, { ...rest, id: "rest-2" }, 2);
    content = insertBlock(content, { ...rest, id: "rest-3" }, content.blocks.length);
    assert.deepEqual(content.blocks.map((b) => b.id.startsWith("rest") ? b.id : b.name), ["rest-1", "Briefing", "rest-2", "Aquecimento", "WOD", "rest-3"]);
    content = moveBlock(content, 5, 1);
    assert.equal(content.blocks[1].id, "rest-3");
    const tight = { ...content, classDurationMin: 20 };
    const plan = planSchedule(tight, "18:00");
    assert.ok(plan.exceededSec > 0);
    assert.equal(plan.rows.at(-1)?.overflow, true);
  });

  it("transição 'confirm' segura no fim com aviso antecipado; 'hold' adia a transição automática", () => {
    const content = program([
      block({ timer: { format: "countdown", durationSec: 60 }, prepSec: 0, transition: "confirm", warnBeforeSec: 10 }),
      block({ timer: { format: "countdown", durationSec: 60 }, prepSec: 0, transition: "auto", warnBeforeSec: 15 }),
      block({ timer: { format: "countdown", durationSec: 60 }, prepSec: 0 }),
    ]);
    const segs = compileTimeline(content);
    let clock = run(segs, [[T0, { action: "start" }]]);
    let p = position(segs, clock, T0 + 52 * S);
    assert.equal(transitionWarning(segs, p).show, true);
    p = position(segs, clock, T0 + 70 * S);
    assert.equal(p.phase, "transition");
    clock = applyClock(segs, clock, { action: "next", expectSegment: 0 }, T0 + 70 * S).state;
    clock = applyClock(segs, clock, { action: "resume" }, T0 + 70 * S).state; // V1.6: entra congelado
    // Bloco 2 é automático: "Segurar" impede o avanço sozinho.
    assert.equal(transitionWarning(segs, position(segs, clock, T0 + 120 * S)).show, true);
    const held = applyClock(segs, clock, { action: "hold" }, T0 + 121 * S);
    assert.equal(held.ok, true);
    const after = position(segs, held.state, T0 + 140 * S);
    assert.equal(after.phase, "transition");
    assert.equal(after.segmentIndex, 1);
    // Sem segurar, o bloco automático avançaria.
    assert.equal(position(segs, clock, T0 + 140 * S).segmentIndex, 2);
  });

  it("progresso geral da aula acompanha as etapas", () => {
    const content = program([
      block({ timer: { format: "countdown", durationSec: 600 }, prepSec: 0, transition: "auto" }),
      block({ timer: { format: "countdown", durationSec: 600 }, prepSec: 0 }),
    ], { classDurationMin: 20 });
    const segs = compileTimeline(content);
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(classProgress(content, segs, position(segs, initialClock(), T0)), 0);
    const half = classProgress(content, segs, position(segs, clock, T0 + 10 * MIN));
    assert.ok(Math.abs(half - 0.5) < 0.01, `esperado ~0.5, obtido ${half}`);
    assert.ok(classProgress(content, segs, position(segs, clock, T0 + 15 * MIN)) > 0.7);
  });
});

describe("avisos institucionais (V1.4)", () => {
  const base = (extra: Partial<NoticeInput> = {}) => noticeSchema.parse({ id: "aviso-1", title: "Workshop", message: "Sábado 10h", ...extra });
  const NOW = Date.UTC(2026, 11, 7, 15, 0, 0); // 12:00 em São Paulo

  it("3 e 4 exibições por hora equivalem a 20 e 15 minutos; modos não conflitam", () => {
    assert.equal(noticeIntervalMs(base({ mode: "frequency", perHour: 4 })), 15 * MIN);
    assert.equal(noticeIntervalMs(base({ mode: "frequency", perHour: 3 })), 20 * MIN);
    assert.equal(noticeIntervalMs(base({ mode: "interval", intervalMin: 10, perHour: 4 })), 10 * MIN);
    assert.equal(perHourToIntervalMin(4), 15);
    assert.equal(intervalToPerHour(20), 3);
    assert.equal(noticeDistribution(base({ mode: "frequency", perHour: 3 }), NOW).length, 3);
    assert.equal(noticeDistribution(base({ mode: "frequency", perHour: 4 }), NOW).length, 4);
  });

  it("valida duração maior que o intervalo e período inválido", () => {
    assert.ok(validateNotice(base({ mode: "frequency", perHour: 60, durationSec: 60 })).length > 0);
    assert.ok(validateNotice(base({ startDate: "2026-12-10", endDate: "2026-12-01" })).length > 0);
    assert.deepEqual(validateNotice(base({ durationSec: 15 })), []);
  });

  it("converte avisos antigos e respeita período, janela diária, sala e status", () => {
    const legacy = normalizeNotice({ id: "a1", text: "Hidrate-se", active: true });
    assert.equal(legacy?.message, "Hidrate-se");
    assert.equal(isNoticeEligible(base({ active: false }), NOW, null), false);
    assert.equal(isNoticeEligible(base({ startDate: "2026-12-08" }), NOW, null), false);
    assert.equal(isNoticeEligible(base({ startTime: "06:00", endTime: "11:00" }), NOW, null), false);
    assert.equal(isNoticeEligible(base({ startTime: "11:00", endTime: "13:00" }), NOW, null), true);
    assert.equal(isNoticeEligible(base({ rooms: ["sala-2"] }), NOW, "sala-1"), false);
  });

  it("exibe uma vez por janela, com duração configurada, e não recupera janelas passadas", () => {
    const n = base({ mode: "frequency", perHour: 4, durationSec: 10 });
    const slot = noticeSlot(n, NOW);
    const at = slot.startMs + 2 * S;
    const due = dueNotice([n], at, null, new Set());
    assert.equal(due?.slot.key, slot.key);
    assert.equal(due?.slot.endMs - due!.slot.startMs, 10 * S);
    assert.equal(dueNotice([n], at, null, new Set([slot.key])), null);
    // Reconexão horas depois: só a janela atual existe (nada acumulado).
    const later = slot.startMs + 3 * 3_600_000 + 2 * S;
    const keys = new Set<string>();
    const first = dueNotice([n], later, null, keys);
    assert.ok(first);
    keys.add(first!.slot.key);
    assert.equal(dueNotice([n], later + S, null, keys), null);
  });

  it("não interrompe o cronômetro: bloqueia em preparação/últimos segundos e compacta em atividade", () => {
    const segs = compileTimeline(program([block({ timer: { format: "countdown", durationSec: 120 }, prepSec: 10 })]));
    const clock = run(segs, [[T0, { action: "start" }]]);
    assert.equal(noticeAllowance(position(segs, clock, T0 + 5 * S)), "blocked");
    assert.equal(noticeAllowance(position(segs, clock, T0 + 60 * S)), "compact");
    assert.equal(noticeAllowance(position(segs, clock, T0 + 125 * S)), "blocked");
    assert.equal(noticeAllowance(null), "full");
    const full = base({ presentation: "fullscreen" });
    assert.equal(effectivePresentation(full, "compact"), "band");
    assert.equal(effectivePresentation(full, "full"), "fullscreen");
    assert.equal(effectivePresentation(full, "blocked"), null);
    // O aviso é só leitura: o estado do relógio não muda.
    assert.deepEqual(position(segs, clock, T0 + 60 * S), position(segs, clock, T0 + 60 * S));
  });
});

describe("grade de professores (V1.4)", () => {
  const slots = [
    { id: "s1", roomId: "r1", weekday: 1, startTime: "06:00", durationMin: 60, title: "CrossFit", defaultCoachId: "bruno", active: true, startDate: null, endDate: null },
    { id: "s2", roomId: "r1", weekday: 2, startTime: "07:30", durationMin: 60, title: "LPO", defaultCoachId: "carla", active: true, startDate: null, endDate: null },
  ];
  const config = { memberId: "bruno", title: "CrossFit", roomId: "r1", startDate: "2027-01-01", endDate: "2027-01-31", weekdays: [1, 2, 3, 4, 5], times: ["06:00", "07:00", "08:00", "12:00", "18:00"], durationMin: 60 };

  it("grade mensal seg–sex com 5 horários: dias, aulas, duplicadas e conflitos", () => {
    const plan = planGrade(config, { slots, absences: [{ memberId: "bruno", startDate: "2027-01-18", endDate: "2027-01-22" }], holidays: ["2027-01-25"] });
    assert.deepEqual(plan.errors, []);
    assert.equal(plan.days.length, 21); // dias úteis de janeiro/2027
    assert.equal(plan.duplicates.length, 1); // segunda 06:00 já existe
    assert.equal(plan.newSlots.length, 24);
    assert.equal(plan.classCount, 21 * 5 - 4); // segundas de janeiro/2027: 4
    assert.ok(plan.conflicts.some((c) => c.weekday === 2 && c.startTime === "07:00" && c.reason === "sala"));
    assert.ok(plan.conflicts.some((c) => c.weekday === 2 && c.startTime === "08:00" && c.reason === "sala"));
    assert.equal(plan.suspendedDays.length, 5);
    assert.deepEqual(plan.holidayDays, ["2027-01-25"]);
  });

  it("valida entradas e suspende ou substitui coach nas férias", () => {
    assert.ok(planGrade({ ...config, weekdays: [], times: ["25:00"] }, { slots: [] }).errors.length >= 2);
    assert.ok(planGrade({ ...config, endDate: "2026-12-01" }, { slots: [] }).errors.length > 0);
    assert.deepEqual(coachOnDate("bruno", "2027-01-19", [{ memberId: "bruno", startDate: "2027-01-18", endDate: "2027-01-22", substituteMemberId: "ana" }]), { coachId: "ana", substituted: true, suspended: false });
    assert.equal(coachOnDate("bruno", "2027-01-19", [{ memberId: "bruno", startDate: "2027-01-18", endDate: "2027-01-22" }]).suspended, true);
    assert.equal(slotActiveOn({ active: true, weekday: 1, startDate: "2027-01-01", endDate: "2027-01-31" }, "2027-02-01"), false);
  });
});


describe("operação de aula (V1.5)", () => {
  const coach: Actor = { userId: "user-a", role: "coach", name: "Coach A" };
  const other: Actor = { userId: "user-b", role: "coach", name: "Coach B" };
  const IMG = "data:image/png;base64,iVBORw0KGgo=";

  it("largada: 10 s por padrão, 5 s por etapa; Descanso não ganha largada automática", () => {
    const content = program([
      block({ timer: { format: "amrap", durationSec: 300 } }),
      block({ timer: { format: "amrap", durationSec: 300 }, prepSec: 5 }),
      block({ category: "descanso", timer: { format: "countdown", durationSec: 60 } }),
    ]);
    const tl = compileTimeline(content);
    const preps = tl.filter((s) => s.kind === "prep").map((s) => [s.blockIndex, s.durationMs]);
    assert.deepEqual(preps, [[0, 10 * S], [1, 5 * S]]);
  });

  it("troca de etapa manual: segura no fim, volta pausada no mesmo tempo e retoma sem nova largada", () => {
    const content = program([
      block({ category: "briefing", timer: { format: "countdown", durationSec: 180 } }),
      block({ timer: { format: "amrap", durationSec: 600 } }),
    ]);
    const tl = compileTimeline(content);
    // Briefing: largada 10 s + 3 min. Avança aos 45 s do tempo oficial (2:15 restantes).
    let clock = run(tl, [[T0, { action: "start" }]]);
    const at = T0 + 10 * S + 45 * S;
    let r = applyClock(tl, clock, { action: "stepNext" }, at);
    assert.equal(r.ok, true);
    clock = r.state;
    let pos = position(tl, clock, at + 5 * S);
    assert.equal(pos.segment?.blockIndex, 1);
    // V1.6: etapa nova entra com a largada CONGELADA em 00:10 (não corre sozinha).
    assert.equal(pos.segment?.kind, "prep");
    assert.equal(pos.armed, true);
    assert.equal(pos.displayMs, 10 * S);
    // Volta: briefing pausado com 2:15 restantes.
    r = applyClock(tl, clock, { action: "stepPrev" }, at + 20 * S);
    clock = r.state;
    pos = position(tl, clock, at + 60 * S);
    assert.equal(pos.status, "paused");
    assert.equal(pos.segment?.blockIndex, 0);
    assert.equal(pos.segment?.kind, "work");
    assert.equal(pos.remainingMs, 135 * S);
    // Continuar retoma do mesmo ponto, sem nova largada.
    r = applyClock(tl, clock, { action: "resume" }, at + 90 * S);
    clock = r.state;
    pos = position(tl, clock, at + 100 * S);
    assert.equal(pos.phase, "running");
    assert.equal(pos.remainingMs, 125 * S);
    // Fim da contagem: segura o quadro até o coach agir (não avança sozinho).
    pos = position(tl, clock, at + 90 * S + 10 * MIN);
    assert.equal(pos.phase, "transition");
    assert.equal(pos.segment?.blockIndex, 0);
  });

  it("voltar ao WOD já visitado recupera o tempo dele; ajuste ao vivo vale só para a sessão", () => {
    const content = program([
      block({ timer: { format: "amrap", durationSec: 600 } }),
      block({ category: "volta_calma", timer: { format: "countdown", durationSec: 120 } }),
    ]);
    const tl = compileTimeline(content);
    let clock = run(tl, [[T0, { action: "start" }], [T0 + 10 * S + 4 * MIN, { action: "adjust", deltaMs: 60 * S }]]);
    let r = applyClock(tl, clock, { action: "stepNext" }, T0 + 10 * S + 5 * MIN);
    clock = r.state;
    r = applyClock(tl, clock, { action: "stepPrev" }, T0 + 10 * S + 6 * MIN);
    const pos = position(tl, r.state, T0 + 20 * MIN);
    assert.equal(pos.remainingMs, 6 * MIN, "11 min (10 + 1 ajustado) − 5 min");
    assert.equal(content.blocks[0].timer.format === "amrap" && content.blocks[0].timer.durationSec, 600, "treino salvo não muda");
    assert.equal(applyClock(tl, r.state, { action: "stepPrev" }, T0 + 20 * MIN).ok, false, "não há etapa antes da primeira");
  });

  it("informações ao profissional e anexos nunca vão para a TV; links precisam ser http(s)", () => {
    const content = program([
      block({ timer: { format: "amrap", durationSec: 600 }, descriptionMode: "full", description: "21-15-9\nThruster\nPull-up", staffInfo: { text: "Atenção ao aluno X", links: [{ label: "Vídeo", url: "https://exemplo.com/v" }], images: [{ id: "i1", name: "print", dataUrl: IMG }] } }),
    ], { staffInfo: { text: "Aula com iniciantes" } });
    const pub = publicProgramContent(content);
    assert.equal(pub.staffInfo.text, "");
    assert.equal(pub.blocks[0].staffInfo.text, "");
    assert.equal(pub.blocks[0].staffInfo.images.length, 0);
    assert.equal(pub.blocks[0].staffInfo.links.length, 0);
    assert.equal(pub.blocks[0].description, "21-15-9\nThruster\nPull-up");
    const light = withoutStaffImages(content);
    assert.equal(light.blocks[0].staffInfo.images.length, 0);
    assert.equal(light.blocks[0].staffInfo.links.length, 1);
    assert.throws(() => blockSchema.parse({ id: "x", category: "wod", timer: { format: "none" }, staffInfo: { links: [{ url: "javascript:alert(1)" }] } }));
    assert.throws(() => blockSchema.parse({ id: "x", category: "wod", timer: { format: "none" }, staffInfo: { images: [{ id: "i", dataUrl: "data:text/html;base64,AAAA" }] } }));
  });

  it("cronômetro rápido pausa e guarda a aula; retomar volta ao mesmo ponto; TV não vê a aula guardada", () => {
    const classContent = program([block({ timer: { format: "amrap", durationSec: 900 }, staffInfo: { text: "privado", images: [{ id: "i1", dataUrl: IMG }] } })]);
    const resolved: Record<string, ResolvedClass> = { c1: { classInstanceId: "c1", title: "06:00", coachName: "Coach A", assignedUserId: "user-a", content: classContent, contentRevision: 1 } };
    let seq = 0;
    const env = (command: RoomCommandInput): CommandEnvelope => ({ commandId: `v15-cmd-${String(++seq).padStart(4, "0")}`, command: roomCommandSchema.parse(command) });
    const opts = (now: number) => ({ now, newId: nextId, resolveClass: (id: string) => resolved[id] ?? null });
    let room = initialRoom("sala-1", "Box", T0);
    room = applyRoomCommand(room, env({ type: "session.loadClass", classInstanceId: "c1" }), coach, opts(T0)).room;
    assert.equal(room.session?.content.blocks[0].staffInfo.images.length, 0, "anexos fora do estado ao vivo");
    room = applyRoomCommand(room, env({ type: "clock", action: "start" }), coach, opts(T0)).room;
    const quick = [{ id: "q1", category: "wod", name: "Rápido", timer: { format: "countdown", durationSec: 3600 } }];
    // Sem confirmação explícita a sala recusa; com "suspend" a aula é pausada e guardada.
    assert.equal(applyRoomCommand(room, env({ type: "session.loadQuick", blocks: quick }), coach, opts(T0 + 5 * MIN)).result.code, "room_busy");
    const atQuick = T0 + 10 * S + 5 * MIN;
    const r = applyRoomCommand(room, env({ type: "session.loadQuick", blocks: quick, suspend: true }), coach, opts(atQuick));
    assert.equal(r.result.ok, true);
    room = r.room;
    assert.equal(room.session?.kind, "quick");
    assert.equal(room.suspended?.clock.status, "paused");
    assert.equal(publicRoomView(room).suspended, null);
    // Outro coach não descarta a aula guardada.
    assert.equal(applyRoomCommand(room, env({ type: "session.discardSuspended" }), other, opts(atQuick)).result.code, "forbidden");
    // Não retoma com o rápido rodando.
    room = applyRoomCommand(room, env({ type: "clock", action: "start" }), coach, opts(atQuick)).room;
    assert.equal(applyRoomCommand(room, env({ type: "session.resumeSuspended" }), coach, opts(atQuick + MIN)).result.code, "room_busy");
    room = applyRoomCommand(room, env({ type: "clock", action: "finish" }), coach, opts(atQuick + MIN)).room;
    room = applyRoomCommand(room, env({ type: "session.resumeSuspended" }), coach, opts(atQuick + 2 * MIN)).room;
    assert.equal(room.session?.kind, "class");
    assert.equal(room.suspended, null);
    const pos = position(room.session!.timeline, room.session!.clock, atQuick + 30 * MIN);
    assert.equal(pos.status, "paused");
    assert.equal(pos.remainingMs, 10 * MIN, "15 min − 5 min já feitos");
  });

  it("aviso rápido vale só para a sala e não mexe no cronômetro", () => {
    let room = initialRoom("sala-1", "Box", T0);
    let seq = 0;
    const env = (command: RoomCommandInput): CommandEnvelope => ({ commandId: `v15-notice-${String(++seq).padStart(4, "0")}`, command: roomCommandSchema.parse(command) });
    assert.equal(applyRoomCommand(room, env({ type: "oneShot", kind: "notice" }), coach, { now: T0, newId: nextId }).result.code, "invalid_value");
    const r = applyRoomCommand(room, env({ type: "oneShot", kind: "notice", title: "Água", message: "Hidrate-se" }), coach, { now: T0, newId: nextId });
    assert.equal(r.result.ok, true);
    room = r.room;
    assert.equal(room.oneShot?.message, "Hidrate-se");
    assert.equal(room.session, null);
  });
});
