import { type TimerPermission, type TimerRole, can } from "@workspace/timer-engine";
import { apiError } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import { usesClerkUserIds } from "../auth-mode";
import { memberByClerk } from "./registry";

/** Ator do Timer resolvido no backend (permissões nunca dependem do frontend). */
export interface TimerActor {
  role: TimerRole;
  userId: string;
  email: string | null;
  name: string | null;
  memberId: string | null;
  /** Apenas para TV: sala do link aberto. */
  roomId: string | null;
  deviceId: string | null;
}

const COOKIE_PATH = "/api/timer";

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key && !(key in out)) {
      try {
        out[key] = decodeURIComponent(value);
      } catch {
        out[key] = value;
      }
    }
  }
  return out;
}

/** Cookie HttpOnly restrito às rotas do Timer; Secure em HTTPS. */
export function buildCookie(name: string, value: string, request: Request, maxAgeSec: number): string {
  const secure = new URL(request.url).protocol === "https:";
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${COOKIE_PATH}`,
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function clearCookie(name: string, request: Request): string {
  return buildCookie(name, "", request, 0);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return [...data].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface MemberRow {
  id: string;
  display_name: string;
  role: "head_coach" | "coach";
}

/**
 * Resolve o perfil do Timer para um usuário Clerk já autenticado:
 * - allowlist administrativa existente → admin;
 * - e-mail verificado cadastrado e ativo em timer_members → head_coach/coach;
 * - caso contrário → sem acesso.
 */
export async function resolveTimerActor(env: WorkerEnv, auth: AuthContext): Promise<TimerActor | null> {
  if (auth.authorized) {
    return { role: "admin", userId: auth.userId, email: auth.email, name: auth.email?.split("@")[0] ?? null, memberId: null, roomId: null, deviceId: null };
  }
  let member: MemberRow | null;
  // Vínculo aprovado no Administrativo (instância Clerk + user_id). Bloqueado/excluído não entra,
  // e nenhum outro caminho (lista do Worker ou e-mail) contorna esse estado.
  const linked = await memberByClerk(env, auth.userId);
  if (linked) {
    if (linked.access_status !== "active" || linked.active !== 1) return null;
    return { role: linked.role, userId: auth.userId, email: auth.email, name: linked.display_name, memberId: linked.id, roomId: null, deviceId: null };
  }
  if (usesClerkUserIds(env)) {
    const links: unknown = JSON.parse(env.ZERO3_TIMER_MEMBER_IDS ?? "{}");
    if (!links || typeof links !== "object" || Array.isArray(links) ||
        !Object.hasOwn(links, auth.userId)) return null;
    const memberId = (links as Record<string, unknown>)[auth.userId];
    if (typeof memberId !== "string" || !memberId.trim()) return null;
    member = await env.DB.prepare(
      "SELECT id, display_name, role FROM timer_members WHERE id = ? AND active = 1 AND access_status = 'active'",
    ).bind(memberId).first<MemberRow>();
  } else {
    if (!auth.email) return null;
    member = await env.DB.prepare(
      "SELECT id, display_name, role FROM timer_members WHERE email = ? COLLATE NOCASE AND active = 1 AND access_status = 'active' AND clerk_user_id IS NULL",
    ).bind(auth.email).first<MemberRow>();
  }
  if (!member) return null;
  return { role: member.role, userId: auth.userId, email: auth.email, name: member.display_name, memberId: member.id, roomId: null, deviceId: null };
}

export function requirePermission(actor: TimerActor, permission: TimerPermission): Response | null {
  return can(actor.role, permission)
    ? null
    : apiError(403, "Seu perfil não tem permissão para esta ação do Timer.", "timer_forbidden");
}
