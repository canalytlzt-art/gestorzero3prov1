import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/** Testes de integração da V1.4 (D1 local, workerd). Nada remoto. */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const request = new Request(`${ORIGIN}/api${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

const block = (id: string, description: string) => ({ id, category: "wod", name: "WOD", description, timer: { format: "amrap", durationSec: 600 } });

async function setup(tag: string) {
  const room = (await call(admin, "POST", "/timer/rooms", { name: `Sala ${tag}` })).data;
  const mk = async (name: string, role: "coach" | "head_coach") =>
    (await call(admin, "POST", "/timer/members", { email: `${name}-${tag}@example.invalid`, displayName: name, role, modality: "CrossFit" })).data;
  const bruno = await mk("Bruno", "coach");
  const carla = await mk("Carla", "coach");
  const actor = (m: { id: string; email: string; displayName: string; role: TimerActor["role"] }): TimerActor => ({
    role: m.role, userId: `user_${m.id}`, email: m.email, name: m.displayName, memberId: m.id, roomId: null, deviceId: null,
  });
  return { room, bruno, carla, asBruno: actor(bruno), asCarla: actor(carla) };
}

describe("V1.4 — treino principal e alternativos", () => {
  it("segundo treino da data é alternativo; ativação só na aula selecionada", async () => {
    const date = "2027-03-01"; // segunda
    const { room, bruno, carla, asBruno } = await setup("alt");
    const main = (await call(admin, "POST", "/timer/programs", { date, title: "CrossFit", content: { blocks: [block("m", "Principal")] } })).data;
    const alt = (await call(admin, "POST", "/timer/programs", { date, title: "Preparação competitiva", content: { blocks: [block("a", "Alternativo")] } })).data;
    expect(main.kind).toBe("main");
    expect(alt.kind).toBe("alternative");
    await call(admin, "POST", `/timer/programs/${main.id}/publish`, { expectedRevision: 1 });
    await call(admin, "POST", `/timer/programs/${alt.id}/publish`, { expectedRevision: 1 });
    const s6 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "06:00", durationMin: 60, title: "CrossFit", defaultCoachId: bruno.id })).data;
    const s7 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "07:00", durationMin: 60, title: "CrossFit", defaultCoachId: carla.id })).data;
    const c6 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    const c7 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s7.id, date })).data;
    // Coach ativa alternativa só na própria aula; não na sala inteira nem na aula de outro coach.
    expect((await call(asBruno, "POST", `/timer/classes/${c6.id}/activate`, { programId: alt.id, scope: "room" })).status).toBe(403);
    expect((await call(asBruno, "POST", `/timer/classes/${c7.id}/activate`, { programId: alt.id, scope: "class" })).status).toBe(403);
    expect((await call(asBruno, "POST", `/timer/classes/${c6.id}/activate`, { programId: alt.id, scope: "class" })).status).toBe(200);
    expect((await call(admin, "GET", `/timer/classes/${c6.id}`)).data.content.blocks[0].description).toBe("Alternativo");
    expect((await call(admin, "GET", `/timer/classes/${c7.id}`)).data.content.blocks[0].description).toBe("Principal");
    // Trocar o principal afeta as aulas sem vínculo próprio.
    const swapped = await call(admin, "POST", `/timer/programs/${alt.id}/make-main`);
    expect(swapped.data.kind).toBe("main");
    const programs = (await call(admin, "GET", `/timer/programs?from=${date}&to=${date}`)).data;
    expect(programs.filter((p: { kind: string }) => p.kind === "main")).toHaveLength(1);
  });

  it("modelo da biblioteca permanece intacto após importar e editar o treino do dia", async () => {
    const template = (await call(admin, "POST", "/timer/templates", { name: "Fran", category: "wod", content: { blocks: [block("t", "21-15-9")] } })).data;
    const program = (await call(admin, "POST", "/timer/programs", { date: "2027-03-02", title: "Fran", content: { ...template.content, sources: [{ templateId: template.id, name: "Fran", importedAt: new Date().toISOString() }] } })).data;
    await call(admin, "PATCH", `/timer/programs/${program.id}`, { expectedRevision: 1, content: { blocks: [block("t", "Editado no dia")] } });
    expect((await call(admin, "GET", "/timer/templates")).data.find((t: { id: string }) => t.id === template.id).content.blocks[0].description).toBe("21-15-9");
    expect(program.content.sources[0].templateId).toBe(template.id);
  });
});

describe("V1.4 — grade de professores", () => {
  it("cria grade mensal sem duplicar, gera aulas, exclui uma aula e encerra recorrência futura", async () => {
    const { room, bruno, asBruno } = await setup("grade");
    const config = { memberId: bruno.id, title: "CrossFit", roomId: room.id, startDate: "2027-04-01", endDate: "2027-04-30", weekdays: [1, 2, 3, 4, 5], times: ["06:00", "07:00", "08:00", "12:00", "18:00"], durationMin: 60, capacity: 16 };
    expect((await call(asBruno, "POST", "/timer/grade", config)).status).toBe(403);
    const preview = (await call(admin, "POST", "/timer/grade/preview", config)).data;
    expect(preview.days).toHaveLength(22);
    expect(preview.classCount).toBe(110);
    const created = (await call(admin, "POST", "/timer/grade", config)).data;
    expect(created.created).toHaveLength(25);
    const again = (await call(admin, "POST", "/timer/grade", config)).data;
    expect(again.created).toHaveLength(0);
    expect(again.plan.duplicates).toHaveLength(25);
    const april = (await call(admin, "GET", "/timer/classes?from=2027-04-01&to=2027-04-30")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    expect(april).toHaveLength(110);
    expect((await call(admin, "GET", "/timer/classes?from=2027-05-03&to=2027-05-03")).data.filter((c: { roomId: string }) => c.roomId === room.id)).toHaveLength(0);

    // Excluir somente a aula das 08:00 de 06/04 (o treino do dia e os demais horários permanecem).
    const slot8 = created.created.find((s: { weekday: number; startTime: string }) => s.weekday === 2 && s.startTime === "08:00");
    const c8 = (await call(admin, "POST", "/timer/classes/ensure", { slotId: slot8.id, date: "2027-04-06" })).data;
    expect((await call(admin, "POST", `/timer/classes/${c8.id}/remove`)).status).toBe(200);
    const day = (await call(admin, "GET", "/timer/classes?from=2027-04-06&to=2027-04-06")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    expect(day.map((c: { startTime: string }) => c.startTime)).toEqual(["06:00", "07:00", "12:00", "18:00"]);

    // Alterar só uma aula (coach diferente em 07/04 06:00).
    const slot6 = created.created.find((s: { weekday: number; startTime: string }) => s.weekday === 3 && s.startTime === "06:00");
    const other = (await call(admin, "POST", "/timer/members", { email: "sub-grade@example.invalid", displayName: "Sub", role: "coach" })).data;
    const one = (await call(admin, "POST", `/timer/slots/${slot6.id}/change`, { date: "2027-04-07", scope: "this", change: { coachId: other.id } })).data;
    expect(one.class.coachId).toBe(other.id);
    const nextWeek = (await call(admin, "GET", "/timer/classes?from=2027-04-14&to=2027-04-14")).data.find((c: { slotId: string }) => c.slotId === slot6.id);
    expect(nextWeek.coachId).toBe(bruno.id);

    // Encerrar a recorrência de quarta 06:00 a partir de 21/04: 14/04 preservada, 21/04 e 28/04 removidas.
    await call(admin, "POST", `/timer/slots/${slot6.id}/end`, { date: "2027-04-21", scope: "following" });
    const wed = (await call(admin, "GET", "/timer/classes?from=2027-04-01&to=2027-04-30")).data.filter((c: { slotId: string | null; startTime: string; date: string }) => c.startTime === "06:00" && new Date(`${c.date}T12:00:00Z`).getUTCDay() === 3 && c.slotId === slot6.id);
    expect(wed.map((c: { date: string }) => c.date)).toEqual(["2027-04-07", "2027-04-14"]);
  });

  it("férias com substituto e suspensão sem substituto", async () => {
    const { room, bruno, carla } = await setup("ferias");
    await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "09:00", durationMin: 60, title: "LPO", defaultCoachId: bruno.id });
    await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "10:00", durationMin: 60, title: "LPO", defaultCoachId: carla.id });
    await call(admin, "POST", "/timer/absences", { memberId: bruno.id, startDate: "2027-06-01", endDate: "2027-06-30", substituteMemberId: carla.id });
    await call(admin, "POST", "/timer/absences", { memberId: carla.id, startDate: "2027-06-07", endDate: "2027-06-07" });
    const june7 = (await call(admin, "GET", "/timer/classes?from=2027-06-07&to=2027-06-07")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    const nine = june7.find((c: { startTime: string }) => c.startTime === "09:00");
    const ten = june7.find((c: { startTime: string }) => c.startTime === "10:00");
    expect(nine.coachId).toBe(carla.id);
    expect(nine.substituted).toBe(true);
    expect(ten.status).toBe("cancelled");
    expect(ten.suspended).toBe(true);
  });
});

describe("V1.4 — visão geral e avisos", () => {
  it("visão geral usa presenças reais do Check-in e inscritos informados (sem inventar)", async () => {
    const date = "2027-07-05";
    const { room, bruno, asBruno } = await setup("overview");
    const slot = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "05:30", durationMin: 60, title: "CrossFit", defaultCoachId: bruno.id, capacity: 16 })).data;
    const before = (await call(asBruno, "GET", `/timer/overview?date=${date}`)).data.classes.find((c: { slotId: string }) => c.slotId === slot.id);
    expect(before.presentCount).toBeNull();
    expect(before.enrolledCount).toBeNull();
    const modality = crypto.randomUUID();
    const ts = new Date().toISOString();
    await env.DB.prepare("INSERT INTO occupancy_modalities (id, name, normalized_name, version, created_at, updated_at) VALUES (?, 'CF ov', 'cf ov', 1, ?, ?)").bind(modality, ts, ts).run().catch(async () => {
      await env.DB.prepare("INSERT INTO occupancy_modalities (id, name, version, created_at, updated_at) VALUES (?, 'CF ov', 1, ?, ?)").bind(modality, ts, ts).run();
    });
    await env.DB.prepare(
      "INSERT INTO occupancy_records (id, modality_id, kind, date, month, percentage, presences, capacity, start_time, created_by, updated_by, created_at, updated_at) VALUES (?, ?, 'daily', ?, ?, '75', 12, 16, '05:30', 'x', 'x', ?, ?)",
    ).bind(crypto.randomUUID(), modality, date, date.slice(0, 7), ts, ts).run();
    const cls = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: slot.id, date })).data;
    expect((await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: cls.revision, enrolledCount: 14 })).status).toBe(200);
    const after = (await call(asBruno, "GET", `/timer/overview?date=${date}`)).data;
    const item = after.classes.find((c: { slotId: string }) => c.slotId === slot.id);
    // V1.6: check-in do Gestor separado dos presentes confirmados pelo coach (não informados aqui).
    expect(item.checkinCount).toBe(12);
    expect(item.presentCount).toBeNull();
    expect(item.enrolledCount).toBe(14);
    expect(item.capacity).toBe(16);
    expect(item.remaining).toBe(2);
    expect(after.totals.scheduled).toBeGreaterThanOrEqual(1);
  });

  it("avisos institucionais são salvos com agenda e só administradores alteram", async () => {
    const { asBruno } = await setup("avisos");
    const notices = [{ id: "n1", title: "Workshop", message: "Sábado 10h", mode: "frequency", perHour: 3, durationSec: 15, presentation: "band", animation: "fade" }];
    expect((await call(asBruno, "PUT", "/timer/settings/announcements", notices)).status).toBe(403);
    expect((await call(admin, "PUT", "/timer/settings/announcements", notices)).status).toBe(200);
    expect((await call(asBruno, "GET", "/timer/settings")).data.announcements[0].perHour).toBe(3);
  });
});
