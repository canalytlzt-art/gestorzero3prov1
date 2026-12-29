import { env as rawEnv } from "cloudflare:workers";
import { addDays, zonedParts } from "@workspace/timer-engine";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { handleTimerRequest, routeTimer } from "./routes";
import { workoutStatus } from "./students";

/** Alunos, grupos, treinos enviados e app do aluno (D1 local, dados fictícios). */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };
// A "Área do profissional" é do Head Coach (29/12/2026); o coach comum recebe 403.
const coach: TimerActor = { role: "head_coach", userId: "user_coach_s", email: null, name: "Coach Teste", memberId: "mem-x", roomId: null, deviceId: null };
const display: TimerActor = { role: "display", userId: "device:x", email: null, name: "TV", memberId: null, roomId: "r", deviceId: "x" };
const today = zonedParts(Date.now()).date;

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

async function asUser<T = any>(auth: AuthContext, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const request = new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let response: Response | null;
  try {
    response = await handleTimerRequest(request, env, auth, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response!.text();
  return { status: response!.status, data: text ? JSON.parse(text) : null };
}

const block = { id: "b1", name: "WOD", category: "wod", timer: { format: "amrap", durationSec: 600 }, movements: [{ id: "m1", name: "Burpee", reps: "10" }] };

describe("Alunos e treinos enviados", () => {
  it("situação do treino: feito, não feito depois do dia, pendente no dia", () => {
    expect(workoutStatus("2026-12-27", null, "2026-12-28")).toBe("missed");
    expect(workoutStatus("2026-12-28", null, "2026-12-28")).toBe("pending");
    expect(workoutStatus("2026-12-27", "2026-12-27T10:00:00Z", "2026-12-28")).toBe("done");
    // Em andamento só do dia em diante: treino futuro é pendente; passou o dia sem concluir, vira não feito.
    expect(workoutStatus("2026-12-30", null, "2026-12-28")).toBe("pending");
    expect(workoutStatus("2026-12-28", null, "2026-12-29")).toBe("missed");
  });

  it("coach comum não entra na Área do profissional (só Head Coach e administrador)", async () => {
    const plain: TimerActor = { ...coach, role: "coach", userId: "user_coach_plain" };
    expect((await call(plain, "GET", "/timer/students")).status).toBe(403);
    expect((await call(plain, "POST", "/timer/students", { displayName: "X", email: "x.plain@example.invalid" })).status).toBe(403);
    expect((await call(plain, "GET", `/timer/workouts?from=${today}&to=${today}`)).status).toBe(403);
  });

  it("head coach cadastra aluno e grupo; TV não acessa; e-mail não se repete", async () => {
    const ana = await call(coach, "POST", "/timer/students", { displayName: "Ana Aluna", email: "Ana.Aluna@example.invalid" });
    expect(ana.status).toBe(201);
    expect(ana.data).toMatchObject({ email: "ana.aluna@example.invalid", linked: false, active: true });
    expect((await call(coach, "POST", "/timer/students", { displayName: "Outra", email: "ana.aluna@example.invalid" })).status).toBe(409);
    const grupo = await call(coach, "POST", "/timer/student-groups", { name: "Iniciantes", studentIds: [ana.data.id] });
    expect(grupo.data.studentIds).toEqual([ana.data.id]);
    expect((await call(display, "GET", "/timer/students")).status).toBe(403);
  });

  it("aluno entra pelo e-mail verificado, vê só os próprios treinos, marca no dia e não acessa o Timer", async () => {
    const bia = (await call(admin, "POST", "/timer/students", { displayName: "Bia", email: "bia@example.invalid" })).data;
    const caio = (await call(admin, "POST", "/timer/students", { displayName: "Caio", email: "caio@example.invalid" })).data;
    const grupo = (await call(admin, "POST", "/timer/student-groups", { name: "RX", studentIds: [bia.id, caio.id] })).data;
    const hoje = await call(coach, "POST", "/timer/workouts", { date: today, title: "WOD do dia", targetType: "group", targetId: grupo.id, content: { blocks: [block] } });
    expect(hoje.status).toBe(201);
    expect(hoje.data.recipients).toHaveLength(2);
    const ontem = await call(coach, "POST", "/timer/workouts", { date: addDays(today, -1), title: "Ontem", targetType: "student", targetId: bia.id, notes: "Corrida 5 km" });
    expect(ontem.data.recipients[0]).toMatchObject({ name: "Bia", status: "missed" });
    await call(coach, "POST", "/timer/workouts", { date: today, title: "Só do Caio", targetType: "student", targetId: caio.id });
    await call(coach, "POST", "/timer/workouts", { date: addDays(today, 2), title: "Futuro", targetType: "student", targetId: bia.id, notes: "Remo" });

    // E-mail não verificado (null) não vincula; verificado vincula.
    expect((await asUser({ userId: "clerk_bia", email: null, authorized: false }, "GET", "/timer/student/me")).data.code).toBe("timer_access_pending");
    const auth: AuthContext = { userId: "clerk_bia", email: "bia@example.invalid", authorized: false };
    const me = await asUser(auth, "GET", "/timer/student/me");
    expect(me.data).toMatchObject({ name: "Bia", groups: ["RX"] });
    // Depois do vínculo, entra mesmo sem e-mail na sessão; o Timer da equipe responde timer_student.
    const linkedOnly: AuthContext = { userId: "clerk_bia", email: null, authorized: false };
    expect((await asUser(linkedOnly, "GET", "/timer/me")).data.code).toBe("timer_student");
    expect((await asUser(linkedOnly, "GET", "/timer/rooms")).status).toBe(403);

    const list = (await asUser(linkedOnly, "GET", `/timer/student/workouts?from=${addDays(today, -7)}&to=${today}`)).data;
    expect(list.map((w: any) => w.title).sort()).toEqual(["Ontem", "WOD do dia"]);
    const wod = list.find((w: any) => w.title === "WOD do dia");
    expect(wod).toMatchObject({ status: "pending", canMark: true });
    expect(wod.content.blocks[0].movements[0].name).toBe("Burpee");
    const future = (await asUser(linkedOnly, "GET", `/timer/student/workouts?from=${today}&to=${addDays(today, 7)}`)).data.find((w: any) => w.title === "Futuro");
    expect(future).toMatchObject({ status: "pending", canMark: false });
    expect((await asUser(linkedOnly, "POST", `/timer/student/workouts/${future.id}/done`, { done: true })).status).toBe(409);
    const past = list.find((w: any) => w.title === "Ontem");
    expect((await asUser(linkedOnly, "POST", `/timer/student/workouts/${past.id}/done`, { done: true })).status).toBe(409);
    const done = await asUser(linkedOnly, "POST", `/timer/student/workouts/${wod.id}/done`, { done: true, comment: "Fiz com 20 kg" });
    expect(done.data).toMatchObject({ status: "done", comment: "Fiz com 20 kg" });

    // Gestor vê a situação de cada aluno no treino do grupo.
    const sent = (await call(coach, "GET", `/timer/workouts?from=${today}&to=${today}`)).data.find((a: any) => a.id === hoje.data.id);
    expect(sent.recipients.map((r: any) => `${r.name}:${r.status}`)).toEqual(["Bia:done", "Caio:pending"]);

    // Aluno desativado perde o acesso.
    await call(admin, "PATCH", `/timer/students/${bia.id}`, { displayName: "Bia", email: "bia@example.invalid", active: false });
    expect((await asUser(linkedOnly, "GET", "/timer/student/me")).data.code).toBe("student_inactive");
  });

  it("biblioteca de vídeos, vídeos no treino e comentários gerais e por etapa visíveis a quem recebeu", async () => {
    const snatch = await call(coach, "POST", "/timer/videos", { title: "SNATCH", url: "https://www.youtube.com/watch?v=abcdefghijk" });
    expect(snatch.status).toBe(201);
    expect((await call(coach, "POST", "/timer/videos", { title: "snatch", url: "https://youtu.be/x" })).status).toBe(409);
    expect((await call(coach, "POST", "/timer/videos", { title: "HTTP", url: "http://exemplo.invalid/v" })).status).toBe(400);
    expect((await call(display, "GET", "/timer/videos")).status).toBe(403);
    expect((await call(coach, "GET", "/timer/videos")).data.map((v: any) => v.title)).toContain("SNATCH");

    const duda = (await call(admin, "POST", "/timer/students", { displayName: "Duda", email: "duda@example.invalid" })).data;
    const enzo = (await call(admin, "POST", "/timer/students", { displayName: "Enzo", email: "enzo@example.invalid" })).data;
    const fora = (await call(admin, "POST", "/timer/students", { displayName: "Fora", email: "fora@example.invalid" })).data;
    const grupo = (await call(admin, "POST", "/timer/student-groups", { name: "Turma 7h", studentIds: [duda.id, enzo.id] })).data;
    const sent = await call(admin, "POST", "/timer/workouts", {
      date: today, title: "Técnica", targetType: "group", targetId: grupo.id, content: { blocks: [block] },
      videos: [{ title: "SNATCH", url: snatch.data.url, blockId: "b1" }, { title: "Geral", url: "https://vimeo.com/123456789", blockId: "nao-existe" }],
    });
    expect(sent.status).toBe(201);
    expect(sent.data.videos).toEqual([
      { title: "SNATCH", url: snatch.data.url, blockId: "b1", blockLabel: "WOD" },
      { title: "Geral", url: "https://vimeo.com/123456789", blockId: null, blockLabel: null },
    ]);
    // Administrador aparece ao aluno como "Equipe Zero3" (sem expor o e-mail).
    expect(sent.data.createdByName).toBe("Equipe Zero3");

    const dudaAuth: AuthContext = { userId: "clerk_duda", email: "duda@example.invalid", authorized: false };
    const enzoAuth: AuthContext = { userId: "clerk_enzo", email: "enzo@example.invalid", authorized: false };
    const foraAuth: AuthContext = { userId: "clerk_fora", email: "fora@example.invalid", authorized: false };
    const id = sent.data.id;
    const c1 = await asUser(dudaAuth, "POST", `/timer/student/workouts/${id}/comments`, { text: "Posso usar a barra de 15 kg?", blockId: "b1" });
    expect(c1.status).toBe(201);
    expect(c1.data[0]).toMatchObject({ authorKind: "student", authorName: "Duda", mine: true, blockId: "b1", blockLabel: "WOD" });
    expect((await asUser(dudaAuth, "POST", `/timer/student/workouts/${id}/comments`, { text: "x", blockId: "zzz" })).status).toBe(400);
    expect((await asUser(dudaAuth, "POST", `/timer/student/workouts/${id}/comments`, { text: "   " })).status).toBe(400);
    await call(coach, "POST", `/timer/workouts/${id}/comments`, { text: "Pode sim!", blockId: null });

    // O colega do grupo vê tudo; quem não recebeu o treino não vê.
    const seen = (await asUser(enzoAuth, "GET", `/timer/student/workouts/${id}/comments`)).data;
    expect(seen.map((c: any) => `${c.authorKind}:${c.authorName}:${c.blockLabel ?? "geral"}:${c.mine}`)).toEqual(["student:Duda:WOD:false", "staff:Coach Teste:geral:false"]);
    expect((await asUser(foraAuth, "GET", `/timer/student/workouts/${id}/comments`)).status).toBe(404);
    expect(fora.id).toBeTruthy();

    // Contagem aparece na lista do aluno e do Gestor.
    const mine = (await asUser(enzoAuth, "GET", `/timer/student/workouts?from=${today}&to=${today}`)).data.find((w: any) => w.id === id);
    expect(mine).toMatchObject({ commentCount: 2 });
    expect(mine.videos).toHaveLength(2);
    expect((await call(coach, "GET", `/timer/workouts?from=${today}&to=${today}`)).data.find((w: any) => w.id === id).commentCount).toBe(2);
    expect((await call(display, "GET", `/timer/workouts/${id}/comments`)).status).toBe(403);
  });
});
