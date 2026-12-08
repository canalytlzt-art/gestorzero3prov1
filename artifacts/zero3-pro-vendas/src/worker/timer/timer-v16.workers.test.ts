import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/** Testes de integração da V1.6 (D1 local, workerd). Nada remoto. */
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

describe("V1.6 — presença por ocorrência", () => {
  it("capacidade herdada; zero ≠ não informado; coach só na própria aula; conflito não sobrescreve; 06h e 07h independentes", async () => {
    const date = "2027-04-05"; // segunda
    const { room, bruno, carla, asBruno, asCarla } = await setup("attn");
    const s6 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "06:00", durationMin: 60, title: "CrossFit", defaultCoachId: bruno.id, capacity: 18 })).data;
    const s7 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "07:00", durationMin: 60, title: "CrossFit", defaultCoachId: carla.id, capacity: 18 })).data;
    const c6 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    const c7 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s7.id, date })).data;
    expect(c6.capacity).toBe(18);
    expect(c6.presentCount).toBeNull(); // nunca presumido pela capacidade
    expect(c6.attendanceRev).toBe(0);

    // Coach não registra presença da aula de outro coach.
    expect((await call(asBruno, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: 3, expectedRev: 0 })).status).toBe(403);
    const ok = await call(asBruno, "PUT", `/timer/classes/${c6.id}/attendance`, { presentCount: 15, expectedRev: 0 });
    expect(ok.status).toBe(200);
    expect([ok.data.presentCount, ok.data.presentByName, ok.data.attendanceRev]).toEqual([15, "Bruno", 1]);

    // Segunda tela com revisão antiga: 409 com o valor atual, sem sobrescrever.
    const stale = await call(admin, "PUT", `/timer/classes/${c6.id}/attendance`, { presentCount: 12, expectedRev: 0 });
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe("attendance_conflict");
    expect(stale.data.current.presentCount).toBe(15);
    expect((await call(admin, "GET", `/timer/classes/${c6.id}`)).data.class.presentCount).toBe(15);

    // Zero é um valor; null volta a "não informado".
    expect((await call(asCarla, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: 0, expectedRev: 0 })).data.presentCount).toBe(0);
    expect((await call(asCarla, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: null, expectedRev: 1 })).data.presentCount).toBeNull();

    // Mudança futura da capacidade na grade não altera a aula já materializada.
    await call(admin, "PATCH", `/timer/slots/${s6.id}`, { ...s6, capacity: 24 });
    expect((await call(admin, "GET", `/timer/classes/${c6.id}`)).data.class.capacity).toBe(18);

    // Observações técnica e operacional, independentes por horário.
    await call(asBruno, "POST", `/timer/classes/${c6.id}/notes`, { text: "Aluno novo: ring row no lugar de pull-up", kind: "tecnica" });
    await call(asBruno, "POST", `/timer/classes/${c6.id}/notes`, { text: "Ar-condicionado desligado" });
    const n6 = (await call(asBruno, "GET", `/timer/classes/${c6.id}/notes`)).data;
    const n7 = (await call(asCarla, "GET", `/timer/classes/${c7.id}/notes`)).data;
    expect(n6.map((n: { kind: string }) => n.kind)).toEqual(["tecnica", "operacional"]);
    expect(n6[0].authorName).toBe("Bruno");
    expect(n7).toHaveLength(0);

    // Auditoria registra a presença.
    const log = (await call(admin, "GET", `/timer/audit?classId=${c6.id}`)).data;
    expect(log.some((a: { action: string }) => a.action === "class.attendance")).toBe(true);
  });
});
