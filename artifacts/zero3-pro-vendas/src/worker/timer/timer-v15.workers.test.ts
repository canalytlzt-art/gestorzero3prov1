import { SELF } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { weekdayOf, zonedParts } from "@workspace/timer-engine";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/** Testes de integração da V1.5 (D1 local, workerd). Nada remoto. */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };
const IMG = "data:image/png;base64,iVBORw0KGgo=";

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

const wod = (id: string, minutes: number, extra: Record<string, unknown> = {}) => ({ id, category: "wod", name: "WOD", description: "21-15-9", timer: { format: "amrap", durationSec: minutes * 60 }, ...extra });

async function setup(tag: string, date: string) {
  const room = (await call(admin, "POST", "/timer/rooms", { name: `Sala ${tag}` })).data;
  const room2 = (await call(admin, "POST", "/timer/rooms", { name: `Sala ${tag} 2` })).data;
  const mk = async (name: string, role: "coach" | "head_coach") =>
    (await call(admin, "POST", "/timer/members", { email: `${name}-${tag}@example.invalid`, displayName: name, role })).data;
  const bruno = await mk("Bruno", "coach");
  const carla = await mk("Carla", "coach");
  const actor = (m: { id: string; email: string; displayName: string; role: TimerActor["role"] }): TimerActor => ({
    role: m.role, userId: `user_${m.id}`, email: m.email, name: m.displayName, memberId: m.id, roomId: null, deviceId: null,
  });
  const weekday = weekdayOf(date);
  const slot = async (time: string, coachId: string, roomId = room.id) => (await call(admin, "POST", "/timer/slots", { roomId, weekday, startTime: time, durationMin: 60, title: "CrossFit", defaultCoachId: coachId })).data;
  return { room, room2, bruno, carla, asBruno: actor(bruno), asCarla: actor(carla), slot };
}

describe("V1.5 — editar etapas para horários escolhidos", () => {
  it("salva em 2 de 3 horários; o terceiro, o treino padrão e o modelo não mudam; autor e auditoria", async () => {
    const date = "2027-04-05";
    const { room, room2, bruno, asBruno, slot } = await setup("ovr", date);
    const main = (await call(admin, "POST", "/timer/programs", { date, title: "Padrão", content: { blocks: [wod("m", 12)] } })).data;
    await call(admin, "POST", `/timer/programs/${main.id}/publish`, { expectedRevision: 1 });
    const template = (await call(admin, "POST", "/timer/templates", { name: "Modelo", content: { blocks: [wod("t", 20)] } })).data;
    const s6 = await slot("06:00", bruno.id);
    const s7 = await slot("07:00", bruno.id);
    const s8 = await slot("08:00", bruno.id, room2.id);
    const c6 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    const edited = { blocks: [wod("m", 15, { name: "WOD ajustado", prepSec: 5 })] };
    const result = await call(asBruno, "POST", "/timer/classes/apply-override", { date, targets: [{ classId: c6.id }, { slotId: s7.id }], content: edited });
    expect(result.status).toBe(200);
    expect(result.data.map((o: { ok: boolean }) => o.ok)).toEqual([true, true]);
    const classes = (await call(asBruno, "GET", `/timer/classes?from=${date}&to=${date}`)).data as Array<{ id: string | null; slotId: string; hasOverride: boolean; overrideByName: string | null }>;
    const by = (slotId: string) => classes.find((c) => c.slotId === slotId)!;
    expect(by(s6.id).hasOverride).toBe(true);
    expect(by(s6.id).overrideByName).toBe("Bruno");
    expect(by(s7.id).hasOverride).toBe(true);
    expect(by(s8.id).hasOverride).toBe(false);
    expect(by(s8.id).id).toBeNull();
    // Treino padrão e modelo intactos.
    expect((await call(admin, "GET", `/timer/programs/${main.id}`)).data.content.blocks[0].timer.durationSec).toBe(720);
    const tpl = (await call(admin, "GET", "/timer/templates")).data.find((t: { id: string }) => t.id === template.id);
    expect(tpl.content.blocks[0].timer.durationSec).toBe(1200);
    // Conteúdo efetivo de cada aula.
    const d6 = (await call(asBruno, "GET", `/timer/classes/${c6.id}`)).data;
    expect(d6.source).toBe("override");
    expect(d6.content.blocks[0].prepSec).toBe(5);
    // Auditoria com profissional, horários e antes/depois.
    const log = (await call(admin, "GET", `/timer/audit?date=${date}`)).data as Array<{ action: string; actorName: string; summary: string; classIds: string[]; before: unknown; after: unknown }>;
    const entry = log.find((e) => e.action === "class.steps")!;
    expect(entry.actorName).toBe("Bruno");
    expect(entry.classIds).toHaveLength(2);
    expect(entry.summary).toContain("06:00");
    expect(entry.summary).toContain("07:00");
    expect(entry.summary).toContain("tempo");
    expect(entry.before).not.toBeNull();
    // Coach comum não lê a auditoria do dia inteiro.
    expect((await call(asBruno, "GET", `/timer/audit?date=${date}`)).status).toBe(403);
    void room;
  });

  it("coach só edita as próprias aulas; aula em andamento não é alterada", async () => {
    const date = "2027-04-06";
    const { bruno, carla, asBruno, slot } = await setup("perm", date);
    const s6 = await slot("06:00", bruno.id);
    const s7 = await slot("07:00", carla.id);
    const c6 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    await env.DB.prepare("UPDATE timer_class_instances SET status = 'live' WHERE id = ?").bind(c6.id).run();
    const result = await call(asBruno, "POST", "/timer/classes/apply-override", { date, targets: [{ classId: c6.id }, { slotId: s7.id }], content: { blocks: [wod("x", 10)] } });
    expect(result.data[0]).toMatchObject({ ok: false });
    expect(result.data[0].reason).toContain("andamento");
    expect(result.data[1]).toMatchObject({ ok: false, reason: "Sem permissão para esta aula." });
  });

  it("anexos acima do limite são recusados; links precisam ser http(s)", async () => {
    const date = "2027-04-07";
    const big = `data:image/png;base64,${"A".repeat(470_000)}`;
    const images = [0, 1, 2].map((i) => ({ id: `i${i}`, dataUrl: big }));
    const r = await call(admin, "POST", "/timer/programs", { date, title: "Grande", content: { blocks: [wod("a", 10, { staffInfo: { images } })] } });
    expect(r.status).toBe(413);
    const bad = await call(admin, "POST", "/timer/programs", { date, title: "Link", content: { blocks: [wod("a", 10, { staffInfo: { links: [{ url: "javascript:alert(1)" }] } })] } });
    expect(bad.status).toBe(400);
  });
});

describe("V1.5 — observações de aula", () => {
  it("coach registra, outro professor complementa; autor e data ficam gravados", async () => {
    const date = "2027-04-08";
    const { bruno, asBruno, asCarla, slot } = await setup("notes", date);
    const s6 = await slot("06:00", bruno.id);
    const c6 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    expect((await call(asBruno, "POST", `/timer/classes/${c6.id}/notes`, { text: "Aluno novo: adaptar pull-up" })).status).toBe(201);
    expect((await call(asCarla, "POST", `/timer/classes/${c6.id}/notes`, { text: "Fiz o acompanhamento" })).status).toBe(201);
    expect((await call(asCarla, "POST", `/timer/classes/${c6.id}/notes`, { text: "   " })).status).toBe(400);
    const notes = (await call(asBruno, "GET", `/timer/classes/${c6.id}/notes`)).data as Array<{ authorName: string; text: string; createdAt: string }>;
    expect(notes.map((n) => n.authorName)).toEqual(["Bruno", "Carla"]);
    expect(notes[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const tv: TimerActor = { role: "display", userId: "device:x", email: null, name: "TV", memberId: null, roomId: null, deviceId: "x" };
    expect((await call(tv, "GET", `/timer/classes/${c6.id}/notes`)).status).toBe(403);
  });
});

describe("V1.5 — TV não recebe informações ao profissional", () => {
  it("display/today usa o treino padrão publicado sem texto, links ou anexos privados", async () => {
    const now = Date.now();
    const today = zonedParts(now).date;
    const { room, bruno, slot } = await setup("tvpriv", today);
    const content = {
      staffInfo: { text: "PRIVADO-GERAL" },
      blocks: [wod("p", 10, { coachNotes: "PRIVADO-NOTA", staffInfo: { text: "PRIVADO-ETAPA", links: [{ label: "vídeo", url: "https://exemplo.com/PRIVADO-LINK" }], images: [{ id: "i", dataUrl: IMG }] } })],
    };
    const program = (await call(admin, "POST", "/timer/programs", { date: today, title: "Hoje", content })).data;
    await call(admin, "POST", `/timer/programs/${program.id}/publish`, { expectedRevision: 1 });
    await slot("23:58", bruno.id);
    const start = await SELF.fetch(`${ORIGIN}/api/timer/pairing/start`, { method: "POST" });
    const { code } = (await start.json()) as { code: string };
    const pairCookie = start.headers.get("set-cookie")!.split(";")[0];
    await call(admin, "POST", "/timer/pairing/claim", { code, roomId: room.id, name: "TV" });
    const paired = await SELF.fetch(`${ORIGIN}/api/timer/pairing/status`, { headers: { cookie: pairCookie } });
    const deviceCookie = paired.headers.getSetCookie().find((c) => c.startsWith("z3_device="))!.split(";")[0];
    const body = await (await SELF.fetch(`${ORIGIN}/api/timer/display/today`, { headers: { cookie: deviceCookie } })).text();
    expect(body).toContain("21-15-9");
    expect(body).not.toContain("PRIVADO");
    expect(body).not.toContain("data:image");
  });
});
