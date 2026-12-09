import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import { DEVICE_COOKIE, sha256Hex, type TimerActor } from "./access";
import { linkCookieName } from "./display-links";
import { handleTimerPublicRequest, routeTimer } from "./routes";

/** Tela da TV por link fixo: token, sessão por sala, revogação e escopo (D1 + DO locais). */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T; headers: Headers }> {
  const request = new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null, headers: response.headers };
}

/** Navegador da TV: guarda cookies como um navegador (sem login). */
class Browser {
  jar = new Map<string, string>();
  cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async pub<T = any>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<{ status: number; data: T; headers: Headers; response: Response | null }> {
    const request = new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN, cookie: this.cookie(), ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let response: Response | null;
    try {
      response = await handleTimerPublicRequest(request, env, new URL(request.url).pathname.slice(4));
    } catch (error) {
      response = routeError(error, request);
    }
    if (!response) return { status: 0, data: null as T, headers: new Headers(), response: null };
    for (const c of response.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      this.jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    if (response.status === 101) return { status: 101, data: null as T, headers: response.headers, response };
    const text = await response.text();
    return { status: response.status, data: text ? JSON.parse(text) : null, headers: response.headers, response };
  }
}

const tokenOf = (path: string) => path.split("#tv=")[1];

describe("Tela da TV por link fixo", () => {
  it("cria com a sala, não duplica, sobrevive a renomear e só administra com rooms.manage", async () => {
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Bela Vista" })).data;
    const a = await call(admin, "GET", `/timer/rooms/${room.id}/display-link`);
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toBe("no-store");
    expect(a.data).toMatchObject({ active: true, version: 1 });
    expect(a.data.path).toMatch(new RegExp(`^/tv\\?sala=${room.id}#tv=1\\.[A-Za-z0-9_-]{43}$`));
    // Reabrir não duplica; renomear não muda o link.
    await call(admin, "PATCH", `/timer/rooms/${room.id}`, { name: "Bela Vista (nova)", active: true });
    const b = await call(admin, "GET", `/timer/rooms/${room.id}/display-link`);
    expect(b.data.path).toBe(a.data.path);
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM timer_display_links WHERE room_id = ?").bind(room.id).first<{ n: number }>();
    expect(rows?.n).toBe(1);
    // Sala antiga (sem linha) ganha o recurso ao abrir, sem recriar a sala.
    const ts = new Date().toISOString();
    await env.DB.prepare("INSERT INTO timer_rooms (id, name, active, created_at, updated_at) VALUES ('sala-antiga', 'Sala antiga', 1, ?, ?)").bind(ts, ts).run();
    expect((await call(admin, "GET", "/timer/rooms/sala-antiga/display-link")).data.version).toBe(1);
    // Perfil sem rooms.manage não lê nem altera.
    const m = (await call(admin, "POST", "/timer/members", { email: "coach-link@example.invalid", displayName: "Coach", role: "coach", modality: "CrossFit" })).data;
    const coach: TimerActor = { role: "coach", userId: `user_${m.id}`, email: m.email, name: "Coach", memberId: m.id, roomId: null, deviceId: null };
    expect((await call(coach, "GET", `/timer/rooms/${room.id}/display-link`)).status).toBe(403);
    expect((await call(coach, "POST", `/timer/rooms/${room.id}/display-link/rotate`)).status).toBe(403);
    expect((await call(coach, "POST", `/timer/rooms/${room.id}/display-link/active`, { active: false })).status).toBe(403);
  });

  it("troca token por sessão da sala; duas salas no mesmo navegador; link de outra sala não abre; legado não cai na sala errada", async () => {
    const A = (await call(admin, "POST", "/timer/rooms", { name: "Sala A link" })).data;
    const B = (await call(admin, "POST", "/timer/rooms", { name: "Sala B link" })).data;
    const tA = tokenOf((await call(admin, "GET", `/timer/rooms/${A.id}/display-link`)).data.path);
    const tB = tokenOf((await call(admin, "GET", `/timer/rooms/${B.id}/display-link`)).data.path);
    const tv = new Browser();

    // Sem sessão: nada da sala A (e ID da sala não é credencial).
    expect((await tv.pub("GET", `/timer/display/today?room=${A.id}`)).response).toBeNull();
    // Token adulterado, token de outra sala, sala inexistente: "Link inválido".
    expect((await tv.pub("POST", "/timer/display/link-session", { room: A.id, token: `${tA.slice(0, -1)}${tA.endsWith("A") ? "B" : "A"}` })).data.code).toBe("display_link_invalid");
    expect((await tv.pub("POST", "/timer/display/link-session", { room: A.id, token: tB })).data.code).toBe("display_link_invalid");
    expect((await tv.pub("POST", "/timer/display/link-session", { room: "nao-existe", token: tA })).data.code).toBe("display_link_invalid");

    const ex = await tv.pub("POST", "/timer/display/link-session", { room: A.id, token: tA });
    expect(ex.status).toBe(200);
    expect(ex.headers.get("cache-control")).toBe("no-store");
    expect(ex.headers.get("referrer-policy")).toBe("no-referrer");
    const setCookie = ex.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).not.toContain(tA); // o cookie não é o token do link
    await tv.pub("POST", "/timer/display/link-session", { room: B.id, token: tB });
    expect(tv.jar.has(await linkCookieName(A.id)) && tv.jar.has(await linkCookieName(B.id))).toBe(true);

    const todayA = await tv.pub("GET", `/timer/display/today?room=${A.id}`);
    const todayB = await tv.pub("GET", `/timer/display/today?room=${B.id}`);
    expect([todayA.status, todayA.data.room.id, todayB.data.room.id]).toEqual([200, A.id, B.id]);
    expect(todayA.headers.get("referrer-policy")).toBe("no-referrer");

    // TV com pareamento legado da sala B abrindo o link da A: mostra A, nunca B.
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.DB.prepare("INSERT INTO timer_devices (id, room_id, name, token_hash, created_by, created_at) VALUES ('tv-legado-b', ?, 'TV B', ?, 'user_admin', ?)").bind(B.id, await sha256Hex(token), new Date().toISOString()).run();
    const legacy = new Browser();
    legacy.jar.set(DEVICE_COOKIE, token);
    // Sem link da A: legado pedindo ?room=A não recebe B (segue para login).
    expect((await legacy.pub("GET", `/timer/display/today?room=${A.id}`)).response).toBeNull();
    // Legado sem sala na URL continua funcionando como antes.
    expect((await legacy.pub("GET", "/timer/display/today")).data.room.id).toBe(B.id);
    await legacy.pub("POST", "/timer/display/link-session", { room: A.id, token: tA });
    expect((await legacy.pub("GET", `/timer/display/today?room=${A.id}`)).data.room.id).toBe(A.id);

    // Somente leitura: comando pela TV não existe nas rotas públicas.
    expect((await tv.pub("POST", `/timer/rooms/${A.id}/command`, { commandId: "x" })).response).toBeNull();
    expect((await tv.pub("POST", `/timer/display/command?room=${A.id}`, {})).status).toBe(404);
  });

  it("desativar bloqueia já (sem pausar a sala); reativar mantém o link; novo link invalida o anterior e as sessões", async () => {
    const A = (await call(admin, "POST", "/timer/rooms", { name: "Sala rotação" })).data;
    const t1 = tokenOf((await call(admin, "GET", `/timer/rooms/${A.id}/display-link`)).data.path);
    const tv1 = new Browser();
    const tv2 = new Browser(); // várias TVs com o mesmo link
    await tv1.pub("POST", "/timer/display/link-session", { room: A.id, token: t1 });
    await tv2.pub("POST", "/timer/display/link-session", { room: A.id, token: t1 });
    expect((await tv2.pub("GET", `/timer/display/state?room=${A.id}`)).status).toBe(200);

    const off = await call(admin, "POST", `/timer/rooms/${A.id}/display-link/active`, { active: false });
    expect(off.data.active).toBe(false);
    const blocked = await tv1.pub("GET", `/timer/display/today?room=${A.id}`);
    expect([blocked.status, blocked.data.code]).toEqual([403, "display_link_disabled"]);
    expect((await tv1.pub("POST", "/timer/display/link-session", { room: A.id, token: t1 })).data.code).toBe("display_link_disabled");
    // A sala segue normal para o Coach/Admin.
    expect((await call(admin, "GET", `/timer/rooms/${A.id}/state`)).status).toBe(200);

    const on = await call(admin, "POST", `/timer/rooms/${A.id}/display-link/active`, { active: true });
    expect(tokenOf(on.data.path)).toBe(t1);
    expect((await tv1.pub("GET", `/timer/display/today?room=${A.id}`)).status).toBe(200);

    const rot = await call(admin, "POST", `/timer/rooms/${A.id}/display-link/rotate`);
    const t2 = tokenOf(rot.data.path);
    expect(t2).not.toBe(t1);
    expect((await tv1.pub("GET", `/timer/display/today?room=${A.id}`)).data.code).toBe("display_link_invalid");
    expect((await tv1.pub("POST", "/timer/display/link-session", { room: A.id, token: t1 })).data.code).toBe("display_link_invalid");
    expect((await tv1.pub("POST", "/timer/display/link-session", { room: A.id, token: t2 })).status).toBe(200);
    expect((await tv1.pub("GET", `/timer/display/today?room=${A.id}`)).status).toBe(200);

    // Auditoria sem token.
    const { results = [] } = await env.DB.prepare("SELECT summary FROM timer_audit_log WHERE action LIKE 'display_link.%'").all<{ summary: string }>();
    expect(results.length).toBeGreaterThanOrEqual(3);
    for (const r of results) {
      expect(r.summary).not.toContain(t1);
      expect(r.summary).not.toContain(t2);
    }
  });

  it("fecha o WebSocket aberto da TV por link ao desativar (projeção pública no WS)", async () => {
    const A = (await call(admin, "POST", "/timer/rooms", { name: "Sala WS" })).data;
    const t = tokenOf((await call(admin, "GET", `/timer/rooms/${A.id}/display-link`)).data.path);
    const tv = new Browser();
    await tv.pub("POST", "/timer/display/link-session", { room: A.id, token: t });
    const up = await tv.pub("GET", `/timer/display/ws?room=${A.id}`, undefined, { upgrade: "websocket" });
    expect(up.status).toBe(101);
    const ws = up.response!.webSocket!;
    const messages: string[] = [];
    const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve((e as CloseEvent).code)));
    ws.addEventListener("message", (e) => messages.push(String((e as MessageEvent).data)));
    ws.accept();
    await new Promise((r) => setTimeout(r, 100));
    const first = JSON.parse(messages.find((m) => m.includes('"state"'))!);
    expect(first.room.roomId).toBe(A.id);
    // Projeção pública: TV não recebe dados internos (ex.: IDs de controle do coach).
    expect(JSON.stringify(first)).not.toMatch(/controllerUserId|assignedUserId/);

    await call(admin, "POST", `/timer/rooms/${A.id}/display-link/active`, { active: false });
    expect(await closed).toBe(4410);
    // Reconectar com a mesma sessão: recusado.
    expect((await tv.pub("GET", `/timer/display/ws?room=${A.id}`, undefined, { upgrade: "websocket" })).data.code).toBe("display_link_disabled");
  });

  it("avisos: alvo individual de TV pareada não vira transmissão para TV por link; link confirma exibição", async () => {
    const A = (await call(admin, "POST", "/timer/rooms", { name: "Sala avisos link" })).data;
    const t = tokenOf((await call(admin, "GET", `/timer/rooms/${A.id}/display-link`)).data.path);
    const tv = new Browser();
    await tv.pub("POST", "/timer/display/link-session", { room: A.id, token: t });
    await call(admin, "PUT", "/timer/avatar-notices/flag", { enabled: true });
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
    const base = { text: "Aviso de teste", startDate: date, time, windows: ["free"], rooms: [A.id], status: "scheduled" };
    const sala = (await call(admin, "POST", "/timer/avatar-notices", { ...base, title: "Sala" })).data;
    await call(admin, "POST", "/timer/avatar-notices", { ...base, title: "Só TV pareada", devices: ["tv-pareada-x"] });
    const feed = (await tv.pub("GET", `/timer/display/avatar-notices?room=${A.id}`)).data;
    expect(feed.notices.map((n: { title: string }) => n.title)).toEqual(["Sala"]);
    expect(feed.target).toMatch(/^link:[a-f0-9]{16}$/);
    const occ = `${date}T${time}`;
    expect((await tv.pub("POST", `/timer/display/avatar-log?room=${A.id}`, { noticeId: sala.id, occurrenceKey: occ, event: "displayed" })).data.logged).toBe(true);
    expect((await tv.pub("POST", `/timer/display/avatar-log?room=${A.id}`, { noticeId: sala.id, occurrenceKey: occ, event: "displayed" })).data.logged).toBe(false);
    await call(admin, "PUT", "/timer/avatar-notices/flag", { enabled: false });
  });
});
