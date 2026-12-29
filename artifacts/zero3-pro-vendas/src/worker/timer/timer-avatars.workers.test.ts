import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { handleTimerPublicRequest, routeTimer } from "./routes";

/** Avisos da TV com avatares: flag, permissão, destino, deduplicação e registro (D1 local, workerd). */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

type Tv = { roomId: string; cookie: string; deviceId: string };
/** TV real: aberta pelo link da sala (cookie da sala, mesmo caminho de produção). */
async function linkTv(roomId: string): Promise<Tv> {
  const link = await call(admin, "GET", `/timer/rooms/${roomId}/display-link`);
  const request = new Request(`${ORIGIN}/api/timer/display/link-session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ room: roomId, token: (link.data as { path: string }).path.split("#tv=")[1] }) });
  const response = (await handleTimerPublicRequest(request, env, "/timer/display/link-session"))!;
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith("z3_tvl_"))!.split(";")[0];
  const screenId = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)).split(".")[1];
  return { roomId, cookie, deviceId: `link:${screenId}` };
}
async function tvCall<T = any>(tv: Tv, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const url = `${ORIGIN}/api${path}${path.includes("?") ? "&" : "?"}room=${tv.roomId}`;
  const request = new Request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, cookie: tv.cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let response: Response | null;
  try {
    response = await handleTimerPublicRequest(request, env, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  if (!response) throw new Error("rota pública não respondeu");
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const request = new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const nowHm = () => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());

describe("Avisos da TV com avatares", () => {
  it("flag desligada por padrão; só Gestor administra; TV lê só a sua sala; exibido uma vez por TV; texto sanitizado", async () => {
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Sala Avatares" })).data;
    const room2 = (await call(admin, "POST", "/timer/rooms", { name: "Sala Avatares 2" })).data;
    const coachMember = (await call(admin, "POST", "/timer/members", { email: "coach-av@example.invalid", displayName: "Coach", role: "coach", modality: "CrossFit" })).data;
    const coach: TimerActor = { role: "coach", userId: `user_${coachMember.id}`, email: coachMember.email, name: "Coach", memberId: coachMember.id, roomId: null, deviceId: null };
    const tv1 = await linkTv(room.id);
    const tv2 = await linkTv(room.id);

    // Flag ausente = desligado: a TV não recebe nada.
    expect((await tvCall(tv1, "GET", `/timer/display/avatar-notices`)).data).toEqual({ enabled: false });
    expect((await call(admin, "GET", "/timer/avatar-notices")).data.enabled).toBe(false);

    // Perfil errado: coach não administra nem liga a flag.
    expect((await call(coach, "GET", "/timer/avatar-notices")).status).toBe(403);
    expect((await call(coach, "PUT", "/timer/avatar-notices/flag", { enabled: true })).status).toBe(403);

    const base = { title: "Hidratação", text: "<script>alert(1)</script>‮ Bebam água!", startDate: today(), time: nowHm(), windows: ["free"], rooms: [room.id] };
    // Validação: texto > 85, dupla com o mesmo avatar.
    expect((await call(admin, "POST", "/timer/avatar-notices", { ...base, text: "x".repeat(86) })).status).toBe(400);
    expect((await call(admin, "POST", "/timer/avatar-notices", { ...base, castMode: "duo", cast: [{ avatarId: "gabriel-lorenzetti", slot: "left" }, { avatarId: "gabriel-lorenzetti", slot: "right" }] })).status).toBe(400);

    const solo = await call(admin, "POST", "/timer/avatar-notices", { ...base, status: "scheduled" });
    expect(solo.status).toBe(201);
    expect(solo.data.cast.map((c: { avatarId: string }) => c.avatarId)).toEqual(["gabriel-lorenzetti"]); // padrão Gabriel
    const duo = (await call(admin, "POST", "/timer/avatar-notices", { ...base, title: "Dupla", castMode: "duo", rooms: [room2.id], status: "scheduled" })).data;
    const onlyTv2 = (await call(admin, "POST", "/timer/avatar-notices", { ...base, title: "Só TV 2", castMode: "guilherme", devices: ["tv-2"], status: "scheduled" })).data;

    // Envio exige flag ligada e confirmação explícita.
    expect((await call(admin, "POST", `/timer/avatar-notices/${solo.data.id}/send`, { rooms: [room.id], confirm: true })).status).toBe(409);
    expect((await call(admin, "PUT", "/timer/avatar-notices/flag", { enabled: true })).status).toBe(200);
    expect((await call(admin, "POST", `/timer/avatar-notices/${solo.data.id}/send`, { rooms: [room.id] })).status).toBe(400);

    const feed1 = (await tvCall(tv1, "GET", `/timer/display/avatar-notices`)).data;
    expect(feed1.enabled).toBe(true);
    // A sala é o destino: TV antiga gravada no aviso ("Só TV 2") é ignorada; a da sala 2 não chega.
    expect(feed1.notices.map((n: { title: string }) => n.title).sort()).toEqual(["Hidratação", "Só TV 2"]);
    expect(feed1.notices[0].text).toBe("<script>alert(1)</script> Bebam água!"); // controle bidi removido; HTML fica como texto literal na TV
    expect(feed1.notices[0].createdByName).toBeNull();
    const feed2 = (await tvCall(tv2, "GET", `/timer/display/avatar-notices`)).data;
    expect(feed2.notices.map((n: { title: string }) => n.title).sort()).toEqual(["Hidratação", "Só TV 2"]);
    expect(feed2.notices.some((n: { id: string }) => n.id === duo.id)).toBe(false);

    // Exibido: só a TV registra, uma vez por aviso + ocorrência + destino (retry/reload não duplicam).
    const occ = `${base.startDate}T${base.time}`;
    expect((await tvCall(tv1, "POST", `/timer/display/avatar-log`, { noticeId: solo.data.id, occurrenceKey: occ, event: "displayed" })).data.logged).toBe(true);
    expect((await tvCall(tv1, "POST", `/timer/display/avatar-log`, { noticeId: solo.data.id, occurrenceKey: occ, event: "displayed" })).data.logged).toBe(false);
    expect((await tvCall(tv1, "GET", `/timer/display/avatar-notices`)).data.displayed).toEqual([`${solo.data.id}|${occ}|${tv1.deviceId}`]);
    // Cada TV registra a sua exibição (a TV 2 não herda a da TV 1).
    expect((await tvCall(tv2, "GET", `/timer/display/avatar-notices`)).data.displayed).toEqual([]);
    // Destino errado: TV 1 não confirma aviso da sala 2.
    expect((await tvCall(tv1, "POST", `/timer/display/avatar-log`, { noticeId: onlyTv2.id, occurrenceKey: occ, event: "displayed" })).status).toBe(200);
    expect((await tvCall(tv1, "POST", `/timer/display/avatar-log`, { noticeId: duo.id, occurrenceKey: occ, event: "displayed" })).status).toBe(404);
    // Usuário logado vendo a TV não gera "exibido".
    expect((await call(admin, "POST", `/timer/display/avatar-log`, { noticeId: solo.data.id, occurrenceKey: occ, event: "displayed" })).data.logged).toBe(false);

    // Enviar agora: ocorrência própria para a sala conferida; replay cria outra.
    const s1 = (await call(admin, "POST", `/timer/avatar-notices/${duo.id}/send`, { rooms: [room.id], confirm: true })).data;
    const s2 = (await call(admin, "POST", `/timer/avatar-notices/${duo.id}/send`, { rooms: [room.id], confirm: true })).data;
    expect(s1.occurrenceKey).not.toBe(s2.occurrenceKey);
    const feed3 = (await tvCall(tv1, "GET", `/timer/display/avatar-notices`)).data;
    expect(feed3.sends.filter((o: { noticeId: string }) => o.noticeId === duo.id)).toHaveLength(2);
    expect(feed3.notices.some((n: { id: string }) => n.id === duo.id)).toBe(true);

    // Pausar e encerrar; encerrado não edita nem envia; duplicar volta como rascunho.
    expect((await call(admin, "POST", `/timer/avatar-notices/${solo.data.id}/status`, { status: "paused" })).data.status).toBe("paused");
    expect((await tvCall(tv1, "GET", `/timer/display/avatar-notices`)).data.notices.some((n: { id: string }) => n.id === solo.data.id)).toBe(false);
    expect((await call(admin, "POST", `/timer/avatar-notices/${solo.data.id}/status`, { status: "ended" })).data.status).toBe("ended");
    expect((await call(admin, "PATCH", `/timer/avatar-notices/${solo.data.id}`, { ...base, expectedRevision: 3 })).status).toBe(409);
    expect((await call(admin, "POST", `/timer/avatar-notices/${solo.data.id}/send`, { rooms: [room.id], confirm: true })).status).toBe(409);
    const copy = (await call(admin, "POST", `/timer/avatar-notices/${solo.data.id}/duplicate`)).data;
    expect([copy.status, copy.title]).toEqual(["draft", "Hidratação (cópia)"]);

    // Edição com revisão: sem sobrescrita silenciosa.
    expect((await call(admin, "PATCH", `/timer/avatar-notices/${copy.id}`, { ...base, title: "Nova", expectedRevision: 1 })).status).toBe(200);
    expect((await call(admin, "PATCH", `/timer/avatar-notices/${copy.id}`, { ...base, title: "Velha", expectedRevision: 1 })).status).toBe(409);

    // Registro com ator; nenhum token.
    const log = (await call(admin, "GET", `/timer/avatar-notices/${solo.data.id}/log`)).data as { event: string; actorKind: string; deviceId: string | null }[];
    expect(log.map((l) => l.event).sort()).toEqual(["created", "displayed", "ended", "paused", "scheduled"]);
    expect(log.find((l) => l.event === "displayed")).toMatchObject({ actorKind: "device", deviceId: tv1.deviceId });
    expect(JSON.stringify(log)).not.toMatch(/token/i);

    // Rollback por flag: desligar some com tudo da TV na hora.
    await call(admin, "PUT", "/timer/avatar-notices/flag", { enabled: false });
    expect((await tvCall(tv1, "GET", `/timer/display/avatar-notices`)).data).toEqual({ enabled: false });
  });
});
