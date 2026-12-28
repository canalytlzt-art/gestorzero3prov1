import { DATE_RE, addDays, isValidDate, programContentSchema, publicProgramContent, type ProgramContent, zonedParts } from "@workspace/timer-engine";
import { z } from "zod";
import { apiError, json, readJson } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { clerkInstance } from "./registry";
import { audit, httpError } from "./store";

/**
 * Alunos, grupos e treinos enviados pelos professores (28/12/2026).
 *
 * - O Gestor cadastra o aluno pelo e-mail. No primeiro login com esse e-mail VERIFICADO
 *   (auth.email só vem preenchido quando o Clerk confirma a verificação) a conta é vinculada.
 * - O aluno não é um perfil do Timer: só usa as rotas /timer/student/*, nunca salas, TV ou aulas.
 * - Situação de cada treino: "done" (concluído), "missed" (o dia passou sem conclusão, horário de
 *   Brasília) ou "pending". O aluno só marca no próprio dia; depois disso fica registrado como não feito.
 */

export type WorkoutStatus = "pending" | "done" | "missed";

export interface Student {
  id: string;
  displayName: string;
  email: string;
  active: boolean;
  linked: boolean;
  groupIds: string[];
  createdAt: string;
}
export interface StudentGroup { id: string; name: string; active: boolean; studentIds: string[] }
export interface WorkoutRecipient { studentId: string; name: string; status: WorkoutStatus; doneAt: string | null; comment: string | null }
export interface WorkoutAssignment {
  id: string;
  date: string;
  title: string;
  notes: string;
  content: ProgramContent | null;
  targetType: "student" | "group";
  targetId: string;
  targetName: string;
  status: "active" | "cancelled";
  createdByName: string | null;
  createdAt: string;
  recipients: WorkoutRecipient[];
}
export interface StudentWorkout {
  id: string;
  date: string;
  title: string;
  notes: string;
  content: ProgramContent | null;
  targetName: string;
  createdByName: string | null;
  status: WorkoutStatus;
  doneAt: string | null;
  comment: string | null;
  canMark: boolean;
}

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const today = () => zonedParts(Date.now()).date;

export function workoutStatus(date: string, doneAt: string | null, todayDate = today()): WorkoutStatus {
  if (doneAt) return "done";
  return date < todayDate ? "missed" : "pending";
}

async function parse<S extends z.ZodTypeAny>(request: Request, schema: S): Promise<z.output<S>> {
  const parsed = schema.safeParse(await readJson(request));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const custom = issue && !/^(Expected|Required|Invalid|String must|Array must|Number must)/.test(issue.message);
    throw httpError(400, custom ? issue.message : `Dados inválidos${issue ? `: ${issue.path.join(".") || "corpo"} — ${issue.message}` : "."}`, "invalid_request");
  }
  return parsed.data;
}

function range(url: URL, maxDays = 62): { from: string; to: string } {
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? from;
  if (!isValidDate(from) || !isValidDate(to) || to < from) throw httpError(400, "Período inválido.", "invalid_range");
  if (Date.parse(to) - Date.parse(from) > maxDays * 86_400_000) throw httpError(400, `Período máximo de ${maxDays} dias.`, "range_too_large");
  return { from, to };
}

// ------------------------------------------------------------------ alunos e grupos

type StudentRow = { id: string; display_name: string; email: string; active: number; clerk_user_id: string | null; created_at: string };

export async function listStudents(env: WorkerEnv): Promise<Student[]> {
  const { results = [] } = await env.DB.prepare("SELECT id, display_name, email, active, clerk_user_id, created_at FROM timer_students ORDER BY display_name COLLATE NOCASE").all<StudentRow>();
  const { results: links = [] } = await env.DB.prepare("SELECT group_id, student_id FROM timer_student_group_members").all<{ group_id: string; student_id: string }>();
  return results.map((r) => ({
    id: r.id, displayName: r.display_name, email: r.email, active: r.active === 1, linked: !!r.clerk_user_id, createdAt: r.created_at,
    groupIds: links.filter((l) => l.student_id === r.id).map((l) => l.group_id),
  }));
}

export async function listGroups(env: WorkerEnv): Promise<StudentGroup[]> {
  const { results = [] } = await env.DB.prepare("SELECT id, name, active FROM timer_student_groups ORDER BY name COLLATE NOCASE").all<{ id: string; name: string; active: number }>();
  const { results: links = [] } = await env.DB.prepare("SELECT group_id, student_id FROM timer_student_group_members").all<{ group_id: string; student_id: string }>();
  return results.map((g) => ({ id: g.id, name: g.name, active: g.active === 1, studentIds: links.filter((l) => l.group_id === g.id).map((l) => l.student_id) }));
}

const studentInput = z.object({
  displayName: z.string().trim().min(1, "Informe o nome do aluno.").max(80),
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(160),
  active: z.boolean().default(true),
  groupIds: z.array(z.string().max(64)).max(50).default([]),
});

async function setStudentGroups(env: WorkerEnv, studentId: string, groupIds: string[]) {
  const valid = new Set((await listGroups(env)).map((g) => g.id));
  await env.DB.prepare("DELETE FROM timer_student_group_members WHERE student_id = ?").bind(studentId).run();
  for (const groupId of new Set(groupIds)) {
    if (valid.has(groupId)) await env.DB.prepare("INSERT OR IGNORE INTO timer_student_group_members (group_id, student_id) VALUES (?, ?)").bind(groupId, studentId).run();
  }
}

export async function saveStudent(env: WorkerEnv, input: z.output<typeof studentInput> & { id?: string }, actorId: string): Promise<Student> {
  const ts = nowIso();
  const taken = await env.DB.prepare("SELECT id FROM timer_students WHERE email = ? COLLATE NOCASE").bind(input.email).first<{ id: string }>();
  if (taken && taken.id !== input.id) throw httpError(409, "Já existe um aluno com este e-mail.", "student_email_taken");
  let id = input.id;
  if (id) {
    const current = await env.DB.prepare("SELECT email, clerk_user_id FROM timer_students WHERE id = ?").bind(id).first<{ email: string; clerk_user_id: string | null }>();
    if (!current) throw httpError(404, "Aluno não encontrado.", "student_not_found");
    // Trocar o e-mail desfaz o vínculo: a conta nova precisa entrar com o e-mail novo.
    const unlink = current.email.toLowerCase() !== input.email;
    await env.DB.prepare(`UPDATE timer_students SET display_name = ?, email = ?, active = ?, updated_at = ?${unlink ? ", clerk_instance = NULL, clerk_user_id = NULL" : ""} WHERE id = ?`)
      .bind(input.displayName, input.email, input.active ? 1 : 0, ts, id).run();
  } else {
    id = newId();
    await env.DB.prepare("INSERT INTO timer_students (id, display_name, email, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, input.displayName, input.email, input.active ? 1 : 0, actorId, ts, ts).run();
  }
  await setStudentGroups(env, id, input.groupIds);
  return (await listStudents(env)).find((s) => s.id === id)!;
}

const groupInput = z.object({
  name: z.string().trim().min(1, "Informe o nome do grupo.").max(60),
  active: z.boolean().default(true),
  studentIds: z.array(z.string().max(64)).max(500).default([]),
});

export async function saveGroup(env: WorkerEnv, input: z.output<typeof groupInput> & { id?: string }): Promise<StudentGroup> {
  const ts = nowIso();
  let id = input.id;
  if (id) {
    const res = await env.DB.prepare("UPDATE timer_student_groups SET name = ?, active = ?, updated_at = ? WHERE id = ?").bind(input.name, input.active ? 1 : 0, ts, id).run();
    if (!res.meta?.changes) throw httpError(404, "Grupo não encontrado.", "group_not_found");
  } else {
    id = newId();
    await env.DB.prepare("INSERT INTO timer_student_groups (id, name, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, input.name, input.active ? 1 : 0, ts, ts).run();
  }
  const valid = new Set((await listStudents(env)).map((s) => s.id));
  await env.DB.prepare("DELETE FROM timer_student_group_members WHERE group_id = ?").bind(id).run();
  for (const studentId of new Set(input.studentIds)) {
    if (valid.has(studentId)) await env.DB.prepare("INSERT OR IGNORE INTO timer_student_group_members (group_id, student_id) VALUES (?, ?)").bind(id, studentId).run();
  }
  return (await listGroups(env)).find((g) => g.id === id)!;
}

// ------------------------------------------------------------------ treinos enviados

const assignmentInput = z.object({
  date: z.string().regex(DATE_RE),
  title: z.string().trim().min(1, "Informe o título do treino.").max(80),
  notes: z.string().max(2000).default(""),
  content: programContentSchema.nullable().default(null),
  targetType: z.enum(["student", "group"]),
  targetId: z.string().min(1).max(64),
});

type AssignmentRow = {
  id: string; workout_date: string; title: string; notes: string; content_json: string | null; target_type: "student" | "group"; target_id: string;
  target_name: string; status: "active" | "cancelled"; created_by_name: string | null; created_at: string;
};
const parseContent = (text: string | null): ProgramContent | null => {
  if (!text) return null;
  try {
    const parsed = programContentSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export async function createAssignment(env: WorkerEnv, input: z.output<typeof assignmentInput>, actor: TimerActor): Promise<WorkoutAssignment> {
  if (!isValidDate(input.date)) throw httpError(400, "Data inválida.", "invalid_date");
  let targetName: string;
  let studentIds: string[];
  if (input.targetType === "student") {
    const s = await env.DB.prepare("SELECT id, display_name FROM timer_students WHERE id = ? AND active = 1").bind(input.targetId).first<{ id: string; display_name: string }>();
    if (!s) throw httpError(404, "Aluno não encontrado ou inativo.", "student_not_found");
    targetName = s.display_name;
    studentIds = [s.id];
  } else {
    const g = await env.DB.prepare("SELECT id, name FROM timer_student_groups WHERE id = ? AND active = 1").bind(input.targetId).first<{ id: string; name: string }>();
    if (!g) throw httpError(404, "Grupo não encontrado ou inativo.", "group_not_found");
    targetName = g.name;
    const { results = [] } = await env.DB.prepare(
      "SELECT m.student_id FROM timer_student_group_members m JOIN timer_students s ON s.id = m.student_id WHERE m.group_id = ? AND s.active = 1",
    ).bind(g.id).all<{ student_id: string }>();
    studentIds = results.map((r) => r.student_id);
    if (!studentIds.length) throw httpError(400, "O grupo não tem alunos ativos.", "group_empty");
  }
  const id = newId();
  const ts = nowIso();
  // O aluno vê só o conteúdo público (sem notas e anexos internos da equipe).
  const content = input.content ? JSON.stringify(publicProgramContent(input.content)) : null;
  await env.DB.prepare(
    `INSERT INTO timer_workout_assignments (id, workout_date, title, notes, content_json, target_type, target_id, target_name, status, created_by, created_by_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
  ).bind(id, input.date, input.title, input.notes, content, input.targetType, input.targetId, targetName, actor.userId, actor.name, ts, ts).run();
  for (const studentId of studentIds) {
    await env.DB.prepare("INSERT OR IGNORE INTO timer_workout_recipients (assignment_id, student_id) VALUES (?, ?)").bind(id, studentId).run();
  }
  return (await listAssignments(env, input.date, input.date)).find((a) => a.id === id)!;
}

export async function listAssignments(env: WorkerEnv, from: string, to: string): Promise<WorkoutAssignment[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT * FROM timer_workout_assignments WHERE workout_date BETWEEN ? AND ? ORDER BY workout_date DESC, created_at DESC",
  ).bind(from, to).all<AssignmentRow>();
  if (!results.length) return [];
  const { results: recs = [] } = await env.DB.prepare(
    `SELECT r.assignment_id, r.student_id, r.done_at, r.comment, s.display_name FROM timer_workout_recipients r
     JOIN timer_workout_assignments a ON a.id = r.assignment_id JOIN timer_students s ON s.id = r.student_id
     WHERE a.workout_date BETWEEN ? AND ? ORDER BY s.display_name COLLATE NOCASE`,
  ).bind(from, to).all<{ assignment_id: string; student_id: string; done_at: string | null; comment: string | null; display_name: string }>();
  const day = today();
  return results.map((a) => ({
    id: a.id, date: a.workout_date, title: a.title, notes: a.notes, content: parseContent(a.content_json), targetType: a.target_type, targetId: a.target_id,
    targetName: a.target_name, status: a.status, createdByName: a.created_by_name, createdAt: a.created_at,
    recipients: recs.filter((r) => r.assignment_id === a.id).map((r) => ({
      studentId: r.student_id, name: r.display_name, status: workoutStatus(a.workout_date, r.done_at, day), doneAt: r.done_at, comment: r.comment,
    })),
  }));
}

// ------------------------------------------------------------------ rotas da equipe

/** Rotas de alunos dentro do Timer (o ator já passou pela guarda timer.view). */
export async function routeStudentsStaff(request: Request, env: WorkerEnv, actor: TimerActor, path: string, deny: () => Response | null): Promise<Response | null> {
  const seg = path.split("/").filter(Boolean);
  const method = request.method;
  const url = new URL(request.url);
  if (!["students", "student-groups", "workouts"].includes(seg[1] ?? "")) return null;
  const denied = deny();
  if (denied) return denied;

  if (path === "/timer/students") {
    if (method === "GET") return json(await listStudents(env));
    if (method === "POST") {
      const created = await saveStudent(env, await parse(request, studentInput), actor.userId);
      await audit(env, { actorId: actor.userId, actorName: actor.name, action: "student.create", summary: `Aluno cadastrado: ${created.displayName}`, after: { id: created.id } });
      return json(created, 201);
    }
  }
  if (seg[1] === "students" && seg[2] && seg.length === 3 && method === "PATCH") {
    return json(await saveStudent(env, { id: seg[2], ...(await parse(request, studentInput)) }, actor.userId));
  }
  if (path === "/timer/student-groups") {
    if (method === "GET") return json(await listGroups(env));
    if (method === "POST") return json(await saveGroup(env, await parse(request, groupInput)), 201);
  }
  if (seg[1] === "student-groups" && seg[2] && seg.length === 3 && method === "PATCH") {
    return json(await saveGroup(env, { id: seg[2], ...(await parse(request, groupInput)) }));
  }
  if (path === "/timer/workouts") {
    if (method === "GET") {
      const { from, to } = range(url);
      return json(await listAssignments(env, from, to));
    }
    if (method === "POST") {
      const created = await createAssignment(env, await parse(request, assignmentInput), actor);
      await audit(env, { actorId: actor.userId, actorName: actor.name, action: "workout.assign", summary: `Treino "${created.title}" enviado para ${created.targetName} (${created.date})`, after: { id: created.id, recipients: created.recipients.length } });
      return json(created, 201);
    }
  }
  if (seg[1] === "workouts" && seg[2] && seg[3] === "cancel" && seg.length === 4 && method === "POST") {
    const res = await env.DB.prepare("UPDATE timer_workout_assignments SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(nowIso(), seg[2]).run();
    if (!res.meta?.changes) return apiError(404, "Treino não encontrado.", "workout_not_found");
    await audit(env, { actorId: actor.userId, actorName: actor.name, action: "workout.cancel", summary: "Treino enviado cancelado", before: { id: seg[2] } });
    return json({ cancelled: true });
  }
  return apiError(404, "Rota de alunos não encontrada.", "not_found");
}

// ------------------------------------------------------------------ app do aluno

type LinkedStudent = { id: string; display_name: string; email: string; active: number };

/**
 * Resolve o aluno da sessão: pelo vínculo Clerk; se ainda não houver, pelo e-mail verificado
 * de um aluno cadastrado e sem vínculo (o vínculo é gravado nesse momento).
 */
export async function resolveStudent(env: WorkerEnv, auth: AuthContext): Promise<LinkedStudent | null> {
  const instance = clerkInstance(env);
  const linked = await env.DB.prepare("SELECT id, display_name, email, active FROM timer_students WHERE clerk_instance = ? AND clerk_user_id = ?")
    .bind(instance, auth.userId).first<LinkedStudent>();
  if (linked) return linked;
  if (!auth.email) return null;
  const byEmail = await env.DB.prepare("SELECT id, display_name, email, active FROM timer_students WHERE email = ? COLLATE NOCASE AND clerk_user_id IS NULL")
    .bind(auth.email).first<LinkedStudent>();
  if (!byEmail) return null;
  await env.DB.prepare("UPDATE timer_students SET clerk_instance = ?, clerk_user_id = ?, updated_at = ? WHERE id = ? AND clerk_user_id IS NULL")
    .bind(instance, auth.userId, nowIso(), byEmail.id).run();
  return byEmail;
}

export async function studentWorkouts(env: WorkerEnv, studentId: string, from: string, to: string): Promise<StudentWorkout[]> {
  const { results = [] } = await env.DB.prepare(
    `SELECT a.*, r.done_at, r.comment FROM timer_workout_recipients r JOIN timer_workout_assignments a ON a.id = r.assignment_id
     WHERE r.student_id = ? AND a.status = 'active' AND a.workout_date BETWEEN ? AND ? ORDER BY a.workout_date DESC, a.created_at DESC`,
  ).bind(studentId, from, to).all<AssignmentRow & { done_at: string | null; comment: string | null }>();
  const day = today();
  return results.map((a) => ({
    id: a.id, date: a.workout_date, title: a.title, notes: a.notes, content: parseContent(a.content_json), targetName: a.target_name,
    createdByName: a.created_by_name, status: workoutStatus(a.workout_date, a.done_at, day), doneAt: a.done_at, comment: a.comment,
    canMark: a.workout_date === day,
  }));
}

/** Rotas do app do aluno. Retorna null quando a sessão não é de um aluno. */
export async function handleStudentRequest(request: Request, env: WorkerEnv, auth: AuthContext, path: string): Promise<Response | null> {
  const student = await resolveStudent(env, auth);
  if (!student) return null;
  if (student.active !== 1) return apiError(403, "Seu acesso de aluno está desativado. Fale com o seu professor.", "student_inactive");
  const url = new URL(request.url);
  const method = request.method;
  // O aluno não usa o Timer da equipe: o frontend troca para o app do aluno com este código.
  if (!path.startsWith("/timer/student/")) return apiError(403, "Esta conta é de aluno.", "timer_student");
  if (path === "/timer/student/me" && method === "GET") {
    const { results = [] } = await env.DB.prepare(
      "SELECT g.name FROM timer_student_group_members m JOIN timer_student_groups g ON g.id = m.group_id WHERE m.student_id = ? AND g.active = 1 ORDER BY g.name",
    ).bind(student.id).all<{ name: string }>();
    return json({ id: student.id, name: student.display_name, email: student.email, groups: results.map((r) => r.name), today: today() });
  }
  if (path === "/timer/student/workouts" && method === "GET") {
    const fallbackTo = today();
    if (!url.searchParams.get("from")) url.searchParams.set("from", addDays(fallbackTo, -30));
    if (!url.searchParams.get("to")) url.searchParams.set("to", fallbackTo);
    const { from, to } = range(url, 93);
    return json(await studentWorkouts(env, student.id, from, to));
  }
  const seg = path.split("/").filter(Boolean); // ["timer","student","workouts",id,"done"]
  if (seg[2] === "workouts" && seg[3] && seg[4] === "done" && seg.length === 5 && method === "POST") {
    const input = await parse(request, z.object({ done: z.boolean(), comment: z.string().trim().max(400).nullable().default(null) }));
    const row = await env.DB.prepare(
      "SELECT a.workout_date FROM timer_workout_recipients r JOIN timer_workout_assignments a ON a.id = r.assignment_id WHERE r.assignment_id = ? AND r.student_id = ? AND a.status = 'active'",
    ).bind(seg[3], student.id).first<{ workout_date: string }>();
    if (!row) return apiError(404, "Treino não encontrado.", "workout_not_found");
    if (row.workout_date !== today()) return apiError(409, "Só dá para marcar o treino no próprio dia.", "workout_day_closed");
    await env.DB.prepare("UPDATE timer_workout_recipients SET done_at = ?, comment = ? WHERE assignment_id = ? AND student_id = ?")
      .bind(input.done ? nowIso() : null, input.done ? input.comment : null, seg[3], student.id).run();
    return json((await studentWorkouts(env, student.id, row.workout_date, row.workout_date)).find((w) => w.id === seg[3]));
  }
  return apiError(404, "Rota do aluno não encontrada.", "not_found");
}
