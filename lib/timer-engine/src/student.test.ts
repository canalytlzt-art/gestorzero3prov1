import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyClock, bestPrs, canDeleteComment, COMMENT_DELETE_WINDOW_MS, findPrMovementInText, initialClock, percentLoad, position,
  prInputSchema, programContentSchema, roundLoad, studentRoom, studentScreenSchema, suggestClassSwitch, suggestedLoads,
  type PrRecord,
} from "./index";

const T0 = Date.UTC(2026, 11, 29, 12, 0, 0);
const rec = (movementId: string, loadKg: number | null, reps = 1, date = "2026-12-01"): PrRecord => ({
  id: `${movementId}-${loadKg}-${reps}-${date}`, movementId, loadG: loadKg === null ? null : Math.round(loadKg * 1000), reps, date, note: "", createdAt: `${date}T10:00:00.000Z`,
});

describe("Comentários — apagar (D9)", () => {
  it("aluno apaga o próprio até 10 min; depois, e nunca o dos outros; equipe apaga qualquer um", () => {
    const createdAt = new Date(T0).toISOString();
    assert.equal(canDeleteComment({ viewer: "student", mine: true, createdAt, now: T0 + 9 * 60_000 }), true);
    assert.equal(canDeleteComment({ viewer: "student", mine: true, createdAt, now: T0 + COMMENT_DELETE_WINDOW_MS }), true);
    assert.equal(canDeleteComment({ viewer: "student", mine: true, createdAt, now: T0 + 11 * 60_000 }), false);
    assert.equal(canDeleteComment({ viewer: "student", mine: false, createdAt, now: T0 + 1000 }), false);
    assert.equal(canDeleteComment({ viewer: "staff", mine: false, createdAt, now: T0 + 30 * 86_400_000 }), true);
  });
});

describe("PR — calculadora e arredondamento (D8)", () => {
  it("arredonda para 1 kg (padrão), 0,5 kg ou 2,5 kg", () => {
    assert.equal(percentLoad(100, 75), 75);
    assert.equal(roundLoad(73.4), 73);
    assert.equal(roundLoad(73.5), 74);
    assert.equal(roundLoad(73.3, 0.5), 73.5);
    assert.equal(roundLoad(76, 2.5), 75);
    assert.equal(roundLoad(77, 2.5), 77.5);
    assert.equal(percentLoad(87, 75, 2.5), 65);
    assert.equal(roundLoad(-5), 0);
  });

  it("melhor marca: 1RM só com 1 repetição; ginástica pelo máximo de repetições", () => {
    const best = bestPrs([rec("snatch", 80), rec("snatch", 95, 3), rec("snatch", 85, 1, "2026-12-10"), rec("pull-up", null, 22), rec("pull-up", null, 18)]);
    assert.equal(best.get("snatch")?.oneRmKg, 85);
    assert.equal(best.get("snatch")?.oneRmDate, "2026-12-10");
    assert.equal(best.get("snatch")?.count, 3);
    assert.equal(best.get("pull-up")?.maxReps, 22);
    assert.equal(best.get("pull-up")?.oneRmKg, null);
  });

  it("cadastro: carga exige kg; ginástica aceita só repetições; movimento fora do catálogo é recusado", () => {
    assert.equal(prInputSchema.safeParse({ movementId: "back-squat", loadKg: null, reps: 1, date: "2026-12-29" }).success, false);
    assert.equal(prInputSchema.safeParse({ movementId: "back-squat", loadKg: 120, reps: 1, date: "2026-12-29" }).success, true);
    assert.equal(prInputSchema.safeParse({ movementId: "pull-up", loadKg: null, reps: 25, date: "2026-12-29" }).success, true);
    assert.equal(prInputSchema.safeParse({ movementId: "inventado", loadKg: 50, reps: 1, date: "2026-12-29" }).success, false);
  });

  it("cargas sugeridas no treino: descrição, linhas de movimento e sequência de cargas", () => {
    const content = programContentSchema.parse({
      blocks: [
        { id: "lpo", category: "tecnica", name: "Snatch", description: "Snatch 5x2 @ 75%\nDescanso 90 s", timer: { format: "none" } },
        { id: "pc", category: "forca", name: "Força", timer: { format: "none" }, movements: [{ id: "m1", name: "Power Clean", percent: "80%" }] },
        { id: "pp", category: "tecnica", name: "Push Press", timer: { format: "emom", intervalSec: 60, intervals: 2, labels: [] }, loadSequence: [{ percent: 60, reps: "2" }, { percent: 70, reps: "2" }] },
        { id: "bs", category: "forca", name: "Back Squat", description: "Back Squat 5x5 @ 70%", timer: { format: "none" } },
      ],
    });
    const best = bestPrs([rec("snatch", 100), rec("power-clean", 90), rec("clean", 120), rec("push-press", 81)]);
    const loads = suggestedLoads(content, best);
    const find = (block: string, percent: number) => loads.find((l) => l.blockId === block && l.percent === percent);
    assert.equal(find("lpo", 75)?.kg, 75);
    assert.equal(find("pc", 80)?.movementId, "power-clean", "Power Clean não pode virar Clean");
    assert.equal(find("pc", 80)?.kg, 72);
    assert.equal(find("pp", 60)?.kg, 49);
    assert.equal(find("pp", 70)?.kg, 57);
    assert.equal(loads.some((l) => l.blockId === "bs"), false, "sem PR de back squat, sem sugestão");
    assert.equal(suggestedLoads(content, best, 2.5).find((l) => l.blockId === "pp" && l.percent === 60)?.kg, 47.5);
    assert.equal(findPrMovementInText("3 hang power clean")?.id, "hang-power-clean");
  });
});

describe("Cronômetro do aluno e TV temporária (D7)", () => {
  it("estado salvo vira a mesma sala da TV, com o tempo calculado pelo motor", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "w", category: "wod", name: "AMRAP 10", timer: { format: "amrap", durationSec: 600 } }] });
    const room0 = studentRoom(studentScreenSchema.parse({ title: "WOD do dia", content, clock: initialClock() }), "Bia", T0);
    const started = applyClock(room0.session!.timeline, room0.session!.clock, { action: "start" }, T0);
    assert.equal(started.ok, true);
    const screen = studentScreenSchema.parse(JSON.parse(JSON.stringify({ title: "WOD do dia", content, clock: started.state, showWorkout: false })));
    const room = studentRoom(screen, "Bia", T0);
    assert.equal(room.roomName, "Treino de Bia");
    const pos = position(room.session!.timeline, room.session!.clock, T0 + 61_000);
    assert.equal(pos.status, "running");
    assert.equal(Math.round(pos.remainingMs! / 1000), 539);
    assert.equal(screen.showWorkout, false);
  });

  it("recusa estado sem etapas ou com relógio inválido", () => {
    assert.equal(studentScreenSchema.safeParse({ content: { blocks: [] }, clock: initialClock() }).success, false);
    const content = { blocks: [{ id: "w", category: "wod", timer: { format: "countdown", durationSec: 60 } }] };
    assert.equal(studentScreenSchema.safeParse({ content, clock: { ...initialClock(), status: "voando" } }).success, false);
  });
});

describe("Coach — sugestão manual de troca de aula", () => {
  const classes = [
    { key: "a6", startTime: "06:00", durationMin: 60, status: "scheduled" },
    { key: "a7", startTime: "07:00", durationMin: 60, status: "scheduled" },
    { key: "a8", startTime: "08:00", durationMin: 60, status: "cancelled" },
  ];
  it("sugere a próxima aula 10 min antes, ou a aula do horário quando a TV está em outra", () => {
    assert.equal(suggestClassSwitch(classes, "06:30", "a6"), null);
    assert.equal(suggestClassSwitch(classes, "06:52", "a6")?.cls.key, "a7");
    assert.equal(suggestClassSwitch(classes, "06:52", "a6")?.reason, "upcoming");
    assert.equal(suggestClassSwitch(classes, "07:05", "a6")?.cls.key, "a7");
    assert.equal(suggestClassSwitch(classes, "07:05", "a6")?.reason, "current");
    assert.equal(suggestClassSwitch(classes, "06:20", null)?.cls.key, "a6");
    assert.equal(suggestClassSwitch(classes, "07:55", "a7"), null, "aula cancelada nunca é sugerida");
    assert.equal(suggestClassSwitch(classes, "07:30", "a7"), null);
  });
});
