import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/**
 * Medição local repetível (auditorias V1.6). workerd + D1 local + Durable Object do Vitest.
 * Não é telemetria real: o relógio do workerd só avança em I/O, então os tempos refletem
 * principalmente as idas ao D1/DO. Serve para comparar antes × depois na mesma máquina.
 */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "bench@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };
const SAMPLES = 30;

async function call(actor: TimerActor, method: string, path: string, body?: unknown) {
  const request = new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response.text();
  return { status: response.status, bytes: text.length, data: text ? JSON.parse(text) : null };
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
async function measure(label: string, fn: (i: number) => Promise<{ bytes: number; status: number }>) {
  const times: number[] = [];
  let bytes = 0;
  for (let i = 0; i < SAMPLES; i += 1) {
    const t0 = performance.now();
    const r = await fn(i);
    times.push(performance.now() - t0);
    bytes = r.bytes;
    expect(r.status, label).toBeLessThan(300);
  }
  times.sort((a, b) => a - b);
  return { operacao: label, amostras: SAMPLES, p50_ms: Number(pct(times, 50).toFixed(2)), p95_ms: Number(pct(times, 95).toFixed(2)), bytes_resposta: bytes };
}

describe("medição local (auditoria)", () => {
  it("grade do dia, presença, comando e estado da TV", async () => {
    const date = "2031-05-05";
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Sala bench" })).data;
    const coach = (await call(admin, "POST", "/timer/members", { email: "bench-coach@example.invalid", displayName: "Coach", role: "coach" })).data;
    await call(admin, "POST", "/timer/grade", { memberId: coach.id, title: "CrossFit", roomId: room.id, startDate: date, endDate: "2031-05-31", weekdays: [1, 2, 3, 4, 5], times: ["06:00", "07:00", "08:00", "12:00", "17:00", "18:00", "19:00"], durationMin: 60, capacity: 18 });
    await call(admin, "POST", "/timer/programs", { date, title: "Treino", status: "published", content: { blocks: [{ id: "w", category: "wod", name: "AMRAP", timer: { format: "amrap", durationSec: 600 } }] } });
    const day = await call(admin, "GET", `/timer/classes?from=${date}&to=${date}`);
    const first = day.data[0];
    const cls = first.id ? first : (await call(admin, "POST", "/timer/classes/ensure", { slotId: first.slotId, date })).data;
    await call(admin, "POST", `/timer/rooms/${room.id}/command`, { commandId: "bench-load-0001", command: { type: "session.loadClass", classInstanceId: cls.id, force: true } });

    const results = [];
    results.push(await measure("GET grade do dia (7 aulas)", () => call(admin, "GET", `/timer/classes?from=${date}&to=${date}`)));
    results.push(await measure("GET grade da semana", () => call(admin, "GET", `/timer/classes?from=${date}&to=2031-05-11`)));
    let revision = cls.revision;
    results.push(await measure("PATCH presença da aula", async (i) => {
      const r = await call(admin, "PATCH", `/timer/classes/${cls.id}`, { enrolledCount: 10 + (i % 5), expectedRevision: revision });
      revision = r.data?.revision ?? revision;
      return r;
    }));
    results.push(await measure("POST comando do cronômetro (iniciar/pausar)", (i) =>
      call(admin, "POST", `/timer/rooms/${room.id}/command`, { commandId: `bench-cmd-${String(i).padStart(4, "0")}`, command: { type: "clock", action: i === 0 ? "start" : i % 2 ? "pause" : "resume" } })));
    results.push(await measure("GET estado da sala (TV reconectando)", () => call(admin, "GET", `/timer/rooms/${room.id}/state`)));
    console.log(`BENCH_JSON ${JSON.stringify(results)}`);
  }, 120_000);
});
