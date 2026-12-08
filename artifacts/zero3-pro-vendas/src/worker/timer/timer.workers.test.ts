import { SELF } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import type { RoomState, ServerMessage } from "@workspace/timer-engine";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";

const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T; response: Response }> {
  const request = new Request(`${ORIGIN}/api${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      ...(path.split("?")[0].endsWith("/ws") ? { upgrade: "websocket" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    // Mesmo tratamento do fetch principal do Worker.
    response = routeError(error, request);
  }
  const text = response.status === 101 ? "" : await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null, response };
}

const block = (id: string, description: string, extra: Record<string, unknown> = {}) => ({
  id,
  category: "wod",
  name: "WOD",
  description,
  coachNotes: `PRIVADO-${id}`,
  timer: { format: "amrap", durationSec: 600 },
  ...extra,
});

async function setup(date: string) {
  const room = (await call(admin, "POST", "/timer/rooms", { name: `Sala ${date}` })).data;
  const coachA = (await call(admin, "POST", "/timer/members", { email: `a-${date}@example.invalid`, displayName: "Coach A", role: "coach" })).data;
  const coachB = (await call(admin, "POST", "/timer/members", { email: `b-${date}@example.invalid`, displayName: "Coach B", role: "coach" })).data;
  const headM = (await call(admin, "POST", "/timer/members", { email: `h-${date}@example.invalid`, displayName: "Head", role: "head_coach" })).data;
  const actor = (m: { id: string; email: string; displayName: string; role: TimerActor["role"] }): TimerActor => ({
    role: m.role, userId: `user_${m.id}`, email: m.email, name: m.displayName, memberId: m.id, roomId: null, deviceId: null,
  });
  return { room, coachA: actor(coachA), coachB: actor(coachB), head: actor(headM), members: { coachA, coachB } };
}

function openSocket(response: Response) {
  const ws = (response as Response & { webSocket: WebSocket & { accept(): void } }).webSocket;
  expect(response.status, "upgrade WebSocket").toBe(101);
  expect(ws).toBeTruthy();
  ws.accept();
  const messages: ServerMessage[] = [];
  const waiters: Array<() => void> = [];
  ws.addEventListener("message", (event) => {
    messages.push(JSON.parse(String((event as MessageEvent).data)));
    waiters.splice(0).forEach((fn) => fn());
  });
  const next = async (predicate: (m: ServerMessage) => boolean, timeoutMs = 3000): Promise<ServerMessage> => {
    const started = Date.now();
    for (;;) {
      const found = messages.find(predicate);
      if (found) {
        messages.splice(messages.indexOf(found), 1);
        return found;
      }
      if (Date.now() - started > timeoutMs) throw new Error("timeout aguardando mensagem WS");
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  };
  return { ws, messages, next };
}

describe("Timer — programação, aulas e permissões (D1 local)", () => {
  it("rascunho, publicação agendada e visibilidade por perfil", async () => {
    const date = "2026-12-07";
    const { coachA } = await setup(date);
    const created = await call(admin, "POST", "/timer/programs", { date, title: "Segunda", content: { blocks: [block("b1", "AMRAP 10")] } });
    expect(created.status).toBe(201);
    expect(created.data.status).toBe("draft");
    // Coach não vê rascunho.
    expect((await call(coachA, "GET", `/timer/programs?from=${date}&to=${date}`)).data).toHaveLength(0);
    expect((await call(coachA, "GET", `/timer/programs/${created.data.id}`)).status).toBe(404);
    // Coach não publica.
    expect((await call(coachA, "POST", `/timer/programs/${created.data.id}/publish`, { expectedRevision: 1 })).status).toBe(403);
    // Divulgação agendada no futuro continua invisível.
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await call(admin, "POST", `/timer/programs/${created.data.id}/publish`, { expectedRevision: 1, publishAt: future });
    expect(scheduled.data.status).toBe("published");
    expect((await call(coachA, "GET", `/timer/programs?from=${date}&to=${date}`)).data).toHaveLength(0);
    const now = await call(admin, "POST", `/timer/programs/${created.data.id}/publish`, { expectedRevision: 2, publishAt: null });
    expect(now.status).toBe(200);
    const visible = (await call(coachA, "GET", `/timer/programs?from=${date}&to=${date}`)).data;
    expect(visible).toHaveLength(1);
    // Notas privadas são visíveis para professores (não para a TV).
    expect(visible[0].content.blocks[0].coachNotes).toBe("PRIVADO-b1");
    // Concorrência otimista.
    const stale = await call(admin, "PATCH", `/timer/programs/${created.data.id}`, { expectedRevision: 1, title: "x" });
    expect(stale.status).toBe(409);
  });

  it("programação semanal: copiar dia e duplicar semana como rascunho", async () => {
    const { } = await setup("2026-12-14");
    const p = (await call(admin, "POST", "/timer/programs", { date: "2026-12-14", title: "Seg", content: { blocks: [block("x1", "A"), block("x2", "B")] } })).data;
    await call(admin, "POST", "/timer/programs", { date: "2026-12-16", title: "Qua", content: { blocks: [block("x3", "C")] } });
    const copiedBlocks = await call(admin, "POST", "/timer/programs/copy", { programId: p.id, toDate: "2026-12-15", blockIds: ["x2"] });
    expect(copiedBlocks.status).toBe(201);
    expect(copiedBlocks.data.content.blocks).toHaveLength(1);
    expect(copiedBlocks.data.content.blocks[0].description).toBe("B");
    expect(copiedBlocks.data.content.blocks[0].id).not.toBe("x2");
    const week = await call(admin, "POST", "/timer/programs/copy-week", { fromWeekStart: "2026-12-14", toWeekStart: "2026-12-21" });
    expect(week.status).toBe(201);
    expect(week.data.map((x: { date: string }) => x.date).sort()).toEqual(["2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(week.data.every((x: { status: string }) => x.status === "draft")).toBe(true);
  });

  it("aula das 06:00 adaptada não altera a das 07:00 (mesma programação base)", async () => {
    const date = "2026-12-28"; // segunda-feira
    const { room, coachA, coachB, members } = await setup(date);
    const program = (await call(admin, "POST", "/timer/programs", { date, title: "Base", content: { blocks: [block("base", "Base do dia")] } })).data;
    await call(admin, "POST", `/timer/programs/${program.id}/publish`, { expectedRevision: 1 });
    const slot6 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "06:00", durationMin: 60, title: "CrossFit", defaultCoachId: members.coachA.id })).data;
    const slot7 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "07:00", durationMin: 60, title: "CrossFit", defaultCoachId: members.coachB.id })).data;
    const listed = (await call(coachA, "GET", `/timer/classes?from=${date}&to=${date}`)).data;
    // V1.5: o Coach vê só a própria programação (a aula das 07:00 é do coachB).
    expect(listed.filter((c: { slotId: string }) => [slot6.id, slot7.id].includes(c.slotId)).map((c: { slotId: string }) => c.slotId)).toEqual([slot6.id]);
    const c6 = (await call(coachA, "POST", "/timer/classes/ensure", { slotId: slot6.id, date })).data;
    const c7 = (await call(coachB, "POST", "/timer/classes/ensure", { slotId: slot7.id, date })).data;
    // V1.4: sem vínculo fixo — a aula segue o treino PRINCIPAL publicado do dia.
    expect(c6.programId).toBeNull();
    expect((await call(coachA, "GET", `/timer/classes/${c6.id}`)).data.program.id).toBe(program.id);
    // Idempotente.
    expect((await call(coachA, "POST", "/timer/classes/ensure", { slotId: slot6.id, date })).data.id).toBe(c6.id);
    // Coach B não adapta a aula do Coach A.
    const adapted = { blocks: [block("base", "Adaptado só às 06:00")] };
    expect((await call(coachB, "PATCH", `/timer/classes/${c6.id}`, { expectedRevision: c6.revision, override: adapted })).status).toBe(403);
    const ok = await call(coachA, "PATCH", `/timer/classes/${c6.id}`, { expectedRevision: c6.revision, override: adapted });
    expect(ok.status).toBe(200);
    expect((await call(coachA, "GET", `/timer/classes/${c6.id}`)).data.content.blocks[0].description).toBe("Adaptado só às 06:00");
    expect((await call(coachB, "GET", `/timer/classes/${c7.id}`)).data.content.blocks[0].description).toBe("Base do dia");
    expect((await call(admin, "GET", `/timer/programs/${program.id}`)).data.content.blocks[0].description).toBe("Base do dia");
    // Coach não reatribui aulas.
    expect((await call(coachA, "PATCH", `/timer/classes/${c7.id}`, { expectedRevision: c7.revision, coachId: members.coachA.id })).status).toBe(403);
  });

  it("biblioteca é opcional: criar programação não cria modelos", async () => {
    const before = (await call(admin, "GET", "/timer/templates")).data.length;
    await call(admin, "POST", "/timer/programs", { date: "2027-01-04", title: "Sem biblioteca", content: { blocks: [block("t1", "X")] } });
    expect((await call(admin, "GET", "/timer/templates")).data.length).toBe(before);
    const saved = await call(admin, "POST", "/timer/templates", { name: "Fran", content: { blocks: [block("t2", "21-15-9")] } });
    expect(saved.status).toBe(201);
    expect((await call(admin, "GET", "/timer/templates")).data.length).toBe(before + 1);
  });

  it("perfil TV e usuários sem cadastro não acessam o Timer administrativo", async () => {
    const tv: TimerActor = { role: "display", userId: "device:x", email: null, name: "TV", memberId: null, roomId: "r", deviceId: "x" };
    expect((await call(tv, "GET", "/timer/programs?from=2026-12-07&to=2026-12-07")).status).toBe(403);
    expect((await call(tv, "POST", "/timer/rooms", { name: "x" })).status).toBe(403);
    const unauthenticated = await SELF.fetch(`${ORIGIN}/api/timer/me`);
    expect(unauthenticated.status).toBe(401);
    const salesStillProtected = await SELF.fetch(`${ORIGIN}/api/sales`);
    expect(salesStillProtected.status).toBe(401);
  });
});

describe("Timer — pareamento e TV (D1 local)", () => {
  it("TV pareada recebe somente conteúdo publicado e sem notas privadas", async () => {
    const date = "2027-01-11";
    const { room } = await setup(date);
    const start = await SELF.fetch(`${ORIGIN}/api/timer/pairing/start`, { method: "POST" });
    expect(start.status).toBe(201);
    const { code } = (await start.json()) as { code: string };
    const pairCookie = start.headers.get("set-cookie")!.split(";")[0];
    const pending = await SELF.fetch(`${ORIGIN}/api/timer/pairing/status`, { headers: { cookie: pairCookie } });
    expect(((await pending.json()) as { paired: boolean }).paired).toBe(false);
    const claim = await call(admin, "POST", "/timer/pairing/claim", { code, roomId: room.id, name: "TV Box" });
    expect(claim.status).toBe(201);
    expect((await call(admin, "POST", "/timer/pairing/claim", { code, roomId: room.id, name: "TV 2" })).status).toBe(409);
    const paired = await SELF.fetch(`${ORIGIN}/api/timer/pairing/status`, { headers: { cookie: pairCookie } });
    const deviceCookie = paired.headers.getSetCookie().find((c) => c.startsWith("z3_device="))!.split(";")[0];
    expect(deviceCookie).toMatch(/^z3_device=[a-f0-9]{64}$/);
    // O token é entregue uma única vez.
    expect((await SELF.fetch(`${ORIGIN}/api/timer/pairing/status`, { headers: { cookie: pairCookie } })).status).not.toBe(200);
    const today = (await (await SELF.fetch(`${ORIGIN}/api/timer/display/today`, { headers: { cookie: deviceCookie } })).json()) as { room: { id: string }; classes: unknown[] };
    expect(today.room.id).toBe(room.id);
    expect(JSON.stringify(today)).not.toContain("PRIVADO-");
    // TV não acessa rotas administrativas mesmo com o cookie do dispositivo.
    expect((await SELF.fetch(`${ORIGIN}/api/timer/programs?from=${date}&to=${date}`, { headers: { cookie: deviceCookie } })).status).toBe(401);
    // Revogação.
    await call(admin, "DELETE", `/timer/devices/${claim.data.deviceId}`);
    expect((await SELF.fetch(`${ORIGIN}/api/timer/display/today`, { headers: { cookie: deviceCookie } })).status).toBe(401);
  });
});

describe("Timer — limite de pareamento", () => {
  it("limita códigos pendentes por origem sem bloquear outras origens", async () => {
    const start = (ip: string) => SELF.fetch(`${ORIGIN}/api/timer/pairing/start`, { method: "POST", headers: { "cf-connecting-ip": ip } });
    for (let i = 0; i < 5; i += 1) expect((await start("203.0.113.7")).status).toBe(201);
    const limited = await start("203.0.113.7");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("120");
    expect(((await limited.json()) as { code: string }).code).toBe("pairing_rate_limited");
    expect((await start("198.51.100.9")).status).toBe(201);
    // O IP não é armazenado em claro.
    const stored = await env.DB.prepare("SELECT origin_hash FROM timer_pairing_codes WHERE origin_hash IS NOT NULL").all<{ origin_hash: string }>();
    expect(JSON.stringify(stored.results)).not.toContain("203.0.113.7");
  });
});

describe("Timer — sessão ao vivo no Durable Object", () => {
  it("sincroniza duas telas, impede intrusos, ignora duplicados e esconde notas da TV", async () => {
    const date = "2027-01-18";
    const { room, coachA, coachB, members } = await setup(date);
    const program = (await call(admin, "POST", "/timer/programs", { date, title: "Live", content: { blocks: [block("live", "WOD ao vivo", { prepSec: 10 })] } })).data;
    await call(admin, "POST", `/timer/programs/${program.id}/publish`, { expectedRevision: 1 });
    const cls = (await call(admin, "POST", "/timer/classes", { date, roomId: room.id, startTime: "06:00", durationMin: 60, title: "CrossFit", coachId: members.coachA.id, programId: program.id })).data;

    const phone = openSocket((await call(coachA, "GET", `/timer/rooms/${room.id}/ws`)).response);
    const viewer = openSocket((await call(coachB, "GET", `/timer/display/ws?room=${room.id}`)).response);
    await phone.next((m) => m.type === "state");
    await viewer.next((m) => m.type === "state");

    const send = (sock: ReturnType<typeof openSocket>, commandId: string, command: unknown, expectedVersion?: number) =>
      sock.ws.send(JSON.stringify({ type: "command", envelope: { commandId, command, ...(expectedVersion === undefined ? {} : { expectedVersion }) } }));

    send(phone, "cmd-load-0001", { type: "session.loadClass", classInstanceId: cls.id });
    const loadAck = (await phone.next((m) => m.type === "ack")) as Extract<ServerMessage, { type: "ack" }>;
    expect(loadAck.result.ok).toBe(true);
    const tvState = (await viewer.next((m) => m.type === "state" && !!(m as { room: RoomState }).room.session)) as Extract<ServerMessage, { type: "state" }>;
    expect(tvState.room.session?.content.blocks[0].coachNotes).toBe("");
    expect(JSON.stringify(tvState)).not.toContain("PRIVADO-");

    send(phone, "cmd-start-001", { type: "clock", action: "start" });
    expect(((await phone.next((m) => m.type === "ack")) as Extract<ServerMessage, { type: "ack" }>).result.ok).toBe(true);
    const phoneState = (await phone.next((m) => m.type === "state" && (m as { room: RoomState }).room.session?.clock.status === "running")) as Extract<ServerMessage, { type: "state" }>;
    const tvRunning = (await viewer.next((m) => m.type === "state" && (m as { room: RoomState }).room.session?.clock.status === "running")) as Extract<ServerMessage, { type: "state" }>;
    expect(tvRunning.room.session?.clock).toEqual(phoneState.room.session?.clock);
    expect(tvRunning.room.version).toBe(phoneState.room.version);

    // Duplicado não reaplica; Coach B (outra aula) não opera a sessão do Coach A.
    send(phone, "cmd-start-001", { type: "clock", action: "start" });
    expect(((await phone.next((m) => m.type === "ack")) as Extract<ServerMessage, { type: "ack" }>).result.code).toBe("duplicate");
    const intruder = await call(coachB, "POST", `/timer/rooms/${room.id}/command`, { commandId: "cmd-intr-0001", command: { type: "clock", action: "pause" } });
    expect(intruder.status).toBe(403);

    // Comandos concorrentes com a mesma versão: só o primeiro aplica.
    const version = phoneState.room.version;
    const p1 = await call(coachA, "POST", `/timer/rooms/${room.id}/command`, { commandId: "cmd-pause-001", expectedVersion: version, command: { type: "clock", action: "pause" } });
    const p2 = await call(coachA, "POST", `/timer/rooms/${room.id}/command`, { commandId: "cmd-pause-002", expectedVersion: version, command: { type: "clock", action: "pause" } });
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(409);

    // Reconexão: um novo socket recebe o estado atual completo (pausado).
    const again = openSocket((await call(coachA, "GET", `/timer/rooms/${room.id}/ws`)).response);
    const resumed = (await again.next((m) => m.type === "state")) as Extract<ServerMessage, { type: "state" }>;
    expect(resumed.room.session?.clock.status).toBe("paused");

    // Ping/pong para sincronização de relógio.
    again.ws.send(JSON.stringify({ type: "ping", t0: 123 }));
    const pong = (await again.next((m) => m.type === "pong")) as Extract<ServerMessage, { type: "pong" }>;
    expect(pong.t0).toBe(123);
    expect(typeof pong.serverNow).toBe("number");

    // A aula ficou "live" e registrada; edição silenciosa da aula é bloqueada.
    const live = (await call(admin, "GET", `/timer/classes/${cls.id}`)).data.class;
    expect(live.status).toBe("live");
    const blocked = await call(admin, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: live.revision, override: { blocks: [block("z", "x")] } });
    expect(blocked.status).toBe(409);
    for (const s of [phone, viewer, again]) s.ws.close(1000, "fim");
  });
});
