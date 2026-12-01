import {
  type ProgramContent,
  addDays,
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
}

export async function listMembers(env: WorkerEnv): Promise<MemberRecord[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT id, email, display_name, role, active FROM timer_members ORDER BY display_name COLLATE NOCASE",
  ).all<{ id: string; email: string; display_name: string; role: MemberRecord["role"]; active: number }>();
  return results.map((r) => ({ id: r.id, email: r.email, displayName: r.display_name, role: r.role, active: r.active === 1 }));
}

export async function upsertMember(
  env: WorkerEnv,
  input: { id?: string; email: string; displayName: string; role: MemberRecord["role"]; active: boolean },
  actorId: string,
): Promise<MemberRecord> {
  const ts = nowIso();
  const id = input.id ?? newId();
  if (input.id) {
    const result = await env.DB.prepare(
      "UPDATE timer_members SET email = ?, display_name = ?, role = ?, active = ?, updated_at = ? WHERE id = ?",
    ).bind(input.email, input.displayName, input.role, input.active ? 1 : 0, ts, id).run();
    if (!result.meta?.changes) throw httpError(404, "Profissional não encontrado.", "member_not_found");
  } else {
    await env.DB.prepare(
      "INSERT INTO timer_members (id, email, display_name, role, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, input.email, input.displayName, input.role, input.active ? 1 : 0, actorId, ts, ts).run();
  }
  return { id, email: input.email, displayName: input.displayName, role: input.role, active: input.active };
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
}

type SlotRow = { id: string; room_id: string; weekday: number; start_time: string; duration_min: number; title: string; default_coach_id: string | null; active: number };
const mapSlot = (r: SlotRow): SlotRecord => ({
  id: r.id,
  roomId: r.room_id,
  weekday: r.weekday,
  startTime: r.start_time,
  durationMin: r.duration_min,
  title: r.title,
  defaultCoachId: r.default_coach_id,
  active: r.active === 1,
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
      "UPDATE timer_class_slots SET room_id = ?, weekday = ?, start_time = ?, duration_min = ?, title = ?, default_coach_id = ?, active = ?, updated_at = ? WHERE id = ?",
    ).bind(input.roomId, input.weekday, input.startTime, input.durationMin, input.title, input.defaultCoachId, input.active ? 1 : 0, ts, id).run();
    if (!result.meta?.changes) throw httpError(404, "Horário não encontrado.", "slot_not_found");
  } else {
    await env.DB.prepare(
      "INSERT INTO timer_class_slots (id, room_id, weekday, start_time, duration_min, title, default_coach_id, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, input.roomId, input.weekday, input.startTime, input.durationMin, input.title, input.defaultCoachId, input.active ? 1 : 0, ts, ts).run();
  }
  return { ...input, id };
}

// ---------------------------------------------------------------- programação diária

export interface ProgramRecord {
  id: string;
  date: string;
  title: string;
  status: "draft" | "published" | "archived";
  publishAt: string | null;
  content: ProgramContent;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

type ProgramRow = { id: string; program_date: string; title: string; status: ProgramRecord["status"]; publish_at: string | null; content_json: string; revision: number; updated_at: string; updated_by: string };
const mapProgram = (r: ProgramRow): ProgramRecord => ({
  id: r.id,
  date: r.program_date,
  title: r.title,
  status: r.status,
  publishAt: r.publish_at,
  content: parseContent(r.content_json) ?? programContentSchema.parse({}),
  revision: r.revision,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

export async function listPrograms(env: WorkerEnv, from: string, to: string): Promise<ProgramRecord[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT * FROM timer_programs WHERE program_date BETWEEN ? AND ? AND status != 'archived' ORDER BY program_date, created_at",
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
  input: { date: string; title: string; content: ProgramContent },
  actorId: string,
): Promise<ProgramRecord> {
  if (!isValidDate(input.date)) throw httpError(400, "Data inválida.", "invalid_date");
  const ts = nowIso();
  const id = newId();
  await env.DB.prepare(
    "INSERT INTO timer_programs (id, program_date, title, status, publish_at, content_json, revision, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, 'draft', NULL, ?, 1, ?, ?, ?, ?)",
  ).bind(id, input.date, input.title, JSON.stringify(input.content), actorId, actorId, ts, ts).run();
  return (await getProgram(env, id))!;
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
}

type ClassRow = {
  id: string; class_date: string; slot_id: string | null; room_id: string; start_time: string; duration_min: number; title: string;
  coach_id: string | null; program_id: string | null; override_json: string | null; status: ClassRecord["status"]; revision: number;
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
});

/**
 * Aulas do período: registros existentes + horários da grade ainda não materializados.
 * Leitura pura (não grava). Programação do dia é sugerida quando há exatamente uma.
 */
export async function listClasses(env: WorkerEnv, from: string, to: string): Promise<ClassRecord[]> {
  const [{ results: rows = [] }, slots] = await Promise.all([
    env.DB.prepare("SELECT * FROM timer_class_instances WHERE class_date BETWEEN ? AND ? ORDER BY class_date, start_time").bind(from, to).all<ClassRow>(),
    listSlots(env),
  ]);
  const existing = rows.map(mapClass);
  const taken = new Set(existing.filter((c) => c.slotId).map((c) => `${c.slotId}:${c.date}`));
  const virtual: ClassRecord[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const wd = weekdayOf(date);
    for (const slot of slots) {
      if (!slot.active || slot.weekday !== wd || taken.has(`${slot.id}:${date}`)) continue;
      virtual.push({
        id: null, date, slotId: slot.id, roomId: slot.roomId, startTime: slot.startTime, durationMin: slot.durationMin,
        title: slot.title, coachId: slot.defaultCoachId, programId: null, hasOverride: false, status: "scheduled", revision: 0,
      });
    }
    if (date >= to) break;
  }
  return [...existing, ...virtual].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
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
  // Vincula automaticamente a programação do dia quando há exatamente uma.
  const { results: programs = [] } = await env.DB.prepare(
    "SELECT id FROM timer_programs WHERE program_date = ? AND status != 'archived'",
  ).bind(date).all<{ id: string }>();
  const programId = programs.length === 1 ? programs[0].id : null;
  await env.DB.prepare(
    `INSERT INTO timer_class_instances (id, class_date, slot_id, room_id, start_time, duration_min, title, coach_id, program_id, status, revision, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 1, ?, ?)
     ON CONFLICT DO NOTHING`,
  ).bind(newId(), date, slot.id, slot.roomId, slot.startTime, slot.durationMin, slot.title, slot.defaultCoachId, programId, ts, ts).run();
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
  patch: { title?: string; startTime?: string; durationMin?: number; coachId?: string | null; programId?: string | null; override?: ProgramContent | null; status?: ClassRecord["status"] },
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
  if (patch.startTime !== undefined) set("start_time", patch.startTime);
  if (patch.durationMin !== undefined) set("duration_min", patch.durationMin);
  if (patch.coachId !== undefined) set("coach_id", patch.coachId);
  if (patch.programId !== undefined) set("program_id", patch.programId);
  if (patch.override !== undefined) set("override_json", patch.override === null ? null : JSON.stringify(patch.override));
  if (patch.status !== undefined) set("status", patch.status);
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
  const program = cls.programId ? await getProgram(env, cls.programId) : null;
  const published = program ? isProgramVisible(program, options.nowMs ?? Date.now()) : false;
  // Rascunhos só para quem tem timer.view_drafts e nunca na visão pública (TV).
  const allowed = published || (options.canSeeDrafts && !options.publicOnly);
  let content: ProgramContent | null = null;
  let source: "override" | "program" | "none" = "none";
  if (allowed && cls.override) {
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

export const SETTINGS_KEYS = ["announcements", "audio_defaults", "display_defaults", "institutional", "categories"] as const;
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

export async function listDevices(env: WorkerEnv) {
  const { results = [] } = await env.DB.prepare(
    "SELECT id, room_id, name, created_at, last_seen_at, revoked_at FROM timer_devices ORDER BY created_at DESC",
  ).all<{ id: string; room_id: string; name: string; created_at: string; last_seen_at: string | null; revoked_at: string | null }>();
  return results.map((r) => ({ id: r.id, roomId: r.room_id, name: r.name, createdAt: r.created_at, lastSeenAt: r.last_seen_at, revokedAt: r.revoked_at }));
}
