import { SELF } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import {
  ClockOffsetEstimator,
  type ClockPosition,
  type CommandResult,
  type RoomState,
  type ServerMessage,
  acceptRoomState,
  displaySeconds,
  effectivePresentation,
  formatClock,
  noticeAllowance,
  normalizeNotices,
  position,
  transitionWarning,
  tvPanel,
} from "@workspace/timer-engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/**
 * Operação 23/12 (Tarefa A) — sincronização Coach (celular) × PC × TV pelo Durable Object TimerRoom.
 *
 * Relógio simulado: `vi.setSystemTime` congela o Date.now() do isolate de teste, que é o mesmo do
 * DO local (workerd do Vitest). O tempo só anda quando o teste manda (`at(segundos)`), então o fluxo
 * de 10 min roda em milissegundos reais. Cada cliente tem o próprio relógio local desalinhado
 * (como uma TV com hora errada) e estima o relógio do servidor por ping/pong, igual à interface.
 * Limite: é workerd local, não Cloudflare real nem TV física.
 */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const T0 = Date.UTC(2027, 2, 1, 9, 0, 0); // 01/03/2027 06:00 em Brasília
const S = 1000;

const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin PC", memberId: null, roomId: null, deviceId: null };

async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T; response: Response }> {
  const request = new Request(`${ORIGIN}/api${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, ...(path.split("?")[0].endsWith("/ws") ? { upgrade: "websocket" } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = response.status === 101 ? "" : await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null, response };
}

const at = (sec: number) => vi.setSystemTime(new Date(T0 + sec * S));

/**
 * Cliente simulado com a mesma regra da interface (`useRoom`): aceita só estados não mais antigos
 * (`acceptRoomState`), estima o relógio do servidor por ping/pong e calcula o tempo localmente com
 * `position()` — nenhuma requisição por segundo.
 */
class Client {
  room: RoomState | null = null;
  readonly estimator = new ClockOffsetEstimator();
  private ws: (WebSocket & { accept(): void }) | null = null;
  private inbox: ServerMessage[] = [];
  private seq = 0;
  ignoredStale = 0;

  constructor(readonly name: string, readonly open: () => Promise<Response>, readonly skewMs: number) {}

  /** Relógio local do aparelho (desalinhado de propósito). */
  localNow() {
    return Date.now() + this.skewMs;
  }

  async connect() {
    const response = await this.open();
    expect(response.status, `${this.name}: upgrade WebSocket`).toBe(101);
    const ws = (response as Response & { webSocket: WebSocket & { accept(): void } }).webSocket;
    ws.accept();
    this.inbox = [];
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String((event as MessageEvent).data)) as ServerMessage;
      if (msg.type === "state") this.receive(msg.room);
      this.inbox.push(msg);
    });
    this.ws = ws;
    await this.next((m) => m.type === "state");
    await this.ping();
  }

  /** Queda de rede: o socket fecha; o último estado fica na tela e a contagem local continua. */
  drop() {
    this.ws?.close(1001, "queda simulada");
    this.ws = null;
  }

  receive(room: RoomState) {
    if (acceptRoomState(this.room, room)) this.room = room;
    else this.ignoredStale += 1;
  }

  private async next(predicate: (m: ServerMessage) => boolean, timeoutMs = 4000): Promise<ServerMessage> {
    const started = performance.now(); // performance.now() não é afetado pelo relógio simulado
    for (;;) {
      const found = this.inbox.find(predicate);
      if (found) {
        this.inbox.splice(this.inbox.indexOf(found), 1);
        return found;
      }
      if (performance.now() - started > timeoutMs) throw new Error(`${this.name}: timeout aguardando mensagem`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async ping() {
    const t0 = this.localNow();
    this.ws!.send(JSON.stringify({ type: "ping", t0 }));
    const pong = (await this.next((m) => m.type === "pong" && m.t0 === t0)) as Extract<ServerMessage, { type: "pong" }>;
    this.estimator.addSample(t0, pong.serverNow, this.localNow());
  }

  async send(command: unknown, expectedVersion?: number): Promise<{ result: CommandResult; version: number }> {
    const commandId = `${this.name}-${++this.seq}-${Math.random().toString(36).slice(2, 10)}`;
    this.ws!.send(JSON.stringify({ type: "command", envelope: { commandId, command, ...(expectedVersion === undefined ? {} : { expectedVersion }) } }));
    const ack = (await this.next((m) => m.type === "ack" && m.commandId === commandId)) as Extract<ServerMessage, { type: "ack" }>;
    return { result: ack.result, version: ack.version };
  }

  async ok(command: unknown) {
    const r = await this.send(command);
    expect(r.result.ok, `${this.name}: ${JSON.stringify(command)} → ${r.result.message ?? r.result.code}`).toBe(true);
    return r;
  }

  async waitVersion(version: number) {
    const started = performance.now();
    while (!this.room || this.room.version < version) {
      if (performance.now() - started > 4000) throw new Error(`${this.name}: não recebeu a versão ${version} (tem ${this.room?.version})`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /** Hora do servidor estimada por este aparelho. */
  serverNow() {
    return this.localNow() + this.estimator.offset;
  }

  pos(): ClockPosition {
    const s = this.room!.session!;
    return position(s.timeline, s.clock, this.serverNow());
  }

  /** O que a tela mostra: valor do cronômetro, fase e etapa. */
  shown() {
    const p = this.pos();
    return { text: formatClock(displaySeconds(p) * 1000), phase: p.phase, step: p.segment?.blockIndex ?? null, kind: p.segment?.kind ?? null, armed: p.armed };
  }
}

/** Pareia uma TV com a sala (fluxo real: código → claim pelo admin → cookie do dispositivo). */
async function pairTv(roomId: string): Promise<string> {
  const start = await SELF.fetch(`${ORIGIN}/api/timer/pairing/start`, { method: "POST" });
  const { code } = (await start.json()) as { code: string };
  const pairCookie = start.headers.get("set-cookie")!.split(";")[0];
  expect((await call(admin, "POST", "/timer/pairing/claim", { code, roomId, name: "TV sync" })).status).toBe(201);
  const paired = await SELF.fetch(`${ORIGIN}/api/timer/pairing/status`, { headers: { cookie: pairCookie } });
  return paired.headers.getSetCookie().find((c) => c.startsWith("z3_device="))!.split(";")[0];
}

async function setupClass(date: string, blocks: unknown[]) {
  const room = (await call(admin, "POST", "/timer/rooms", { name: `Sala sync ${date}` })).data;
  const coachM = (await call(admin, "POST", "/timer/members", { email: `coach-sync-${date}@example.invalid`, displayName: "Coach Sync", role: "coach" })).data;
  const coach: TimerActor = { role: "coach", userId: `user_${coachM.id}`, email: coachM.email, name: coachM.displayName, memberId: coachM.id, roomId: null, deviceId: null };
  const created = await call(admin, "POST", "/timer/programs", { date, title: "Aula sync", content: { defaultPrepSec: 10, blocks } });
  expect(created.status, JSON.stringify(created.data)).toBe(201);
  const program = created.data;
  await call(admin, "POST", `/timer/programs/${program.id}/publish`, { expectedRevision: 1 });
  const cls = (await call(admin, "POST", "/timer/classes", { date, roomId: room.id, startTime: "06:00", durationMin: 60, title: "CrossFit", coachId: coachM.id, programId: program.id })).data;
  const deviceCookie = await pairTv(room.id);
  return {
    room,
    cls,
    phone: new Client("celular", async () => (await call(coach, "GET", `/timer/rooms/${room.id}/ws`)).response, -4_000),
    pc: new Client("pc", async () => (await call(admin, "GET", `/timer/rooms/${room.id}/ws`)).response, 1_500),
    // TV pareada de verdade (cookie z3_device), pelo fetch público do Worker.
    tv: new Client("tv", () => SELF.fetch(`${ORIGIN}/api/timer/display/ws`, { headers: { cookie: deviceCookie, upgrade: "websocket" } }), 37_000),
  };
}

/** Os três aparelhos com o mesmo estado (versão e relógio) e a mesma leitura na tela. */
function expectSame(clients: Client[], label: string) {
  const [first, ...rest] = clients;
  for (const c of rest) {
    expect(c.room?.version, `${label}: versão ${c.name} × ${first.name}`).toBe(first.room?.version);
    expect(c.room?.session?.clock, `${label}: relógio ${c.name} × ${first.name}`).toEqual(first.room?.session?.clock);
    expect(c.shown(), `${label}: tela ${c.name} × ${first.name}`).toEqual(first.shown());
  }
  return first.shown();
}

async function allAt(clients: Client[], version: number) {
  for (const c of clients) await c.waitVersion(version);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("Operação 23/12 — sincronização Coach × PC × TV (TimerRoom local, relógio simulado)", () => {
  it("três aparelhos com relógios desalinhados mostram o mesmo estado/versão; queda do WebSocket no meio da aula reconecta sem salto de tempo", async () => {
    const { cls, phone, pc, tv } = await setupClass("2027-03-01", [
      { id: "wod", category: "wod", name: "AMRAP 10", description: "AMRAP 10 min", timer: { format: "amrap", durationSec: 600 } },
    ]);
    vi.useFakeTimers({ toFake: ["Date"] });
    at(0);
    const all = [phone, pc, tv];
    for (const c of all) await c.connect();
    // Relógios locais com −4 s, +1,5 s e +37 s: o ping/pong corrige (RTT 0 no relógio congelado).
    expect(Math.round(tv.serverNow())).toBe(T0);
    expect(Math.round(phone.serverNow())).toBe(T0);

    let v = (await phone.ok({ type: "session.loadClass", classInstanceId: cls.id })).version;
    await allAt(all, v);
    v = (await phone.ok({ type: "clock", action: "start" })).version;
    await allAt(all, v);
    expect(expectSame(all, "t=0")).toMatchObject({ text: "0:10", phase: "preparing" });
    at(10);
    expect(expectSame(all, "t=10")).toMatchObject({ text: "10:00", phase: "running" });
    at(100);
    expect(expectSame(all, "t=100").text).toBe("8:30");

    // Queda do WebSocket da TV aos 2:00 de aula. Sem rede, a TV continua contando do último estado.
    at(130);
    tv.drop();
    at(150);
    expect(tv.shown().text).toBe("7:40");
    // Reconecta 25 s depois: recebe o estado completo e segue no mesmo ponto (sem salto).
    at(155);
    const before = tv.shown();
    await tv.connect();
    expect(tv.shown()).toEqual(before);
    expect(expectSame(all, "após reconectar a TV").text).toBe("7:35");

    // Queda do celular; o PC pausa e retoma enquanto o celular está fora.
    at(200);
    phone.drop();
    at(205);
    v = (await pc.ok({ type: "clock", action: "pause" })).version;
    await tv.waitVersion(v);
    at(235);
    expect(tv.shown()).toMatchObject({ text: "6:45", phase: "paused" });
    expect(phone.shown().text, "celular offline ainda conta pelo último estado").toBe("6:15");
    // O celular volta: recebe o estado pausado (versão do PC), sem "voltar" o tempo depois.
    await phone.connect();
    expect(expectSame(all, "celular reconectado com sala pausada")).toMatchObject({ text: "6:45", phase: "paused" });
    at(245);
    v = (await phone.ok({ type: "clock", action: "resume" })).version;
    await allAt(all, v);
    at(246);
    expect(expectSame(all, "retomada").text).toBe("6:44");

    // Um estado antigo que chegue atrasado (ex.: resposta HTTP do fallback) não regride a tela.
    const stale = { ...tv.room!, version: tv.room!.version - 3, session: { ...tv.room!.session!, clock: { ...tv.room!.session!.clock, status: "paused" as const } } };
    tv.receive(stale);
    expect(tv.ignoredStale).toBe(1);
    expect(tv.shown().phase).toBe("running");

    // Fim: 600 s esportivos (pausa de 40 s fora da conta) → encerrado nos três.
    at(10 + 600 + 40);
    expect(expectSame(all, "fim")).toMatchObject({ text: "0:00", phase: "finished" });
    for (const c of all) c.drop();
  });

  it("fluxo completo de 10 min: preparação de 10 s, troca de etapas congelada até Iniciar, aviso na TV e retorno à aula", async () => {
    // 2:00 + 6:00 + 2:00 = 10:00 de tempo esportivo; 10 s de preparação por etapa (não conta).
    const { cls, phone, pc, tv } = await setupClass("2027-03-02", [
      { id: "aq", category: "aquecimento", name: "Aquecimento", description: "Mobilidade", timer: { format: "countdown", durationSec: 120 } },
      { id: "wod", category: "wod", name: "WOD", description: "AMRAP 6: 10 burpees, 15 air squats", timer: { format: "amrap", durationSec: 360 } },
      { id: "core", category: "core", name: "Core", description: "Prancha", timer: { format: "countdown", durationSec: 120 } },
    ]);
    vi.useFakeTimers({ toFake: ["Date"] });
    at(0);
    const all = [phone, pc, tv];
    for (const c of all) await c.connect();
    let v = (await phone.ok({ type: "session.loadClass", classInstanceId: cls.id })).version;
    await allAt(all, v);
    expect(tv.room!.session!.content.blocks.map((b) => b.name)).toEqual(["Aquecimento", "WOD", "Core"]);

    // Etapa 1: Iniciar → preparação 0:10 → 2:00.
    v = (await phone.ok({ type: "clock", action: "start" })).version;
    await allAt(all, v);
    expect(expectSame(all, "largada")).toMatchObject({ text: "0:10", phase: "preparing", step: 0 });
    expect(tvPanel(tv.pos(), tv.serverNow()).mode).toBe("prep");
    at(10);
    expect(expectSame(all, "aquecimento")).toMatchObject({ text: "2:00", phase: "running", step: 0, kind: "work" });
    at(130);
    // Fim da etapa (transição manual): segura no fim aguardando o coach.
    expect(expectSame(all, "fim do aquecimento")).toMatchObject({ phase: "transition", step: 0 });

    // Troca de etapa: a preparação da etapa 2 entra CONGELADA em 0:10 e não anda sozinha.
    at(135);
    v = (await phone.ok({ type: "clock", action: "stepNext", expectSegment: phone.pos().segmentIndex })).version;
    await allAt(all, v);
    for (const sec of [135, 150, 165]) {
      at(sec);
      expect(expectSame(all, `prep congelada t=${sec}`)).toMatchObject({ text: "0:10", step: 1, kind: "prep", armed: true });
    }
    expect(tvPanel(tv.pos(), tv.serverNow()).detail).toBe("Aguardando o coach iniciar");
    v = (await phone.ok({ type: "clock", action: "resume" })).version;
    await allAt(all, v);
    at(170);
    expect(expectSame(all, "prep etapa 2").text).toBe("0:05");
    at(175);
    // O WOD começa com a duração integral (6:00, não 5:50 — regressão do commit c865586).
    expect(expectSame(all, "WOD começa")).toMatchObject({ text: "6:00", phase: "running", step: 1, kind: "work" });

    // Aviso rápido do coach na TV durante o WOD: não mexe no cronômetro; TV mostra faixa (compacto).
    at(235);
    const clockBefore = structuredClone(tv.room!.session!.clock);
    v = (await phone.ok({ type: "oneShot", kind: "notice", title: "Hidratação", message: "Água no intervalo entre os rounds." })).version;
    await allAt(all, v);
    expect(tv.room!.oneShot).toMatchObject({ kind: "notice", title: "Hidratação", at: T0 + 235 * S });
    expect(tv.room!.session!.clock, "aviso não altera o relógio").toEqual(clockBefore);
    const quick = normalizeNotices([{ id: "quick", title: "Hidratação", message: "x", mode: "frequency", perHour: 1, durationSec: 12, presentation: "band", animation: "fade", priority: 3 }])[0];
    const warn = transitionWarning(tv.room!.session!.timeline, tv.pos()).show;
    const allowance = noticeAllowance(tv.pos(), warn);
    expect(allowance).toBe("compact");
    expect(effectivePresentation(quick, allowance)).toBe("band");
    expect(effectivePresentation({ ...quick, presentation: "fullscreen" }, allowance), "tela cheia vira faixa em atividade").toBe("band");
    expect(expectSame(all, "com aviso").text).toBe("5:00");
    // 12 s depois o aviso sai e a TV continua exatamente na contagem da aula.
    at(235 + 12);
    expect(expectSame(all, "aviso terminou")).toMatchObject({ text: "4:48", phase: "running", step: 1 });
    // Nos últimos 10 s o aviso fica bloqueado (cronômetro tem prioridade).
    at(175 + 355);
    expect(noticeAllowance(tv.pos(), transitionWarning(tv.room!.session!.timeline, tv.pos()).show)).toBe("blocked");

    // Fim do WOD → etapa 3: pular a preparação deixa o workout congelado em 2:00 (não inicia sozinho).
    at(175 + 360);
    expect(expectSame(all, "fim do WOD").phase).toBe("transition");
    at(540);
    v = (await phone.ok({ type: "clock", action: "stepNext", expectSegment: phone.pos().segmentIndex })).version;
    await allAt(all, v);
    v = (await phone.ok({ type: "clock", action: "skipPrep" })).version;
    await allAt(all, v);
    for (const sec of [540, 560]) {
      at(sec);
      expect(expectSame(all, `workout congelado t=${sec}`)).toMatchObject({ text: "2:00", step: 2, kind: "work", armed: true });
    }
    v = (await phone.ok({ type: "clock", action: "resume" })).version;
    await allAt(all, v);
    at(561);
    expect(expectSame(all, "core").text).toBe("1:59");
    at(560 + 120);
    const end = expectSame(all, "fim da aula");
    expect(end.phase).toBe("finished");
    expect(tv.pos().sportElapsedMs, "tempo esportivo = 10:00 exatos").toBe(600 * S);

    // A sessão termina no D1 ao consultar a sala (settle) e a TV mostra o quadro final.
    const state = await call(admin, "GET", `/timer/rooms/${tv.room!.roomId}/state`);
    expect(state.data.room.session.clock.status).toBe("finished");
    for (const c of all) c.drop();
  });
});
