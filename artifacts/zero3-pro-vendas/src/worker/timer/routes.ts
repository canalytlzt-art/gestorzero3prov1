import {
  DATE_RE,
  TIME_RE,
  can,
  isValidDate,
  permissionsFor,
  pickRelevantClass,
  findClassConflicts,
  programContentSchema,
  publicProgramContent,
  staffImageChars,
  MAX_CONTENT_IMAGE_CHARS,
  type ProgramContent,
  zonedParts,
  addDays,
  CAMPAIGN_LOG_EVENTS,
  campaignInputSchema,
  avatarNoticeInputSchema,
  displayStatus,
  sanitizeNoticeText,
  targetsDevice,
} from "@workspace/timer-engine";
import { z } from "zod";
import { apiError, json, readJson } from "../http";
import type { AuthContext, WorkerEnv } from "../types";
import {
  DEVICE_COOKIE,
  PAIRING_COOKIE,
  type TimerActor,
  buildCookie,
  clearCookie,
  normalizePairingCode,
  pairingCode,
  parseCookies,
  randomToken,
  requirePermission,
  resolveDevice,
  resolveTimerActor,
  sha256Hex,
} from "./access";
import { INTERNAL_HEADERS } from "./room-do";
import { handleStudentRequest, routeStudentsStaff, saveStudent } from "./students";
import { buildBriefingPdf } from "./briefing";
import { type LinkProblem, ensureDisplayLink, getDisplayLink, issueLinkSession, LINK_SESSION_TTL_SEC, linkKeyAvailable, linkPath, resolveLinkSession, revokeLinkSockets, rotateDisplayLink, setDisplayLinkActive, verifyLinkToken } from "./display-links";
import { avatarLog, avatarNoticesEnabled, createAvatarNotice, createAvatarSend, displayedKeys, getAvatarNotice, listAvatarNotices, liveAvatarNotices, logAvatar, pendingAvatarSends, setAvatarNoticeStatus, updateAvatarNotice } from "./avatar-notices-store";
import { campaignLog, cancelCampaign, createCampaign, getCampaign, imageMagicOk, listCampaigns, logCampaign, playedKeys, updateCampaign } from "./campaigns-store";
import {
  approveAccessRequest,
  dismissAccessRequest,
  futureClassesOf,
  handleClerkWebhook,
  listAccessRequests,
  memberByClerk,
  registerSessionSignup,
  setMemberAccess,
} from "./registry";
import {
  SETTINGS_KEYS,
  type SettingsKey,
  activateProgram,
  addClassNote,
  setAttendance,
  applyClassOverride,
  audit,
  describeContentChange,
  listAudit,
  listClassNotes,
  mainProgramFor,
  cancelOrRemoveClass,
  changeRecurring,
  copyProgram,
  copyWeek,
  createAbsence,
  createGrade,
  dayOverview,
  deleteAbsence,
  endRecurring,
  listAbsences,
  previewGrade,
  moveClass,
  setMainProgram,
  createAdHocClass,
  createProgram,
  deleteTemplate,
  effectiveClassContent,
  ensureClass,
  getClass,
  getProgram,
  getRoom,
  getSettings,
  getTemplate,
  httpError,
  listClasses,
  listDevices,
  listMembers,
  listPrograms,
  listRooms,
  listSlots,
  listTemplates,
  newId,
  putSetting,
  saveTemplate,
  updateClass,
  updateProgram,
  upsertMember,
  upsertRoom,
  upsertSlot,
  visiblePrograms,
} from "./store";

const PAIRING_TTL_SEC = 10 * 60;
/** Códigos pendentes simultâneos (todas as origens) e por origem, dentro da validade de 10 min. */
export const PAIRING_MAX_ACTIVE = 20;
export const PAIRING_MAX_PER_ORIGIN = 5;
const DEVICE_COOKIE_TTL_SEC = 400 * 24 * 60 * 60;

async function body<S extends z.ZodTypeAny>(request: Request, schema: S): Promise<z.output<S>> {
  const parsed = schema.safeParse(await readJson(request));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // Mensagens próprias (em português) aparecem sozinhas; as padrão vêm com o campo.
    const custom = issue && !/^(Expected|Required|Invalid|String must|Array must|Number must)/.test(issue.message);
    throw httpError(400, custom ? issue.message : `Dados inválidos${issue ? `: ${issue.path.join(".") || "corpo"} — ${issue.message}` : "."}`, "invalid_request");
  }
  return parsed.data;
}

function range(url: URL): { from: string; to: string } {
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? from;
  if (!isValidDate(from) || !isValidDate(to) || to < from) throw httpError(400, "Período inválido.", "invalid_range");
  if (Date.parse(to) - Date.parse(from) > 62 * 86_400_000) throw httpError(400, "Período máximo de 62 dias.", "range_too_large");
  return { from, to };
}

/** Identidade estável usada pelo DO: e-mail verificado (vincula o coach designado da aula). */
function doUserId(actor: TimerActor): string {
  if (actor.role === "display") return actor.userId;
  return actor.email ? `email:${actor.email.toLowerCase()}` : `clerk:${actor.userId}`;
}

async function forwardToRoom(env: WorkerEnv, request: Request, roomId: string, actor: TimerActor, suffix: "ws" | "state" | "command"): Promise<Response> {
  if (!env.TIMER_ROOM) {
    return apiError(503, "Sessões ao vivo indisponíveis neste ambiente (Durable Object não configurado).", "timer_live_unavailable");
  }
  const room = await getRoom(env, roomId);
  if (!room || !room.active) return apiError(404, "Sala não encontrada.", "room_not_found");
  if (actor.role === "display" && actor.roomId !== roomId) return apiError(403, "Esta TV está vinculada a outra sala.", "device_room_mismatch");
  const headers = new Headers(request.headers);
  for (const key of Object.values(INTERNAL_HEADERS)) headers.delete(key);
  headers.set(INTERNAL_HEADERS.role, actor.role);
  headers.set(INTERNAL_HEADERS.user, doUserId(actor));
  headers.set(INTERNAL_HEADERS.name, encodeURIComponent(actor.name ?? ""));
  headers.set(INTERNAL_HEADERS.room, room.id);
  headers.set(INTERNAL_HEADERS.roomName, encodeURIComponent(room.name));
  headers.delete("cookie");
  const stub = env.TIMER_ROOM.get(env.TIMER_ROOM.idFromName(room.id));
  const init: RequestInit = { method: request.method, headers };
  if (suffix === "command") init.body = await request.text();
  return stub.fetch(new Request(`https://timer-room/${suffix}`, init));
}

// ============================================================== rotas públicas (TV)

/**
 * Rotas sem sessão Clerk: pareamento e leitura da TV (cookie HttpOnly do dispositivo).
 * Retorna null para deixar a requisição seguir o fluxo autenticado normal.
 */
export async function handleTimerPublicRequest(request: Request, env: WorkerEnv, path: string): Promise<Response | null> {
  const method = request.method;

  // Webhook do Clerk (assinatura Svix verificada; sem sessão).
  if (path === "/timer/webhooks/clerk" && method === "POST") return handleClerkWebhook(request, env);

  if (path === "/timer/pairing/start" && method === "POST") {
    const code = pairingCode();
    const secret = randomToken();
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    await env.DB.prepare("DELETE FROM timer_pairing_codes WHERE expires_at < ?").bind(nowIso).run();
    // Limite de tentativas: rota pública não pode encher o banco nem permitir varredura de códigos.
    const origin = request.headers.get("cf-connecting-ip") ?? "local";
    const originHash = await sha256Hex(`pair:${origin}`);
    const counts = await env.DB.prepare(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN origin_hash = ? THEN 1 ELSE 0 END) AS mine FROM timer_pairing_codes WHERE claimed_at IS NULL",
    ).bind(originHash).first<{ total: number; mine: number | null }>();
    if ((counts?.total ?? 0) >= PAIRING_MAX_ACTIVE || (counts?.mine ?? 0) >= PAIRING_MAX_PER_ORIGIN) {
      const response = apiError(429, "Muitos pedidos de pareamento. Aguarde alguns minutos e tente novamente.", "pairing_rate_limited");
      response.headers.set("retry-after", "120");
      return response;
    }
    await env.DB.prepare("INSERT INTO timer_pairing_codes (code, secret_hash, origin_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(code, await sha256Hex(secret), originHash, new Date(now + PAIRING_TTL_SEC * 1000).toISOString(), nowIso)
      .run();
    const response = json({ code, expiresAt: new Date(now + PAIRING_TTL_SEC * 1000).toISOString() }, 201);
    response.headers.append("set-cookie", buildCookie(PAIRING_COOKIE, secret, request, PAIRING_TTL_SEC));
    return response;
  }

  if (path === "/timer/pairing/status" && method === "GET") {
    const secret = parseCookies(request.headers.get("cookie"))[PAIRING_COOKIE];
    if (!secret) return apiError(404, "Nenhum pareamento em andamento.", "pairing_missing");
    const row = await env.DB.prepare("SELECT code, device_id, device_token, expires_at FROM timer_pairing_codes WHERE secret_hash = ?")
      .bind(await sha256Hex(secret)).first<{ code: string; device_id: string | null; device_token: string | null; expires_at: string }>();
    if (!row || Date.parse(row.expires_at) < Date.now()) return apiError(410, "Código expirado. Gere um novo código.", "pairing_expired");
    if (!row.device_id || !row.device_token) return json({ paired: false, code: row.code, expiresAt: row.expires_at });
    // Entrega o token uma única vez e apaga o registro temporário.
    await env.DB.prepare("DELETE FROM timer_pairing_codes WHERE code = ?").bind(row.code).run();
    const device = await env.DB.prepare("SELECT room_id FROM timer_devices WHERE id = ?").bind(row.device_id).first<{ room_id: string }>();
    const response = json({ paired: true, roomId: device?.room_id ?? null });
    response.headers.append("set-cookie", buildCookie(DEVICE_COOKIE, row.device_token, request, DEVICE_COOKIE_TTL_SEC));
    response.headers.append("set-cookie", clearCookie(PAIRING_COOKIE, request));
    return response;
  }

  // Tela da TV por link fixo: troca o token do fragmento por uma sessão só desta sala (cookie HttpOnly).
  if (path === "/timer/display/link-session" && method === "POST") {
    const input = await body(request, z.object({ room: z.string().min(1).max(64), token: z.string().min(1).max(80) }));
    if (!(await linkKeyAvailable(env))) return privateDisplay(apiError(503, "Links de TV indisponíveis neste ambiente.", "display_link_unavailable"));
    const room = await getRoom(env, input.room);
    const check = room && room.active ? await verifyLinkToken(env, room.id, input.token) : ({ ok: false, problem: "display_link_invalid" } as const);
    if (!check.ok) return linkBlocked(check.problem);
    const session = (await issueLinkSession(env, room!.id, check.version))!;
    const response = privateDisplay(json({ ok: true, roomId: room!.id, roomName: room!.name }));
    response.headers.append("set-cookie", buildCookie(session.name, session.value, request, LINK_SESSION_TTL_SEC));
    return response;
  }

  if (path.startsWith("/timer/display/")) {
    const roomParam = new URL(request.url).searchParams.get("room");
    if (roomParam) {
      // Sessão por link da sala pedida tem precedência sobre pareamento legado de outra sala.
      const link = await resolveLinkSession(env, request, roomParam);
      if (link.kind === "ok") return privateDisplay(await handleDisplay(request, env, path, link.actor, roomParam));
      if (link.kind === "blocked") return linkBlocked(link.problem);
    }
    const device = await resolveDevice(env, request);
    if (!device || !device.roomId) return null; // segue para o fluxo Clerk (usuário logado pode ver a TV)
    // Nunca cair silenciosamente em outra sala: TV pareada em X abrindo ?sala=Y não vê X.
    if (roomParam && roomParam !== device.roomId) return null;
    return handleDisplay(request, env, path, device, device.roomId);
  }
  return null;
}

/** Respostas de acesso da TV: sem cache, sem referrer, fora de indexação. */
function privateDisplay(response: Response): Response {
  if (response.status === 101) return response;
  const out = new Response(response.body, response);
  out.headers.set("cache-control", "no-store");
  out.headers.set("referrer-policy", "no-referrer");
  out.headers.set("x-robots-tag", "noindex, nofollow");
  return out;
}

function linkBlocked(problem: LinkProblem): Response {
  return privateDisplay(problem === "display_link_disabled"
    ? apiError(403, "Tela desativada pela administração.", problem)
    : apiError(403, "Link inválido ou substituído. Peça o link atual da sala.", problem));
}

async function handleDisplay(request: Request, env: WorkerEnv, path: string, actor: TimerActor, roomId: string): Promise<Response> {
  if (path === "/timer/display/ws" && request.method === "GET") return forwardToRoom(env, request, roomId, actor, "ws");
  if (path === "/timer/display/state" && request.method === "GET") return forwardToRoom(env, request, roomId, actor, "state");
  if (path === "/timer/display/today" && request.method === "GET") {
    const now = Date.now();
    const today = zonedParts(now).date;
    const room = await getRoom(env, roomId);
    const classes = (await listClasses(env, today, addDays(today, 1))).filter((c) => c.roomId === roomId && c.status !== "cancelled");
    const items = [];
    for (const cls of classes) {
      let content = null;
      if (cls.id) {
        const full = await getClass(env, cls.id);
        if (full) content = (await effectiveClassContent(env, full, { canSeeDrafts: false, publicOnly: true, nowMs: now })).content;
      } else {
        // Aula ainda não materializada: usa o treino PRINCIPAL publicado da data (versão pública).
        const main = await mainProgramFor(env, cls.date, true, now);
        if (main) content = publicProgramContent(main.content);
      }
      items.push({ ...cls, content });
    }
    const coaches = await listMembers(env);
    const settings = await getSettings(env);
    const relevant = pickRelevantClass(items.map((c) => ({ ...c, id: c.id ?? `${c.slotId}:${c.date}` })), now);
    return json({
      room,
      serverNow: now,
      today,
      classes: items.map((c) => ({ ...c, coachName: coaches.find((m) => m.id === c.coachId)?.displayName ?? null })),
      currentKey: relevant.current?.id ?? null,
      nextKey: relevant.next?.id ?? null,
      announcements: settings.announcements ?? null,
      institutional: settings.institutional ?? null,
    });
  }
  // V1.6: campanhas de imagem/vídeo do dia para esta sala + exibições já iniciadas (sem repetir).
  if (path === "/timer/display/campaigns" && request.method === "GET") {
    const now = Date.now();
    const today = zonedParts(now).date;
    const list = (await listCampaigns(env, today, today, true)).filter((c) => !c.cancelledAt && (!c.rooms.length || c.rooms.includes(roomId)));
    return json({ serverNow: now, roomId, campaigns: list, played: await playedKeys(env, roomId, list.map((c) => c.id)) });
  }
  if (path === "/timer/display/campaign-log" && request.method === "POST") {
    const input = await body(request, z.object({ campaignId: z.string().min(1).max(64), event: z.enum(CAMPAIGN_LOG_EVENTS), detail: z.string().max(300).nullable().optional() }));
    if (input.event === "test") {
      await logCampaign(env, { campaignId: "__test__", roomId, deviceId: actor.deviceId, event: "test", detail: input.detail ?? null });
      return json({ ok: true });
    }
    const c = await getCampaign(env, input.campaignId);
    if (!c || (c.rooms.length && !c.rooms.includes(roomId))) return apiError(404, "Campanha não encontrada para esta sala.", "campaign_not_found");
    await logCampaign(env, { campaignId: c.id, roomId, deviceId: actor.deviceId, event: input.event, detail: input.detail ?? null });
    return json({ ok: true });
  }
  // Avisos com avatares (flag): a TV lê só os avisos do seu destino; texto sempre sanitizado.
  if (path === "/timer/display/avatar-notices" && request.method === "GET") {
    if (!(await avatarNoticesEnabled(env))) return json({ enabled: false });
    const now = Date.now();
    const target = actor.deviceId ?? actor.userId;
    const sends = (await pendingAvatarSends(env, now)).filter((o) => targetsDevice(o.target!, roomId, actor.deviceId));
    const notices = (await liveAvatarNotices(env, zonedParts(now).date, [...new Set(sends.map((o) => o.noticeId))]))
      .filter((n) => targetsDevice(n, roomId, actor.deviceId) || sends.some((o) => o.noticeId === n.id))
      .map((n) => ({ id: n.id, title: n.title, text: sanitizeNoticeText(n.text), type: n.type, priority: n.priority, status: n.status, startDate: n.startDate, time: n.time, repeat: n.repeat, weekdays: n.weekdays, endDate: n.endDate, durationSec: n.durationSec, windows: n.windows, rooms: n.rooms, devices: n.devices, castMode: n.castMode, cast: n.cast, revision: n.revision, createdByName: null, createdAt: n.createdAt, updatedAt: n.updatedAt }));
    const displayed = await displayedKeys(env, target, new Date(now - 36 * 3600_000).toISOString());
    return json({ enabled: true, serverNow: now, roomId, target, notices, sends, displayed });
  }
  if (path === "/timer/display/avatar-log" && request.method === "POST") {
    // Só a TV pareada confirma "exibido"; usuário logado vendo a tela não gera registro.
    if (!actor.deviceId) return json({ ok: true, logged: false });
    const input = await body(request, z.object({ noticeId: z.string().min(1).max(64), occurrenceKey: z.string().min(1).max(64), event: z.enum(["displayed", "expired", "failed"]), detail: z.string().max(200).nullable().optional() }));
    const n = await getAvatarNotice(env, input.noticeId);
    const send = input.occurrenceKey.startsWith("now-") ? (await pendingAvatarSends(env, Date.now() - 15 * 60_000)).find((o) => o.occurrenceKey === input.occurrenceKey) ?? null : null;
    if (!n || !targetsDevice(send?.target ?? n, roomId, actor.deviceId)) return apiError(404, "Aviso não encontrado para esta TV.", "avatar_notice_not_found");
    const logged = await logAvatar(env, { noticeId: n.id, occurrenceKey: input.occurrenceKey, roomId, deviceId: actor.deviceId, target: actor.deviceId, event: input.event, actorKind: "device", actorName: null, detail: input.detail ?? null });
    return json({ ok: true, logged });
  }
  return apiError(404, "Rota não encontrada.", "route_not_found");
}

// ============================================================== rotas autenticadas (Clerk)

const memberInput = z.object({
  // Vazio só na edição de profissional vinculado ao Clerk sem e-mail (mantém o atual).
  email: z.string().trim().toLowerCase().max(200).refine((v) => v === "" || z.string().email().safeParse(v).success, "E-mail inválido"),
  displayName: z.string().trim().min(1).max(80),
  role: z.enum(["head_coach", "coach"]),
  active: z.boolean().default(true),
  modality: z.string().trim().max(60).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});
const roomInput = z.object({ name: z.string().trim().min(1).max(60), active: z.boolean().default(true) });
const slotInput = z.object({
  roomId: z.string().min(1).max(64),
  weekday: z.number().int().min(0).max(6),
  startTime: z.string().regex(TIME_RE),
  durationMin: z.number().int().min(5).max(240),
  title: z.string().trim().min(1).max(60),
  defaultCoachId: z.string().max(64).nullable().default(null),
  active: z.boolean().default(true),
  startDate: z.string().regex(DATE_RE).nullable().optional(),
  endDate: z.string().regex(DATE_RE).nullable().optional(),
  capacity: z.number().int().min(1).max(500).nullable().optional(),
});
const gradeInput = z.object({
  memberId: z.string().max(64).nullable(),
  title: z.string().trim().min(1, "Informe a modalidade.").max(60),
  roomId: z.string().min(1, "Selecione a sala.").max(64),
  startDate: z.string().regex(DATE_RE, "Data inicial inválida."),
  endDate: z.string().regex(DATE_RE, "Data final inválida.").nullable(),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, "Selecione ao menos um dia da semana.").max(7),
  times: z.array(z.string().regex(TIME_RE, "Horário inválido (use HH:MM).")).min(1, "Selecione ao menos um horário.").max(24),
  durationMin: z.number().int().min(5, "Duração mínima de 5 minutos.").max(240, "Duração máxima de 240 minutos."),
  capacity: z.number().int().min(1).max(500).nullable().optional(),
});
const moveInput = z.object({
  classId: z.string().max(64).nullable().optional(),
  slotId: z.string().max(64).nullable().optional(),
  date: z.string().regex(DATE_RE),
  toDate: z.string().regex(DATE_RE, "Data de destino inválida."),
  toStartTime: z.string().regex(TIME_RE).optional(),
  toRoomId: z.string().max(64).optional(),
  toDurationMin: z.number().int().min(5).max(240).optional(),
});
const classChangeInput = z.object({
  date: z.string().regex(DATE_RE),
  scope: z.enum(["this", "following", "all"]),
  change: z.object({
    startTime: z.string().regex(TIME_RE).optional(),
    durationMin: z.number().int().min(5).max(240).optional(),
    coachId: z.string().max(64).nullable().optional(),
    title: z.string().trim().min(1).max(60).optional(),
    capacity: z.number().int().min(1).max(500).nullable().optional(),
  }),
});
const absenceInput = z.object({
  memberId: z.string().min(1).max(64),
  startDate: z.string().regex(DATE_RE),
  endDate: z.string().regex(DATE_RE),
  reason: z.enum(["ferias", "afastamento", "outro"]).default("ferias"),
  substituteMemberId: z.string().max(64).nullable().default(null),
  notes: z.string().max(400).nullable().default(null),
});
const programCreate = z.object({ date: z.string().regex(DATE_RE), title: z.string().trim().min(1).max(80), content: programContentSchema });
const programPatch = z.object({
  expectedRevision: z.number().int().min(1),
  date: z.string().regex(DATE_RE).optional(),
  title: z.string().trim().min(1).max(80).optional(),
  content: programContentSchema.optional(),
});
const publishInput = z.object({ expectedRevision: z.number().int().min(1), publishAt: z.string().datetime().nullable().default(null) });
const classPatch = z.object({
  expectedRevision: z.number().int().min(1),
  title: z.string().trim().min(1).max(60).optional(),
  startTime: z.string().regex(TIME_RE).optional(),
  durationMin: z.number().int().min(5).max(240).optional(),
  coachId: z.string().max(64).nullable().optional(),
  programId: z.string().max(64).nullable().optional(),
  override: programContentSchema.nullable().optional(),
  status: z.enum(["scheduled", "cancelled"]).optional(),
  capacity: z.number().int().min(1).max(500).nullable().optional(),
  enrolledCount: z.number().int().min(0).max(5000).nullable().optional(),
});
const templateInput = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().max(40).default("wod"),
  description: z.string().max(600).default(""),
  content: programContentSchema,
  favorite: z.boolean().default(false),
  kind: z.enum(["workout", "quick_timer"]).default("workout"),
});

/** Anexos das informações ao profissional têm limite por registro (D1). */
function imagesTooBig(content: ProgramContent | null | undefined): Response | null {
  if (!content) return null;
  return staffImageChars(content) > MAX_CONTENT_IMAGE_CHARS
    ? apiError(413, "Os anexos ultrapassam o limite desta programação. Use imagens menores ou links.", "timer_attachments_too_large")
    : null;
}

export async function handleTimerRequest(request: Request, env: WorkerEnv, auth: AuthContext, path: string): Promise<Response | null> {
  if (path !== "/timer" && !path.startsWith("/timer/")) return null;
  const actor = await resolveTimerActor(env, auth);
  if (!actor) {
    // Aluno (cadastrado pelo e-mail no Gestor): só as rotas do app do aluno.
    const studentResponse = await handleStudentRequest(request, env, auth, path);
    if (studentResponse) return studentResponse;
    const linked = await memberByClerk(env, auth.userId);
    if (linked?.access_status === "blocked") return apiError(403, "Seu acesso ao Timer está bloqueado. Fale com o administrador.", "timer_access_blocked");
    if (linked?.access_status === "deleted") return apiError(403, "Seu acesso ao Timer foi encerrado.", "timer_access_deleted");
    // Primeira sessão sem vínculo: registra (ou mantém) a pendência para o administrador aprovar.
    await registerSessionSignup(env, auth);
    return apiError(403, "Cadastro recebido. Aguarde o administrador aprovar o seu acesso ao Timer.", "timer_access_pending");
  }
  return routeTimer(request, env, actor, path);
}

/** Salas em que o coach tem aula atribuída de ontem em diante (aula avulsa/materializada ou grade ativa). */
async function coachRoomIds(env: WorkerEnv, memberId: string | null): Promise<Set<string>> {
  if (!memberId) return new Set();
  const since = addDays(zonedParts(Date.now()).date, -1);
  const { results = [] } = await env.DB.prepare(
    `SELECT room_id FROM timer_class_instances WHERE coach_id = ? AND class_date >= ? AND status != 'cancelled'
     UNION SELECT room_id FROM timer_class_slots WHERE default_coach_id = ? AND active = 1 AND (end_date IS NULL OR end_date >= ?)`,
  ).bind(memberId, since, memberId, since).all<{ room_id: string }>();
  return new Set(results.map((r) => r.room_id));
}

/** Separado para testes (ator injetado). */
export async function routeTimer(request: Request, env: WorkerEnv, actor: TimerActor, path: string): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method;
  const seg = path.split("/").filter(Boolean); // ["timer", ...]
  const deny = (permission: Parameters<typeof requirePermission>[1]) => requirePermission(actor, permission);

  // Guarda global: só perfis com timer.view usam as rotas do Timer (a TV usa apenas /timer/display/*).
  if (!can(actor.role, "timer.view")) {
    return apiError(403, "Seu perfil não tem permissão para esta ação do Timer.", "timer_forbidden");
  }

  const studentsResponse = await routeStudentsStaff(request, env, actor, path, () => deny("students.manage"));
  if (studentsResponse) return studentsResponse;

  if (path === "/timer/me" && method === "GET") {
    const rooms = (await listRooms(env)).filter((r) => r.active);
    // Salas cuja TV o perfil pode controlar: coach só a(s) da aula dele hoje.
    let controlRooms = rooms;
    if (actor.role === "coach") {
      const mine = await coachRoomIds(env, actor.memberId);
      controlRooms = rooms.filter((r) => mine.has(r.id));
    }
    return json({ role: actor.role, name: actor.name, memberId: actor.memberId, email: actor.email, permissions: permissionsFor(actor.role), rooms, controlRooms });
  }

  if (path === "/timer/classes/move" && method === "POST") {
    const denied = deny("class.assign");
    if (denied) return denied;
    const input = await body(request, moveInput);
    if (!input.classId && !input.slotId) return apiError(400, "Informe a aula.", "invalid_request");
    const moved = await moveClass(env, { classId: input.classId, slotId: input.slotId, date: input.date }, { date: input.toDate, startTime: input.toStartTime, roomId: input.toRoomId, durationMin: input.toDurationMin });
    await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: moved.to.roomId, classDate: input.date, classIds: [moved.from.id!, moved.to.id!], action: "class.move", summary: `Aula remarcada de ${input.date} ${moved.from.startTime} para ${moved.to.date} ${moved.to.startTime}`, before: { date: input.date, startTime: moved.from.startTime }, after: { date: moved.to.date, startTime: moved.to.startTime } });
    return json(moved);
  }
  if (path === "/timer/conflicts" && method === "GET") {
    const { from, to } = range(url);
    const classes = await listClasses(env, from, to);
    return json(findClassConflicts(classes.map((c) => ({ ...c, key: c.id ?? `${c.slotId}:${c.date}` }))));
  }

  // ---- membros
  if (path === "/timer/members") {
    if (method === "GET") {
      // Todos os perfis veem nomes (para a agenda); e-mails só para quem gerencia profissionais.
      const members = await listMembers(env);
      return json(can(actor.role, "members.manage") ? members : members.filter((m) => m.active).map((m) => ({ ...m, email: "" })));
    }
    if (method === "POST") {
      const denied = deny("members.manage");
      if (denied) return denied;
      const input = await body(request, memberInput);
      if (!input.email) return apiError(400, "Informe o e-mail do profissional.", "invalid_request");
      return json(await upsertMember(env, input, actor.userId), 201);
    }
  }
  if (seg[1] === "members" && seg[2] && method === "PATCH" && seg.length === 3) {
    return deny("members.manage") ?? json(await upsertMember(env, { id: seg[2], ...(await body(request, memberInput)) }, actor.userId));
  }

  // ---- cadastro pelo Clerk: aprovação, bloqueio e exclusão (somente administrador)
  if (path === "/timer/access-requests" && method === "GET") {
    const status = url.searchParams.get("status");
    return deny("members.manage") ?? json(await listAccessRequests(env, status === "all" || status === "approved" || status === "dismissed" ? status : "pending"));
  }
  if (seg[1] === "access-requests" && seg[2] && seg.length === 4 && method === "POST") {
    const denied = deny("members.manage");
    if (denied) return denied;
    if (seg[3] === "approve") {
      const input = await body(request, z.object({ role: z.enum(["coach", "head_coach", "student"]), displayName: z.string().trim().max(80).nullable().optional() }));
      if (input.role === "student") {
        // Cadastro pendente aprovado como aluno: vira aluno pelo e-mail verificado da conta.
        const req = (await listAccessRequests(env, "pending")).find((r) => r.clerkUserId === seg[2]);
        if (!req?.email) return apiError(400, "Este cadastro não tem e-mail verificado. Cadastre o aluno pelo e-mail em Alunos.", "student_email_required");
        const student = await saveStudent(env, { displayName: (input.displayName ?? "").trim() || req.fullName || req.username || req.email.split("@")[0]!, email: req.email, active: true, groupIds: [] }, actor.userId);
        await dismissAccessRequest(env, seg[2], actor.userId);
        await audit(env, { actorId: actor.userId, actorName: actor.name, action: "student.approve", summary: `Cadastro aprovado como aluno: ${student.displayName}`, after: { id: student.id } });
        return json({ memberId: student.id, displayName: student.displayName, role: "student" });
      }
      const result = await approveAccessRequest(env, seg[2], { ...input, role: input.role }, actor.userId);
      await audit(env, { actorId: actor.userId, actorName: actor.name, action: "member.approve", summary: `Acesso aprovado: ${result.displayName} (${input.role === "head_coach" ? "Head Coach" : "Coach"})`, after: result });
      return json(result);
    }
    if (seg[3] === "dismiss") return json({ dismissed: await dismissAccessRequest(env, seg[2], actor.userId) });
  }
  if (seg[1] === "members" && seg[2] && seg[3] === "access" && seg.length === 4 && method === "POST") {
    const denied = deny("members.manage");
    if (denied) return denied;
    const input = await body(request, z.object({ status: z.enum(["active", "blocked", "deleted"]), confirm: z.string().optional() }));
    if (input.status === "deleted" && input.confirm !== "EXCLUIR") return apiError(400, "Confirme a exclusão digitando EXCLUIR.", "confirmation_required");
    const result = await setMemberAccess(env, seg[2], input.status, actor.userId);
    await audit(env, { actorId: actor.userId, actorName: actor.name, action: `member.${input.status === "active" ? "unblock" : input.status === "blocked" ? "block" : "delete"}`, summary: `Profissional ${input.status === "active" ? "desbloqueado" : input.status === "blocked" ? "bloqueado" : "excluído"}`, before: { memberId: seg[2] }, after: { status: input.status } });
    return json(result);
  }
  if (seg[1] === "members" && seg[2] && seg[3] === "future-classes" && seg.length === 4 && method === "GET") {
    return deny("class.assign") ?? json(await futureClassesOf(env, seg[2]));
  }

  // ---- salas e dispositivos
  if (path === "/timer/rooms") {
    if (method === "GET") return json(await listRooms(env));
    if (method === "POST") {
      const denied = deny("rooms.manage");
      if (denied) return denied;
      const created = await upsertRoom(env, await body(request, roomInput));
      // Toda sala nova já nasce com a Tela da TV (link fixo pelo ID permanente).
      await ensureDisplayLink(env, created.id, actor.userId);
      return json(created, 201);
    }
  }
  if (seg[1] === "rooms" && seg[2] && seg.length === 3 && method === "PATCH") {
    return deny("rooms.manage") ?? json(await upsertRoom(env, { id: seg[2], ...(await body(request, roomInput)) }));
  }
  // ---- Tela da TV por link fixo (Administrativo → Salas). Somente rooms.manage, validado aqui.
  if (seg[1] === "rooms" && seg[2] && seg[3] === "display-link") {
    const denied = deny("rooms.manage");
    if (denied) return denied;
    const room = await getRoom(env, seg[2]);
    if (!room) return apiError(404, "Sala não encontrada.", "room_not_found");
    if (!(await linkKeyAvailable(env))) return apiError(503, "Links de TV indisponíveis neste ambiente (chave do servidor ausente).", "display_link_unavailable");
    const view = async (state: Awaited<ReturnType<typeof ensureDisplayLink>>) => {
      const res = json({ roomId: room.id, roomName: room.name, active: state.active, version: state.version, updatedAt: state.updatedAt, path: await linkPath(env, state) });
      res.headers.set("cache-control", "no-store");
      res.headers.set("referrer-policy", "no-referrer");
      return res;
    };
    if (seg.length === 4 && method === "GET") return view(await ensureDisplayLink(env, room.id, actor.userId));
    if (seg[4] === "active" && method === "POST") {
      const input = await body(request, z.object({ active: z.boolean() }));
      const state = await setDisplayLinkActive(env, room.id, input.active, actor.userId);
      const closed = input.active ? 0 : await revokeLinkSockets(env, room.id, null);
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: room.id, classDate: null, classIds: [], action: input.active ? "display_link.enable" : "display_link.disable", summary: `Tela da TV da sala "${room.name}" ${input.active ? "ativada" : `desativada (${closed} TV(s) por link desconectada(s))`}` });
      return view(state);
    }
    if (seg[4] === "rotate" && method === "POST") {
      const state = await rotateDisplayLink(env, room.id, actor.userId);
      const closed = await revokeLinkSockets(env, room.id, state.version);
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: room.id, classDate: null, classIds: [], action: "display_link.rotate", summary: `Novo link da Tela da TV da sala "${room.name}" (versão ${state.version}); link anterior invalidado, ${closed} TV(s) desconectada(s)` });
      return view(state);
    }
    return apiError(404, "Rota não encontrada.", "route_not_found");
  }
  if (seg[1] === "rooms" && seg[2] && seg.length === 4 && ["ws", "state", "command"].includes(seg[3])) {
    const denied = deny("session.control");
    if (denied) return denied;
    // Coach controla só a TV da(s) sala(s) onde tem aula atribuída (grade ou aula avulsa).
    if (actor.role === "coach" && !(await coachRoomIds(env, actor.memberId)).has(seg[2])) {
      return apiError(403, "Você só controla a TV da sala das suas aulas.", "timer_room_not_assigned");
    }
    if (seg[3] === "ws" && method === "GET") return forwardToRoom(env, request, seg[2], actor, "ws");
    if (seg[3] === "state" && method === "GET") return forwardToRoom(env, request, seg[2], actor, "state");
    if (seg[3] === "command" && method === "POST") return forwardToRoom(env, request, seg[2], actor, "command");
  }
  if (path === "/timer/devices" && method === "GET") return deny("rooms.manage") ?? json(await listDevices(env));
  if (seg[1] === "devices" && seg[2] && method === "DELETE") {
    const denied = deny("rooms.manage");
    if (denied) return denied;
    await env.DB.prepare("UPDATE timer_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(new Date().toISOString(), seg[2]).run();
    return json({ revoked: true });
  }
  if (path === "/timer/pairing/claim" && method === "POST") {
    const denied = deny("rooms.manage");
    if (denied) return denied;
    const input = await body(request, z.object({ code: z.string(), roomId: z.string().min(1).max(64), name: z.string().trim().min(1).max(60) }));
    const code = normalizePairingCode(input.code);
    if (!code) return apiError(400, "Código inválido.", "pairing_invalid");
    const room = await getRoom(env, input.roomId);
    if (!room) return apiError(404, "Sala não encontrada.", "room_not_found");
    const row = await env.DB.prepare("SELECT code, device_id, expires_at FROM timer_pairing_codes WHERE code = ?").bind(code).first<{ code: string; device_id: string | null; expires_at: string }>();
    if (!row || Date.parse(row.expires_at) < Date.now()) return apiError(410, "Código expirado ou inexistente.", "pairing_expired");
    if (row.device_id) return apiError(409, "Este código já foi utilizado.", "pairing_used");
    const token = randomToken();
    const deviceId = newId();
    const ts = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO timer_devices (id, room_id, name, token_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(deviceId, room.id, input.name, await sha256Hex(token), actor.userId, ts),
      env.DB.prepare("UPDATE timer_pairing_codes SET device_id = ?, device_token = ?, claimed_at = ? WHERE code = ? AND device_id IS NULL")
        .bind(deviceId, token, ts, code),
    ]);
    return json({ deviceId, roomId: room.id, name: input.name }, 201);
  }

  // ---- TV aberta por usuário logado (qualquer perfil do Timer pode visualizar)
  if (path.startsWith("/timer/display/")) {
    const roomId = url.searchParams.get("room") ?? (await listRooms(env)).find((r) => r.active)?.id;
    if (!roomId) return apiError(404, "Nenhuma sala cadastrada.", "room_not_found");
    const viewer: TimerActor = { ...actor, role: "display", userId: `viewer:${actor.userId}`, roomId };
    return handleDisplay(request, env, path, viewer, roomId);
  }

  // ---- grade semanal
  if (path === "/timer/slots") {
    if (method === "GET") return json(await listSlots(env));
    if (method === "POST") return deny("class.assign") ?? json(await upsertSlot(env, await body(request, slotInput)), 201);
  }
  if (seg[1] === "slots" && seg[2] && seg.length === 3 && method === "PATCH") {
    return deny("class.assign") ?? json(await upsertSlot(env, { id: seg[2], ...(await body(request, slotInput)) }));
  }

  // ---- programação diária
  const canDrafts = can(actor.role, "timer.view_drafts");
  if (path === "/timer/programs") {
    if (method === "GET") {
      const { from, to } = range(url);
      return json(visiblePrograms(await listPrograms(env, from, to), canDrafts));
    }
    if (method === "POST") {
      const denied = deny("program.edit");
      if (denied) return denied;
      const input = await body(request, programCreate);
      return imagesTooBig(input.content) ?? json(await createProgram(env, input, actor.userId), 201);
    }
  }
  if (path === "/timer/programs/copy" && method === "POST") {
    const denied = deny("program.edit");
    if (denied) return denied;
    const input = await body(request, z.object({ programId: z.string().min(1), toDate: z.string().regex(DATE_RE), blockIds: z.array(z.string()).max(40).optional() }));
    return json(await copyProgram(env, input.programId, input.toDate, actor.userId, input.blockIds), 201);
  }
  if (path === "/timer/programs/copy-week" && method === "POST") {
    const denied = deny("program.edit");
    if (denied) return denied;
    const input = await body(request, z.object({ fromWeekStart: z.string().regex(DATE_RE), toWeekStart: z.string().regex(DATE_RE) }));
    return json(await copyWeek(env, input.fromWeekStart, input.toWeekStart, actor.userId), 201);
  }
  if (seg[1] === "programs" && seg[2] && seg.length === 3) {
    const program = await getProgram(env, seg[2]);
    if (!program || (!canDrafts && visiblePrograms([program], false).length === 0)) return apiError(404, "Programação não encontrada.", "program_not_found");
    if (method === "GET") return json(program);
    if (method === "PATCH") {
      const denied = deny("program.edit");
      if (denied) return denied;
      const input = await body(request, programPatch);
      return imagesTooBig(input.content) ?? json(await updateProgram(env, program.id, input.expectedRevision, input, actor.userId));
    }
  }
  if (seg[1] === "programs" && seg[2] && (seg[3] === "publish" || seg[3] === "unpublish") && method === "POST") {
    const denied = deny("program.publish");
    if (denied) return denied;
    const input = await body(request, publishInput);
    const status = seg[3] === "publish" ? "published" : "draft";
    return json(await updateProgram(env, seg[2], input.expectedRevision, { status, publishAt: status === "published" ? input.publishAt : null }, actor.userId));
  }
  if (seg[1] === "programs" && seg[2] && seg[3] === "archive" && method === "POST") {
    const denied = deny("program.edit");
    if (denied) return denied;
    const input = await body(request, z.object({ expectedRevision: z.number().int().min(1) }));
    return json(await updateProgram(env, seg[2], input.expectedRevision, { status: "archived" }, actor.userId));
  }

  // ---- aulas
  if (path === "/timer/classes") {
    if (method === "GET") {
      const { from, to } = range(url);
      const classes = await listClasses(env, from, to);
      // Coach vê só a própria programação (as aulas em que é o professor).
      return json(actor.role === "coach" ? classes.filter((c) => c.coachId === actor.memberId) : classes);
    }
    if (method === "POST") {
      const denied = deny("class.assign");
      if (denied) return denied;
      const input = await body(request, z.object({
        date: z.string().regex(DATE_RE), roomId: z.string().min(1), startTime: z.string().regex(TIME_RE),
        durationMin: z.number().int().min(5).max(240), title: z.string().trim().min(1).max(60),
        coachId: z.string().nullable().default(null), programId: z.string().nullable().default(null),
      }));
      return json(await createAdHocClass(env, input), 201);
    }
  }
  if (path === "/timer/classes/ensure" && method === "POST") {
    const denied = deny("timer.view");
    if (denied) return denied;
    const input = await body(request, z.object({ slotId: z.string().min(1).max(64), date: z.string().regex(DATE_RE) }));
    return json(await ensureClass(env, input.slotId, input.date));
  }
  if (seg[1] === "classes" && seg[2] && seg[2] !== "apply-override" && seg.length === 3) {
    const cls = await getClass(env, seg[2]);
    if (!cls) return apiError(404, "Aula não encontrada.", "class_not_found");
    if (method === "GET") {
      const effective = await effectiveClassContent(env, cls, { canSeeDrafts: canDrafts, publicOnly: false });
      return json({ class: cls, content: effective.content, source: effective.source, program: effective.program ? { id: effective.program.id, title: effective.program.title, status: effective.program.status, revision: effective.program.revision } : null });
    }
    if (method === "PATCH") {
      const input = await body(request, classPatch);
      const isOwn = actor.memberId !== null && cls.coachId === actor.memberId;
      const assigning = input.coachId !== undefined || input.programId !== undefined || input.status !== undefined || input.startTime !== undefined || input.durationMin !== undefined || input.title !== undefined || input.capacity !== undefined;
      // Inscritos/confirmados: informado manualmente pelo coach da aula ou por quem gerencia a grade.
      if (input.enrolledCount !== undefined && !isOwn && !can(actor.role, "class.assign")) {
        return apiError(403, "Somente o coach da aula ou a gestão pode informar inscritos.", "timer_forbidden");
      }
      if (assigning) {
        const denied = deny("class.assign");
        if (denied) return denied;
      }
      if (input.override !== undefined && !can(actor.role, "class.edit_any") && !(isOwn && can(actor.role, "class.edit_own"))) {
        return apiError(403, "Você só pode adaptar as suas próprias aulas.", "timer_forbidden");
      }
      const big = imagesTooBig(input.override);
      if (big) return big;
      const before = input.override !== undefined ? (await effectiveClassContent(env, cls, { canSeeDrafts: true, publicOnly: false })).content : null;
      const updated = await updateClass(env, cls.id!, input.expectedRevision, input, { id: actor.userId, name: actor.name });
      const fields = (["title", "startTime", "durationMin", "coachId", "programId", "status", "capacity", "enrolledCount"] as const).filter((k) => input[k] !== undefined && input[k] !== (cls as unknown as Record<string, unknown>)[k]);
      if (fields.length || input.override !== undefined) {
        await audit(env, {
          actorId: actor.userId, actorName: actor.name, roomId: cls.roomId, classDate: cls.date, classIds: [cls.id!],
          action: input.override !== undefined ? "class.steps" : "class.edit",
          summary: input.override !== undefined
            ? `${cls.startTime}: ${input.override === null ? "voltou ao treino do dia" : describeContentChange(before, input.override)}`
            : `${cls.startTime}: ${fields.join(", ")} alterado(s)`,
          before: Object.fromEntries(fields.map((k) => [k, (cls as unknown as Record<string, unknown>)[k] ?? null])),
          after: Object.fromEntries(fields.map((k) => [k, input[k] ?? null])),
        });
      }
      return json(updated);
    }
  }

  // ---- V1.4: ativação de treino, cancelamento/exclusão de aula
  if (seg[1] === "classes" && seg[2] && seg[3] === "activate" && method === "POST") {
    const cls = await getClass(env, seg[2]);
    if (!cls) return apiError(404, "Aula não encontrada.", "class_not_found");
    const input = await body(request, z.object({ programId: z.string().max(64).nullable(), scope: z.enum(["class", "room"]), force: z.boolean().default(false) }));
    const isOwn = actor.memberId !== null && cls.coachId === actor.memberId;
    // O coach ativa uma alternativa só na própria aula; sala inteira exige gestão da grade.
    if (input.scope === "room" || !isOwn) {
      const denied = deny("class.assign");
      if (denied) return denied;
    }
    if (input.programId && !canDrafts) {
      const program = await getProgram(env, input.programId);
      if (!program || visiblePrograms([program], false).length === 0) return apiError(403, "Somente treinos publicados podem ser ativados pelo coach.", "program_not_published");
    }
    const activated = await activateProgram(env, cls.id!, input.programId, input.scope, input.force);
    await audit(env, {
      actorId: actor.userId, actorName: actor.name, roomId: cls.roomId, classDate: cls.date, classIds: activated.map((c) => c.id!).filter(Boolean),
      action: "class.activate", summary: `${input.programId ? "Treino ativado" : "Voltou ao treino padrão"} (${input.scope === "room" ? "sala no dia" : `somente ${cls.startTime}`})${input.force ? " — sessão em andamento" : ""}`,
      before: { programId: cls.programId }, after: { programId: input.programId },
    });
    return json(activated);
  }
  if (seg[1] === "classes" && seg[2] && ["cancel", "remove", "restore"].includes(seg[3] ?? "") && method === "POST") {
    const denied = deny("class.assign");
    if (denied) return denied;
    const before = await getClass(env, seg[2]);
    const result = await cancelOrRemoveClass(env, seg[2], seg[3] as "cancel" | "remove" | "restore");
    if (before) {
      const label = { cancel: "cancelada", remove: "excluída neste dia", restore: "restaurada" }[seg[3] as "cancel" | "remove" | "restore"];
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: before.roomId, classDate: before.date, classIds: [before.id!], action: `class.${seg[3]}`, summary: `${before.startTime} · ${before.title}: ${label}`, before: { status: before.status }, after: { status: result.status } });
    }
    return json(result);
  }
  if (seg[1] === "programs" && seg[2] && seg[3] === "make-main" && method === "POST") {
    const denied = deny("program.edit");
    if (denied) return denied;
    return json(await setMainProgram(env, seg[2], actor.userId));
  }

  // ---- V1.5: edição de etapas por horários, observações e auditoria
  if (path === "/timer/classes/apply-override" && method === "POST") {
    if (!can(actor.role, "class.edit_any") && !can(actor.role, "class.edit_own")) return apiError(403, "Sem permissão para editar etapas.", "timer_forbidden");
    const input = await body(request, z.object({
      date: z.string().regex(DATE_RE),
      targets: z.array(z.object({ classId: z.string().max(64).nullable().optional(), slotId: z.string().max(64).nullable().optional() })).min(1).max(30),
      content: programContentSchema,
    }));
    const big = imagesTooBig(input.content);
    if (big) return big;
    return json(await applyClassOverride(env, input, { userId: actor.userId, name: actor.name, memberId: actor.memberId, canEditAny: can(actor.role, "class.edit_any"), canEditOwn: can(actor.role, "class.edit_own") }));
  }
  if (seg[1] === "classes" && seg[2] && seg[3] === "notes") {
    // Observações: privadas da equipe (a TV não tem acesso a nenhuma rota autenticada).
    if (!can(actor.role, "session.control") && !can(actor.role, "class.edit_own")) return apiError(403, "Sem permissão para observações de aula.", "timer_forbidden");
    const cls = await getClass(env, seg[2]);
    if (!cls) return apiError(404, "Aula não encontrada.", "class_not_found");
    if (method === "GET") return json(await listClassNotes(env, cls.id!));
    if (method === "POST") {
      const input = await body(request, z.object({ text: z.string().trim().min(1).max(2000), kind: z.enum(["tecnica", "operacional"]).default("operacional") }));
      return json(await addClassNote(env, cls.id!, input.text, { id: actor.userId, name: actor.name }, input.kind), 201);
    }
  }
  if (seg[1] === "classes" && seg[2] && seg[3] === "attendance" && method === "PUT") {
    // V1.6: presentes confirmados da ocorrência — coach da aula ou gestão da grade.
    const cls = await getClass(env, seg[2]);
    if (!cls) return apiError(404, "Aula não encontrada.", "class_not_found");
    const isOwn = actor.memberId !== null && cls.coachId === actor.memberId;
    if (!isOwn && !can(actor.role, "class.assign")) return apiError(403, "Somente o coach da aula ou a gestão pode informar presentes.", "timer_forbidden");
    if (cls.status === "cancelled") return apiError(409, "Aula cancelada não recebe presença.", "class_cancelled");
    const input = await body(request, z.object({ presentCount: z.number().int().min(0).max(5000).nullable(), expectedRev: z.number().int().min(0) }));
    const out = await setAttendance(env, cls.id!, input.expectedRev, input.presentCount, { id: actor.userId, name: actor.name });
    if (!out.ok) {
      return json({ error: "Outra pessoa registrou a presença desta aula antes. Confira o valor atual antes de salvar.", code: "attendance_conflict", current: out.current }, 409);
    }
    await audit(env, {
      actorId: actor.userId, actorName: actor.name, roomId: cls.roomId, classDate: cls.date, classIds: [cls.id!],
      action: "class.attendance",
      summary: `${cls.startTime}: presentes ${cls.presentCount ?? "não informado"} → ${input.presentCount ?? "não informado"}`,
      before: { presentCount: cls.presentCount ?? null }, after: { presentCount: input.presentCount },
    });
    return json(out.class);
  }
  if (path === "/timer/audit" && method === "GET") {
    const classId = url.searchParams.get("classId");
    if (classId) {
      if (!can(actor.role, "session.control") && !can(actor.role, "class.assign")) return apiError(403, "Sem permissão.", "timer_forbidden");
      return json(await listAudit(env, { classId }));
    }
    const denied = deny("class.assign");
    if (denied) return denied;
    const date = url.searchParams.get("date") ?? zonedParts(Date.now()).date;
    if (!isValidDate(date)) return apiError(400, "Data inválida.", "invalid_date");
    return json(await listAudit(env, { date }));
  }

  // ---- V1.4: visão geral, professores e grade
  // ---- V1.6: campanhas na TV (Administrativo → TV → Avisos)
  if (path === "/timer/campaigns" || (seg[1] === "campaigns" && seg[2])) {
    const denied = deny("settings.manage");
    if (denied) return denied;
    const checkImage = (input: { kind: string; imageDataUrl: string | null }) =>
      input.kind === "image" && input.imageDataUrl && !imageMagicOk(input.imageDataUrl) ? apiError(400, "O arquivo não é uma imagem JPG, PNG ou WebP válida.", "invalid_image") : null;
    if (path === "/timer/campaigns" && method === "GET") {
      const from = url.searchParams.get("from") ?? zonedParts(Date.now()).date;
      const to = url.searchParams.get("to") ?? addDays(from, 30);
      if (!isValidDate(from) || !isValidDate(to)) return apiError(400, "Data inválida.", "invalid_date");
      return json(await listCampaigns(env, from, to));
    }
    if (path === "/timer/campaigns" && method === "POST") {
      const input = await body(request, campaignInputSchema);
      const bad = checkImage(input);
      if (bad) return bad;
      const created = await createCampaign(env, input, { id: actor.userId, name: actor.name });
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: null, classDate: input.date, classIds: [], action: "campaign.create", summary: `Campanha "${input.title}" (${input.kind === "image" ? "imagem" : "YouTube"}) agendada para ${input.date} ${input.startTime}–${input.endTime}` });
      return json(created, 201);
    }
    const c = seg[2] ? await getCampaign(env, seg[2]) : null;
    if (!c) return apiError(404, "Campanha não encontrada.", "campaign_not_found");
    if (seg.length === 3 && method === "GET") return json(c);
    if (seg.length === 3 && method === "PATCH") {
      const raw = (await body(request, z.object({ expectedRevision: z.number().int().min(1) }).passthrough())) as Record<string, unknown> & { expectedRevision: number };
      const parsed = campaignInputSchema.safeParse(raw);
      if (!parsed.success) return apiError(400, parsed.error.issues[0]?.message ?? "Dados inválidos.", "invalid_body");
      const bad = checkImage(parsed.data);
      if (bad) return bad;
      if (c.cancelledAt) return apiError(409, "Campanha cancelada não pode ser editada.", "campaign_cancelled");
      const updated = await updateCampaign(env, c.id, raw.expectedRevision, parsed.data);
      if (!updated) return apiError(409, "A campanha foi alterada por outra pessoa. Recarregue antes de salvar.", "campaign_revision_conflict");
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: null, classDate: parsed.data.date, classIds: [], action: "campaign.edit", summary: `Campanha "${parsed.data.title}" editada` });
      return json(updated);
    }
    if (seg[3] === "cancel" && method === "POST") {
      const cancelled = await cancelCampaign(env, c.id);
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: null, classDate: c.date, classIds: [], action: "campaign.cancel", summary: `Campanha "${c.title}" cancelada` });
      return json(cancelled);
    }
    if (seg[3] === "log" && method === "GET") return json(await campaignLog(env, c.id));
  }
  // ---- Administração → Avisos da TV (avatares). Somente Gestor (settings.manage), validado aqui.
  if (path === "/timer/avatar-notices" || path === "/timer/avatar-notices/flag" || (seg[1] === "avatar-notices" && seg[2])) {
    const denied = deny("settings.manage");
    if (denied) return denied;
    const who = { id: actor.userId, name: actor.name };
    const log = (noticeId: string, event: Parameters<typeof logAvatar>[1]["event"], detail?: string | null, extra: { occurrenceKey?: string } = {}) =>
      logAvatar(env, { noticeId, event, actorKind: "user", actorName: actor.name ?? actor.email ?? "Gestor", detail: detail ?? null, ...extra });
    if (path === "/timer/avatar-notices" && method === "GET") {
      const now = Date.now();
      const list = await listAvatarNotices(env);
      return json({ enabled: await avatarNoticesEnabled(env), serverNow: now, notices: list.map((n) => ({ ...n, displayStatus: displayStatus(n, now) })) });
    }
    if (path === "/timer/avatar-notices/flag" && method === "PUT") {
      const input = await body(request, z.object({ enabled: z.boolean() }));
      await env.DB.prepare("INSERT INTO timer_settings (key, value_json, updated_by, updated_at) VALUES ('avatar_notices', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
        .bind(JSON.stringify({ enabled: input.enabled }), actor.userId, new Date().toISOString()).run();
      await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: null, classDate: zonedParts(Date.now()).date, classIds: [], action: "avatar_notices.flag", summary: `Avisos com avatares ${input.enabled ? "ligados" : "desligados"} na TV` });
      return json({ enabled: input.enabled });
    }
    if (path === "/timer/avatar-notices" && method === "POST") {
      const raw = (await body(request, z.object({ status: z.enum(["draft", "scheduled"]).default("draft") }).passthrough())) as Record<string, unknown> & { status: "draft" | "scheduled" };
      const parsed = avatarNoticeInputSchema.safeParse(raw);
      if (!parsed.success) return apiError(400, parsed.error.issues[0]?.message ?? "Dados inválidos.", "invalid_body");
      const created = await createAvatarNotice(env, { ...parsed.data, text: sanitizeNoticeText(parsed.data.text) }, raw.status, who);
      await log(created.id, "created");
      if (raw.status === "scheduled") await log(created.id, "scheduled");
      return json(created, 201);
    }
    const n = seg[2] ? await getAvatarNotice(env, seg[2]) : null;
    if (!n) return apiError(404, "Aviso não encontrado.", "avatar_notice_not_found");
    if (seg.length === 3 && method === "GET") return json({ ...n, displayStatus: displayStatus(n, Date.now()) });
    if (seg.length === 3 && method === "PATCH") {
      const raw = (await body(request, z.object({ expectedRevision: z.number().int().min(1) }).passthrough())) as Record<string, unknown> & { expectedRevision: number };
      const parsed = avatarNoticeInputSchema.safeParse(raw);
      if (!parsed.success) return apiError(400, parsed.error.issues[0]?.message ?? "Dados inválidos.", "invalid_body");
      if (n.status === "ended") return apiError(409, "Aviso encerrado não pode ser editado. Duplique para reutilizar.", "avatar_notice_ended");
      const updated = await updateAvatarNotice(env, n.id, raw.expectedRevision, { ...parsed.data, text: sanitizeNoticeText(parsed.data.text) });
      if (!updated) return apiError(409, "O aviso foi alterado por outra pessoa. Recarregue antes de salvar.", "avatar_notice_revision_conflict");
      await log(n.id, "edited");
      return json(updated);
    }
    if (seg[3] === "status" && method === "POST") {
      const input = await body(request, z.object({ status: z.enum(["scheduled", "paused", "ended"]) }));
      if (n.status === "ended") return apiError(409, "Aviso já encerrado.", "avatar_notice_ended");
      const updated = await setAvatarNoticeStatus(env, n.id, input.status);
      await log(n.id, input.status);
      return json(updated);
    }
    if (seg[3] === "duplicate" && method === "POST") {
      const { id: _i, status: _s, revision: _r, createdByName: _c, createdAt: _ca, updatedAt: _u, ...fields } = n;
      const copy = await createAvatarNotice(env, { ...fields, title: `${n.title.slice(0, 52)} (cópia)` }, "draft", who);
      await log(copy.id, "created", `Cópia de ${n.id}`);
      return json(copy, 201);
    }
    if (seg[3] === "send" && method === "POST") {
      // Envio imediato com destino conferido: exige confirmação explícita de sala e TV.
      const input = await body(request, z.object({ rooms: z.array(z.string().min(1).max(64)).min(1, "Escolha a sala.").max(20), devices: z.array(z.string().min(1).max(64)).max(40).default([]), confirm: z.literal(true) }));
      if (!(await avatarNoticesEnabled(env))) return apiError(409, "Ligue os avisos com avatares antes de enviar para a TV.", "avatar_notices_disabled");
      if (n.status === "ended") return apiError(409, "Aviso encerrado. Duplique para enviar de novo.", "avatar_notice_ended");
      const occ = await createAvatarSend(env, n.id, { rooms: input.rooms, devices: input.devices }, actor.userId);
      await log(n.id, "sent", `Salas: ${input.rooms.join(", ")}${input.devices.length ? ` · TVs: ${input.devices.length}` : " · todas as TVs"}`, { occurrenceKey: occ.occurrenceKey });
      return json(occ, 201);
    }
    if (seg[3] === "log" && method === "GET") return json(await avatarLog(env, n.id));
  }
  if (path === "/timer/briefing.pdf" && method === "GET") {
    // V1.6: somente Gestor (admin). Validado aqui — esconder o botão não basta.
    const denied = deny("briefing.download");
    if (denied) return denied;
    const date = url.searchParams.get("date") ?? zonedParts(Date.now()).date;
    if (!isValidDate(date)) return apiError(400, "Data inválida.", "invalid_date");
    const out = await buildBriefingPdf(env, date, actor.name ?? actor.email ?? "Gestor");
    await audit(env, { actorId: actor.userId, actorName: actor.name, roomId: null, classDate: date, classIds: [], action: "briefing.download", summary: `Briefing do dia ${date} baixado (${out.classes} aulas, ${out.sheets} ficha(s))` });
    return new Response(out.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="briefing-zero3-${date}.pdf"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  if (path === "/timer/overview" && method === "GET") {
    const date = url.searchParams.get("date") ?? zonedParts(Date.now()).date;
    if (!isValidDate(date)) return apiError(400, "Data inválida.", "invalid_date");
    return json(await dayOverview(env, date));
  }
  if (path === "/timer/absences") {
    if (method === "GET") return json(await listAbsences(env));
    if (method === "POST") return deny("class.assign") ?? json(await createAbsence(env, await body(request, absenceInput), actor.userId), 201);
  }
  if (seg[1] === "absences" && seg[2] && method === "DELETE") {
    return deny("class.assign") ?? json({ deleted: await deleteAbsence(env, seg[2]) });
  }
  if (path === "/timer/grade/preview" && method === "POST") {
    return deny("class.assign") ?? json(await previewGrade(env, await body(request, gradeInput)));
  }
  if (path === "/timer/grade" && method === "POST") {
    return deny("class.assign") ?? json(await createGrade(env, await body(request, gradeInput)), 201);
  }
  if (seg[1] === "slots" && seg[2] && seg[3] === "change" && method === "POST") {
    const denied = deny("class.assign");
    if (denied) return denied;
    const input = await body(request, classChangeInput);
    const result = await changeRecurring(env, seg[2], input.date, input.scope, input.change, zonedParts(Date.now()).date);
    const scopeLabel = { this: "somente este dia", following: "este e os próximos", all: "toda a recorrência futura" }[input.scope];
    await audit(env, { actorId: actor.userId, actorName: actor.name, classDate: input.date, classIds: [], action: "grade.change", summary: `Horário da grade alterado (${scopeLabel})`, before: { slotId: seg[2] }, after: input.change });
    return json(result);
  }
  if (seg[1] === "slots" && seg[2] && seg[3] === "end" && method === "POST") {
    const denied = deny("class.assign");
    if (denied) return denied;
    const input = await body(request, z.object({ date: z.string().regex(DATE_RE), scope: z.enum(["following", "all"]) }));
    const result = await endRecurring(env, seg[2], input.date, input.scope, zonedParts(Date.now()).date);
    await audit(env, { actorId: actor.userId, actorName: actor.name, classDate: input.date, classIds: [], action: "grade.delete", summary: `Horário excluído da grade (${input.scope === "all" ? "toda a recorrência futura" : "deste dia em diante"})`, before: { slotId: seg[2] }, after: null });
    return json(result);
  }

  // ---- biblioteca opcional
  if (path === "/timer/templates") {
    if (method === "GET") return deny("library.use") ?? json(await listTemplates(env));
    if (method === "POST") {
      const denied = deny("library.use");
      if (denied) return denied;
      const input = await body(request, templateInput);
      return imagesTooBig(input.content) ?? json(await saveTemplate(env, input, actor.userId), 201);
    }
  }
  if (seg[1] === "templates" && seg[2] && seg.length === 3) {
    const template = await getTemplate(env, seg[2]);
    if (!template) return apiError(404, "Modelo não encontrado.", "template_not_found");
    const owns = template.ownerId === actor.userId;
    if (!owns && !can(actor.role, "library.manage")) return apiError(403, "Apenas o autor ou um Head Coach pode alterar este modelo.", "timer_forbidden");
    if (method === "PATCH") return json(await saveTemplate(env, { id: template.id, ...(await body(request, templateInput)) }, template.ownerId));
    if (method === "DELETE") return json({ deleted: await deleteTemplate(env, template.id) });
  }

  // ---- configurações
  if (path === "/timer/settings" && method === "GET") return json(await getSettings(env));
  if (seg[1] === "settings" && seg[2] && method === "PUT") {
    // Categorias personalizadas fazem parte da programação (Head Coach); o resto é administrativo.
    const denied = deny(seg[2] === "categories" ? "program.edit" : "settings.manage");
    if (denied) return denied;
    if (!SETTINGS_KEYS.includes(seg[2] as SettingsKey)) return apiError(404, "Configuração desconhecida.", "setting_not_found");
    const value = await readJson(request);
    if (JSON.stringify(value ?? null).length > 20_000) return apiError(413, "Configuração muito grande.", "payload_too_large");
    await putSetting(env, seg[2] as SettingsKey, value, actor.userId);
    return json({ saved: true });
  }

  return apiError(404, "Rota não encontrada.", "route_not_found");
}
