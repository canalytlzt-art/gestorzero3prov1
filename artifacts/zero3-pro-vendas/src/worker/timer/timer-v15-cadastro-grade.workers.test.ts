import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { handleTimerPublicRequest, handleTimerRequest, routeTimer } from "./routes";

/** V1.5b (8/12/2026): cadastro pelo Clerk, aprovação, bloqueio/exclusão, grade e remarcação. D1 local. */
const SECRET_BYTES = "zero3-local-webhook-fixture-key!";
const SECRET = `whsec_${btoa(SECRET_BYTES)}`;
const env = { ...(rawEnv as unknown as WorkerEnv), CLERK_WEBHOOK_SIGNING_SECRET: SECRET };
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

function req(method: string, path: string, body?: unknown) {
  return new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function parse(response: Response) {
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}
async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const request = req(method, path, body);
  try {
    return parse(await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4)));
  } catch (error) {
    return parse(routeError(error, request));
  }
}
async function asUser(auth: AuthContext, method: string, path: string, body?: unknown) {
  const request = req(method, path, body);
  try {
    return parse((await handleTimerRequest(request, env, auth, new URL(request.url).pathname.slice(4)))!);
  } catch (error) {
    return parse(routeError(error, request));
  }
}
async function sign(id: string, ts: number, body: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET_BYTES), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
async function webhook(id: string, event: unknown, opts: { badSig?: boolean; ts?: number } = {}) {
  const body = JSON.stringify(event);
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const signature = opts.badSig ? "v1,AAAA" : `v1,${await sign(id, ts, body)}`;
  const request = new Request(`${ORIGIN}/api/timer/webhooks/clerk`, { method: "POST", headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": String(ts), "svix-signature": signature }, body });
  return parse((await handleTimerPublicRequest(request, env, "/timer/webhooks/clerk"))!);
}
const userEvent = (type: string, id: string, updatedAt: number, extra: Record<string, unknown> = {}) => ({
  type,
  data: { id, username: "coachnovo", first_name: "Coach", last_name: "Novo", created_at: 1_765_000_000_000, updated_at: updatedAt, primary_email_address_id: "e1", email_addresses: [{ id: "e1", email_address: "coach.novo@example.invalid" }], ...extra },
});

describe("V1.5 — cadastro pelo Clerk e aprovação", () => {
  it("webhook assinado cria pendência idempotente; fora de ordem não regride; aprovação libera só o Coach", async () => {
    const uid = "user_coachNovo1";
    expect((await webhook("msg_bad", userEvent("user.created", uid, 10), { badSig: true })).status).toBe(401);
    expect((await webhook("msg_old", userEvent("user.created", uid, 10), { ts: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(401);
    expect((await webhook("msg_1", userEvent("user.created", uid, 10))).status).toBe(200);
    expect((await webhook("msg_1", userEvent("user.created", uid, 10))).data.duplicate).toBe(true);
    await webhook("msg_3", userEvent("user.updated", uid, 30, { first_name: "Novo Nome" }));
    await webhook("msg_2", userEvent("user.updated", uid, 20, { first_name: "Antigo" })); // chega depois, é mais velho
    const pending = (await call(admin, "GET", "/timer/access-requests")).data.filter((r: { clerkUserId: string }) => r.clerkUserId === uid);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ fullName: "Novo Nome Novo", email: "coach.novo@example.invalid", username: "coachnovo", status: "pending" });

    // Sem aprovação: sem acesso, e a resposta indica pendência.
    const auth: AuthContext = { userId: uid, email: null, authorized: false };
    expect((await asUser(auth, "GET", "/timer/me")).data.code).toBe("timer_access_pending");

    // Só o administrador aprova.
    const asHead: TimerActor = { ...admin, role: "head_coach", userId: "user_head", memberId: "x" };
    expect((await call(asHead, "POST", `/timer/access-requests/${uid}/approve`, { role: "coach" })).status).toBe(403);
    const approved = (await call(admin, "POST", `/timer/access-requests/${uid}/approve`, { role: "coach" })).data;
    const me = (await asUser(auth, "GET", "/timer/me")).data;
    expect(me).toMatchObject({ role: "coach", memberId: approved.memberId, name: "Novo Nome Novo" });
    // Coach: sem gestão de grade, profissionais ou aprovações.
    expect((await asUser(auth, "GET", "/timer/access-requests")).status).toBe(403);
    expect((await asUser(auth, "POST", "/timer/grade/preview", {})).status).toBe(403);
    // TV: só a sala onde ele tem aula atribuída.
    const salaDele = (await call(admin, "POST", "/timer/rooms", { name: "Sala do coach novo" })).data;
    const outraSala = (await call(admin, "POST", "/timer/rooms", { name: "Sala de outro" })).data;
    await call(admin, "POST", "/timer/classes", { date: "2032-05-03", roomId: salaDele.id, startTime: "07:00", durationMin: 60, title: "CrossFit", coachId: approved.memberId, programId: null });
    expect((await asUser(auth, "GET", `/timer/rooms/${outraSala.id}/state`)).status).toBe(403);
    expect((await asUser(auth, "GET", `/timer/rooms/${salaDele.id}/state`)).status).toBe(200);
    const meRooms = (await asUser(auth, "GET", "/timer/me")).data.controlRooms.map((r: { id: string }) => r.id);
    expect(meRooms).toEqual([salaDele.id]);

    // Bloquear com a sessão aberta: a próxima ação é recusada; desbloquear devolve o acesso.
    await call(admin, "POST", `/timer/members/${approved.memberId}/access`, { status: "blocked" });
    expect((await asUser(auth, "GET", "/timer/me")).data.code).toBe("timer_access_blocked");
    await call(admin, "POST", `/timer/members/${approved.memberId}/access`, { status: "active" });
    expect((await asUser(auth, "GET", "/timer/me")).status).toBe(200);
  });

  it("excluir exige confirmação, sinaliza aulas futuras e não é desfeito por atualização no Clerk", async () => {
    const uid = "user_descartavel1";
    await webhook("msg_d1", userEvent("user.created", uid, 10, { email_addresses: [{ id: "e1", email_address: "descartavel@example.invalid" }] }));
    const { memberId } = (await call(admin, "POST", `/timer/access-requests/${uid}/approve`, { role: "coach", displayName: "Descartável" })).data;
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Sala exclusão" })).data;
    await call(admin, "POST", "/timer/grade", { memberId, title: "CrossFit", roomId: room.id, startDate: "2030-01-07", endDate: null, weekdays: [1], times: ["07:00"], durationMin: 60 });
    expect((await call(admin, "POST", `/timer/members/${memberId}/access`, { status: "deleted" })).status).toBe(400);
    const del = (await call(admin, "POST", `/timer/members/${memberId}/access`, { status: "deleted", confirm: "EXCLUIR" })).data;
    expect(del.future.slots.length).toBe(1);
    const cls = (await call(admin, "GET", "/timer/classes?from=2030-01-07&to=2030-01-07")).data.find((c: { roomId: string }) => c.roomId === room.id);
    expect(cls.coachId).toBe(memberId); // autoria preservada
    expect(cls.needsSubstitute).toBe(true);
    // Fora dos selecionáveis para quem não administra.
    const asHead: TimerActor = { ...admin, role: "head_coach", userId: "user_head2", memberId: "y" };
    expect((await call(asHead, "GET", "/timer/members")).data.some((m: { id: string }) => m.id === memberId)).toBe(false);
    // Atualização de perfil no Clerk não recria o vínculo; reaprovar e reativar são recusados.
    await webhook("msg_d2", userEvent("user.updated", uid, 99));
    const auth: AuthContext = { userId: uid, email: "descartavel@example.invalid", authorized: false };
    expect((await asUser(auth, "GET", "/timer/me")).data.code).toBe("timer_access_deleted");
    expect((await call(admin, "POST", `/timer/access-requests/${uid}/approve`, { role: "coach" })).status).toBe(409);
    expect((await call(admin, "POST", `/timer/members/${memberId}/access`, { status: "active" })).status).toBe(409);
  });

  it("primeira sessão registra a pendência sem webhook; e-mail igual não herda vínculo de outro usuário", async () => {
    const first: AuthContext = { userId: "user_semWebhook1", email: null, authorized: false, profile: { email: "sem.webhook@example.invalid", emailVerified: false, username: "semwebhook", fullName: null, createdAt: 1_765_000_000_000, updatedAt: 5 } };
    expect((await asUser(first, "GET", "/timer/me")).data.code).toBe("timer_access_pending");
    const list = (await call(admin, "GET", "/timer/access-requests")).data;
    expect(list.find((r: { clerkUserId: string }) => r.clerkUserId === "user_semWebhook1")).toMatchObject({ source: "session", username: "semwebhook" });
    // Outro usuário com o mesmo e-mail de um profissional aprovado não recebe acesso.
    const { memberId } = (await call(admin, "POST", "/timer/access-requests/user_semWebhook1/approve", { role: "head_coach" })).data;
    const impostor: AuthContext = { userId: "user_impostor1", email: "sem.webhook@example.invalid", authorized: false };
    expect((await asUser(impostor, "GET", "/timer/me")).data.code).toBe("timer_access_pending");
    expect((await asUser(first, "GET", "/timer/me")).data).toMatchObject({ role: "head_coach", memberId });
  });
});

describe("V1.5 — grade separada do professor, remarcação e conflitos", () => {
  it("grade seg/qua sem professor, substituição numa quarta, cancelamento e aula movida para o mês seguinte", async () => {
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Bela Vista v15" })).data;
    const other = (await call(admin, "POST", "/timer/rooms", { name: "Outra sala v15" })).data;
    const bia = (await call(admin, "POST", "/timer/members", { email: "bia-v15@example.invalid", displayName: "Bia", role: "coach" })).data;
    const caio = (await call(admin, "POST", "/timer/members", { email: "caio-v15@example.invalid", displayName: "Caio", role: "coach" })).data;
    // Sem horário: mensagem clara em português.
    const empty = await call(admin, "POST", "/timer/grade/preview", { memberId: null, title: "CrossFit", roomId: room.id, startDate: "2031-03-03", endDate: null, weekdays: [1, 3], times: [], durationMin: 60 });
    expect(empty.data.error).toBe("Selecione ao menos um horário.");
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: null, title: "CrossFit", roomId: room.id, startDate: "2031-03-03", endDate: null, weekdays: [1, 3], times: ["18:00"], durationMin: 60 })).data;
    expect(grade.created).toHaveLength(2);
    expect(grade.created[0].endDate).toBeNull();
    let march = (await call(admin, "GET", "/timer/classes?from=2031-03-01&to=2031-03-31")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    expect(march).toHaveLength(9); // seg 3,10,17,24,31 + qua 5,12,19,26
    expect(march.every((c: { coachId: string | null }) => c.coachId === null)).toBe(true); // "A definir"
    const wedSlot = grade.created.find((s: { weekday: number }) => s.weekday === 3);
    const monSlot = grade.created.find((s: { weekday: number }) => s.weekday === 1);
    // Professor atribuído na série a partir de 10/03, substituído numa única quarta (12/03).
    await call(admin, "POST", `/timer/slots/${wedSlot.id}/change`, { date: "2031-03-05", scope: "following", change: { coachId: bia.id } });
    const wedSeries = (await call(admin, "GET", "/timer/slots")).data.find((x: { roomId: string; weekday: number; startDate: string }) => x.roomId === room.id && x.weekday === 3 && x.startDate === "2031-03-05");
    await call(admin, "POST", `/timer/slots/${wedSeries.id}/change`, { date: "2031-03-12", scope: "this", change: { coachId: caio.id } });
    march = (await call(admin, "GET", "/timer/classes?from=2031-03-01&to=2031-03-31")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    const wed = march.filter((c: { date: string }) => ["2031-03-05", "2031-03-12", "2031-03-19"].includes(c.date));
    expect(wed.map((c: { coachId: string }) => c.coachId)).toEqual([bia.id, caio.id, bia.id]);
    // Cancelamento de uma segunda.
    const mon10 = (await call(admin, "POST", "/timer/classes/ensure", { slotId: monSlot.id, date: "2031-03-10" })).data;
    await call(admin, "POST", `/timer/classes/${mon10.id}/cancel`);
    // Aula de 31/03 movida para 02/04 (mês seguinte) às 07:00.
    const moved = (await call(admin, "POST", "/timer/classes/move", { slotId: monSlot.id, date: "2031-03-31", toDate: "2031-04-02", toStartTime: "07:00" })).data;
    expect(moved.to).toMatchObject({ date: "2031-04-02", startTime: "07:00", movedFromId: moved.from.id });
    march = (await call(admin, "GET", "/timer/classes?from=2031-03-01&to=2031-03-31")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    expect(march.filter((c: { status: string }) => c.status !== "cancelled")).toHaveLength(7); // 9 − cancelada − movida
    expect(march.some((c: { date: string }) => c.date === "2031-03-31")).toBe(false);
    const april2 = (await call(admin, "GET", "/timer/classes?from=2031-04-02&to=2031-04-02")).data.filter((c: { roomId: string }) => c.roomId === room.id);
    expect(april2.map((c: { startTime: string }) => c.startTime)).toEqual(["07:00", "18:00"]);
    // Conflitos: mesma sala no mesmo horário e o mesmo professor em duas salas.
    await call(admin, "POST", "/timer/classes", { date: "2031-03-05", roomId: room.id, startTime: "18:30", durationMin: 60, title: "LPO", coachId: null, programId: null });
    await call(admin, "POST", "/timer/classes", { date: "2031-03-05", roomId: other.id, startTime: "18:00", durationMin: 60, title: "Ginástica", coachId: bia.id, programId: null });
    const conflicts = (await call(admin, "GET", "/timer/conflicts?from=2031-03-05&to=2031-03-05")).data;
    expect(conflicts.map((c: { reason: string }) => c.reason).sort()).toEqual(["professor", "sala"]);
  });
});

describe("Grade sem escala atribuída (29/12/2026)", () => {
  it("escala o professor depois, troca dentro da escala e devolve para sem escala", async () => {
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Sala sem escala" })).data;
    const dani = (await call(admin, "POST", "/timer/members", { email: "dani-escala@example.invalid", displayName: "Dani", role: "coach" })).data;
    const edu = (await call(admin, "POST", "/timer/members", { email: "edu-escala@example.invalid", displayName: "Edu", role: "coach" })).data;
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: null, title: "CrossFit", roomId: room.id, startDate: "2032-02-02", endDate: null, weekdays: [1], times: ["07:00"], durationMin: 60 })).data;
    const slot = grade.created[0];
    expect(slot.defaultCoachId).toBeNull();
    const ofRoom = async () => (await call(admin, "GET", "/timer/slots")).data.filter((s: { roomId: string; active: boolean }) => s.roomId === room.id && s.active);
    const coaches = async () => (await call(admin, "GET", "/timer/classes?from=2032-02-01&to=2032-02-29")).data.filter((c: { roomId: string }) => c.roomId === room.id).map((c: { coachId: string | null }) => c.coachId);
    // Escalar a grade inteira (toda a recorrência) com a Dani.
    expect((await call(admin, "POST", `/timer/slots/${slot.id}/change`, { date: "2032-02-02", scope: "all", change: { coachId: dani.id } })).status).toBe(200);
    expect(await coaches()).toEqual([dani.id, dani.id, dani.id, dani.id]);
    // Trocar dentro da escala: Edu de 16/02 em diante.
    const current = (await ofRoom()).find((s: { defaultCoachId: string | null }) => s.defaultCoachId === dani.id);
    await call(admin, "POST", `/timer/slots/${current.id}/change`, { date: "2032-02-16", scope: "following", change: { coachId: edu.id } });
    expect(await coaches()).toEqual([dani.id, dani.id, edu.id, edu.id]);
    // Devolver para sem escala a partir de 23/02.
    const eduSeries = (await ofRoom()).find((s: { defaultCoachId: string | null }) => s.defaultCoachId === edu.id);
    await call(admin, "POST", `/timer/slots/${eduSeries.id}/change`, { date: "2032-02-23", scope: "following", change: { coachId: null } });
    expect(await coaches()).toEqual([dani.id, dani.id, edu.id, null]);
    expect((await ofRoom()).some((s: { defaultCoachId: string | null; startDate: string }) => s.defaultCoachId === null && s.startDate === "2032-02-23")).toBe(true);
  });
});

describe("Recorrência em grupo (29/12/2026)", () => {
  it("edita o grupo inteiro de uma vez: professor, horário a mais/a menos, data final e encerramento", async () => {
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Sala recorrência grupo" })).data;
    const ana = (await call(admin, "POST", "/timer/members", { email: "ana-serie@example.invalid", displayName: "Ana Série", role: "coach" })).data;
    const yuri = (await call(admin, "POST", "/timer/members", { email: "yuri-serie@example.invalid", displayName: "Yuri Série", role: "coach" })).data;
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: ana.id, title: "CrossFit", roomId: room.id, startDate: "2031-01-06", endDate: "2031-03-31", weekdays: [1, 3], times: ["11:30", "12:00"], durationMin: 60 })).data;
    const sid = grade.seriesId as string;
    const slotsOf = async () => ((await call(admin, "GET", "/timer/slots")).data as Array<{ id: string; seriesId: string; weekday: number; startTime: string; defaultCoachId: string; active: boolean; startDate: string; endDate: string | null }>).filter((s) => s.seriesId === sid);
    expect(await slotsOf()).toHaveLength(4);

    // Coach não edita a grade.
    const coach: TimerActor = { ...admin, role: "coach", userId: "user_coach_serie", memberId: ana.id };
    expect((await call(coach, "POST", `/timer/series/${sid}`, { from: "2031-01-06", slots: [] })).status).toBe(403);

    // Troca para Yuri, tira seg 12:00, coloca sex 12:00 e estende até dezembro.
    const wanted = [{ weekday: 1, startTime: "11:30" }, { weekday: 3, startTime: "11:30" }, { weekday: 3, startTime: "12:00" }, { weekday: 5, startTime: "12:00" }];
    const res = await call(admin, "POST", `/timer/series/${sid}`, { from: "2031-01-06", coachId: yuri.id, endDate: "2031-12-31", slots: wanted });
    expect(res.status).toBe(200);
    expect(res.data.summary).toMatchObject({ changed: 3, added: 1, removed: 1 });
    const running = (await slotsOf()).filter((s) => s.active && (!s.endDate || s.endDate >= "2031-01-06"));
    expect(running.map((s) => `${s.weekday}-${s.startTime}`).sort()).toEqual(["1-11:30", "3-11:30", "3-12:00", "5-12:00"]);
    expect(running.every((s) => s.defaultCoachId === yuri.id && s.endDate === "2031-12-31")).toBe(true);

    // Sala ocupada por outra recorrência: recusa sem gravar nada.
    await call(admin, "POST", "/timer/grade", { memberId: ana.id, title: "LPO", roomId: room.id, startDate: "2031-01-06", endDate: null, weekdays: [2], times: ["07:00"], durationMin: 60 });
    const clash = await call(admin, "POST", `/timer/series/${sid}`, { from: "2031-01-06", slots: [...wanted, { weekday: 2, startTime: "07:00" }] });
    expect(clash.status).toBe(400);

    // Encerrar a recorrência inteira.
    expect((await call(admin, "POST", `/timer/series/${sid}`, { from: "2031-02-01", slots: [] })).status).toBe(200);
    const after = (await slotsOf()).filter((s) => s.active && (!s.endDate || s.endDate >= "2031-02-01"));
    expect(after).toHaveLength(0);
  });
});
