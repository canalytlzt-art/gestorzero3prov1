import { env as rawEnv } from "cloudflare:workers";
import { initialClock, zonedParts } from "@workspace/timer-engine";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { handleTimerPublicRequest, handleTimerRequest, routeTimer } from "./routes";

/** PR do aluno, cronômetro do aluno na TV (link de 3 h) e exclusão de comentários (D1 local, dados fictícios). */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin_x", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };
// A "Área do profissional" é do Head Coach (29/12/2026); o coach comum recebe 403.
const coach: TimerActor = { role: "head_coach", userId: "user_coach_x", email: null, name: "Coach Extra", memberId: "mem-y", roomId: null, deviceId: null };
const today = zonedParts(Date.now()).date;

const req = (method: string, path: string, body?: unknown) =>
  new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function read<T>(response: Response): Promise<{ status: number; data: T }> {
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}
async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown) {
  const request = req(method, path, body);
  try {
    return await read<T>(await routeTimer(request, env, actor, path));
  } catch (error) {
    return read<T>(routeError(error, request));
  }
}
async function asUser<T = any>(auth: AuthContext, method: string, path: string, body?: unknown) {
  const request = req(method, path, body);
  try {
    return await read<T>((await handleTimerRequest(request, env, auth, path))!);
  } catch (error) {
    return read<T>(routeError(error, request));
  }
}
async function publicCall<T = any>(method: string, path: string, body?: unknown) {
  const request = req(method, path, body);
  try {
    return await read<T>((await handleTimerPublicRequest(request, env, path))!);
  } catch (error) {
    return read<T>(routeError(error, request));
  }
}

async function student(name: string, email: string): Promise<AuthContext> {
  expect((await call(admin, "POST", "/timer/students", { displayName: name, email })).status).toBe(201);
  return { userId: `clerk_${name.toLowerCase()}`, email, authorized: false };
}

const screenState = (title = "AMRAP 10") => ({
  runId: "r1",
  title,
  content: { blocks: [{ id: "q", category: "wod", name: "AMRAP 10'", timer: { format: "amrap", durationSec: 600 } }] },
  clock: initialClock(),
  showWorkout: true,
  colorFlow: "roxo",
});

describe("PR do aluno", () => {
  it("registra, valida, lista só os próprios e apaga", async () => {
    const gabi = await student("Gabi", "gabi@example.invalid");
    const hugo = await student("Hugo", "hugo@example.invalid");
    const add = await asUser(gabi, "POST", "/timer/student/prs", { movementId: "back-squat", loadKg: 100, reps: 1, date: today, note: "" });
    expect(add.status).toBe(201);
    expect(add.data).toHaveLength(1);
    expect(add.data[0]).toMatchObject({ movementId: "back-squat", loadG: 100000, reps: 1, date: today });
    // Ginástica: repetições sem carga.
    expect((await asUser(gabi, "POST", "/timer/student/prs", { movementId: "pull-up", loadKg: null, reps: 12, date: today, note: "" })).status).toBe(201);
    // Movimento de carga sem carga, movimento fora do catálogo e data futura são recusados.
    expect((await asUser(gabi, "POST", "/timer/student/prs", { movementId: "snatch", loadKg: null, reps: 1, date: today, note: "" })).status).toBe(400);
    expect((await asUser(gabi, "POST", "/timer/student/prs", { movementId: "inventado", loadKg: 50, reps: 1, date: today, note: "" })).status).toBe(400);
    expect((await asUser(gabi, "POST", "/timer/student/prs", { movementId: "snatch", loadKg: 50, reps: 1, date: "2999-01-01", note: "" })).status).toBe(400);

    const list = (await asUser(gabi, "GET", "/timer/student/prs")).data;
    expect(list.map((r: any) => r.movementId).sort()).toEqual(["back-squat", "pull-up"]);
    expect((await asUser(hugo, "GET", "/timer/student/prs")).data).toEqual([]);
    // Outro aluno não apaga registro alheio.
    expect((await asUser(hugo, "DELETE", `/timer/student/prs/${list[0].id}`)).status).toBe(404);
    const after = await asUser(gabi, "DELETE", `/timer/student/prs/${list[0].id}`);
    expect(after.status).toBe(200);
    expect(after.data).toHaveLength(1);
  });
});

describe("Cronômetro do aluno na TV", () => {
  it("abre link de 3 h, TV pública acompanha as versões, encerra e expira", async () => {
    const iris = await student("Iris Souza", "iris@example.invalid");
    expect((await asUser(iris, "GET", "/timer/student/screen")).data).toBeNull();
    const opened = await asUser(iris, "POST", "/timer/student/screen", { state: screenState(), clientNow: Date.now() });
    expect(opened.status).toBe(201);
    const hours = (Date.parse(opened.data.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(2.9);
    expect(hours).toBeLessThanOrEqual(3);
    const match = /^\/tv\/aluno\?tela=([^#]+)#t=([A-Za-z0-9_-]{43})$/.exec(opened.data.path);
    expect(match).not.toBeNull();
    const [, id, token] = match!;

    const view = await publicCall("POST", "/timer/screen/view", { id, token });
    expect(view.status).toBe(200);
    expect(view.data).toMatchObject({ unchanged: false, ownerName: "Iris", version: 1 });
    expect(view.data.state.title).toBe("AMRAP 10");
    // Assinatura errada ou de outra tela: link inválido.
    const wrong = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect((await publicCall("POST", "/timer/screen/view", { id, token: wrong })).status).toBe(404);
    expect((await publicCall("POST", "/timer/screen/view", { id: "outra", token })).status).toBe(404);

    // Comando no celular: nova versão; TV com a versão atual recebe "sem mudança".
    const updated = await asUser(iris, "PUT", "/timer/student/screen", { state: { ...screenState("AMRAP 12"), showWorkout: false }, clientNow: Date.now() });
    expect(updated.data.version).toBe(2);
    expect((await publicCall("POST", "/timer/screen/view", { id, token, since: 2 })).data.unchanged).toBe(true);
    const fresh = await publicCall("POST", "/timer/screen/view", { id, token, since: 1 });
    expect(fresh.data.state).toMatchObject({ title: "AMRAP 12", showWorkout: false });
    // Estado inválido é recusado.
    expect((await asUser(iris, "PUT", "/timer/student/screen", { state: { ...screenState(), content: { blocks: [] } }, clientNow: Date.now() })).status).toBe(400);

    // Abrir de novo encerra o link anterior.
    const second = await asUser(iris, "POST", "/timer/student/screen", { state: screenState(), clientNow: Date.now() });
    expect((await publicCall("POST", "/timer/screen/view", { id, token })).status).toBe(410);
    const [, id2, token2] = /^\/tv\/aluno\?tela=([^#]+)#t=(.+)$/.exec(second.data.path)!;
    expect((await publicCall("POST", "/timer/screen/view", { id: id2, token: token2 })).status).toBe(200);

    // Expirou: a TV fecha e o celular recebe 410 ao enviar comando.
    await env.DB.prepare("UPDATE timer_student_screens SET expires_at = ? WHERE id = ?").bind(new Date(Date.now() - 1000).toISOString(), id2).run();
    expect((await publicCall("POST", "/timer/screen/view", { id: id2, token: token2 })).status).toBe(410);
    expect((await asUser(iris, "PUT", "/timer/student/screen", { state: screenState(), clientNow: Date.now() })).status).toBe(410);
    expect((await asUser(iris, "GET", "/timer/student/screen")).data).toBeNull();

    // Encerrar pelo app fecha a tela na hora.
    const third = await asUser(iris, "POST", "/timer/student/screen", { state: screenState(), clientNow: Date.now() });
    const [, id3, token3] = /^\/tv\/aluno\?tela=([^#]+)#t=(.+)$/.exec(third.data.path)!;
    expect((await asUser(iris, "POST", "/timer/student/screen/close")).data).toEqual({ closed: true });
    expect((await publicCall("POST", "/timer/screen/view", { id: id3, token: token3 })).status).toBe(410);
  });
});

describe("Exclusão de comentários", () => {
  it("aluno apaga o próprio até 10 min; coach apaga qualquer um", async () => {
    const joao = await student("Joao", "joao@example.invalid");
    const kika = await student("Kika", "kika@example.invalid");
    const ids = (await call(admin, "GET", "/timer/students")).data.filter((s: any) => ["joao@example.invalid", "kika@example.invalid"].includes(s.email)).map((s: any) => s.id);
    const grupo = (await call(admin, "POST", "/timer/student-groups", { name: "Turma extra", studentIds: ids })).data;
    const w = (await call(coach, "POST", "/timer/workouts", { date: today, title: "Treino comentado", targetType: "group", targetId: grupo.id, notes: "Corrida" })).data;
    const base = `/timer/student/workouts/${w.id}/comments`;
    const c1 = (await asUser(joao, "POST", base, { text: "Primeiro" })).data.find((c: any) => c.text === "Primeiro");
    expect(c1).toMatchObject({ mine: true, canDelete: true });
    const c2 = (await asUser(joao, "POST", base, { text: "Segundo" })).data.find((c: any) => c.text === "Segundo");
    const c3 = (await asUser(kika, "POST", base, { text: "Da Kika" })).data.find((c: any) => c.text === "Da Kika");
    // Para a colega, o comentário do João aparece sem a opção de apagar.
    expect((await asUser(kika, "GET", base)).data.find((c: any) => c.id === c1.id)).toMatchObject({ mine: false, canDelete: false });
    expect((await asUser(kika, "DELETE", `${base}/${c1.id}`)).status).toBe(403);

    expect((await asUser(joao, "DELETE", `${base}/${c1.id}`)).status).toBe(200);
    // Passados os 10 minutos, o aluno não apaga mais.
    await env.DB.prepare("UPDATE timer_workout_comments SET created_at = ? WHERE id = ?").bind(new Date(Date.now() - 11 * 60_000).toISOString(), c2.id).run();
    const late = await asUser(joao, "DELETE", `${base}/${c2.id}`);
    expect(late.status).toBe(403);
    expect(late.data.error ?? late.data.message).toMatch(/10 minutos/);
    // Coach apaga qualquer um, inclusive o antigo.
    const staff = await call(coach, "DELETE", `/timer/workouts/${w.id}/comments/${c2.id}`);
    expect(staff.status).toBe(200);
    expect(staff.data.map((c: any) => c.text)).toEqual(["Da Kika"]);
    expect(staff.data[0]).toMatchObject({ canDelete: true });
    expect((await call(coach, "DELETE", `/timer/workouts/${w.id}/comments/nao-existe`)).status).toBe(404);
    expect(c3.id).toBeTruthy();
  });
});
