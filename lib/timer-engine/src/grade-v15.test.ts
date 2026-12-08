import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findClassConflicts, monthTotals, planGrade } from "./index";

/** V1.5: grade sem data final, conflitos e totais do mês (America/Sao_Paulo). */
const cls = (key: string, date: string, startTime: string, extra: Partial<{ roomId: string; coachId: string | null; status: string; durationMin: number }> = {}) => ({
  key, date, startTime, durationMin: 60, roomId: "bv", coachId: null, status: "scheduled", ...extra,
});

describe("grade V1.5", () => {
  it("repetição semanal sem data final usa 12 semanas na prévia", () => {
    const plan = planGrade({ memberId: null, title: "CrossFit", roomId: "bv", startDate: "2031-03-03", endDate: null, weekdays: [1, 3], times: ["18:00"], durationMin: 60 }, { slots: [] });
    assert.deepEqual(plan.errors, []);
    assert.equal(plan.classCount, 24);
    assert.equal(plan.newSlots.length, 2);
  });

  it("conflitos de sala e de professor no mesmo dia; cancelada não conflita", () => {
    const list = [
      cls("a", "2031-03-05", "18:00", { coachId: "bia" }),
      cls("b", "2031-03-05", "18:30", { roomId: "bv" }),
      cls("c", "2031-03-05", "18:00", { roomId: "outra", coachId: "bia" }),
      cls("d", "2031-03-05", "18:00", { roomId: "bv", status: "cancelled" }),
      cls("e", "2031-03-05", "19:00", { roomId: "bv" }),
    ];
    const found = findClassConflicts(list);
    assert.deepEqual(found.map((c) => `${c.reason}:${c.keys.join("-")}`).sort(), ["professor:a-c", "sala:a-b", "sala:b-e"]);
  });

  it("totais do mês: realizadas, em andamento e restantes; canceladas fora", () => {
    // 2031-03-12 18:30 em São Paulo (UTC−3) = 21:30 UTC.
    const now = Date.UTC(2031, 2, 12, 21, 30);
    const list = [
      cls("1", "2031-03-10", "18:00"),
      cls("2", "2031-03-12", "07:00", { status: "done" }),
      cls("3", "2031-03-12", "18:00"),
      cls("4", "2031-03-12", "19:00"),
      cls("5", "2031-03-14", "18:00", { status: "cancelled" }),
      cls("6", "2031-04-02", "07:00"),
    ];
    const t = monthTotals(list, "2031-03", now);
    assert.deepEqual(t.done.map((c) => c.key), ["1", "2"]);
    assert.deepEqual(t.live.map((c) => c.key), ["3"]);
    assert.deepEqual(t.remaining.map((c) => c.key), ["4"]);
  });
});

describe("montagem do treino V1.5", () => {
  it("título sem prefixo duplicado", async () => {
    const { stepTitle } = await import("./index");
    assert.equal(stepTitle({ category: "tecnica", customCategory: "", name: "Power Snatch" }), "Técnica – Power Snatch");
    assert.equal(stepTitle({ category: "tecnica", customCategory: "", name: "Técnica: Power Snatch" }), "Técnica: Power Snatch");
    assert.equal(stepTitle({ category: "tecnica", customCategory: "", name: "tecnica - power snatch" }), "tecnica - power snatch");
    assert.equal(stepTitle({ category: "wod", customCategory: "", name: "WODs da semana" }), "WOD – WODs da semana");
    assert.equal(stepTitle({ category: "aquecimento", customCategory: "", name: "" }), "Aquecimento");
  });

  it("validação indica a etapa com problema; treino antigo sem título continua válido", async () => {
    const { contentIssues, blockSchema } = await import("./index");
    const ok = blockSchema.parse({ id: "a", category: "wod", timer: { format: "amrap", durationSec: 600 } });
    const custom = blockSchema.parse({ id: "b", category: "personalizada", timer: { format: "none" } });
    const long = blockSchema.parse({ id: "c", category: "wod", name: "AMRAP 12\n10 thrusters", timer: { format: "none" } });
    const issues = contentIssues({ blocks: [ok, custom, long] });
    assert.deepEqual(issues.map((i) => `${i.index}:${i.level}`), ["1:error", "2:warning"]);
  });
});
