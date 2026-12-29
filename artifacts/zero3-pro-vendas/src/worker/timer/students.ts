import { DATE_RE, addDays, canDeleteComment, categoryLabel, isValidDate, programContentSchema, publicProgramContent, type ProgramContent, zonedParts } from "@workspace/timer-engine";
import { z } from "zod";
import { apiError, json, readJson } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { clerkInstance } from "./registry";
import { audit, httpError } from "./store";
import { addPr, closeScreen, deletePr, getActiveScreen, listPrs, openScreen, updateScreen } from "./student-extras";

/**
 * Alunos, grupos e treinos enviados pelos professores (28/12/2026).
 *
 * - O Gestor cadastra o aluno pelo e-mail. No primeiro login com esse e-mail VERIFICADO
 *   (auth.email só vem preenchido quando o Clerk confirma a verificação) a conta é vinculada.
 * - O aluno não é um perfil do Timer: só usa as rotas /timer/student/*, nunca salas, TV ou aulas.
 * - Situação de cada treino: "done" (concluído), "missed" (o dia passou sem conclusão, horário de
 *   Brasília) ou "pending". O aluno só marca no próprio dia; depois disso fica registrado como não feito.
 * - Vídeos: biblioteca reutilizável (timer_videos). No envio os vídeos escolhidos são congelados no
 *   treino (videos_json), gerais ou de uma etapa. Só links https.
 * - Comentários: gerais ou de uma etapa (o nome da etapa é resolvido no servidor a partir do treino).
 *   Todos os alunos que receberam o treino e a equipe veem. Não geram notificação (sem "flood").
 *   Apagar: o autor (aluno) até 10 min depois de enviar; a equipe (coach, head coach, admin) qualquer um.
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
export interface WorkoutVideo { title: string; url: string; blockId: string | null; blockLabel: string | null }
export interface LibraryVideo { id: string; title: string; url: string; active: boolean; createdAt: string }
export interface WorkoutComment { id: string; authorKind: "student" | "staff"; authorName: string; mine: boolean; canDelete: boolean; blockId: string | null; blockLabel: string | null; text: string; createdAt: string }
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
  videos: WorkoutVideo[];
  commentCount: number;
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
  videos: WorkoutVideo[];
  commentCount: number;
}

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const today = () => zonedParts(Date.now()).date;
/** Nome da equipe exibido ao aluno: o do profissional; administradores aparecem como "Equipe Zero3" (sem expor e-mail). */
const staffName = (actor: TimerActor) => (actor.role === "admin" ? "Equipe Zero3" : actor.name?.trim() || "Equipe Zero3");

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

// ------------------------------------------------------------------ biblioteca de vídeos

const httpsUrl = z.string().trim().max(500).url("Informe um link válido.").refine((u) => /^https:\/\//i.test(u), "Use um link https.");
const videoInput = z.object({
  title: z.string().trim().min(1, "Informe o título do vídeo.").max(60),
  url: httpsUrl,
  active: z.boolean().default(true),
});

export async function listVideos(env: WorkerEnv): Promise<LibraryVideo[]> {
  const { results = [] } = await env.DB.prepare("SELECT id, title, url, active, created_at FROM timer_videos ORDER BY title COLLATE NOCASE").all<{ id: string; title: string; url: string; active: number; created_at: string }>();
  return results.map((v) => ({ id: v.id, title: v.title, url: v.url, active: v.active === 1, createdAt: v.created_at }));
}

export async function saveVideo(env: WorkerEnv, input: z.output<typeof videoInput> & { id?: string }, actorId: string): Promise<LibraryVideo> {
  const taken = await env.DB.prepare("SELECT id FROM timer_videos WHERE title = ? COLLATE NOCASE").bind(input.title).first<{ id: string }>();
  if (taken && taken.id !== input.id) throw httpError(409, "Já existe um vídeo com este título na biblioteca.", "video_title_taken");
  const ts = nowIso();
  let id = input.id;
  if (id) {
    const res = await env.DB.prepare("UPDATE timer_videos SET title = ?, url = ?, active = ?, updated_at = ? WHERE id = ?").bind(input.title, input.url, input.active ? 1 : 0, ts, id).run();
    if (!res.meta?.changes) throw httpError(404, "Vídeo não encontrado.", "video_not_found");
  } else {
    id = newId();
    await env.DB.prepare("INSERT INTO timer_videos (id, title, url, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, input.title, input.url, input.active ? 1 : 0, actorId, ts, ts).run();
  }
  return (await listVideos(env)).find((v) => v.id === id)!;
}

const parseVideos = (text: string | null): WorkoutVideo[] => {
  if (!text) return [];
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((v) => v && typeof v.url === "string" && typeof v.title === "string") : [];
  } catch {
    return [];
  }
};

const blockLabelOf = (content: ProgramContent | null, blockId: string | null): string | null => {
  if (!blockId || !content) return null;
  const block = content.blocks.find((b) => b.id === blockId);
  return block ? block.name.trim() || categoryLabel(block) : null;
};

// ------------------------------------------------------------------ comentários

const commentInput = z.object({
  text: z.string().trim().min(1, "Escreva o comentário.").max(500),
  blockId: z.string().max(64).nullable().default(null),
});
const MAX_COMMENTS_PER_WORKOUT = 300;

type CommentRow = { id: string; author_kind: "student" | "staff"; author_id: string; author_name: string; block_id: string | null; block_label: string | null; text: string; created_at: string };

export async function listComments(env: WorkerEnv, assignmentId: string, viewerId: string, viewer: "student" | "staff"): Promise<WorkoutComment[]> {
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_workout_comments WHERE assignment_id = ? ORDER BY created_at, id").bind(assignmentId).all<CommentRow>();
  const now = Date.now();
  return results.map((c) => {
    const mine = c.author_id === viewerId;
    return { id: c.id, authorKind: c.author_kind, authorName: c.author_name, mine, canDelete: canDeleteComment({ viewer, mine, createdAt: c.created_at, now }), blockId: c.block_id, blockLabel: c.block_label, text: c.text, createdAt: c.created_at };
  });
}

/** Apaga um comentário: o aluno só o próprio e até 10 min; a equipe qualquer um (com registro na auditoria). */
async function deleteComment(env: WorkerEnv, assignmentId: string, commentId: string, viewer: { kind: "student" | "staff"; id: string }): Promise<{ list: WorkoutComment[]; removed: CommentRow }> {
  const c = await env.DB.prepare("SELECT * FROM timer_workout_comments WHERE id = ? AND assignment_id = ?").bind(commentId, assignmentId).first<CommentRow>();
  if (!c) throw httpError(404, "Comentário não encontrado.", "comment_not_found");
  if (!canDeleteComment({ viewer: viewer.kind, mine: c.author_id === viewer.id, createdAt: c.created_at, now: Date.now() })) {
    throw httpError(403, c.author_id === viewer.id ? "Passaram os 10 minutos para apagar este comentário." : "Você só pode apagar os seus comentários.", "comment_delete_forbidden");
  }
  await env.DB.prepare("DELETE FROM timer_workout_comments WHERE id = ? AND assignment_id = ?").bind(commentId, assignmentId).run();
  return { list: await listComments(env, assignmentId, viewer.id, viewer.kind), removed: c };
}

async function addComment(env: WorkerEnv, assignmentId: string, input: z.output<typeof commentInput>, author: { kind: "student" | "staff"; id: string; name: string }): Promise<WorkoutComment[]> {
  const a = await env.DB.prepare("SELECT content_json FROM timer_workout_assignments WHERE id = ? AND status = 'active'").bind(assignmentId).first<{ content_json: string | null }>();
  if (!a) throw httpError(404, "Treino não encontrado.", "workout_not_found");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM timer_workout_comments WHERE assignment_id = ?").bind(assignmentId).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_COMMENTS_PER_WORKOUT) throw httpError(409, "Este treino atingiu o limite de comentários.", "comments_full");
  const label = blockLabelOf(parseContent(a.content_json), input.blockId);
  if (input.blockId && !label) throw httpError(400, "Etapa não encontrada neste treino.", "block_not_found");
  await env.DB.prepare("INSERT INTO timer_workout_comments (id, assignment_id, author_kind, author_id, author_name, block_id, block_label, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(newId(), assignmentId, author.kind, author.id, author.name, input.blockId, label, input.text, nowIso()).run();
  return listComments(env, assignmentId, author.id, author.kind);
}

async function commentCounts(env: WorkerEnv, ids: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!ids.length) return map;
  const { results = [] } = await env.DB.prepare(`SELECT assignment_id, COUNT(*) AS n FROM timer_workout_comments WHERE assignment_id IN (${ids.map(() => "?").join(",")}) GROUP BY assignment_id`)
    .bind(...ids).all<{ assignment_id: string; n: number }>();
  for (const r of results) map.set(r.assignment_id, r.n);
  return map;
}

// ------------------------------------------------------------------ treinos enviados

const assignmentInput = z.object({
  date: z.string().regex(DATE_RE),
  title: z.string().trim().min(1, "Informe o título do treino.").max(80),
  notes: z.string().max(2000).default(""),
  content: programContentSchema.nullable().default(null),
  targetType: z.enum(["student", "group"]),
  targetId: z.string().min(1).max(64),
  videos: z.array(z.object({ title: z.string().trim().min(1).max(60), url: httpsUrl, blockId: z.string().max(64).nullable().default(null) })).max(20).default([]),
});

type AssignmentRow = {
  id: string; workout_date: string; title: string; notes: string; content_json: string | null; target_type: "student" | "group"; target_id: string;
  target_name: string; status: "active" | "cancelled"; created_by_name: string | null; created_at: string; videos_json: string | null;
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
  const publicContent = input.content ? publicProgramContent(input.content) : null;
  const content = publicContent ? JSON.stringify(publicContent) : null;
  // Vídeo de etapa só vale se a etapa existir no treino; senão vira vídeo geral.
  const videos: WorkoutVideo[] = input.videos.map((v) => {
    const blockLabel = blockLabelOf(publicContent, v.blockId);
    return { title: v.title, url: v.url, blockId: blockLabel ? v.blockId : null, blockLabel };
  });
  await env.DB.prepare(
    `INSERT INTO timer_workout_assignments (id, workout_date, title, notes, content_json, target_type, target_id, target_name, status, created_by, created_by_name, created_at, updated_at, videos_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
  ).bind(id, input.date, input.title, input.notes, content, input.targetType, input.targetId, targetName, actor.userId, staffName(actor), ts, ts, videos.length ? JSON.stringify(videos) : null).run();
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
  const counts = await commentCounts(env, results.map((a) => a.id));
  return results.map((a) => ({
    id: a.id, date: a.workout_date, title: a.title, notes: a.notes, content: parseContent(a.content_json), targetType: a.target_type, targetId: a.target_id,
    targetName: a.target_name, status: a.status, createdByName: a.created_by_name, createdAt: a.created_at,
    videos: parseVideos(a.videos_json), commentCount: counts.get(a.id) ?? 0,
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
  if (!["students", "student-groups", "workouts", "videos"].includes(seg[1] ?? "")) return null;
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
  if (seg[1] === "students" && seg[2] && seg[3] === "access" && seg.length === 4 && method === "POST") {
    const result = await createStudentAccess(env, seg[2], await parse(request, accessInput));
    await audit(env, { actorId: actor.userId, actorName: actor.name, action: "student.access", summary: `${result.created ? "Login criado" : "Senha trocada"} para ${result.login}`, after: { id: seg[2], created: result.created } });
    return json(result);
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
  if (path === "/timer/videos") {
    if (method === "GET") return json(await listVideos(env));
    if (method === "POST") {
      const created = await saveVideo(env, await parse(request, videoInput), actor.userId);
      await audit(env, { actorId: actor.userId, actorName: actor.name, action: "video.create", summary: `Vídeo salvo na biblioteca: ${created.title}`, after: { id: created.id } });
      return json(created, 201);
    }
  }
  if (seg[1] === "videos" && seg[2] && seg.length === 3 && method === "PATCH") {
    return json(await saveVideo(env, { id: seg[2], ...(await parse(request, videoInput)) }, actor.userId));
  }
  if (seg[1] === "workouts" && seg[2] && seg[3] === "comments" && seg.length === 4) {
    if (method === "GET") return json(await listComments(env, seg[2], actor.userId, "staff"));
    if (method === "POST") return json(await addComment(env, seg[2], await parse(request, commentInput), { kind: "staff", id: actor.userId, name: staffName(actor) }), 201);
  }
  if (seg[1] === "workouts" && seg[2] && seg[3] === "comments" && seg[4] && seg.length === 5 && method === "DELETE") {
    const { list, removed } = await deleteComment(env, seg[2], seg[4], { kind: "staff", id: actor.userId });
    await audit(env, { actorId: actor.userId, actorName: actor.name, action: "workout.comment.delete", summary: `Comentário de ${removed.author_name} apagado`, before: { id: removed.id, assignmentId: seg[2], text: removed.text.slice(0, 120) } });
    return json(list);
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

export type LinkedStudent = { id: string; display_name: string; email: string; active: number };

// ---------------------------------------------------------------- acesso do aluno (login criado pela equipe)

/** Senha inicial sugerida (29/12/2026, pedido da operação); a equipe pode trocar antes de criar. */
export const DEFAULT_STUDENT_PASSWORD = "1234567890";
const accessInput = z.object({
  password: z.string().min(8, "A senha precisa de pelo menos 8 caracteres.").max(72),
  username: z.string().trim().min(3).max(64).regex(/^[a-z0-9._-]+$/i, "Usuário: só letras, números, ponto, hífen e sublinhado.").nullable().optional(),
});

async function clerkApi(env: WorkerEnv, method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${env.CLERK_SECRET_KEY}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data };
}
const clerkMessage = (data: any): string | null => data?.errors?.[0]?.long_message ?? data?.errors?.[0]?.message ?? null;

/**
 * Cria (ou atualiza) o login do aluno no Clerk com e-mail + senha e já vincula ao cadastro.
 * Se o e-mail já tiver conta, só troca a senha. A senha nunca é gravada no D1 nem na auditoria.
 */
export async function createStudentAccess(env: WorkerEnv, studentId: string, input: z.infer<typeof accessInput>): Promise<{ created: boolean; login: string; username: string | null }> {
  if (!env.CLERK_SECRET_KEY) throw httpError(503, "Login do aluno indisponível neste ambiente: falta a chave do Clerk (CLERK_SECRET_KEY).", "clerk_not_configured");
  const student = await env.DB.prepare("SELECT id, display_name, email, active, clerk_user_id FROM timer_students WHERE id = ?").bind(studentId).first<LinkedStudent & { clerk_user_id: string | null }>();
  if (!student) throw httpError(404, "Aluno não encontrado.", "student_not_found");
  if (student.active !== 1) throw httpError(409, "Ative o aluno antes de criar o acesso.", "student_inactive");
  let userId = student.clerk_user_id;
  if (!userId) {
    const found = await clerkApi(env, "GET", `/users?email_address=${encodeURIComponent(student.email)}&limit=1`);
    if (found.ok && Array.isArray(found.data) && found.data[0]?.id) userId = String(found.data[0].id);
  }
  const username = input.username ? input.username.toLowerCase() : null;
  let created = false;
  if (userId) {
    const updated = await clerkApi(env, "PATCH", `/users/${encodeURIComponent(userId)}`, { password: input.password, skip_password_checks: true, ...(username ? { username } : {}) });
    if (!updated.ok) throw httpError(updated.status === 404 ? 404 : 422, clerkMessage(updated.data) ?? "Não foi possível trocar a senha do aluno.", "clerk_error");
  } else {
    const [first, ...rest] = student.display_name.trim().split(/\s+/);
    const result = await clerkApi(env, "POST", "/users", {
      email_address: [student.email], password: input.password, skip_password_checks: true,
      first_name: first, ...(rest.length ? { last_name: rest.join(" ") } : {}), ...(username ? { username } : {}),
    });
    if (!result.ok || !result.data?.id) throw httpError(422, clerkMessage(result.data) ?? "Não foi possível criar o login do aluno.", "clerk_error");
    userId = String(result.data.id);
    created = true;
  }
  // Senha criada pela equipe é provisória: o aluno troca no primeiro acesso.
  await env.DB.prepare("UPDATE timer_students SET clerk_instance = ?, clerk_user_id = ?, must_change_password = 1, updated_at = ? WHERE id = ?").bind(clerkInstance(env), userId, nowIso(), studentId).run();
  return { created, login: student.email, username };
}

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
  const counts = await commentCounts(env, results.map((a) => a.id));
  return results.map((a) => ({
    id: a.id, date: a.workout_date, title: a.title, notes: a.notes, content: parseContent(a.content_json), targetName: a.target_name,
    createdByName: a.created_by_name, status: workoutStatus(a.workout_date, a.done_at, day), doneAt: a.done_at, comment: a.comment,
    canMark: a.workout_date === day, videos: parseVideos(a.videos_json), commentCount: counts.get(a.id) ?? 0,
  }));
}

/** Rotas do app do aluno. Retorna null quando a sessão não é de um aluno. */
export async function handleStudentRequest(request: Request, env: WorkerEnv, auth: AuthContext, path: string): Promise<Response | null> {
  const student = await resolveStudent(env, auth);
  if (!student) return null;
  if (student.active !== 1) return apiError(403, "Seu acesso de aluno está desativado. Fale com o seu professor.", "student_inactive");
  // O aluno não usa o Timer da equipe: o frontend troca para o app do aluno com este código.
  if (!path.startsWith("/timer/student/")) return apiError(403, "Esta conta é de aluno.", "timer_student");
  return routeStudentApp(request, env, student, path, false);
}

const passwordChangeInput = z.object({
  password: z.string().min(8, "A senha precisa de pelo menos 8 caracteres.").max(72)
    .refine((value) => value !== DEFAULT_STUDENT_PASSWORD, "Escolha uma senha diferente da senha padrão."),
});

/** O próprio aluno troca a senha provisória (no Clerk); a senha nunca é gravada no D1. */
async function changeOwnPassword(env: WorkerEnv, studentId: string, password: string) {
  if (!env.CLERK_SECRET_KEY) throw httpError(503, "Troca de senha indisponível neste ambiente: falta a chave do Clerk (CLERK_SECRET_KEY).", "clerk_not_configured");
  const row = await env.DB.prepare("SELECT clerk_user_id FROM timer_students WHERE id = ?").bind(studentId).first<{ clerk_user_id: string | null }>();
  if (!row?.clerk_user_id) throw httpError(409, "Seu login ainda não foi vinculado. Fale com o seu professor.", "student_not_linked");
  const updated = await clerkApi(env, "PATCH", `/users/${encodeURIComponent(row.clerk_user_id)}`, { password, skip_password_checks: true, sign_out_of_other_sessions: false });
  if (!updated.ok) throw httpError(422, clerkMessage(updated.data) ?? "Não foi possível trocar a senha.", "clerk_error");
  await env.DB.prepare("UPDATE timer_students SET must_change_password = 0, updated_at = ? WHERE id = ?").bind(nowIso(), studentId).run();
}

/**
 * "Visualizar como aluno" (29/12/2026): quem gerencia alunos (students.manage) vê o app de um aluno escolhido,
 * somente leitura (GET). O aluno é informado no cabeçalho x-zero3-student-preview; nada é gravado em nome dele.
 */
export async function routeStudentPreview(request: Request, env: WorkerEnv, studentId: string, path: string): Promise<Response> {
  if (request.method !== "GET") return apiError(403, "Prévia do aluno: somente leitura. Nada foi salvo.", "student_preview_read_only");
  const student = await env.DB.prepare("SELECT id, display_name, email, active FROM timer_students WHERE id = ?").bind(studentId).first<LinkedStudent>();
  if (!student) return apiError(404, "Aluno não encontrado.", "student_not_found");
  return routeStudentApp(request, env, student, path, true);
}

async function routeStudentApp(request: Request, env: WorkerEnv, student: LinkedStudent, path: string, preview: boolean): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method;
  if (path === "/timer/student/me" && method === "GET") {
    const { results = [] } = await env.DB.prepare(
      "SELECT g.name FROM timer_student_group_members m JOIN timer_student_groups g ON g.id = m.group_id WHERE m.student_id = ? AND g.active = 1 ORDER BY g.name",
    ).bind(student.id).all<{ name: string }>();
    const flag = await env.DB.prepare("SELECT must_change_password FROM timer_students WHERE id = ?").bind(student.id).first<{ must_change_password: number }>();
    // Na prévia da equipe nunca pede a troca (somente leitura).
    const mustChangePassword = !preview && flag?.must_change_password === 1;
    return json({ id: student.id, name: student.display_name, email: student.email, groups: results.map((r) => r.name), today: today(), mustChangePassword });
  }
  if (path === "/timer/student/password" && method === "POST") {
    await changeOwnPassword(env, student.id, (await parse(request, passwordChangeInput)).password);
    return json({ changed: true });
  }
  if (path === "/timer/student/workouts" && method === "GET") {
    const fallbackTo = today();
    if (!url.searchParams.get("from")) url.searchParams.set("from", addDays(fallbackTo, -30));
    if (!url.searchParams.get("to")) url.searchParams.set("to", fallbackTo);
    const { from, to } = range(url, 93);
    return json(await studentWorkouts(env, student.id, from, to));
  }
  const seg = path.split("/").filter(Boolean); // ["timer","student","workouts",id,"done"]
  if (seg[2] === "workouts" && seg[3] && seg[4] === "comments" && seg.length === 5) {
    // Só quem recebeu o treino lê e comenta.
    const recipient = await env.DB.prepare(
      "SELECT 1 AS ok FROM timer_workout_recipients r JOIN timer_workout_assignments a ON a.id = r.assignment_id WHERE r.assignment_id = ? AND r.student_id = ? AND a.status = 'active'",
    ).bind(seg[3], student.id).first<{ ok: number }>();
    if (!recipient) return apiError(404, "Treino não encontrado.", "workout_not_found");
    if (method === "GET") return json(await listComments(env, seg[3], student.id, "student"));
    if (method === "POST") return json(await addComment(env, seg[3], await parse(request, commentInput), { kind: "student", id: student.id, name: student.display_name }), 201);
  }
  if (seg[2] === "workouts" && seg[3] && seg[4] === "comments" && seg[5] && seg.length === 6 && method === "DELETE") {
    const recipient = await env.DB.prepare(
      "SELECT 1 AS ok FROM timer_workout_recipients r JOIN timer_workout_assignments a ON a.id = r.assignment_id WHERE r.assignment_id = ? AND r.student_id = ? AND a.status = 'active'",
    ).bind(seg[3], student.id).first<{ ok: number }>();
    if (!recipient) return apiError(404, "Treino não encontrado.", "workout_not_found");
    return json((await deleteComment(env, seg[3], seg[5], { kind: "student", id: student.id })).list);
  }
  // PR (repetição máxima): só os registros do próprio aluno.
  if (path === "/timer/student/prs") {
    if (method === "GET") return json(await listPrs(env, student.id));
    if (method === "POST") return json(await addPr(env, student.id, await readJson(request), today()), 201);
  }
  if (seg[2] === "prs" && seg[3] && seg.length === 4 && method === "DELETE") return json(await deletePr(env, student.id, seg[3]));
  // Cronômetro do aluno na TV (link temporário de 3 h).
  if (path === "/timer/student/screen") {
    if (method === "GET") return json(await getActiveScreen(env, student.id));
    if (method === "POST") return json(await openScreen(env, student.id, await readJson(request)), 201);
    if (method === "PUT") return json(await updateScreen(env, student.id, await readJson(request)));
  }
  if (path === "/timer/student/screen/close" && method === "POST") return json(await closeScreen(env, student.id));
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
