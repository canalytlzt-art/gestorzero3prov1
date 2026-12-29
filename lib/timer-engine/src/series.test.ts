import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { planSeriesUpdate, seriesKeyOf, type SeriesSlot } from "./index";

const today = "2026-12-29";
let n = 0;
const id = () => `novo-${++n}`;
const slot = (weekday: number, startTime: string, extra: Partial<SeriesSlot> = {}): SeriesSlot => ({
  id: `s-${weekday}-${startTime}`, roomId: "sala", weekday, startTime, durationMin: 60, title: "CrossFit", defaultCoachId: "amanda", active: true,
  startDate: "2026-12-01", endDate: "2027-02-28", capacity: 16, seriesId: "serie-a", ...extra,
});

describe("Recorrência em grupo (Gestão de professores)", () => {
  const group = [slot(1, "11:30"), slot(1, "12:00"), slot(3, "11:30"), slot(3, "12:00")];
  const other = slot(5, "06:00", { id: "yuri", seriesId: "serie-y", defaultCoachId: "yuri" });

  it("troca o professor do grupo inteiro a partir da data, sem tocar no histórico", () => {
    const plan = planSeriesUpdate([...group, other], "serie-a", { from: "2027-01-04", coachId: "yuri", slots: group.map((s) => ({ weekday: s.weekday, startTime: s.startTime })) }, today, id);
    assert.deepEqual(plan.errors, []);
    assert.deepEqual(plan.summary, { kept: 0, changed: 4, added: 0, removed: 0 });
    // Cada horário termina na véspera e continua com o novo professor (mesma série).
    assert.ok(plan.updates.every((u) => u.endDate === "2027-01-03" && u.defaultCoachId === "amanda"));
    assert.ok(plan.inserts.every((s) => s.startDate === "2027-01-04" && s.defaultCoachId === "yuri" && s.seriesId === "serie-a" && s.endDate === "2027-02-28"));
  });

  it("tira um horário, coloca outro e estende a data final de uma vez", () => {
    const wanted = [{ weekday: 1, startTime: "11:30" }, { weekday: 3, startTime: "11:30" }, { weekday: 3, startTime: "12:00" }, { weekday: 5, startTime: "12:00" }];
    const plan = planSeriesUpdate([...group, other], "serie-a", { from: today, endDate: "2027-12-31", slots: wanted }, today, id);
    assert.deepEqual(plan.errors, []);
    assert.deepEqual(plan.summary, { kept: 0, changed: 3, added: 1, removed: 1 });
    const removed = plan.updates.find((u) => u.id === "s-1-12:00");
    assert.equal(removed?.endDate, "2026-12-28");
    // Só a data final mudou: atualiza no lugar, sem dividir.
    assert.equal(plan.updates.find((u) => u.id === "s-1-11:30")?.endDate, "2027-12-31");
    const added = plan.inserts[0];
    assert.equal(added.weekday, 5);
    assert.equal(added.startDate, today);
    assert.equal(added.endDate, "2027-12-31");
    assert.equal(added.defaultCoachId, "amanda");
  });

  it("encerrar = nenhum horário; sala ocupada por outra recorrência é recusada", () => {
    const end = planSeriesUpdate(group, "serie-a", { from: "2027-01-10", slots: [] }, today, id);
    assert.equal(end.summary.removed, 4);
    assert.ok(end.updates.every((u) => u.endDate === "2027-01-09"));
    const clash = planSeriesUpdate([...group, other], "serie-a", { from: today, slots: [{ weekday: 5, startTime: "06:00" }] }, today, id);
    assert.match(clash.errors.join(" "), /Sala já ocupada: Sex 06:00/);
  });

  it("horário antigo sem série vira um grupo próprio; data passada vale a partir de hoje", () => {
    const solo = slot(2, "07:00", { id: "solo", seriesId: null });
    assert.equal(seriesKeyOf(solo), "solo");
    const plan = planSeriesUpdate([solo], "solo", { from: "2026-01-01", title: "Treinão", slots: [{ weekday: 2, startTime: "07:00" }] }, today, id);
    assert.equal(plan.inserts[0].startDate, today);
    assert.equal(plan.inserts[0].title, "Treinão");
    assert.equal(plan.inserts[0].seriesId, "solo");
    assert.equal(planSeriesUpdate([solo], "nada", { from: today, slots: [] }, today, id).errors.length, 1);
  });
});
