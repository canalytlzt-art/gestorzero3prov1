import { type AvatarLogEvent, type AvatarNotice, type AvatarNoticeFields, type AvatarNoticeStatus, type Occurrence, avatarNoticeInputSchema, deliveryKey, normalizeCast, OCCURRENCE_VALIDITY_MS } from "@workspace/timer-engine";
import type { WorkerEnv } from "../types";

/** Avisos da TV com avatares (D1). Módulo isolado: tabelas próprias, sem tocar nas outras. */
type Row = {
  id: string; title: string; status: AvatarNoticeStatus; start_date: string; end_date: string | null; payload_json: string;
  created_by_name: string | null; created_at: string; updated_at: string; revision: number;
};
const nowIso = () => new Date().toISOString();

function map(r: Row): AvatarNotice {
  const raw = JSON.parse(r.payload_json || "{}") as Record<string, unknown>;
  const parsed = avatarNoticeInputSchema.safeParse({ ...raw, title: r.title });
  // Registro antigo/inválido: mantém legível como Gabriel e texto do título (nunca derruba a lista).
  const fields: AvatarNoticeFields = parsed.success
    ? parsed.data
    : { ...avatarNoticeInputSchema.parse({ title: r.title, text: String(raw.text ?? r.title).slice(0, 85) || r.title, startDate: r.start_date, time: String(raw.time ?? "00:00") }), ...normalizeCast({}) };
  return { ...fields, id: r.id, status: r.status, revision: r.revision, createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at };
}

const payload = (f: AvatarNoticeFields) => {
  const { title: _t, ...rest } = f;
  return JSON.stringify(rest);
};

export async function listAvatarNotices(env: WorkerEnv): Promise<AvatarNotice[]> {
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_tv_avatar_notices ORDER BY (status = 'ended'), start_date DESC, created_at DESC LIMIT 300").all<Row>();
  return results.map(map);
}

/** Avisos que a TV precisa conhecer agora: programados ou com envio imediato pendente. */
export async function liveAvatarNotices(env: WorkerEnv, today: string, ids: string[]): Promise<AvatarNotice[]> {
  const { results = [] } = await env.DB.prepare(
    `SELECT * FROM timer_tv_avatar_notices WHERE (status = 'scheduled' AND start_date <= ? AND (end_date IS NULL OR end_date >= ?))
       OR (status != 'ended' AND id IN (SELECT value FROM json_each(?)))`,
  ).bind(today, addDaysIso(today, -1), JSON.stringify(ids)).all<Row>();
  return results.map(map);
}
function addDaysIso(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function getAvatarNotice(env: WorkerEnv, id: string): Promise<AvatarNotice | null> {
  const row = await env.DB.prepare("SELECT * FROM timer_tv_avatar_notices WHERE id = ?").bind(id).first<Row>();
  return row ? map(row) : null;
}

export async function createAvatarNotice(env: WorkerEnv, f: AvatarNoticeFields, status: AvatarNoticeStatus, actor: { id: string; name: string | null }): Promise<AvatarNotice> {
  const id = crypto.randomUUID();
  const ts = nowIso();
  await env.DB.prepare(
    "INSERT INTO timer_tv_avatar_notices (id, title, status, start_date, end_date, payload_json, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, f.title, status, f.startDate, f.repeat === "none" ? f.startDate : f.endDate, payload(f), actor.id, actor.name, ts, ts).run();
  return (await getAvatarNotice(env, id))!;
}

/** Edição com revisão (sem sobrescrita silenciosa). Retorna null em conflito. */
export async function updateAvatarNotice(env: WorkerEnv, id: string, expectedRevision: number, f: AvatarNoticeFields): Promise<AvatarNotice | null> {
  const res = await env.DB.prepare(
    "UPDATE timer_tv_avatar_notices SET title = ?, start_date = ?, end_date = ?, payload_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND status != 'ended'",
  ).bind(f.title, f.startDate, f.repeat === "none" ? f.startDate : f.endDate, payload(f), nowIso(), id, expectedRevision).run();
  return res.meta?.changes ? getAvatarNotice(env, id) : null;
}

export async function setAvatarNoticeStatus(env: WorkerEnv, id: string, status: AvatarNoticeStatus): Promise<AvatarNotice | null> {
  await env.DB.prepare("UPDATE timer_tv_avatar_notices SET status = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND status != 'ended'").bind(status, nowIso(), id).run();
  return getAvatarNotice(env, id);
}

/** Envio imediato: ocorrência própria (um replay deliberado gera outra). Validade curta. */
export async function createAvatarSend(env: WorkerEnv, noticeId: string, target: { rooms: string[]; devices: string[] }, actorId: string): Promise<Occurrence> {
  const now = Date.now();
  const occurrenceKey = `now-${crypto.randomUUID()}`;
  const expiresMs = now + Math.min(OCCURRENCE_VALIDITY_MS, 5 * 60_000);
  await env.DB.prepare("INSERT INTO timer_tv_avatar_sends (id, notice_id, occurrence_key, rooms_json, devices_json, start_ms, expires_ms, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), noticeId, occurrenceKey, JSON.stringify(target.rooms), JSON.stringify(target.devices), now, expiresMs, actorId, nowIso()).run();
  return { noticeId, occurrenceKey, startMs: now, expiresMs, priority: 3, target };
}

export async function pendingAvatarSends(env: WorkerEnv, nowMs: number): Promise<Occurrence[]> {
  const { results = [] } = await env.DB.prepare("SELECT notice_id, occurrence_key, rooms_json, devices_json, start_ms, expires_ms FROM timer_tv_avatar_sends WHERE expires_ms > ? AND start_ms <= ? ORDER BY start_ms LIMIT 50")
    .bind(nowMs, nowMs).all<{ notice_id: string; occurrence_key: string; rooms_json: string; devices_json: string; start_ms: number; expires_ms: number }>();
  return results.map((r) => ({ noticeId: r.notice_id, occurrenceKey: r.occurrence_key, startMs: r.start_ms, expiresMs: r.expires_ms, priority: 3, target: { rooms: JSON.parse(r.rooms_json), devices: JSON.parse(r.devices_json) } }));
}

export interface AvatarLogEntry { id: string; noticeId: string; occurrenceKey: string | null; roomId: string | null; deviceId: string | null; event: AvatarLogEvent; actorKind: "user" | "device" | "system"; actorName: string | null; detail: string | null; createdAt: string }

/**
 * Registra um evento. "displayed" é idempotente por aviso+ocorrência+destino (índice único):
 * retry, reconexão ou reload não geram segunda exibição. Retorna false quando já existia.
 */
export async function logAvatar(env: WorkerEnv, e: { noticeId: string; occurrenceKey?: string | null; roomId?: string | null; deviceId?: string | null; target?: string | null; event: AvatarLogEvent; actorKind: "user" | "device" | "system"; actorName?: string | null; detail?: string | null }): Promise<boolean> {
  const sql = `INSERT ${e.event === "displayed" ? "OR IGNORE " : ""}INTO timer_tv_avatar_log (id, notice_id, occurrence_key, room_id, device_id, target, event, actor_kind, actor_name, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const res = await env.DB.prepare(sql).bind(crypto.randomUUID(), e.noticeId, e.occurrenceKey ?? null, e.roomId ?? null, e.deviceId ?? null, e.target ?? null, e.event, e.actorKind, e.actorName ?? null, e.detail?.slice(0, 200) ?? null, nowIso()).run();
  return (res.meta?.changes ?? 0) > 0;
}

/** Chaves já exibidas neste destino (para a TV não repetir após reload). */
export async function displayedKeys(env: WorkerEnv, target: string, sinceIso: string): Promise<string[]> {
  const { results = [] } = await env.DB.prepare("SELECT notice_id, occurrence_key FROM timer_tv_avatar_log WHERE event = 'displayed' AND target = ? AND created_at >= ?")
    .bind(target, sinceIso).all<{ notice_id: string; occurrence_key: string }>();
  return results.map((r) => deliveryKey(r.notice_id, r.occurrence_key, target));
}

export async function avatarLog(env: WorkerEnv, noticeId: string): Promise<AvatarLogEntry[]> {
  const { results = [] } = await env.DB.prepare("SELECT * FROM timer_tv_avatar_log WHERE notice_id = ? ORDER BY created_at DESC LIMIT 200").bind(noticeId)
    .all<{ id: string; notice_id: string; occurrence_key: string | null; room_id: string | null; device_id: string | null; event: AvatarLogEvent; actor_kind: "user" | "device" | "system"; actor_name: string | null; detail: string | null; created_at: string }>();
  return results.map((r) => ({ id: r.id, noticeId: r.notice_id, occurrenceKey: r.occurrence_key, roomId: r.room_id, deviceId: r.device_id, event: r.event, actorKind: r.actor_kind, actorName: r.actor_name, detail: r.detail, createdAt: r.created_at }));
}

/** Flag do módulo (timer_settings.avatar_notices). Ausente = desligado. */
export async function avatarNoticesEnabled(env: WorkerEnv): Promise<boolean> {
  const row = await env.DB.prepare("SELECT value_json FROM timer_settings WHERE key = 'avatar_notices'").first<{ value_json: string }>();
  try {
    return !!row && (JSON.parse(row.value_json) as { enabled?: boolean }).enabled === true;
  } catch {
    return false;
  }
}
