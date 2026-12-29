import {
  type Actor,
  type CommandEnvelope,
  type CommandResult,
  type ResolvedClass,
  type RoomState,
  type ServerMessage,
  HEARTBEAT_REQUEST,
  HEARTBEAT_RESPONSE,
  TIMER_ROLES,
  type TimerRole,
  applyRoomCommand,
  clientMessageSchema,
  commandEnvelopeSchema,
  initialRoom,
  publicRoomView,
  settleRoom,
} from "@workspace/timer-engine";
import type { WorkerEnv } from "../types";
import {
  type DurableObjectStateLike,
  type HibernatableWebSocket,
  autoResponsePair,
  createWebSocketPair,
  upgradeResponse,
} from "./runtime-types";
import { audit, closeSessionRecord, effectiveClassContent, getClass, markClassLive, recordSession } from "./store";

/**
 * Durable Object por sala: fonte autoritativa do estado ao vivo.
 * - Não roda "tick": clientes calculam o tempo a partir do estado (sem setInterval → hiberna).
 * - Heartbeat respondido pelo runtime (setWebSocketAutoResponse), sem acordar o objeto.
 * - O Worker autentica e repassa o ator em cabeçalhos internos; o DO só é acessível pelo binding.
 */
export const INTERNAL_HEADERS = {
  role: "x-z3-role",
  user: "x-z3-user",
  name: "x-z3-name",
  room: "x-z3-room",
  roomName: "x-z3-room-name",
} as const;

interface Attachment {
  role: TimerRole;
  userId: string;
  name: string | null;
  clientId: string | null;
}

const STORAGE_KEY = "room";

export function actorFromHeaders(headers: Headers): Actor | null {
  const role = headers.get(INTERNAL_HEADERS.role) as TimerRole | null;
  const userId = headers.get(INTERNAL_HEADERS.user);
  if (!role || !TIMER_ROLES.includes(role) || !userId) return null;
  const name = headers.get(INTERNAL_HEADERS.name);
  return { role, userId, name: name ? decodeURIComponent(name) : null };
}

export class TimerRoom {
  private room: RoomState | null = null;

  constructor(
    private readonly ctx: DurableObjectStateLike,
    private readonly env: WorkerEnv,
  ) {
    const pair = autoResponsePair(HEARTBEAT_REQUEST, HEARTBEAT_RESPONSE);
    if (pair && ctx.setWebSocketAutoResponse) ctx.setWebSocketAutoResponse(pair);
  }

  private async load(roomId: string, roomName: string): Promise<RoomState> {
    if (!this.room) {
      const stored = await this.ctx.storage.get<RoomState>(STORAGE_KEY);
      if (stored) this.room = stored;
      else {
        // Persiste já na criação para que o objeto, ao acordar da hibernação, saiba sua sala.
        this.room = initialRoom(roomId, roomName, Date.now());
        await this.ctx.storage.put(STORAGE_KEY, this.room);
      }
    }
    if (roomName && this.room.roomName !== roomName) {
      this.room = { ...this.room, roomName };
      await this.ctx.storage.put(STORAGE_KEY, this.room);
    }
    return this.room;
  }

  private async save(room: RoomState): Promise<void> {
    this.room = room;
    await this.ctx.storage.put(STORAGE_KEY, room);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const actor = actorFromHeaders(request.headers);
    if (!actor) return Response.json({ error: "Ator ausente." }, { status: 401 });
    // Bloqueio/exclusão de profissional: fecha as conexões abertas dele (chamado só pelo Worker).
    if (url.pathname.endsWith("/revoke") && request.method === "POST" && actor.userId === "system:revoke") {
      const body = (await request.json().catch(() => null)) as { users?: unknown } | null;
      const users = new Set(Array.isArray(body?.users) ? body!.users.filter((u): u is string => typeof u === "string") : []);
      let closed = 0;
      for (const ws of this.ctx.getWebSockets("controller")) {
        const att = (ws as HibernatableWebSocket).deserializeAttachment() as Attachment | null;
        if (att && users.has(att.userId)) {
          try {
            ws.close(4403, "access_revoked");
          } catch {
            // já fechado
          }
          closed++;
        }
      }
      if (closed) this.broadcastPresence();
      return Response.json({ closed });
    }
    // Tela da TV por link desativada ou trocada: fecha as TVs por link abertas (chamado só pelo Worker).
    if (url.pathname.endsWith("/revoke-links") && request.method === "POST" && actor.userId === "system:revoke-links") {
      const body = (await request.json().catch(() => null)) as { keepVersion?: unknown } | null;
      const keep = typeof body?.keepVersion === "number" ? body.keepVersion : null;
      let closed = 0;
      for (const ws of this.ctx.getWebSockets("display")) {
        const att = (ws as HibernatableWebSocket).deserializeAttachment() as Attachment | null;
        const m = att ? /^link:(\d+):/.exec(att.userId) : null;
        if (m && (keep === null || Number(m[1]) !== keep)) {
          try {
            ws.close(4410, "display_link_revoked");
          } catch {
            // já fechado
          }
          closed++;
        }
      }
      if (closed) this.broadcastPresence();
      return Response.json({ closed });
    }
    const roomId = request.headers.get(INTERNAL_HEADERS.room) ?? "default";
    const roomName = decodeURIComponent(request.headers.get(INTERNAL_HEADERS.roomName) ?? "");
    const room = await this.settle(await this.load(roomId, roomName));

    if (url.pathname.endsWith("/ws")) {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return Response.json({ error: "Esperado Upgrade: websocket." }, { status: 426 });
      }
      const [client, server] = createWebSocketPair();
      this.ctx.acceptWebSocket(server, [actor.role === "display" ? "display" : "controller"]);
      (server as HibernatableWebSocket).serializeAttachment({ role: actor.role, userId: actor.userId, name: actor.name, clientId: null } satisfies Attachment);
      this.send(server, this.stateMessage(room, actor.role));
      this.broadcastPresence();
      return upgradeResponse(client);
    }
    if (url.pathname.endsWith("/state") && request.method === "GET") {
      return Response.json(this.stateMessage(room, actor.role), { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname.endsWith("/command") && request.method === "POST") {
      const parsed = commandEnvelopeSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return Response.json({ error: "Comando inválido.", code: "invalid_command" }, { status: 400 });
      const { result, room: next } = await this.execute(parsed.data, actor);
      return Response.json({ result, version: next.version, room: actor.role === "display" ? publicRoomView(next) : next, serverNow: Date.now() }, {
        status: result.ok ? 200 : result.code === "forbidden" ? 403 : result.code === "version_conflict" || result.code === "room_busy" ? 409 : 400,
      });
    }
    return Response.json({ error: "Rota não encontrada." }, { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > 64 * 1024) return;
    const attachment = (ws as HibernatableWebSocket).deserializeAttachment() as Attachment | null;
    if (!attachment) return;
    let data: unknown;
    try {
      data = JSON.parse(message);
    } catch {
      return this.send(ws, { type: "error", code: "invalid_json", message: "Mensagem inválida." });
    }
    const parsed = clientMessageSchema.safeParse(data);
    if (!parsed.success) return this.send(ws, { type: "error", code: "invalid_message", message: "Mensagem inválida." });
    const msg = parsed.data;
    if (msg.type === "ping") return this.send(ws, { type: "pong", t0: msg.t0, serverNow: Date.now() });
    if (msg.type === "hello") {
      (ws as HibernatableWebSocket).serializeAttachment({ ...attachment, clientId: msg.clientId });
      const room = await this.settle(await this.load("default", ""));
      return this.send(ws, this.stateMessage(room, attachment.role));
    }
    const actor: Actor = { role: attachment.role, userId: attachment.userId, name: attachment.name };
    const { result, room } = await this.execute(msg.envelope, actor);
    this.send(ws, { type: "ack", commandId: msg.envelope.commandId, result, version: room.version });
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 ? 1000 : code, "closing");
    } catch {
      // já fechado
    }
    this.broadcastPresence();
  }

  async webSocketError(): Promise<void> {
    this.broadcastPresence();
  }

  /** Finaliza automaticamente sessões cuja linha do tempo acabou e registra no D1. */
  private async settle(room: RoomState): Promise<RoomState> {
    const settled = settleRoom(room, Date.now());
    if (settled === room) return room;
    await this.save(settled);
    const session = settled.session;
    if (session && session.clock.status === "finished") {
      await closeSessionRecord(this.env, session.id, "finished", session.classInstanceId, session.startedAt).catch(() => undefined);
    }
    return settled;
  }

  private async resolveClass(classInstanceId: string, actor: Actor): Promise<ResolvedClass | null> {
    const cls = await getClass(this.env, classInstanceId);
    if (!cls || cls.status === "cancelled") return null;
    const canSeeDrafts = actor.role === "admin" || actor.role === "head_coach";
    const effective = await effectiveClassContent(this.env, cls, { canSeeDrafts, publicOnly: false });
    if (!effective.content || effective.content.blocks.length === 0) return null;
    let assignedUserId: string | null = null;
    let coachName: string | null = null;
    if (cls.coachId) {
      const member = await this.env.DB.prepare("SELECT display_name, email FROM timer_members WHERE id = ?").bind(cls.coachId).first<{ display_name: string; email: string }>();
      coachName = member?.display_name ?? null;
      // O Timer identifica o coach designado pelo e-mail verificado (userId no DO = "email:<email>").
      assignedUserId = member ? `email:${member.email.toLowerCase()}` : null;
    }
    return {
      classInstanceId: cls.id ?? classInstanceId,
      title: `${cls.startTime} · ${cls.label || cls.title}`,
      coachName,
      assignedUserId,
      content: effective.content,
      contentRevision: effective.revision,
    };
  }

  private async execute(envelope: CommandEnvelope, actor: Actor): Promise<{ result: CommandResult; room: RoomState }> {
    const room = await this.settle(await this.load("default", ""));
    const previous = room.session;
    let resolved: ResolvedClass | null = null;
    if (envelope.command.type === "session.loadClass") {
      resolved = await this.resolveClass(envelope.command.classInstanceId, actor);
    }
    const { room: next, result } = applyRoomCommand(room, envelope, actor, {
      now: Date.now(),
      newId: () => crypto.randomUUID(),
      resolveClass: (id) => (resolved && resolved.classInstanceId === id ? resolved : null),
    });
    if (!result.ok || result.code === "duplicate") return { result, room };
    await this.save(next);
    await this.persistSideEffects(previous, next.session, actor, room.suspended ?? null, next.suspended ?? null).catch((error) => {
      console.warn(JSON.stringify({ event: "timer.persist_failed", message: error instanceof Error ? error.message : "unknown" }));
    });
    await this.auditCommand(envelope, room, next, actor);
    this.broadcastState(next);
    return { result, room: next };
  }

  /** Registro de auditoria das ações ao vivo que mudam o que os alunos veem (avisos, etapas, tempo, tomada de tela). */
  private async auditCommand(envelope: CommandEnvelope, before: RoomState, after: RoomState, actor: Actor): Promise<void> {
    const cmd = envelope.command;
    const roomId = after.roomId;
    const session = after.session;
    const classIds = session?.classInstanceId ? [session.classInstanceId] : [];
    const base = { actorId: actor.userId, actorName: actor.name, roomId, classIds };
    if (cmd.type === "oneShot" && cmd.kind === "notice") {
      await audit(this.env, { ...base, action: "tv.notice", summary: cmd.noticeId ? `Aviso cadastrado exibido na TV (${cmd.noticeId})` : `Aviso rápido na TV: ${[cmd.title, cmd.message].filter(Boolean).join(" — ")}`, after: { noticeId: cmd.noticeId ?? null, title: cmd.title ?? null, message: cmd.message ?? null } });
    } else if (cmd.type === "session.updateBlock") {
      const prevBlock = before.session?.content.blocks.find((b) => b.id === cmd.blockId);
      await audit(this.env, { ...base, action: "session.edit", summary: `Etapa “${prevBlock?.name || prevBlock?.category || cmd.blockId}” alterada ao vivo (${Object.keys(cmd.patch).join(", ")}) — só nesta sessão`, before: prevBlock ? Object.fromEntries(Object.keys(cmd.patch).map((k) => [k, (prevBlock as Record<string, unknown>)[k]])) : null, after: cmd.patch });
    } else if (cmd.type === "clock.setTime") {
      const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      await audit(this.env, { ...base, action: "session.adjust", summary: `Tempo da etapa editado ao vivo para ${mmss(cmd.valueMs)}${cmd.futureMs ? ` (próximos intervalos: ${mmss(cmd.futureMs)})` : ""} — só nesta sessão`, after: { valueMs: cmd.valueMs, futureMs: cmd.futureMs ?? null } });
    } else if (cmd.type === "clock.adjust") {
      await audit(this.env, { ...base, action: "session.adjust", summary: `Tempo da etapa ajustado ao vivo em ${cmd.deltaMs > 0 ? "+" : "−"}${Math.round(Math.abs(cmd.deltaMs) / 1000)} s — só nesta sessão`, after: { deltaMs: cmd.deltaMs } });
    } else if (cmd.type === "session.loadQuick" && before.session && before.session.id !== session?.id && (before.session.clock.status === "running" || before.session.clock.status === "paused")) {
      await audit(this.env, { ...base, classIds: before.session.classInstanceId ? [before.session.classInstanceId] : [], action: "session.quick", summary: cmd.suspend ? `Cronômetro rápido assumiu a TV; “${before.session.title}” pausada e guardada` : `Cronômetro rápido substituiu “${before.session.title}”` });
    } else if (cmd.type === "session.resumeSuspended" || cmd.type === "session.discardSuspended") {
      const stash = before.suspended;
      await audit(this.env, { ...base, classIds: stash?.classInstanceId ? [stash.classInstanceId] : [], action: cmd.type === "session.resumeSuspended" ? "session.resume" : "session.discard", summary: cmd.type === "session.resumeSuspended" ? `Aula “${stash?.title ?? ""}” retomada do ponto guardado` : `Aula guardada “${stash?.title ?? ""}” descartada` });
    }
  }

  /** Grava no D1 apenas marcos operacionais (início/fim), nunca cada segundo. */
  private async persistSideEffects(previous: RoomState["session"], current: RoomState["session"], actor: Actor, suspendedBefore: RoomState["suspended"] = null, suspendedAfter: RoomState["suspended"] = null): Promise<void> {
    const roomId = this.room?.roomId ?? "default";
    // Aula guardada pelo Cronômetro Rápido não é encerrada nem registrada de novo ao retomar.
    if (previous && suspendedAfter?.id === previous.id) previous = null;
    if (current && suspendedBefore?.id === current.id) {
      if (previous && previous.id !== current.id) {
        await closeSessionRecord(this.env, previous.id, previous.clock.status === "finished" ? "finished" : "replaced", previous.classInstanceId, previous.startedAt);
      }
      return;
    }
    if (previous && previous.id !== current?.id) {
      const live = previous.clock.status === "running" || previous.clock.status === "paused";
      const status = previous.clock.status === "finished" ? "finished" : live ? "replaced" : previous.clock.status === "cancelled" ? "cancelled" : "replaced";
      await closeSessionRecord(this.env, previous.id, status, previous.classInstanceId, previous.startedAt);
    }
    if (!current) return;
    if (current.id !== previous?.id) {
      await recordSession(this.env, { id: current.id, roomId, classInstanceId: current.classInstanceId, kind: current.kind, title: current.title, startedBy: actor.userId });
    }
    const startedNow = current.clock.status === "running" && previous?.id === current.id && previous.clock.status === "waiting";
    if (startedNow && current.classInstanceId) await markClassLive(this.env, current.classInstanceId, current.content);
    const ended = (current.clock.status === "finished" || current.clock.status === "cancelled") && previous?.id === current.id && previous.clock.status !== current.clock.status;
    if (ended) await closeSessionRecord(this.env, current.id, current.clock.status === "finished" ? "finished" : "cancelled", current.classInstanceId, current.startedAt);
  }

  private stateMessage(room: RoomState, role: TimerRole): ServerMessage {
    return { type: "state", room: role === "display" ? publicRoomView(room) : room, serverNow: Date.now() };
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // conexão encerrada; o cliente reconecta
    }
  }

  private broadcastState(room: RoomState): void {
    const full = JSON.stringify(this.stateMessage(room, "admin"));
    const pub = JSON.stringify(this.stateMessage(room, "display"));
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = (ws as HibernatableWebSocket).deserializeAttachment() as Attachment | null;
      try {
        ws.send(attachment?.role === "display" ? pub : full);
      } catch {
        // ignora sockets encerrados
      }
    }
  }

  private broadcastPresence(): void {
    const controllers = this.ctx.getWebSockets("controller").length;
    const displays = this.ctx.getWebSockets("display").length;
    const message = JSON.stringify({ type: "presence", controllers, displays } satisfies ServerMessage);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
      } catch {
        // ignora
      }
    }
  }
}
