import { addDays, zonedParts } from "@workspace/timer-engine";
import { apiError, json } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import { INTERNAL_HEADERS } from "./room-do";
import { httpError } from "./store";

/**
 * Cadastro de profissionais pelo Clerk (V1.5, 8/12/2026).
 *
 * - O webhook (assinatura Svix verificada) e a primeira sessão registram o usuário como PENDENTE.
 * - Só o administrador aprova e escolhe o cargo; o vínculo é instância Clerk + user_id.
 * - Bloquear é reversível; excluir tira o profissional dos selecionáveis e nunca é desfeito
 *   por uma atualização de perfil no Clerk. A autoria histórica (aulas, auditoria) é preservada.
 * - Nenhuma regra aqui concede acesso de administrador: isso continua só por ZERO3_ALLOWED_USER_IDS.
 */

export type AccessStatus = "active" | "blocked" | "deleted";
export type RequestStatus = "pending" | "approved" | "dismissed";

export interface AccessRequest {
  clerkUserId: string;
  email: string | null;
  username: string | null;
  fullName: string | null;
  signedUpAt: string | null;
  status: RequestStatus;
  memberId: string | null;
  source: "webhook" | "session";
  clerkDeleted: boolean;
  createdAt: string;
}

const nowIso = () => new Date().toISOString();
const PLACEHOLDER_DOMAIN = "@clerk.invalid";

/** Identifica a instância Clerk pelo emissor configurado (ex.: suitable-anemone-7649.clerk.accounts.dev). */
export function clerkInstance(env: WorkerEnv): string {
  try {
    return env.CLERK_ISSUER ? new URL(env.CLERK_ISSUER).host : "local";
  } catch {
    return "local";
  }
}

/** E-mail técnico para profissionais sem e-mail no Clerk (a coluna é obrigatória e única). */
export const placeholderEmail = (clerkUserId: string) => `${clerkUserId.toLowerCase()}${PLACEHOLDER_DOMAIN}`;
export const isPlaceholderEmail = (email: string) => email.endsWith(PLACEHOLDER_DOMAIN);

// ------------------------------------------------------------------ Svix (webhook do Clerk)

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const WEBHOOK_TOLERANCE_SEC = 5 * 60;

/** Verifica a assinatura Svix: HMAC-SHA256(`${id}.${timestamp}.${corpo}`) com o segredo whsec_. */
export async function verifySvixSignature(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowMs = Date.now(),
): Promise<"ok" | "missing_headers" | "stale" | "invalid"> {
  if (!headers.id || !headers.timestamp || !headers.signature) return "missing_headers";
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > WEBHOOK_TOLERANCE_SEC) return "stale";
  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = base64ToBytes(secret.startsWith("whsec_") ? secret.slice(6) : secret);
  } catch {
    return "invalid";
  }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = bytesToBase64(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${headers.id}.${headers.timestamp}.${body}`)));
  const provided = headers.signature.split(" ").map((part) => part.split(",")).filter(([v]) => v === "v1").map(([, sig]) => sig ?? "");
  return provided.some((sig) => timingSafeEqual(sig, expected)) ? "ok" : "invalid";
}

interface ClerkUserPayload {
  id?: unknown;
  username?: unknown;
  first_name?: unknown;
  last_name?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  primary_email_address_id?: unknown;
  email_addresses?: Array<{ id?: unknown; email_address?: unknown }>;
  deleted?: unknown;
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

function profileFromPayload(data: ClerkUserPayload) {
  const primary = data.email_addresses?.find((e) => e.id === data.primary_email_address_id) ?? data.email_addresses?.[0];
  return {
    email: text(primary?.email_address)?.toLocaleLowerCase("en-US") ?? null,
    username: text(data.username),
    fullName: [text(data.first_name), text(data.last_name)].filter(Boolean).join(" ") || null,
    createdAt: typeof data.created_at === "number" ? data.created_at : null,
    updatedAt: typeof data.updated_at === "number" ? data.updated_at : null,
  };
}

/**
 * Grava/atualiza o cadastro de forma idempotente e tolerante a eventos fora de ordem:
 * um perfil com `updatedAt` mais antigo que o salvo é ignorado; o status nunca é rebaixado
 * (aprovado continua aprovado; um vínculo excluído não é recriado).
 */
export async function upsertAccessRequest(
  env: WorkerEnv,
  clerkUserId: string,
  profile: { email: string | null; username: string | null; fullName: string | null; createdAt: number | null; updatedAt: number | null },
  source: "webhook" | "session",
): Promise<void> {
  const instance = clerkInstance(env);
  const ts = nowIso();
  const version = profile.updatedAt ?? 0;
  const signedUp = profile.createdAt ? new Date(profile.createdAt).toISOString() : null;
  await env.DB.prepare(
    `INSERT INTO timer_access_requests (clerk_instance, clerk_user_id, email, username, full_name, signed_up_at, profile_version, status, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
     ON CONFLICT (clerk_instance, clerk_user_id) DO UPDATE SET
       email = CASE WHEN excluded.profile_version >= timer_access_requests.profile_version THEN COALESCE(excluded.email, timer_access_requests.email) ELSE timer_access_requests.email END,
       username = CASE WHEN excluded.profile_version >= timer_access_requests.profile_version THEN COALESCE(excluded.username, timer_access_requests.username) ELSE timer_access_requests.username END,
       full_name = CASE WHEN excluded.profile_version >= timer_access_requests.profile_version THEN COALESCE(excluded.full_name, timer_access_requests.full_name) ELSE timer_access_requests.full_name END,
       signed_up_at = COALESCE(timer_access_requests.signed_up_at, excluded.signed_up_at),
       profile_version = MAX(timer_access_requests.profile_version, excluded.profile_version),
       updated_at = excluded.updated_at`,
  ).bind(instance, clerkUserId, profile.email, profile.username, profile.fullName, signedUp, version, source, ts, ts).run();
  // Perfil aprovado: atualiza só o nome exibido/e-mail do profissional ativo ou bloqueado (nunca reativa nem recria).
  if (version > 0) {
    const member = await env.DB.prepare("SELECT id, access_status FROM timer_members WHERE clerk_instance = ? AND clerk_user_id = ?")
      .bind(instance, clerkUserId).first<{ id: string; access_status: AccessStatus }>();
    if (member && member.access_status !== "deleted" && profile.email) {
      await env.DB.prepare("UPDATE timer_members SET email = ?, updated_at = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM timer_members o WHERE o.email = ? COLLATE NOCASE AND o.id != ?)")
        .bind(profile.email, ts, member.id, profile.email, member.id).run();
    }
  }
}

export async function handleClerkWebhook(request: Request, env: WorkerEnv): Promise<Response> {
  if (!env.CLERK_WEBHOOK_SIGNING_SECRET) return apiError(503, "Webhook do Clerk não configurado neste ambiente.", "webhook_not_configured");
  const body = await request.text();
  if (body.length > 256 * 1024) return apiError(413, "Evento grande demais.", "payload_too_large");
  const headers = { id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") };
  const check = await verifySvixSignature(env.CLERK_WEBHOOK_SIGNING_SECRET, headers, body);
  if (check !== "ok") {
    console.warn(JSON.stringify({ event: "clerk_webhook.rejected", reason: check }));
    return apiError(401, "Assinatura do webhook inválida.", "webhook_signature_invalid");
  }
  let event: { type?: unknown; data?: ClerkUserPayload };
  try {
    event = JSON.parse(body);
  } catch {
    return apiError(400, "Evento inválido.", "webhook_invalid_json");
  }
  const type = typeof event.type === "string" ? event.type : "";
  // Idempotência: a reentrega do mesmo svix-id é confirmada sem reaplicar.
  const fresh = await env.DB.prepare("INSERT INTO timer_webhook_events (id, event_type, received_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(headers.id, type, nowIso()).run();
  if (!fresh.meta?.changes) return json({ ok: true, duplicate: true });
  const userId = text(event.data?.id);
  if (!userId || !/^user_[A-Za-z0-9]+$/.test(userId)) return json({ ok: true, ignored: true });
  if (type === "user.created" || type === "user.updated") {
    await upsertAccessRequest(env, userId, profileFromPayload(event.data ?? {}), "webhook");
  } else if (type === "user.deleted") {
    // Conta apagada no Clerk: marca o cadastro e bloqueia o profissional vinculado (reversível pelo admin).
    const instance = clerkInstance(env);
    await env.DB.prepare("UPDATE timer_access_requests SET clerk_deleted = 1, updated_at = ? WHERE clerk_instance = ? AND clerk_user_id = ?").bind(nowIso(), instance, userId).run();
    await env.DB.prepare("UPDATE timer_members SET access_status = 'blocked', status_changed_at = ?, status_changed_by = 'clerk:user.deleted' WHERE clerk_instance = ? AND clerk_user_id = ? AND access_status = 'active'")
      .bind(nowIso(), instance, userId).run();
  } else {
    return json({ ok: true, ignored: true });
  }
  return json({ ok: true });
}

/** Primeira sessão de quem ainda não tem acesso: garante a pendência mesmo sem webhook. */
export async function registerSessionSignup(env: WorkerEnv, auth: AuthContext): Promise<void> {
  const p = auth.profile;
  await upsertAccessRequest(env, auth.userId, {
    email: p?.email ?? auth.email,
    username: p?.username ?? null,
    fullName: p?.fullName ?? null,
    createdAt: p?.createdAt ?? null,
    // Versão 0: nunca sobrescreve dados já recebidos pelo webhook.
    updatedAt: null,
  }, "session");
}

// ------------------------------------------------------------------ administração

type RequestRow = { clerk_user_id: string; email: string | null; username: string | null; full_name: string | null; signed_up_at: string | null; status: RequestStatus; member_id: string | null; source: "webhook" | "session"; clerk_deleted: number; created_at: string };

export async function listAccessRequests(env: WorkerEnv, status: RequestStatus | "all" = "pending"): Promise<AccessRequest[]> {
  const { results = [] } = await env.DB.prepare(
    `SELECT clerk_user_id, email, username, full_name, signed_up_at, status, member_id, source, clerk_deleted, created_at FROM timer_access_requests
     WHERE clerk_instance = ? AND (? = 'all' OR status = ?) ORDER BY COALESCE(signed_up_at, created_at) DESC LIMIT 200`,
  ).bind(clerkInstance(env), status, status).all<RequestRow>();
  return results.map((r) => ({
    clerkUserId: r.clerk_user_id, email: r.email, username: r.username, fullName: r.full_name, signedUpAt: r.signed_up_at ?? r.created_at,
    status: r.status, memberId: r.member_id, source: r.source, clerkDeleted: r.clerk_deleted === 1, createdAt: r.created_at,
  }));
}

export async function approveAccessRequest(
  env: WorkerEnv,
  clerkUserId: string,
  input: { role: "coach" | "head_coach"; displayName?: string | null },
  actorId: string,
) {
  const instance = clerkInstance(env);
  const req = await env.DB.prepare("SELECT * FROM timer_access_requests WHERE clerk_instance = ? AND clerk_user_id = ?").bind(instance, clerkUserId).first<RequestRow>();
  if (!req) throw httpError(404, "Cadastro não encontrado.", "request_not_found");
  if (req.clerk_deleted) throw httpError(409, "A conta foi apagada no Clerk.", "clerk_user_deleted");
  const existing = await env.DB.prepare("SELECT id, access_status FROM timer_members WHERE clerk_instance = ? AND clerk_user_id = ?").bind(instance, clerkUserId).first<{ id: string; access_status: AccessStatus }>();
  if (existing?.access_status === "deleted") {
    throw httpError(409, "Este profissional foi excluído. O vínculo não é recriado automaticamente.", "member_deleted");
  }
  const ts = nowIso();
  const name = (input.displayName ?? "").trim() || req.full_name || req.username || req.email?.split("@")[0] || clerkUserId;
  let memberId = existing?.id ?? null;
  if (memberId) {
    await env.DB.prepare("UPDATE timer_members SET role = ?, display_name = ?, active = 1, access_status = 'active', status_changed_at = ?, status_changed_by = ?, updated_at = ? WHERE id = ?")
      .bind(input.role, name, ts, actorId, ts, memberId).run();
  } else {
    memberId = crypto.randomUUID();
    // E-mail já usado por outro profissional (cadastro manual antigo) não é herdado: usa o técnico.
    const emailTaken = req.email ? await env.DB.prepare("SELECT 1 AS x FROM timer_members WHERE email = ? COLLATE NOCASE").bind(req.email).first() : null;
    const email = req.email && !emailTaken ? req.email : placeholderEmail(clerkUserId);
    await env.DB.prepare(
      `INSERT INTO timer_members (id, email, display_name, role, active, created_by, created_at, updated_at, clerk_instance, clerk_user_id, access_status, status_changed_at, status_changed_by)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).bind(memberId, email, name, input.role, actorId, ts, ts, instance, clerkUserId, ts, actorId).run();
  }
  await env.DB.prepare("UPDATE timer_access_requests SET status = 'approved', member_id = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE clerk_instance = ? AND clerk_user_id = ?")
    .bind(memberId, actorId, ts, ts, instance, clerkUserId).run();
  return { memberId, displayName: name, role: input.role };
}

export async function dismissAccessRequest(env: WorkerEnv, clerkUserId: string, actorId: string) {
  const ts = nowIso();
  const result = await env.DB.prepare("UPDATE timer_access_requests SET status = 'dismissed', decided_by = ?, decided_at = ?, updated_at = ? WHERE clerk_instance = ? AND clerk_user_id = ? AND status = 'pending'")
    .bind(actorId, ts, ts, clerkInstance(env), clerkUserId).run();
  return (result.meta?.changes ?? 0) > 0;
}

/** Aulas futuras (a partir de hoje) em que o profissional é o professor: precisam de substituto. */
export async function futureClassesOf(env: WorkerEnv, memberId: string) {
  const today = zonedParts(Date.now()).date;
  const { results: instances = [] } = await env.DB.prepare(
    "SELECT id, class_date AS date, start_time AS startTime, title FROM timer_class_instances WHERE coach_id = ? AND class_date >= ? AND status IN ('scheduled', 'live') AND hidden = 0 ORDER BY class_date, start_time LIMIT 100",
  ).bind(memberId, today).all<{ id: string; date: string; startTime: string; title: string }>();
  const { results: slots = [] } = await env.DB.prepare(
    "SELECT id, weekday, start_time AS startTime, title FROM timer_class_slots WHERE default_coach_id = ? AND active = 1 AND (end_date IS NULL OR end_date >= ?)",
  ).bind(memberId, today).all<{ id: string; weekday: number; startTime: string; title: string }>();
  return { instances, slots, horizon: addDays(today, 60) };
}

/** Fecha sockets do profissional em todas as salas (sessão aberta não continua controlando a TV). */
async function revokeLiveSockets(env: WorkerEnv, userKeys: string[]) {
  if (!env.TIMER_ROOM || userKeys.length === 0) return;
  const { results: rooms = [] } = await env.DB.prepare("SELECT id FROM timer_rooms").all<{ id: string }>();
  await Promise.all(rooms.map(async (room) => {
    const headers = new Headers({ "content-type": "application/json" });
    headers.set(INTERNAL_HEADERS.role, "admin");
    headers.set(INTERNAL_HEADERS.user, "system:revoke");
    headers.set(INTERNAL_HEADERS.room, room.id);
    try {
      const stub = env.TIMER_ROOM!.get(env.TIMER_ROOM!.idFromName(room.id));
      await stub.fetch(new Request("https://timer-room/revoke", { method: "POST", headers, body: JSON.stringify({ users: userKeys }) }));
    } catch {
      // melhor esforço: o backend recusa os próximos comandos de qualquer forma
    }
  }));
}

export async function setMemberAccess(env: WorkerEnv, memberId: string, status: AccessStatus, actorId: string) {
  const member = await env.DB.prepare("SELECT id, email, clerk_user_id, access_status FROM timer_members WHERE id = ?").bind(memberId).first<{ id: string; email: string; clerk_user_id: string | null; access_status: AccessStatus }>();
  if (!member) throw httpError(404, "Profissional não encontrado.", "member_not_found");
  if (member.access_status === "deleted" && status !== "deleted") {
    throw httpError(409, "Profissional excluído não pode ser reativado.", "member_deleted");
  }
  const ts = nowIso();
  await env.DB.prepare("UPDATE timer_members SET access_status = ?, active = ?, status_changed_at = ?, status_changed_by = ?, updated_at = ? WHERE id = ?")
    .bind(status, status === "active" ? 1 : 0, ts, actorId, ts, memberId).run();
  if (status !== "active") {
    const keys = [member.clerk_user_id ? `clerk:${member.clerk_user_id}` : null, isPlaceholderEmail(member.email) ? null : `email:${member.email.toLowerCase()}`].filter((k): k is string => !!k);
    await revokeLiveSockets(env, keys);
  }
  return { memberId, status, future: status === "active" ? null : await futureClassesOf(env, memberId) };
}

/** Profissional vinculado à conta Clerk (somente ativo concede acesso). */
export async function memberByClerk(env: WorkerEnv, clerkUserId: string) {
  return env.DB.prepare("SELECT id, display_name, role, access_status, active FROM timer_members WHERE clerk_instance = ? AND clerk_user_id = ?")
    .bind(clerkInstance(env), clerkUserId)
    .first<{ id: string; display_name: string; role: "head_coach" | "coach"; access_status: AccessStatus; active: number }>();
}
