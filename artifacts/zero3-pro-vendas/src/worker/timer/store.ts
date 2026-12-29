import {
  type GradeConfig,
  type ProgramContent,
  addDays,
  coachOnDate,
  planGrade,
  planSeriesUpdate,
  type SeriesUpdate,
  slotActiveOn,
  isProgramVisible,
  isValidDate,
  programContentSchema,
  publicProgramContent,
  weekdayOf,
} from "@workspace/timer-engine";
import type { WorkerEnv } from "../types";

/** Acesso a dados do Timer (D1, SQL explícito como no restante do Worker). */

const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

export function httpError(status: number, message: string, code: string): Error {
  return Object.assign(new Error(message), { status, code });
}

export function parseContent(json: string | null): ProgramContent | null {
  if (!json) return null;
  try {
    const parsed = programContentSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- membros e salas

export interface MemberRecord {
  id: string;
  email: string;
  displayName: string;
  role: "head_coach" | "coach";
  active: boolean;
  modality?: string | null;
  notes?: string | null;
  /** active | blocked | deleted (V1.5). Excluídos ficam fora dos selecionáveis. */
  accessStatus?: "active" | "blocked" | "deleted";
  /** Conta Clerk vinculada (aprovada no Administrativo). */
  clerkUserId?: string | null;
}

export async function listMembers(env: WorkerEnv): Promise<MemberRecord[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT id, email, display_name, role, active, modality, notes, access_status, clerk_user_id FROM timer_members ORDER BY display_name COLLATE NOCASE",
  ).all<{ id: string; email: string; display_name: string; role: MemberRecord["role"]; active: number; modality: string | null; notes: string | null; access_status: MemberRecord["accessStatus"]; clerk_user_id: string | null }>();
  return results.map((r) => ({
    id: r.id, email: r.email.endsWith("@clerk.invalid") ? "" : r.email, displayName: r.display_name, role: r.role, active: r.active === 1 && (r.access_status ?? "active") === "active",
    modality: r.modality, notes: r.notes, accessStatus: r.access_status ?? "active", clerkUserId: r.clerk_user_id,
  }));
}

export async function upsertMember(
  env: WorkerEnv,
  input: { id?: string; email: string; displayName: string; role: MemberRecord["role"]; active: boolean; modality?: string | null; notes?: string | null },
  actorId: string,
): Promise<MemberRecord> {
  const ts = nowIso();
  const id = input.id ?? newId();
  if (input.id) {
    const result = await env.DB.prepare(
      // Bloqueado/excluído não volta a ficar ativo por edição de cadastro (só pelas ações de acesso).
      "UPDATE timer_members SET email = CASE WHEN ? = '' THEN email ELSE ? END, display_name = ?, role = ?, active = CASE WHEN access_status = 'active' THEN ? ELSE 0 END, modality = ?, notes = ?, updated_at = ? WHERE id = ?",
    ).bind(input.email, input.email, input.displayName, input.role, input.active ? 1 : 0, input.modality ?? null, input.notes ?? null, ts, id).run();
    if (!result.meta?.changes) throw httpError(404, "Profissional não encontrado.", "member_not_found");
  } else {
    await env.DB.prepare(
      "INSERT INTO timer_members (id, email, display_name, role, active, modality, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, input.email, input.displayName, input.role, input.active ? 1 : 0, input.modality ?? null, input.notes ?? null, actorId, ts, ts).run();
  }
  return { id, email: input.email, displayName: input.displayName, role: input.role, active: input.active, modality: input.modality ?? null, notes: input.notes ?? null };
}

export interface RoomRecord {
  id: string;
  name: string;
  active: boolean;
}

export async function listRooms(env: WorkerEnv): Promise<RoomRecord[]> {
  const { results = [] } = await env.DB.prepare("SELECT id, name, active FROM timer_rooms ORDER BY created_at").all<{ id: string; name: string; active: number }>();
  return results.map((r) => ({ id: r.id, name: r.name, active: r.active === 1 }));
}

export async function getRoom(env: WorkerEnv, id: string): Promise<RoomRecord | null> {
  const r = await env.DB.prepare("SELECT id, name, active FROM timer_rooms WHERE id = ?").bind(id).first<{ id: string; name: string; active: number }>();
  return r ? { id: r.id, name: r.name, active: r.active === 1 } : null;
}

export async function upsertRoom(env: WorkerEnv, input: { id?: string; name: string; active: boolean }): Promise<RoomRecord> {
  const ts = nowIso();
  const id = input.id ?? newId();
  if (input.id) {
    const result = await env.DB.prepare("UPDATE timer_rooms SET name = ?, active = ?, updated_at = ? WHERE id = ?").bind(input.name, input.active ? 1 : 0, ts, id).run();
    if (!result.meta?.changes) throw httpError(404, "Sala não encontrada.", "room_not_found");
  } else {
    await env.DB.prepare("INSERT INTO timer_rooms (id, name, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, input.name, input.active ? 1 : 0, ts, ts).run();
  }
  return { id, name: input.name, active: input.active };
}

// ---------------------------------------------------------------- grade semanal

export interface SlotRecord {
  id: string;
  roomId: string;
  weekday: number;
  startTime: string;
  durationMin: number;
  title: string;
  defaultCoachId: string | null;
  active: boolean;
  /** Validade da recorrência (null = sem limite). */
  startDate?: string | null;
  endDate?: string | null;
  capacity?: number | null;
  seriesId?: string | null;
}

type SlotRow = { id: string; room_id: string; weekday: number; start_time: string; duration_min: number; title: string; default_coach_id: string | null; active: number; start_date?: string | null; end_date?: string | null; capacity?: number | null; series_id?: string | null };
const mapSlot = (r: SlotRow): SlotRecord => ({
  id: r.id,
  roomId: r.room_id,
  weekday: r.weekday,
  startTime: r.start_time,
  durationMin: r.duration_min,
  title: r.title,
  defaultCoachId: r.default_coach_id,
  active: r.active === 1,
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  capacity: r.capacity ?? null,
  seriesId: r.series_id ?? null,
});

export async function listSlots(env: WorkerEnv): Promise<SlotRecord[]> {
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_class_slots ORDER BY weekday, start_time").all<SlotRow>();
  return results.map(mapSlot);
}

export async function upsertSlot(env: WorkerEnv, input: Omit<SlotRecord, "id"> & { id?: string }): Promise<SlotRecord> {
  const ts = nowIso();
  const id = input.id ?? newId();
  if (input.id) {
    const result = await env.DB.prepare(
      "UPDATE timer_class_slots SET room_id = ?, weekday = ?, start_time = ?, duration_min = ?, title = ?, default_coach_id = ?, active = ?, start_date = ?, end_date = ?, capacity = ?, series_id = ?, updated_at = ? WHERE id = ?",
    ).bind(input.roomId, input.weekday, input.startTime, input.durationMin, input.title, input.defaultCoachId, input.active ? 1 : 0, input.startDate ?? null, input.endDate ?? null, input.capacity ?? null, input.seriesId ?? null, ts, id).run();
    if (!result.meta?.changes) throw httpError(404, "Horário não encontrado.", "slot_not_found");
  } else {
    await env.DB.prepare(
      "INSERT INTO timer_class_slots (id, room_id, weekday, start_time, duration_min, title, default_coach_id, active, start_date, end_date, capacity, series_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, input.roomId, input.weekday, input.startTime, input.durationMin, input.title, input.defaultCoachId, input.active ? 1 : 0, input.startDate ?? null, input.endDate ?? null, input.capacity ?? null, input.seriesId ?? null, ts, ts).run();
  }
  return { ...input, id };
}

// ---------------------------------------------------------------- programação diária

export interface ProgramRecord {
  id: string;
  date: string;
  title: string;
  status: "draft" | "published" | "archived";
  /** Treino principal do dia ou alternativo (V1.4). */
  kind: "main" | "alternative";
  publishAt: string | null;
  content: ProgramContent;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

type ProgramRow = { id: string; program_date: string; title: string; status: ProgramRecord["status"]; program_kind?: ProgramRecord["kind"]; publish_at: string | null; content_json: string; revision: number; updated_at: string; updated_by: string };
const mapProgram = (r: ProgramRow): ProgramRecord => ({
  id: r.id,
  date: r.program_date,
  title: r.title,
  status: r.status,
  kind: r.program_kind === "alternative" ? "alternative" : "main",
  publishAt: r.publish_at,
  content: parseContent(r.content_json) ?? programContentSchema.parse({}),
  revision: r.revision,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

export async function listPrograms(env: WorkerEnv, from: string, to: string): Promise<ProgramRecord[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT * FROM timer_programs WHERE program_date BETWEEN ? AND ? AND status != 'archived' ORDER BY program_date, CASE program_kind WHEN 'main' THEN 0 ELSE 1 END, created_at",
  ).bind(from, to).all<ProgramRow>();
  return results.map(mapProgram);
}

export async function getProgram(env: WorkerEnv, id: string): Promise<ProgramRecord | null> {
  const row = await env.DB.prepare("SELECT * FROM timer_programs WHERE id = ?").bind(id).first<ProgramRow>();
  return row ? mapProgram(row) : null;
}

/** Filtra para quem não pode ver rascunhos: só publicadas e liberadas. */
export function visiblePrograms(programs: ProgramRecord[], canSeeDrafts: boolean, nowMs = Date.now()): ProgramRecord[] {
  return canSeeDrafts ? programs : programs.filter((p) => isProgramVisible(p, nowMs));
}

export async function createProgram(
  env: WorkerEnv,
  input: { date: string; title: string; content: ProgramContent; kind?: ProgramRecord["kind"] },
  actorId: string,
): Promise<ProgramRecord> {
  if (!isValidDate(input.date)) throw httpError(400, "Data inválida.", "invalid_date");
  const ts = nowIso();
  const id = newId();
  // O primeiro treino da data é o principal; os demais nascem alternativos (nunca sobrescrevem).
  const hasMain = await env.DB.prepare("SELECT 1 AS x FROM timer_programs WHERE program_date = ? AND program_kind = 'main' AND status != 'archived' LIMIT 1").bind(input.date).first();
  const kind = hasMain ? "alternative" : "main";
  await env.DB.prepare(
    "INSERT INTO timer_programs (id, program_date, title, status, program_kind, publish_at, content_json, revision, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, 'draft', ?, NULL, ?, 1, ?, ?, ?, ?)",
  ).bind(id, input.date, input.title, kind, JSON.stringify(input.content), actorId, actorId, ts, ts).run();
  return (await getProgram(env, id))!;
}

/** Define o treino principal da data (os demais passam a alternativos). */
export async function setMainProgram(env: WorkerEnv, id: string, actorId: string): Promise<ProgramRecord> {
  const program = await getProgram(env, id);
  if (!program || program.status === "archived") throw httpError(404, "Programação não encontrada.", "program_not_found");
  const ts = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE timer_programs SET program_kind = 'alternative', revision = revision + 1, updated_by = ?, updated_at = ? WHERE program_date = ? AND id != ? AND program_kind = 'main'").bind(actorId, ts, program.date, id),
    env.DB.prepare("UPDATE timer_programs SET program_kind = 'main', revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ?").bind(actorId, ts, id),
  ]);
  return (await getProgram(env, id))!;
}

/**
 * Modo de vínculo do treino nas aulas (timer_settings.workout_link, 29/12/2026):
 * - auto (padrão): aula sem vínculo usa o treino PRINCIPAL da data;
 * - manual: só aparece o treino que o coach/head coach vincular no horário; sem vínculo a TV fica "aguardando o treino".
 */
export async function workoutLinkManual(env: WorkerEnv): Promise<boolean> {
  const row = await env.DB.prepare("SELECT value_json FROM timer_settings WHERE key = 'workout_link'").first<{ value_json: string }>();
  try {
    return row ? JSON.parse(row.value_json) === "manual" : false;
  } catch {
    return false;
  }
}

/** Treino principal da data (somente publicado/liberado quando `visibleOnly`). */
export async function mainProgramFor(env: WorkerEnv, date: string, visibleOnly: boolean, nowMs = Date.now()): Promise<ProgramRecord | null> {
  const programs = (await listPrograms(env, date, date)).filter((p) => !visibleOnly || isProgramVisible(p, nowMs));
  return programs.find((p) => p.kind === "main") ?? null;
}

/** Atualização com controle de concorrência otimista (revision). */
export async function updateProgram(
  env: WorkerEnv,
  id: string,
  expectedRevision: number,
  patch: { title?: string; date?: string; content?: ProgramContent; status?: ProgramRecord["status"]; publishAt?: string | null },
  actorId: string,
): Promise<ProgramRecord> {
  const current = await getProgram(env, id);
  if (!current) throw httpError(404, "Programação não encontrada.", "program_not_found");
  if (current.revision !== expectedRevision) {
    throw httpError(409, "A programação foi alterada por outra pessoa. Recarregue antes de salvar.", "program_revision_conflict");
  }
  if (patch.date !== undefined && !isValidDate(patch.date)) throw httpError(400, "Data inválida.", "invalid_date");
  const next = {
    title: patch.title ?? current.title,
    date: patch.date ?? current.date,
    content: patch.content ?? current.content,
    status: patch.status ?? current.status,
    publishAt: patch.publishAt === undefined ? current.publishAt : patch.publishAt,
  };
  const result = await env.DB.prepare(
    "UPDATE timer_programs SET title = ?, program_date = ?, content_json = ?, status = ?, publish_at = ?, revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ? AND revision = ?",
  ).bind(next.title, next.date, JSON.stringify(next.content), next.status, next.publishAt, actorId, nowIso(), id, expectedRevision).run();
  if (!result.meta?.changes) throw httpError(409, "A programação foi alterada por outra pessoa. Recarregue antes de salvar.", "program_revision_conflict");
  return (await getProgram(env, id))!;
}

/** Copia uma programação para outra data (sempre como rascunho). */
export async function copyProgram(env: WorkerEnv, sourceId: string, toDate: string, actorId: string, blockIds?: string[]): Promise<ProgramRecord> {
  const source = await getProgram(env, sourceId);
  if (!source) throw httpError(404, "Programação não encontrada.", "program_not_found");
  const blocks = blockIds?.length ? source.content.blocks.filter((b) => blockIds.includes(b.id)) : source.content.blocks;
  const content = { ...source.content, blocks: blocks.map((b) => ({ ...b, id: newId() })) };
  return createProgram(env, { date: toDate, title: source.title, content }, actorId);
}

export async function copyWeek(env: WorkerEnv, fromWeekStart: string, toWeekStart: string, actorId: string): Promise<ProgramRecord[]> {
  if (!isValidDate(fromWeekStart) || !isValidDate(toWeekStart)) throw httpError(400, "Semana inválida.", "invalid_date");
  const source = await listPrograms(env, fromWeekStart, addDays(fromWeekStart, 6));
  const created: ProgramRecord[] = [];
  for (const program of source) {
    const offset = Math.round((Date.parse(`${program.date}T00:00:00Z`) - Date.parse(`${fromWeekStart}T00:00:00Z`)) / 86_400_000);
    created.push(await copyProgram(env, program.id, addDays(toWeekStart, offset), actorId));
  }
  return created;
}

// ---------------------------------------------------------------- aulas

export interface ClassRecord {
  id: string | null; // null = aula virtual (gerada da grade, ainda sem registro)
  date: string;
  slotId: string | null;
  roomId: string;
  startTime: string;
  durationMin: number;
  title: string;
  coachId: string | null;
  programId: string | null;
  hasOverride: boolean;
  status: "scheduled" | "live" | "done" | "cancelled";
  revision: number;
  capacity?: number | null;
  enrolledCount?: number | null;
  /** Coach substituto do período (férias/afastamento). */
  substituted?: boolean;
  /** Suspensa por férias do professor sem substituto. */
  suspended?: boolean;
  /** Última adaptação de etapas: profissional autenticado e quando. */
  overrideByName?: string | null;
  overrideAt?: string | null;
  /** Professor bloqueado/excluído: precisa de substituto (V1.5). */
  needsSubstitute?: boolean;
  /** Aula remarcada: ID da ocorrência original (que fica oculta e cancelada). */
  movedFromId?: string | null;
  /** V1.6: presentes confirmados (null = não informado; 0 = zero). */
  presentCount?: number | null;
  presentByName?: string | null;
  presentAt?: string | null;
  attendanceRev?: number;
  /** Descrição editável do horário (ex.: "Turma das 7h"); null = padrão (29/12/2026). */
  label?: string | null;
}

type ClassRow = {
  id: string; class_date: string; slot_id: string | null; room_id: string; start_time: string; duration_min: number; title: string;
  coach_id: string | null; program_id: string | null; override_json: string | null; status: ClassRecord["status"]; revision: number;
  capacity?: number | null; enrolled_count?: number | null; hidden?: number;
  override_by?: string | null; override_by_name?: string | null; override_at?: string | null;
  moved_from_id?: string | null;
  present_count?: number | null; present_by_name?: string | null; present_at?: string | null; attendance_rev?: number | null;
  display_label?: string | null;
};
const mapClass = (r: ClassRow): ClassRecord => ({
  id: r.id,
  date: r.class_date,
  slotId: r.slot_id,
  roomId: r.room_id,
  startTime: r.start_time,
  durationMin: r.duration_min,
  title: r.title,
  coachId: r.coach_id,
  programId: r.program_id,
  hasOverride: r.override_json !== null,
  status: r.status,
  revision: r.revision,
  capacity: r.capacity ?? null,
  enrolledCount: r.enrolled_count ?? null,
  overrideByName: r.override_json !== null ? (r.override_by_name ?? null) : null,
  overrideAt: r.override_json !== null ? (r.override_at ?? null) : null,
  movedFromId: r.moved_from_id ?? null,
  presentCount: r.present_count ?? null,
  presentByName: r.present_by_name ?? null,
  presentAt: r.present_at ?? null,
  attendanceRev: r.attendance_rev ?? 0,
  label: r.display_label ?? null,
});

/**
 * Aulas do período: registros existentes + horários da grade ainda não materializados.
 * Leitura pura (não grava). Programação do dia é sugerida quando há exatamente uma.
 */
export async function listClasses(env: WorkerEnv, from: string, to: string): Promise<ClassRecord[]> {
  const [{ results: rows = [] }, slots, absences, { results: unavailable = [] }] = await Promise.all([
    env.DB.prepare("SELECT * FROM timer_class_instances WHERE class_date BETWEEN ? AND ? ORDER BY class_date, start_time").bind(from, to).all<ClassRow>(),
    listSlots(env),
    listAbsences(env),
    env.DB.prepare("SELECT id FROM timer_members WHERE access_status != 'active'").all<{ id: string }>(),
  ]);
  const blockedCoaches = new Set(unavailable.map((m) => m.id));
  // Aulas excluídas (hidden) continuam bloqueando a geração pela grade, mas não aparecem.
  const taken = new Set(rows.filter((r) => r.slot_id).map((r) => `${r.slot_id}:${r.class_date}`));
  const existing = rows.filter((r) => !r.hidden).map(mapClass);
  const virtual: ClassRecord[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const slot of slots) {
      if (!slotActiveOn(slot, date) || taken.has(`${slot.id}:${date}`)) continue;
      const coach = coachOnDate(slot.defaultCoachId, date, absences);
      virtual.push({
        id: null, date, slotId: slot.id, roomId: slot.roomId, startTime: slot.startTime, durationMin: slot.durationMin,
        title: slot.title, coachId: coach.coachId, programId: null, hasOverride: false,
        status: coach.suspended ? "cancelled" : "scheduled", revision: 0, capacity: slot.capacity ?? null, enrolledCount: null,
        substituted: coach.substituted, suspended: coach.suspended,
      });
    }
    if (date >= to) break;
  }
  // Professor bloqueado/excluído: a aula continua (autoria preservada), sinalizada para substituição.
  return [...existing, ...virtual]
    .map((c) => (c.coachId && blockedCoaches.has(c.coachId) && c.status !== "done" ? { ...c, needsSubstitute: true } : c))
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}

export async function getClass(env: WorkerEnv, id: string): Promise<(ClassRecord & { override: ProgramContent | null }) | null> {
  const row = await env.DB.prepare("SELECT * FROM timer_class_instances WHERE id = ?").bind(id).first<ClassRow>();
  return row ? { ...mapClass(row), override: parseContent(row.override_json) } : null;
}

/** Materializa a aula de um horário da grade (idempotente pelo índice único slot+data). */
export async function ensureClass(env: WorkerEnv, slotId: string, date: string): Promise<ClassRecord> {
  if (!isValidDate(date)) throw httpError(400, "Data inválida.", "invalid_date");
  const slot = (await listSlots(env)).find((s) => s.id === slotId);
  if (!slot) throw httpError(404, "Horário da grade não encontrado.", "slot_not_found");
  if (slot.weekday !== weekdayOf(date)) throw httpError(400, "A data não corresponde ao dia da semana do horário.", "slot_weekday_mismatch");
  const ts = nowIso();
  // Sem vínculo fixo: a aula segue o TREINO PRINCIPAL da data (resolvido na leitura).
  const coach = coachOnDate(slot.defaultCoachId, date, await listAbsences(env));
  await env.DB.prepare(
    `INSERT INTO timer_class_instances (id, class_date, slot_id, room_id, start_time, duration_min, title, coach_id, program_id, status, revision, capacity, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  ).bind(newId(), date, slot.id, slot.roomId, slot.startTime, slot.durationMin, slot.title, coach.coachId, coach.suspended ? "cancelled" : "scheduled", slot.capacity ?? null, ts, ts).run();
  const row = await env.DB.prepare("SELECT * FROM timer_class_instances WHERE slot_id = ? AND class_date = ?").bind(slot.id, date).first<ClassRow>();
  if (!row) throw httpError(503, "Não foi possível criar a aula.", "class_create_failed");
  return mapClass(row);
}

export async function createAdHocClass(
  env: WorkerEnv,
  input: { date: string; roomId: string; startTime: string; durationMin: number; title: string; coachId: string | null; programId: string | null },
): Promise<ClassRecord> {
  if (!isValidDate(input.date)) throw httpError(400, "Data inválida.", "invalid_date");
  const ts = nowIso();
  const id = newId();
  await env.DB.prepare(
    `INSERT INTO timer_class_instances (id, class_date, slot_id, room_id, start_time, duration_min, title, coach_id, program_id, status, revision, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'scheduled', 1, ?, ?)`,
  ).bind(id, input.date, input.roomId, input.startTime, input.durationMin, input.title, input.coachId, input.programId, ts, ts).run();
  return (await getClass(env, id))!;
}

/**
 * Atualiza UMA aula (nunca as outras do dia). Aula ao vivo não aceita edição silenciosa:
 * mudanças durante a execução passam pelos comandos da sessão.
 */
export async function updateClass(
  env: WorkerEnv,
  id: string,
  expectedRevision: number,
  patch: { title?: string; startTime?: string; durationMin?: number; coachId?: string | null; programId?: string | null; override?: ProgramContent | null; status?: ClassRecord["status"]; capacity?: number | null; enrolledCount?: number | null; hidden?: boolean; label?: string | null },
  by?: { id: string; name: string | null },
): Promise<ClassRecord> {
  const current = await getClass(env, id);
  if (!current) throw httpError(404, "Aula não encontrada.", "class_not_found");
  if (current.revision !== expectedRevision) throw httpError(409, "A aula foi alterada por outra pessoa. Recarregue antes de salvar.", "class_revision_conflict");
  if (current.status === "live" && (patch.override !== undefined || patch.programId !== undefined)) {
    throw httpError(409, "A aula está em andamento: ajuste a execução pela Central de Comando.", "class_live");
  }
  const sets: string[] = [];
  const values: unknown[] = [];
  const set = (column: string, value: unknown) => {
    sets.push(`${column} = ?`);
    values.push(value);
  };
  if (patch.title !== undefined) set("title", patch.title);
  if (patch.label !== undefined) set("display_label", patch.label && patch.label.trim() ? patch.label.trim() : null);
  if (patch.startTime !== undefined) set("start_time", patch.startTime);
  if (patch.durationMin !== undefined) set("duration_min", patch.durationMin);
  if (patch.coachId !== undefined) set("coach_id", patch.coachId);
  if (patch.programId !== undefined) set("program_id", patch.programId);
  if (patch.override !== undefined) {
    set("override_json", patch.override === null ? null : JSON.stringify(patch.override));
    set("override_by", patch.override === null ? null : (by?.id ?? null));
    set("override_by_name", patch.override === null ? null : (by?.name ?? null));
    set("override_at", patch.override === null ? null : nowIso());
  }
  if (patch.status !== undefined) set("status", patch.status);
  if (patch.capacity !== undefined) set("capacity", patch.capacity);
  if (patch.enrolledCount !== undefined) set("enrolled_count", patch.enrolledCount);
  if (patch.hidden !== undefined) set("hidden", patch.hidden ? 1 : 0);
  if (sets.length === 0) return current;
  const result = await env.DB.prepare(
    `UPDATE timer_class_instances SET ${sets.join(", ")}, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?`,
  ).bind(...values, nowIso(), id, expectedRevision).run();
  if (!result.meta?.changes) throw httpError(409, "A aula foi alterada por outra pessoa. Recarregue antes de salvar.", "class_revision_conflict");
  return (await getClass(env, id))!;
}

/**
 * Conteúdo efetivo de uma aula: adaptação própria (se houver) ou a programação vinculada.
 * `publicOnly` remove notas privadas e exige programação publicada/liberada.
 */
export async function effectiveClassContent(
  env: WorkerEnv,
  cls: ClassRecord & { override: ProgramContent | null },
  options: { canSeeDrafts: boolean; publicOnly: boolean; nowMs?: number },
): Promise<{ content: ProgramContent | null; source: "override" | "program" | "none"; program: ProgramRecord | null; revision: number }> {
  // Sem vínculo explícito, a aula usa o treino PRINCIPAL da data (modo automático); no modo manual fica sem treino.
  const program = cls.programId
    ? await getProgram(env, cls.programId)
    : (await workoutLinkManual(env)) ? null : await mainProgramFor(env, cls.date, !(options.canSeeDrafts && !options.publicOnly), options.nowMs);
  const published = program ? isProgramVisible(program, options.nowMs ?? Date.now()) : false;
  // Rascunhos só para quem tem timer.view_drafts e nunca na visão pública (TV).
  const allowed = published || (options.canSeeDrafts && !options.publicOnly);
  let content: ProgramContent | null = null;
  let source: "override" | "program" | "none" = "none";
  // Treino da biblioteca (ex.: treino de aluno) usado na aula vale mesmo sem treino do dia; rascunho continua escondido.
  const fromLibrary = !!cls.override && !program && cls.override.sources.length > 0;
  if ((allowed || fromLibrary) && cls.override) {
    content = cls.override;
    source = "override";
  } else if (allowed && program) {
    content = program.content;
    source = "program";
  }
  if (content && options.publicOnly) content = publicProgramContent(content);
  return { content, source, program, revision: cls.revision * 1000 + (program?.revision ?? 0) };
}

export async function markClassLive(env: WorkerEnv, classId: string, snapshot: ProgramContent): Promise<void> {
  const ts = nowIso();
  await env.DB.prepare(
    "UPDATE timer_class_instances SET status = 'live', started_snapshot_json = ?, started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ?",
  ).bind(JSON.stringify(snapshot), ts, ts, classId).run();
}

export async function recordSession(env: WorkerEnv, input: { id: string; roomId: string; classInstanceId: string | null; kind: "class" | "quick"; title: string; startedBy: string }): Promise<void> {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO timer_sessions (id, room_id, class_instance_id, kind, title, started_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(input.id, input.roomId, input.classInstanceId, input.kind, input.title, input.startedBy, nowIso()).run();
}

export async function closeSessionRecord(env: WorkerEnv, sessionId: string, status: "finished" | "cancelled" | "replaced", classInstanceId: string | null, startedAtMs: number | null): Promise<void> {
  const ts = nowIso();
  const statements = [
    env.DB.prepare("UPDATE timer_sessions SET ended_at = COALESCE(ended_at, ?), end_status = COALESCE(end_status, ?), started_at = COALESCE(started_at, ?) WHERE id = ?")
      .bind(ts, status, startedAtMs ? new Date(startedAtMs).toISOString() : null, sessionId),
  ];
  if (classInstanceId) {
    statements.push(
      env.DB.prepare("UPDATE timer_class_instances SET status = CASE WHEN ? = 'finished' THEN 'done' ELSE 'scheduled' END, updated_at = ? WHERE id = ? AND status = 'live'")
        .bind(status, ts, classInstanceId),
    );
  }
  await env.DB.batch(statements);
}

// ---------------------------------------------------------------- biblioteca e configurações

export interface TemplateRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  content: ProgramContent;
  favorite: boolean;
  kind: "workout" | "quick_timer";
  ownerId: string;
  updatedAt: string;
}
type TemplateRow = { id: string; name: string; category: string; description: string; content_json: string; favorite: number; kind: TemplateRecord["kind"]; owner_id: string; updated_at: string };
const mapTemplate = (r: TemplateRow): TemplateRecord => ({
  id: r.id, name: r.name, category: r.category, description: r.description,
  content: parseContent(r.content_json) ?? programContentSchema.parse({}),
  favorite: r.favorite === 1, kind: r.kind, ownerId: r.owner_id, updatedAt: r.updated_at,
});

export async function listTemplates(env: WorkerEnv): Promise<TemplateRecord[]> {
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_templates ORDER BY favorite DESC, name COLLATE NOCASE").all<TemplateRow>();
  return results.map(mapTemplate);
}

export async function getTemplate(env: WorkerEnv, id: string): Promise<TemplateRecord | null> {
  const row = await env.DB.prepare("SELECT * FROM timer_templates WHERE id = ?").bind(id).first<TemplateRow>();
  return row ? mapTemplate(row) : null;
}

export async function saveTemplate(
  env: WorkerEnv,
  input: { id?: string; name: string; category: string; description: string; content: ProgramContent; favorite: boolean; kind: TemplateRecord["kind"] },
  ownerId: string,
): Promise<TemplateRecord> {
  const ts = nowIso();
  if (input.id) {
    await env.DB.prepare(
      "UPDATE timer_templates SET name = ?, category = ?, description = ?, content_json = ?, favorite = ?, kind = ?, updated_at = ? WHERE id = ?",
    ).bind(input.name, input.category, input.description, JSON.stringify(input.content), input.favorite ? 1 : 0, input.kind, ts, input.id).run();
    return (await getTemplate(env, input.id))!;
  }
  const id = newId();
  await env.DB.prepare(
    "INSERT INTO timer_templates (id, name, category, description, content_json, favorite, kind, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, input.name, input.category, input.description, JSON.stringify(input.content), input.favorite ? 1 : 0, input.kind, ownerId, ts, ts).run();
  return (await getTemplate(env, id))!;
}

export async function deleteTemplate(env: WorkerEnv, id: string): Promise<boolean> {
  const result = await env.DB.prepare("DELETE FROM timer_templates WHERE id = ?").bind(id).run();
  return (result.meta?.changes ?? 0) > 0;
}

export const SETTINGS_KEYS = ["announcements", "audio_defaults", "display_defaults", "institutional", "categories", "holidays", "grade_presets", "workout_link"] as const;
export type SettingsKey = (typeof SETTINGS_KEYS)[number];

export async function getSettings(env: WorkerEnv): Promise<Partial<Record<SettingsKey, unknown>>> {
  const { results = [] } = await env.DB.prepare("SELECT key, value_json FROM timer_settings").all<{ key: SettingsKey; value_json: string }>();
  const out: Partial<Record<SettingsKey, unknown>> = {};
  for (const row of results) {
    try {
      out[row.key] = JSON.parse(row.value_json);
    } catch {
      // ignora valor corrompido
    }
  }
  return out;
}

export async function putSetting(env: WorkerEnv, key: SettingsKey, value: unknown, actorId: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO timer_settings (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  ).bind(key, JSON.stringify(value), actorId, nowIso()).run();
}

// ---------------------------------------------------------------- dispositivos

// ---------------------------------------------------------------- V1.4: professores, grade e operação

export interface AbsenceRecord {
  id: string;
  memberId: string;
  startDate: string;
  endDate: string;
  reason: "ferias" | "afastamento" | "outro";
  substituteMemberId: string | null;
  notes: string | null;
}

export async function listAbsences(env: WorkerEnv): Promise<AbsenceRecord[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT id, member_id, start_date, end_date, reason, substitute_member_id, notes FROM timer_member_absences ORDER BY start_date",
  ).all<{ id: string; member_id: string; start_date: string; end_date: string; reason: AbsenceRecord["reason"]; substitute_member_id: string | null; notes: string | null }>();
  return results.map((r) => ({ id: r.id, memberId: r.member_id, startDate: r.start_date, endDate: r.end_date, reason: r.reason, substituteMemberId: r.substitute_member_id, notes: r.notes }));
}

export async function createAbsence(env: WorkerEnv, input: Omit<AbsenceRecord, "id">, actorId: string): Promise<AbsenceRecord> {
  if (!isValidDate(input.startDate) || !isValidDate(input.endDate) || input.endDate < input.startDate) throw httpError(400, "Período inválido.", "invalid_range");
  if (input.substituteMemberId && input.substituteMemberId === input.memberId) throw httpError(400, "O substituto deve ser outro professor.", "invalid_substitute");
  const id = newId();
  await env.DB.prepare(
    "INSERT INTO timer_member_absences (id, member_id, start_date, end_date, reason, substitute_member_id, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, input.memberId, input.startDate, input.endDate, input.reason, input.substituteMemberId, input.notes, actorId, nowIso()).run();
  return { ...input, id };
}

export async function deleteAbsence(env: WorkerEnv, id: string): Promise<boolean> {
  const result = await env.DB.prepare("DELETE FROM timer_member_absences WHERE id = ?").bind(id).run();
  return (result.meta?.changes ?? 0) > 0;
}

async function holidays(env: WorkerEnv): Promise<string[]> {
  const value = (await getSettings(env)).holidays;
  return Array.isArray(value) ? value.filter((d): d is string => typeof d === "string") : [];
}

export async function previewGrade(env: WorkerEnv, config: GradeConfig) {
  return planGrade(config, { slots: await listSlots(env), absences: await listAbsences(env), holidays: await holidays(env) });
}

/** Cria a grade (horários recorrentes da grade oficial) sem duplicar horários existentes. */
export async function createGrade(env: WorkerEnv, config: GradeConfig) {
  const plan = await previewGrade(env, config);
  if (plan.errors.length) throw httpError(400, plan.errors.join(" "), "invalid_grade");
  if (plan.newSlots.length === 0) return { plan, created: [] as SlotRecord[], seriesId: null };
  const seriesId = newId();
  const ts = nowIso();
  const created: SlotRecord[] = plan.newSlots.map((s) => ({
    id: newId(), roomId: config.roomId, weekday: s.weekday, startTime: s.startTime, durationMin: config.durationMin, title: config.title.trim(),
    defaultCoachId: config.memberId, active: true, startDate: config.startDate, endDate: config.endDate, capacity: config.capacity ?? null, seriesId,
  }));
  await env.DB.batch(created.map((slot) => env.DB.prepare(
    "INSERT INTO timer_class_slots (id, room_id, weekday, start_time, duration_min, title, default_coach_id, active, start_date, end_date, capacity, series_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)",
  ).bind(slot.id, slot.roomId, slot.weekday, slot.startTime, slot.durationMin, slot.title, slot.defaultCoachId, slot.startDate, slot.endDate, slot.capacity, slot.seriesId, ts, ts)));
  return { plan, created, seriesId };
}

/** Edita uma recorrência inteira (grupo do mesmo seriesId) a partir de uma data, numa só gravação. */
export async function updateSeries(env: WorkerEnv, seriesKey: string, input: SeriesUpdate, today: string) {
  const plan = planSeriesUpdate(await listSlots(env), seriesKey, input, today, newId);
  if (plan.errors.length) throw httpError(400, plan.errors.join(" "), "invalid_series");
  const ts = nowIso();
  const stmts = [
    ...plan.updates.map((u) => env.DB.prepare(
      "UPDATE timer_class_slots SET weekday = ?, start_time = ?, duration_min = ?, title = ?, default_coach_id = ?, active = ?, start_date = ?, end_date = ?, capacity = ?, series_id = ?, updated_at = ? WHERE id = ?",
    ).bind(u.weekday, u.startTime, u.durationMin, u.title, u.defaultCoachId, u.active ? 1 : 0, u.startDate ?? null, u.endDate ?? null, u.capacity ?? null, u.seriesId ?? null, ts, u.id)),
    ...plan.inserts.map((s) => env.DB.prepare(
      "INSERT INTO timer_class_slots (id, room_id, weekday, start_time, duration_min, title, default_coach_id, active, start_date, end_date, capacity, series_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)",
    ).bind(s.id, s.roomId, s.weekday, s.startTime, s.durationMin, s.title, s.defaultCoachId, s.startDate ?? null, s.endDate ?? null, s.capacity ?? null, s.seriesId ?? null, ts, ts)),
  ];
  if (stmts.length) await env.DB.batch(stmts);
  return { summary: plan.summary };
}

export type RecurrenceScope = "this" | "following" | "all";
export interface ClassChange { startTime?: string; durationMin?: number; coachId?: string | null; title?: string; capacity?: number | null }

async function getSlot(env: WorkerEnv, id: string): Promise<SlotRecord> {
  const slot = (await listSlots(env)).find((s) => s.id === id);
  if (!slot) throw httpError(404, "Horário da grade não encontrado.", "slot_not_found");
  return slot;
}

/**
 * Altera uma aula recorrente com alcance definido:
 * - this: somente a aula da data (registro próprio);
 * - following: esta e as próximas (a recorrência é dividida na data);
 * - all: toda a recorrência futura (a partir de hoje; aulas passadas e realizadas preservadas).
 */
export async function changeRecurring(env: WorkerEnv, slotId: string, date: string, scope: RecurrenceScope, change: ClassChange, today: string) {
  const slot = await getSlot(env, slotId);
  if (scope === "this") {
    const cls = await ensureClass(env, slotId, date);
    if (cls.status === "live" || cls.status === "done") throw httpError(409, "Aula em andamento ou realizada não pode ser alterada.", "class_locked");
    return { scope, class: await updateClass(env, cls.id!, cls.revision, change) };
  }
  const from = scope === "following" ? date : slot.startDate && slot.startDate > today ? slot.startDate : today;
  const startsBefore = !slot.startDate || slot.startDate < from;
  // No horário recorrente o professor é `defaultCoachId` (na aula é `coachId`).
  const { coachId, ...rest } = change;
  const slotChange: Partial<SlotRecord> = { ...rest, ...(coachId !== undefined ? { defaultCoachId: coachId } : {}) };
  if (startsBefore) {
    await upsertSlot(env, { ...slot, endDate: addDays(from, -1) });
    const { id: _old, ...next } = { ...slot, ...slotChange, startDate: from };
    return { scope, slot: await upsertSlot(env, { ...next, seriesId: slot.seriesId ?? slot.id }) };
  }
  return { scope, slot: await upsertSlot(env, { ...slot, ...slotChange }) };
}

/** Encerra a recorrência: "following" a partir da data; "all" toda a recorrência futura (a partir de hoje). */
export async function endRecurring(env: WorkerEnv, slotId: string, date: string, scope: Exclude<RecurrenceScope, "this">, today: string) {
  const slot = await getSlot(env, slotId);
  const from = scope === "following" ? date : today;
  if (slot.startDate && slot.startDate >= from) return { slot: await upsertSlot(env, { ...slot, active: false }) };
  return { slot: await upsertSlot(env, { ...slot, endDate: addDays(from, -1) }) };
}

/**
 * Remarca UMA ocorrência para outra data/horário/sala. A original fica cancelada e oculta
 * (não conta em nenhum mês); a nova é uma aula própria que mantém professor, treino e adaptação.
 */
export async function moveClass(
  env: WorkerEnv,
  ref: { classId?: string | null; slotId?: string | null; date: string },
  target: { date: string; startTime?: string; roomId?: string; durationMin?: number },
) {
  if (!isValidDate(target.date)) throw httpError(400, "Data de destino inválida.", "invalid_date");
  const base = ref.classId ? await getClass(env, ref.classId) : ref.slotId ? await ensureClass(env, ref.slotId, ref.date).then((c) => getClass(env, c.id!)) : null;
  if (!base) throw httpError(404, "Aula não encontrada.", "class_not_found");
  if (base.status === "live" || base.status === "done") throw httpError(409, "Aula em andamento ou realizada não pode ser remarcada.", "class_locked");
  if (base.status === "cancelled") throw httpError(409, "A aula está cancelada.", "class_cancelled");
  const ts = nowIso();
  const id = newId();
  const raw = await env.DB.prepare("SELECT override_json, override_by, override_by_name, override_at FROM timer_class_instances WHERE id = ?").bind(base.id).first<{ override_json: string | null; override_by: string | null; override_by_name: string | null; override_at: string | null }>();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO timer_class_instances (id, class_date, slot_id, room_id, start_time, duration_min, title, coach_id, program_id, override_json, override_by, override_by_name, override_at, status, revision, capacity, moved_from_id, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 1, ?, ?, ?, ?)`,
    ).bind(id, target.date, target.roomId ?? base.roomId, target.startTime ?? base.startTime, target.durationMin ?? base.durationMin, base.title, base.coachId,
      // Treino da data original só acompanha se foi vinculado explicitamente; senão a nova data usa o principal dela.
      base.programId, raw?.override_json ?? null, raw?.override_by ?? null, raw?.override_by_name ?? null, raw?.override_at ?? null, base.capacity ?? null, base.id, ts, ts),
    env.DB.prepare("UPDATE timer_class_instances SET status = 'cancelled', hidden = 1, revision = revision + 1, updated_at = ? WHERE id = ?").bind(ts, base.id),
  ]);
  return { from: base, to: (await getClass(env, id))! };
}

/** Cancela, exclui ou restaura UMA aula (o treino do dia continua para as demais). Realizadas são preservadas. */
export async function cancelOrRemoveClass(env: WorkerEnv, classId: string, mode: "cancel" | "remove" | "restore") {
  const cls = await getClass(env, classId);
  if (!cls) throw httpError(404, "Aula não encontrada.", "class_not_found");
  if (cls.status === "live" || cls.status === "done") throw httpError(409, "Aula em andamento ou realizada não pode ser cancelada nem excluída.", "class_locked");
  if (mode === "restore") return updateClass(env, classId, cls.revision, { status: "scheduled", hidden: false });
  return updateClass(env, classId, cls.revision, mode === "remove" ? { status: "cancelled", hidden: true } : { status: "cancelled" });
}

/**
 * Ativa um treino (principal ou alternativo) com escopo explícito:
 * - class: somente a aula selecionada;
 * - room: todas as aulas ainda não iniciadas da sala na mesma data.
 * O treino principal continua padrão para as demais aulas.
 * Desde 29/12/2026 o treino pode ser de outro dia (o coach escolhe qualquer treino do Calendário;
 * a confirmação da troca fica na tela). Treino arquivado continua recusado.
 */
export async function activateProgram(env: WorkerEnv, classId: string, programId: string | null, scope: "class" | "room", force = false) {
  const cls = await getClass(env, classId);
  if (!cls) throw httpError(404, "Aula não encontrada.", "class_not_found");
  if (programId) {
    const program = await getProgram(env, programId);
    if (!program || program.status === "archived") throw httpError(400, "Treino não encontrado ou arquivado.", "program_not_found");
  }
  if (scope === "class") {
    if (cls.status === "live" && !force) throw httpError(409, "A aula está em andamento: confirme a troca da sessão atual.", "class_live");
    if (cls.status === "live") {
      // Troca confirmada da sessão atual: atualiza o vínculo; a Central recarrega a sessão.
      await env.DB.prepare("UPDATE timer_class_instances SET program_id = ?, revision = revision + 1, updated_at = ? WHERE id = ?").bind(programId, nowIso(), classId).run();
      return [(await getClass(env, classId))!];
    }
    return [await updateClass(env, classId, cls.revision, { programId })];
  }
  const day = (await listClasses(env, cls.date, cls.date)).filter((c) => c.roomId === cls.roomId && c.status === "scheduled");
  const updated: ClassRecord[] = [];
  for (const c of day) {
    const real = c.id ? c : await ensureClass(env, c.slotId!, c.date);
    updated.push(await updateClass(env, real.id!, real.revision, { programId }));
  }
  return updated;
}

/** Visão operacional do dia: aulas, status, coaches e presenças registradas no Check-in (histórico real). */
export async function dayOverview(env: WorkerEnv, date: string, nowMs = Date.now()) {
  const [classes, programs, members, rooms] = await Promise.all([listClasses(env, date, date), listPrograms(env, date, date), listMembers(env), listRooms(env)]);
  const { results: checkins = [] } = await env.DB.prepare(
    "SELECT start_time, presences, capacity FROM occupancy_records WHERE kind = 'daily' AND date = ? AND deleted_at IS NULL",
  ).bind(date).all<{ start_time: string | null; presences: number | null; capacity: number | null }>();
  const byTime = new Map<string, { presences: number; capacity: number | null }>();
  for (const r of checkins) {
    if (!r.start_time || r.presences === null) continue;
    const prev = byTime.get(r.start_time);
    byTime.set(r.start_time, { presences: (prev?.presences ?? 0) + r.presences, capacity: r.capacity ?? prev?.capacity ?? null });
  }
  const main = programs.find((p) => p.kind === "main") ?? null;
  const items = classes.map((c) => {
    const checkin = byTime.get(c.startTime) ?? null;
    const capacity = c.capacity ?? checkin?.capacity ?? null;
    return {
      ...c,
      coachName: members.find((m) => m.id === c.coachId)?.displayName ?? null,
      roomName: rooms.find((r) => r.id === c.roomId)?.name ?? null,
      capacity,
      enrolledCount: c.enrolledCount ?? null,
      // V1.6: presentes confirmados pelo coach (por ocorrência) e check-in do Gestor (occupancy_records) ficam separados.
      presentCount: c.presentCount ?? null,
      checkinCount: checkin?.presences ?? null,
      // Vagas: capacidade menos inscritos; sem inscritos informados, menos presentes confirmados.
      remaining: capacity !== null && (c.enrolledCount ?? c.presentCount) != null ? Math.max(0, capacity - (c.enrolledCount ?? c.presentCount!)) : null,
    };
  });
  const count = (s: ClassRecord["status"]) => items.filter((c) => c.status === s).length;
  return {
    date,
    serverNow: nowMs,
    mainProgram: main ? { id: main.id, title: main.title, status: main.status, published: isProgramVisible(main, nowMs), blocks: main.content.blocks.length } : null,
    programs: programs.map((p) => ({ id: p.id, title: p.title, status: p.status, kind: p.kind })),
    totals: { scheduled: items.length, live: count("live"), done: count("done"), cancelled: count("cancelled") },
    classes: items,
  };
}

// ---------------------------------------------------------------- V1.5: auditoria, observações e edição por horários

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorId: string;
  actorName: string | null;
  roomId: string | null;
  classDate: string | null;
  classIds: string[];
  action: string;
  summary: string;
  before: unknown;
  after: unknown;
}

type AuditRow = { id: string; created_at: string; actor_id: string; actor_name: string | null; room_id: string | null; class_date: string | null; class_ids: string; action: string; summary: string; before_json: string | null; after_json: string | null };
const parseJson = (v: string | null): unknown => {
  if (v === null) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};
const mapAudit = (r: AuditRow): AuditEntry => ({
  id: r.id, createdAt: r.created_at, actorId: r.actor_id, actorName: r.actor_name, roomId: r.room_id, classDate: r.class_date,
  classIds: (parseJson(r.class_ids) as string[] | null) ?? [], action: r.action, summary: r.summary, before: parseJson(r.before_json), after: parseJson(r.after_json),
});
const clip = (value: unknown) => {
  if (value === undefined || value === null) return null;
  const text = JSON.stringify(value);
  // Limite de segurança: auditoria guarda o essencial, nunca anexos inteiros.
  return text.length > 20_000 ? JSON.stringify({ truncated: true, size: text.length }) : text;
};

/** Grava uma ação do sistema no registro de auditoria (nunca bloqueia a operação principal). */
export async function audit(
  env: WorkerEnv,
  entry: { actorId: string; actorName: string | null; roomId?: string | null; classDate?: string | null; classIds?: string[]; action: string; summary: string; before?: unknown; after?: unknown },
): Promise<void> {
  try {
    await env.DB.prepare(
      "INSERT INTO timer_audit_log (id, created_at, actor_id, actor_name, room_id, class_date, class_ids, action, summary, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(newId(), nowIso(), entry.actorId, entry.actorName, entry.roomId ?? null, entry.classDate ?? null, JSON.stringify(entry.classIds ?? []), entry.action, entry.summary.slice(0, 400), clip(entry.before), clip(entry.after)).run();
  } catch (error) {
    console.warn(JSON.stringify({ event: "timer.audit_failed", message: error instanceof Error ? error.message : "unknown" }));
  }
}

export async function listAudit(env: WorkerEnv, filter: { date?: string; classId?: string }): Promise<AuditEntry[]> {
  if (filter.classId) {
    const { results = [] } = await env.DB.prepare("SELECT * FROM timer_audit_log WHERE class_ids LIKE ? ORDER BY created_at DESC LIMIT 200").bind(`%"${filter.classId}"%`).all<AuditRow>();
    return results.map(mapAudit);
  }
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_audit_log WHERE class_date = ? ORDER BY created_at DESC LIMIT 300").bind(filter.date ?? "").all<AuditRow>();
  return results.map(mapAudit);
}

export type NoteKind = "tecnica" | "operacional";
export interface ClassNote { id: string; classId: string; authorId: string; authorName: string | null; text: string; createdAt: string; kind: NoteKind }
type NoteRow = { id: string; class_id: string; author_id: string; author_name: string | null; text: string; created_at: string; kind?: NoteKind | null };
const mapNote = (r: NoteRow): ClassNote => ({ id: r.id, classId: r.class_id, authorId: r.author_id, authorName: r.author_name, text: r.text, createdAt: r.created_at, kind: r.kind ?? "operacional" });

export async function listClassNotes(env: WorkerEnv, classId: string): Promise<ClassNote[]> {
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_class_notes WHERE class_id = ? ORDER BY created_at ASC").bind(classId).all<NoteRow>();
  return results.map(mapNote);
}

export async function addClassNote(env: WorkerEnv, classId: string, text: string, author: { id: string; name: string | null }, kind: NoteKind = "operacional"): Promise<ClassNote> {
  const id = newId();
  await env.DB.prepare("INSERT INTO timer_class_notes (id, class_id, author_id, author_name, text, created_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, classId, author.id, author.name, text, nowIso(), kind).run();
  const row = await env.DB.prepare("SELECT * FROM timer_class_notes WHERE id = ?").bind(id).first<NoteRow>();
  return mapNote(row!);
}

export interface OverrideTarget { classId?: string | null; slotId?: string | null }
export interface OverrideOutcome { classId: string | null; slotId: string | null; startTime: string | null; roomId: string | null; ok: boolean; reason?: string }

/** Resumo legível da diferença entre dois conteúdos (para auditoria). */
export function describeContentChange(before: ProgramContent | null, after: ProgramContent): string {
  if (!before) return `${after.blocks.length} etapa(s) definidas para a aula`;
  const changes: string[] = [];
  const name = (b: ProgramContent["blocks"][number]) => b.name || b.category;
  after.blocks.forEach((b, i) => {
    const prev = before.blocks.find((x) => x.id === b.id) ?? before.blocks[i];
    if (!prev) {
      changes.push(`+ ${name(b)}`);
      return;
    }
    const diff: string[] = [];
    if (prev.name !== b.name) diff.push("nome");
    if (JSON.stringify(prev.timer) !== JSON.stringify(b.timer)) diff.push("tempo");
    if (prev.prepSec !== b.prepSec) diff.push("largada");
    if (prev.description !== b.description || prev.descriptionMode !== b.descriptionMode) diff.push("descrição");
    if (JSON.stringify(prev.staffInfo) !== JSON.stringify(b.staffInfo) || prev.coachNotes !== b.coachNotes) diff.push("instruções");
    if (diff.length) changes.push(`${name(b)}: ${diff.join(", ")}`);
  });
  before.blocks.forEach((b) => {
    if (!after.blocks.some((x) => x.id === b.id)) changes.push(`− ${name(b)}`);
  });
  if (before.blocks.length === after.blocks.length && before.blocks.some((b, i) => after.blocks[i]?.id !== b.id) && !changes.length) changes.push("ordem das etapas");
  return changes.length ? changes.join("; ").slice(0, 380) : "sem diferenças de etapa";
}

/**
 * "Salvar para quais horários?": aplica a adaptação SOMENTE nas aulas escolhidas da mesma data.
 * Não altera o treino principal, a Biblioteca, outras datas nem sessões já iniciadas.
 */
export async function applyClassOverride(
  env: WorkerEnv,
  input: { date: string; targets: OverrideTarget[]; content: ProgramContent },
  actor: { userId: string; name: string | null; memberId: string | null; canEditAny: boolean; canEditOwn: boolean },
): Promise<OverrideOutcome[]> {
  const outcomes: OverrideOutcome[] = [];
  const changed: string[] = [];
  let firstBefore: ProgramContent | null = null;
  for (const target of input.targets) {
    try {
      let cls = target.classId ? await getClass(env, target.classId) : null;
      if (!cls && target.slotId) {
        const created = await ensureClass(env, target.slotId, input.date);
        cls = created.id ? await getClass(env, created.id) : null;
      }
      if (!cls || !cls.id) {
        outcomes.push({ classId: target.classId ?? null, slotId: target.slotId ?? null, startTime: null, roomId: null, ok: false, reason: "Aula não encontrada." });
        continue;
      }
      const base = { classId: cls.id, slotId: cls.slotId, startTime: cls.startTime, roomId: cls.roomId };
      if (cls.date !== input.date) {
        outcomes.push({ ...base, ok: false, reason: "Aula de outra data." });
        continue;
      }
      const own = actor.memberId !== null && cls.coachId === actor.memberId;
      if (!actor.canEditAny && !(own && actor.canEditOwn)) {
        outcomes.push({ ...base, ok: false, reason: "Sem permissão para esta aula." });
        continue;
      }
      if (cls.status === "live" || cls.status === "done") {
        outcomes.push({ ...base, ok: false, reason: cls.status === "live" ? "Aula em andamento: não alterada." : "Aula já finalizada." });
        continue;
      }
      const current = await effectiveClassContent(env, cls, { canSeeDrafts: true, publicOnly: false });
      firstBefore ??= current.content;
      await updateClass(env, cls.id, cls.revision, { override: input.content }, { id: actor.userId, name: actor.name });
      changed.push(cls.id);
      outcomes.push({ ...base, ok: true });
    } catch (error) {
      outcomes.push({ classId: target.classId ?? null, slotId: target.slotId ?? null, startTime: null, roomId: null, ok: false, reason: error instanceof Error ? error.message : "Falha ao salvar." });
    }
  }
  if (changed.length) {
    const times = outcomes.filter((o) => o.ok).map((o) => o.startTime).join(", ");
    const rooms = [...new Set(outcomes.filter((o) => o.ok).map((o) => o.roomId))];
    await audit(env, {
      actorId: actor.userId, actorName: actor.name, roomId: rooms.length === 1 ? rooms[0] : null, classDate: input.date, classIds: changed,
      action: "class.steps", summary: `Etapas alteradas para ${times}: ${describeContentChange(firstBefore, input.content)}`,
      before: firstBefore ? { blocks: firstBefore.blocks.map((b) => ({ id: b.id, name: b.name, timer: b.timer, prepSec: b.prepSec })) } : null,
      after: { blocks: input.content.blocks.map((b) => ({ id: b.id, name: b.name, timer: b.timer, prepSec: b.prepSec })) },
    });
  }
  return outcomes;
}

// ---------------------------------------------------------------- V1.6: presença confirmada por ocorrência

export type AttendanceOutcome =
  | { ok: true; class: ClassRecord }
  | { ok: false; current: { presentCount: number | null; presentByName: string | null; presentAt: string | null; attendanceRev: number } };

/**
 * Grava os presentes de UMA ocorrência com controle otimista pela revisão da ficha: se outra pessoa
 * salvou antes, devolve o valor atual (sem sobrescrever em silêncio).
 */
export async function setAttendance(env: WorkerEnv, classId: string, expectedRev: number, presentCount: number | null, author: { id: string; name: string | null }): Promise<AttendanceOutcome> {
  const res = await env.DB.prepare(
    "UPDATE timer_class_instances SET present_count = ?, present_by = ?, present_by_name = ?, present_at = ?, attendance_rev = attendance_rev + 1, updated_at = ? WHERE id = ? AND attendance_rev = ?",
  ).bind(presentCount, author.id, author.name, nowIso(), nowIso(), classId, expectedRev).run();
  const cls = await getClass(env, classId);
  if (!cls) throw new Error("class vanished");
  if (!res.meta?.changes) {
    return { ok: false, current: { presentCount: cls.presentCount ?? null, presentByName: cls.presentByName ?? null, presentAt: cls.presentAt ?? null, attendanceRev: cls.attendanceRev ?? 0 } };
  }
  return { ok: true, class: cls };
}
