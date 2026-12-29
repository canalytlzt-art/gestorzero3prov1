import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { parseCookies, sha256Hex } from "./access";

/**
 * Link fixo de exibição por sala (Tela da TV).
 *
 * - O link é `/tv?sala=<id>#tv=<versão>.<assinatura>`. A assinatura é HMAC-SHA256(chave do servidor,
 *   "link|<sala>|<versão>"): o D1 não guarda segredo e o admin pode copiar o MESMO link de novo.
 *   O ID da sala não é credencial (sem a assinatura não abre nada).
 * - A TV troca o token (via POST, fora da URL) por um cookie HttpOnly próprio daquela sala
 *   (`z3_tvl_<hash curto da sala>`), então duas salas no mesmo navegador não se sobrescrevem.
 * - "Gerar novo link" sobe a versão: link e sessões antigas param na hora (HTTP) e os WebSockets
 *   abertos são fechados pelo Durable Object. "Desativar" bloqueia sem trocar o link.
 * - A sessão só lê o conteúdo público daquela sala (rotas /timer/display/*). É o único acesso da TV:
 *   o pareamento por código foi retirado em 28/12/2026.
 *
 * Chave: ZERO3_TV_LINK_KEY se existir; senão derivada (HKDF) de CLERK_SECRET_KEY com rótulo próprio.
 * Trocar qualquer uma delas invalida todos os links de TV (documentado no relatório).
 */
export const LINK_COOKIE_PREFIX = "z3_tvl_";
export const LINK_SESSION_TTL_SEC = 180 * 86_400;
/** Fechamento de WebSocket por link desativado/trocado (a TV não reconecta e mostra o aviso). */
export const LINK_REVOKED_CLOSE_CODE = 4410;

export type LinkProblem = "display_link_invalid" | "display_link_disabled";

interface LinkRow { room_id: string; version: number; active: number; created_at: string; updated_at: string; updated_by: string | null }
export interface DisplayLinkState { roomId: string; version: number; active: boolean; updatedAt: string }

const enc = new TextEncoder();
const keyCache = new WeakMap<object, Promise<CryptoKey>>();

function b64url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function linkKey(env: WorkerEnv): Promise<CryptoKey | null> {
  const material = env.ZERO3_TV_LINK_KEY || env.CLERK_SECRET_KEY;
  if (!material) return null;
  let cached = keyCache.get(env as object);
  if (!cached) {
    cached = (async () => {
      const base = await crypto.subtle.importKey("raw", enc.encode(material), "HKDF", false, ["deriveKey"]);
      return crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: enc.encode("zero3-pro-timer"), info: enc.encode("tv-display-link-v1") },
        base,
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign"],
      );
    })();
    keyCache.set(env as object, cached);
  }
  return cached;
}

async function mac(env: WorkerEnv, data: string): Promise<string | null> {
  const key = await linkKey(env);
  if (!key) return null;
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** Comparação em tempo constante (strings ASCII do mesmo formato). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Assinatura com a mesma chave dos links de TV; o rótulo do dado separa cada uso (ex.: "student-screen|<id>"). */
export async function signValue(env: WorkerEnv, data: string): Promise<string | null> {
  return mac(env, data);
}

/** Confere uma assinatura de signValue em tempo constante. */
export async function verifySignedValue(env: WorkerEnv, data: string, signature: string): Promise<boolean> {
  const expected = await mac(env, data);
  return !!expected && safeEqual(expected, signature);
}

export async function linkKeyAvailable(env: WorkerEnv): Promise<boolean> {
  return (await linkKey(env)) !== null;
}

// ---------------------------------------------------------------- estado no D1

export async function ensureDisplayLink(env: WorkerEnv, roomId: string, actorId: string | null): Promise<DisplayLinkState> {
  const ts = new Date().toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO timer_display_links (room_id, version, active, created_at, updated_at, updated_by) VALUES (?, 1, 1, ?, ?, ?)")
    .bind(roomId, ts, ts, actorId).run();
  return (await getDisplayLink(env, roomId))!;
}

export async function getDisplayLink(env: WorkerEnv, roomId: string): Promise<DisplayLinkState | null> {
  const row = await env.DB.prepare("SELECT room_id, version, active, created_at, updated_at, updated_by FROM timer_display_links WHERE room_id = ?").bind(roomId).first<LinkRow>();
  return row ? { roomId: row.room_id, version: row.version, active: row.active === 1, updatedAt: row.updated_at } : null;
}

export async function setDisplayLinkActive(env: WorkerEnv, roomId: string, active: boolean, actorId: string): Promise<DisplayLinkState> {
  await ensureDisplayLink(env, roomId, actorId);
  await env.DB.prepare("UPDATE timer_display_links SET active = ?, updated_at = ?, updated_by = ? WHERE room_id = ?").bind(active ? 1 : 0, new Date().toISOString(), actorId, roomId).run();
  return (await getDisplayLink(env, roomId))!;
}

export async function rotateDisplayLink(env: WorkerEnv, roomId: string, actorId: string): Promise<DisplayLinkState> {
  await ensureDisplayLink(env, roomId, actorId);
  await env.DB.prepare("UPDATE timer_display_links SET version = version + 1, updated_at = ?, updated_by = ? WHERE room_id = ?").bind(new Date().toISOString(), actorId, roomId).run();
  return (await getDisplayLink(env, roomId))!;
}

// ---------------------------------------------------------------- token do link

/** Token do fragmento (#tv=…). Nunca registrar em log. */
export async function linkToken(env: WorkerEnv, roomId: string, version: number): Promise<string | null> {
  const sig = await mac(env, `link|${roomId}|${version}`);
  return sig ? `${version}.${sig}` : null;
}

/** Caminho relativo do link (o admin monta a URL com a origem em que está). */
export async function linkPath(env: WorkerEnv, state: DisplayLinkState): Promise<string | null> {
  const token = await linkToken(env, state.roomId, state.version);
  return token ? `/tv?sala=${encodeURIComponent(state.roomId)}#tv=${token}` : null;
}

export async function verifyLinkToken(env: WorkerEnv, roomId: string, token: string): Promise<{ ok: true; version: number } | { ok: false; problem: LinkProblem }> {
  const m = /^(\d{1,9})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return { ok: false, problem: "display_link_invalid" };
  const version = Number(m[1]);
  const expected = await mac(env, `link|${roomId}|${version}`);
  if (!expected || !safeEqual(expected, m[2])) return { ok: false, problem: "display_link_invalid" };
  const state = await getDisplayLink(env, roomId);
  if (!state || state.version !== version) return { ok: false, problem: "display_link_invalid" };
  if (!state.active) return { ok: false, problem: "display_link_disabled" };
  return { ok: true, version };
}

// ---------------------------------------------------------------- sessão da TV (cookie por sala)

export async function linkCookieName(roomId: string): Promise<string> {
  return `${LINK_COOKIE_PREFIX}${(await sha256Hex(`room:${roomId}`)).slice(0, 16)}`;
}

/** Valor do cookie: <versão>.<id da tela>.<expira>.<assinatura>. A sala vem do nome do cookie + parâmetro. */
export async function issueLinkSession(env: WorkerEnv, roomId: string, version: number): Promise<{ name: string; value: string; screenId: string } | null> {
  const screenId = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const exp = Math.floor(Date.now() / 1000) + LINK_SESSION_TTL_SEC;
  const sig = await mac(env, `sess|${roomId}|${version}|${screenId}|${exp}`);
  if (!sig) return null;
  return { name: await linkCookieName(roomId), value: `${version}.${screenId}.${exp}.${sig}`, screenId };
}

export type LinkSessionResult =
  | { kind: "none" }
  | { kind: "ok"; actor: TimerActor; version: number }
  | { kind: "blocked"; problem: LinkProblem };

/**
 * Resolve a sessão de link para a sala pedida. "none" = não há cookie de link dessa sala
 * (o fluxo legado decide). "blocked" = havia sessão e ela não vale mais (nunca cai em outra sala).
 */
export async function resolveLinkSession(env: WorkerEnv, request: Request, roomId: string): Promise<LinkSessionResult> {
  const raw = parseCookies(request.headers.get("cookie"))[await linkCookieName(roomId)];
  if (!raw) return { kind: "none" };
  const m = /^(\d{1,9})\.([a-f0-9]{16})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!m) return { kind: "blocked", problem: "display_link_invalid" };
  const [, v, screenId, expStr, sig] = m;
  const expected = await mac(env, `sess|${roomId}|${v}|${screenId}|${expStr}`);
  if (!expected || !safeEqual(expected, sig) || Number(expStr) * 1000 < Date.now()) return { kind: "blocked", problem: "display_link_invalid" };
  const state = await getDisplayLink(env, roomId);
  if (!state || state.version !== Number(v)) return { kind: "blocked", problem: "display_link_invalid" };
  if (!state.active) return { kind: "blocked", problem: "display_link_disabled" };
  return {
    kind: "ok",
    version: state.version,
    // deviceId próprio da tela por link: alvos individuais de dispositivos pareados não viram transmissão geral.
    actor: { role: "display", userId: `link:${state.version}:${screenId}`, email: null, name: "TV por link", memberId: null, roomId, deviceId: `link:${screenId}` },
  };
}

/** Fecha os WebSockets de TV por link da sala (desativação ou novo link). Melhor esforço. */
export async function revokeLinkSockets(env: WorkerEnv, roomId: string, keepVersion: number | null): Promise<number> {
  if (!env.TIMER_ROOM) return 0;
  const stub = env.TIMER_ROOM.get(env.TIMER_ROOM.idFromName(roomId));
  try {
    const res = await stub.fetch(new Request("https://timer-room/revoke-links", {
      method: "POST",
      headers: { "x-z3-role": "admin", "x-z3-user": "system:revoke-links", "x-z3-name": "", "content-type": "application/json" },
      body: JSON.stringify({ keepVersion }),
    }));
    const data = (await res.json().catch(() => ({}))) as { closed?: number };
    return data.closed ?? 0;
  } catch {
    return 0;
  }
}
