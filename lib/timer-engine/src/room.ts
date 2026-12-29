import { z } from "zod";
import { type ClockAction, type ClockCommand, type ClockState, CLOCK_ACTIONS, applyClock, initialClock, normalize } from "./clock";
import { type ProgramContent, blockSchema, programContentSchema, publicProgramContent, withoutStaffImages } from "./model";
import { can, type TimerRole } from "./permissions";
import { compileTimeline, type Segment } from "./timeline";

/**
 * Núcleo da sala (fonte autoritativa). Executado pelo Durable Object em produção
 * e pelo servidor local de demonstração na prévia. Puro e determinístico:
 * recebe (estado, comando, autor, agora) e devolve (novo estado, resultado).
 */

export const TV_LAYOUTS = ["wod_timer", "timer_max", "wod_full", "rx_scaled", "steps", "rest", "announcements"] as const;
export type TvLayout = (typeof TV_LAYOUTS)[number];
export const TV_LAYOUT_LABELS: Record<TvLayout, string> = {
  wod_timer: "WOD + Timer",
  timer_max: "Timer em destaque",
  wod_full: "WOD completo",
  rx_scaled: "RX × Scaled",
  steps: "Etapas da aula",
  rest: "Modo descanso",
  announcements: "Avisos e horários",
};

export const displaySettingsSchema = z.object({
  layout: z.enum(TV_LAYOUTS).default("wod_timer"),
  rotation: z.enum(["manual", "interval", "stage", "mixed"]).default("stage"),
  rotationSec: z.number().int().min(5).max(600).default(20),
  /** Layouts que participam da rotação automática. */
  rotationLayouts: z.array(z.enum(TV_LAYOUTS)).max(TV_LAYOUTS.length).default(["wod_timer", "timer_max"]),
  showCoach: z.boolean().default(true),
  showMusic: z.boolean().default(false),
  highContrast: z.boolean().default(false),
  focusBlockId: z.string().max(64).nullable().default(null),
  /**
   * TV V7 — cor de fundo pela etapa: "roxo" começa azul e termina roxo (padrão), "azul" começa roxo e
   * termina azul, "cinza" mantém o fundo fixo. Escolhida por sala na gestão.
   */
  colorFlow: z.enum(["roxo", "azul", "cinza"]).default("roxo"),
});
export type DisplaySettings = z.infer<typeof displaySettingsSchema>;

export const audioSettingsSchema = z.object({
  muted: z.boolean().default(false),
  volume: z.number().min(0).max(1).default(0.8),
  profile: z.enum(["arena", "classic", "soft"]).default("arena"),
  voice: z.boolean().default(false),
  /** Dispositivo que toca os avisos (evita eco/duplicação). null = a TV da sala. */
  primaryDeviceId: z.string().max(64).nullable().default(null),
});
export type AudioSettings = z.infer<typeof audioSettingsSchema>;

export interface SessionState {
  id: string;
  kind: "class" | "quick";
  classInstanceId: string | null;
  title: string;
  coachName: string | null;
  /** Quem controla a sessão (userId Clerk). */
  controllerUserId: string;
  controllerName: string | null;
  /** Coach designado para a aula (pode assumir o controle). */
  assignedUserId: string | null;
  /** Snapshot congelado do conteúdo usado nesta execução. */
  content: ProgramContent;
  contentRevision: number;
  timeline: Segment[];
  clock: ClockState;
  message: string | null;
  /** Rounds marcados manualmente pelo coach (nunca inferidos). */
  roundCounts: Record<string, number>;
  startedAt: number | null;
  createdAt: number;
}

export interface RoomState {
  roomId: string;
  roomName: string;
  version: number;
  updatedAt: number;
  session: SessionState | null;
  display: DisplaySettings;
  audio: AudioSettings;
  /**
   * Teste de som/aviso pontual: a TV toca uma única vez por id.
   * Aviso: cadastrado (noticeId) ou rápido (title/message), sempre só nesta sala.
   */
  oneShot: { id: string; kind: "audio_test" | "attention" | "notice"; at: number; noticeId?: string; title?: string; message?: string } | null;
  /**
   * Aula interrompida pelo Cronômetro Rápido: guardada PAUSADA no ponto exato,
   * para o coach retomar depois. Nunca é apagada sem ação explícita. Opcional p/ estados antigos.
   */
  suspended?: SessionState | null;
  recentCommandIds: string[];
}

export interface Actor {
  userId: string;
  role: TimerRole;
  name: string | null;
}

const quickBlocksSchema = z.array(blockSchema).min(1).max(10);

export const roomCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("clock"), action: z.enum(CLOCK_ACTIONS), expectSegment: z.number().int().min(0).optional() }),
  z.object({ type: z.literal("clock.adjust"), deltaMs: z.number().int().min(-3_600_000).max(3_600_000) }),
  /** V1.6: editar tempo (mm:ss) num único instante; futureMs vale para os próximos intervalos do bloco. */
  z.object({ type: z.literal("clock.setTime"), valueMs: z.number().int().min(0).max(14_400_000), futureMs: z.number().int().min(1000).max(3_600_000).optional() }),
  z.object({
    type: z.literal("session.loadQuick"),
    title: z.string().max(80).default("Cronômetro rápido"),
    blocks: quickBlocksSchema,
    defaultPrepSec: z.number().int().min(0).max(120).default(10),
    force: z.boolean().default(false),
    /** Aula em andamento é pausada e guardada (não substituída) para retomar depois. */
    suspend: z.boolean().default(false),
  }),
  z.object({ type: z.literal("session.resumeSuspended") }),
  z.object({ type: z.literal("session.discardSuspended") }),
  z.object({ type: z.literal("session.loadClass"), classInstanceId: z.string().min(1).max(64), force: z.boolean().default(false) }),
  z.object({
    type: z.literal("session.updateBlock"),
    blockId: z.string().min(1).max(64),
    /** Campos de texto podem mudar a qualquer momento; tempo só em blocos ainda não iniciados. */
    patch: z.object({
      name: z.string().max(80).optional(),
      description: z.string().max(4000).optional(),
      descriptionMode: z.enum(["short", "full"]).optional(),
      coachNotes: z.string().max(4000).optional(),
      variants: z.object({ rx: z.string().max(4000), scaled: z.string().max(4000), beginner: z.string().max(4000) }).partial().optional(),
      movements: blockSchema.shape.movements.optional(),
      timer: blockSchema.shape.timer.optional(),
    }),
  }),
  z.object({ type: z.literal("session.message"), text: z.string().max(280).nullable() }),
  z.object({ type: z.literal("session.rounds"), blockId: z.string().min(1).max(64), delta: z.number().int().min(-5).max(5) }),
  z.object({ type: z.literal("session.takeover") }),
  z.object({ type: z.literal("session.close") }),
  z.object({ type: z.literal("display.set"), patch: displaySettingsSchema.partial() }),
  z.object({ type: z.literal("audio.set"), patch: audioSettingsSchema.partial() }),
  z.object({
    type: z.literal("oneShot"),
    kind: z.enum(["audio_test", "attention", "notice"]),
    noticeId: z.string().max(64).optional(),
    /** Aviso rápido escrito pelo coach (somente nesta sala; não altera o cronômetro). */
    title: z.string().max(80).optional(),
    message: z.string().max(280).optional(),
  }),
]);
export type RoomCommand = z.infer<typeof roomCommandSchema>;
export type RoomCommandInput = z.input<typeof roomCommandSchema>;

export const commandEnvelopeSchema = z.object({
  commandId: z.string().min(8).max(64),
  expectedVersion: z.number().int().nonnegative().optional(),
  command: roomCommandSchema,
});
export type CommandEnvelope = z.infer<typeof commandEnvelopeSchema>;

export type CommandCode =
  | "ok"
  | "duplicate"
  | "forbidden"
  | "version_conflict"
  | "room_busy"
  | "no_session"
  | "not_found"
  | "invalid_transition"
  | "invalid_value"
  | "empty_timeline"
  | "no_duration"
  | "block_started";

export interface CommandResult {
  ok: boolean;
  code: CommandCode;
  message?: string;
  warning?: string;
}

/** Conteúdo de aula resolvido pelo servidor (nunca confiado ao cliente). */
export interface ResolvedClass {
  classInstanceId: string;
  title: string;
  coachName: string | null;
  assignedUserId: string | null;
  content: ProgramContent;
  contentRevision: number;
}

export function initialRoom(roomId: string, roomName: string, now: number): RoomState {
  return {
    roomId,
    roomName,
    version: 0,
    updatedAt: now,
    session: null,
    display: displaySettingsSchema.parse({}),
    audio: audioSettingsSchema.parse({}),
    oneShot: null,
    suspended: null,
    recentCommandIds: [],
  };
}

const RECENT_LIMIT = 64;

function isLive(session: SessionState | null): boolean {
  return !!session && (session.clock.status === "running" || session.clock.status === "paused");
}

function canControl(session: SessionState, actor: Actor): boolean {
  if (can(actor.role, "session.override")) return true;
  if (!can(actor.role, "session.control")) return false;
  return session.controllerUserId === actor.userId;
}

function newSession(
  id: string,
  base: Omit<SessionState, "id" | "timeline" | "clock" | "message" | "roundCounts" | "startedAt" | "createdAt">,
  now: number,
): SessionState {
  // Anexos (imagens) das informações ao profissional ficam fora do estado ao vivo (leveza);
  // o painel do coach os consulta pela aula. Texto e links privados seguem para o coach.
  const content = withoutStaffImages(base.content);
  return {
    ...base,
    content,
    id,
    timeline: compileTimeline(content),
    clock: initialClock(),
    message: null,
    roundCounts: {},
    startedAt: null,
    createdAt: now,
  };
}

export interface ApplyOptions {
  now: number;
  /** Gera ids (injetado para determinismo nos testes). */
  newId: () => string;
  /** Resolve uma aula pelo id (lido do banco pelo servidor). */
  resolveClass?: (classInstanceId: string) => ResolvedClass | null;
}

/**
 * Aplica um comando. Resultado inválido nunca altera o estado (nem a versão).
 */
export function applyRoomCommand(
  room: RoomState,
  envelope: CommandEnvelope,
  actor: Actor,
  options: ApplyOptions,
): { room: RoomState; result: CommandResult } {
  const { now } = options;
  const reject = (code: CommandCode, message?: string) => ({ room, result: { ok: false, code, ...(message ? { message } : {}) } });

  if (room.recentCommandIds.includes(envelope.commandId)) {
    return { room, result: { ok: true, code: "duplicate" as const, message: "Comando já aplicado." } };
  }
  if (actor.role === "display" || !can(actor.role, "session.control")) {
    return reject("forbidden", "Sem permissão para operar esta sala.");
  }
  if (envelope.expectedVersion !== undefined && envelope.expectedVersion !== room.version) {
    return reject("version_conflict", "A sala foi atualizada por outro dispositivo. Confira o estado e tente novamente.");
  }

  const cmd = envelope.command;
  let next: RoomState = room;
  let warning: string | undefined;

  switch (cmd.type) {
    case "session.loadQuick":
    case "session.loadClass": {
      const suspend = cmd.type === "session.loadQuick" && cmd.suspend;
      let suspended = room.suspended ?? null;
      if (isLive(room.session) && room.session) {
        const owner = room.session.controllerUserId === actor.userId;
        if (!cmd.force && !suspend) return reject("room_busy", "Há uma sessão em andamento nesta sala. Finalize-a ou confirme a substituição.");
        if (!owner && !can(actor.role, "session.override")) return reject("forbidden", "Apenas o coach da sessão ou um Head Coach pode substituí-la.");
        if (suspend) {
          if (room.session.kind !== "class") return reject("room_busy", "Encerre o cronômetro rápido atual antes de iniciar outro.");
          if (suspended) return reject("room_busy", "Já existe uma aula guardada nesta sala. Retome-a ou descarte-a antes.");
          // Pausa a aula no ponto exato e guarda (o relógio geral da aula continua contando).
          const paused = room.session.clock.status === "running" ? applyClock(room.session.timeline, room.session.clock, { action: "pause" }, now) : null;
          suspended = { ...room.session, clock: paused?.ok ? paused.state : normalize(room.session.timeline, room.session.clock, now) };
        }
      }
      let session: SessionState;
      if (cmd.type === "session.loadQuick") {
        const content = programContentSchema.parse({ blocks: cmd.blocks, defaultPrepSec: cmd.defaultPrepSec });
        session = newSession(options.newId(), {
          kind: "quick",
          classInstanceId: null,
          title: cmd.title,
          coachName: actor.name,
          controllerUserId: actor.userId,
          controllerName: actor.name,
          assignedUserId: actor.userId,
          content,
          contentRevision: 0,
        }, now);
      } else {
        const resolved = options.resolveClass?.(cmd.classInstanceId) ?? null;
        if (!resolved) return reject("not_found", "Aula não encontrada ou sem programação publicada.");
        const isAssigned = resolved.assignedUserId === actor.userId;
        if (!isAssigned && !can(actor.role, "session.override")) {
          return reject("forbidden", "Esta aula está designada a outro coach.");
        }
        session = newSession(options.newId(), {
          kind: "class",
          classInstanceId: resolved.classInstanceId,
          title: resolved.title,
          coachName: resolved.coachName,
          controllerUserId: actor.userId,
          controllerName: actor.name,
          assignedUserId: resolved.assignedUserId,
          content: resolved.content,
          contentRevision: resolved.contentRevision,
        }, now);
      }
      if (session.timeline.length === 0) return reject("empty_timeline", "A aula não possui blocos.");
      next = { ...room, session, suspended, display: { ...room.display, focusBlockId: null } };
      break;
    }
    case "session.resumeSuspended": {
      const stash = room.suspended ?? null;
      if (!stash) return reject("no_session", "Não há aula guardada nesta sala.");
      if (isLive(room.session)) return reject("room_busy", "Encerre o cronômetro rápido antes de retomar a aula.");
      const owner = stash.controllerUserId === actor.userId || stash.assignedUserId === actor.userId;
      if (!owner && !can(actor.role, "session.override")) return reject("forbidden", "Apenas o coach da aula ou um Head Coach pode retomá-la.");
      // Volta pausada no mesmo ponto; o coach decide quando continuar.
      next = { ...room, session: { ...stash, controllerUserId: actor.userId, controllerName: actor.name }, suspended: null };
      break;
    }
    case "session.discardSuspended": {
      const stash = room.suspended ?? null;
      if (!stash) return reject("no_session", "Não há aula guardada nesta sala.");
      const owner = stash.controllerUserId === actor.userId || stash.assignedUserId === actor.userId;
      if (!owner && !can(actor.role, "session.override")) return reject("forbidden");
      next = { ...room, suspended: null };
      break;
    }
    case "clock":
    case "clock.adjust":
    case "clock.setTime": {
      const session = room.session;
      if (!session) return reject("no_session", "Nenhuma sessão carregada na sala.");
      if (!canControl(session, actor)) return reject("forbidden", "Somente o coach da sessão (ou um Head Coach) pode operar o cronômetro.");
      const clockCommand: ClockCommand =
        cmd.type === "clock"
          ? { action: cmd.action as ClockAction, ...(cmd.expectSegment === undefined ? {} : { expectSegment: cmd.expectSegment }) }
          : cmd.type === "clock.setTime"
            ? { action: "setTime", valueMs: cmd.valueMs, ...(cmd.futureMs === undefined ? {} : { futureMs: cmd.futureMs }) }
            : { action: "adjust", deltaMs: cmd.deltaMs };
      const result = applyClock(session.timeline, session.clock, clockCommand, now);
      if (!result.ok) return reject(result.code ?? "invalid_transition", result.message);
      warning = result.warning;
      next = {
        ...room,
        session: {
          ...session,
          clock: result.state,
          startedAt: cmd.type === "clock" && cmd.action === "start" ? now : cmd.type === "clock" && cmd.action === "reset" ? null : session.startedAt,
          roundCounts: cmd.type === "clock" && cmd.action === "reset"
            ? {}
            : cmd.type === "clock" && cmd.action === "resetPhase"
              ? Object.fromEntries(Object.entries(session.roundCounts).filter(([blockId]) => blockId !== session.timeline[result.state.segmentIndex]?.blockId))
              : session.roundCounts,
        },
      };
      break;
    }
    case "session.updateBlock": {
      const session = room.session;
      if (!session) return reject("no_session", "Nenhuma sessão carregada na sala.");
      if (!canControl(session, actor)) return reject("forbidden", "Somente o coach da sessão pode editar a execução.");
      const blockIndex = session.content.blocks.findIndex((block) => block.id === cmd.blockId);
      if (blockIndex < 0) return reject("not_found", "Bloco não encontrado nesta sessão.");
      const clock = normalize(session.timeline, session.clock, now);
      const currentBlock = clock.status === "waiting" ? -1 : (session.timeline[clock.segmentIndex]?.blockIndex ?? -1);
      const timingChange = cmd.patch.timer !== undefined;
      if (timingChange && blockIndex <= currentBlock) {
        return reject("block_started", "O tempo de um bloco já iniciado não pode ser alterado; use os ajustes de +/− tempo.");
      }
      const block = session.content.blocks[blockIndex];
      const updated = blockSchema.parse({
        ...block,
        ...cmd.patch,
        variants: { ...block.variants, ...(cmd.patch.variants ?? {}) },
      });
      const content: ProgramContent = { ...session.content, blocks: session.content.blocks.map((b, i) => (i === blockIndex ? updated : b)) };
      let timeline = session.timeline;
      if (timingChange) {
        // Recompila apenas a partir de blocos futuros: segmentos já percorridos mantêm índices.
        timeline = compileTimeline(content);
        const prefix = session.timeline.filter((segment) => segment.blockIndex < blockIndex);
        const fresh = timeline.filter((segment) => segment.blockIndex >= blockIndex);
        timeline = [...prefix, ...fresh].map((segment, index) => ({ ...segment, index }));
      }
      next = { ...room, session: { ...session, clock, content, timeline, contentRevision: session.contentRevision + 1 } };
      break;
    }
    case "session.message": {
      const session = room.session;
      if (!session) return reject("no_session");
      if (!canControl(session, actor)) return reject("forbidden");
      next = { ...room, session: { ...session, message: cmd.text?.trim() ? cmd.text.trim() : null } };
      break;
    }
    case "session.rounds": {
      const session = room.session;
      if (!session) return reject("no_session");
      if (!canControl(session, actor)) return reject("forbidden");
      const value = Math.max(0, Math.min(999, (session.roundCounts[cmd.blockId] ?? 0) + cmd.delta));
      next = { ...room, session: { ...session, roundCounts: { ...session.roundCounts, [cmd.blockId]: value } } };
      break;
    }
    case "session.takeover": {
      const session = room.session;
      if (!session) return reject("no_session");
      const allowed = can(actor.role, "session.override") || session.assignedUserId === actor.userId;
      if (!allowed) return reject("forbidden", "Apenas o coach designado ou um Head Coach pode assumir a sessão.");
      next = { ...room, session: { ...session, controllerUserId: actor.userId, controllerName: actor.name } };
      break;
    }
    case "session.close": {
      const session = room.session;
      if (!session) return reject("no_session");
      if (!canControl(session, actor)) return reject("forbidden");
      if (isLive(session)) return reject("invalid_transition", "Finalize ou cancele a sessão antes de fechá-la.");
      next = { ...room, session: null };
      break;
    }
    case "display.set": {
      next = { ...room, display: displaySettingsSchema.parse({ ...room.display, ...cmd.patch }) };
      break;
    }
    case "audio.set": {
      next = { ...room, audio: audioSettingsSchema.parse({ ...room.audio, ...cmd.patch }) };
      break;
    }
    case "oneShot": {
      if (cmd.kind === "notice" && !cmd.noticeId && !cmd.title?.trim() && !cmd.message?.trim()) return reject("invalid_value", "Escreva o aviso ou escolha um aviso cadastrado.");
      next = {
        ...room,
        oneShot: {
          id: options.newId(),
          kind: cmd.kind,
          at: now,
          ...(cmd.noticeId ? { noticeId: cmd.noticeId } : {}),
          ...(cmd.title?.trim() ? { title: cmd.title.trim() } : {}),
          ...(cmd.message?.trim() ? { message: cmd.message.trim() } : {}),
        },
      };
      break;
    }
  }

  next = {
    ...next,
    version: room.version + 1,
    updatedAt: now,
    recentCommandIds: [...room.recentCommandIds, envelope.commandId].slice(-RECENT_LIMIT),
  };
  return { room: next, result: { ok: true, code: "ok", ...(warning ? { warning } : {}) } };
}

/** Avança automaticamente o status para "finished" quando a timeline terminou. */
export function settleRoom(room: RoomState, now: number): RoomState {
  const session = room.session;
  if (!session || session.clock.status !== "running") return room;
  const clock = normalize(session.timeline, session.clock, now);
  if (clock.status === session.clock.status) return room;
  return { ...room, version: room.version + 1, updatedAt: now, session: { ...session, clock } };
}

/** Visão pública (TV): remove notas privadas e dados de controle. */
export function publicRoomView(room: RoomState): RoomState {
  // A aula guardada nunca vai para a TV (só existe no controle).
  if (!room.session) return { ...room, suspended: null, recentCommandIds: [] };
  return {
    ...room,
    suspended: null,
    recentCommandIds: [],
    session: {
      ...room.session,
      controllerUserId: "",
      assignedUserId: null,
      coachName: room.display.showCoach ? room.session.coachName : null,
      controllerName: null,
      content: publicProgramContent(room.session.content),
    },
  };
}

/**
 * Regra única dos clientes (TV, celular e PC) para estados recebidos do TimerRoom: aceita só o
 * que não for mais antigo que o estado atual. Vale para o broadcast do WebSocket, para o estado
 * completo recebido ao reconectar e para a resposta do fallback HTTP (que pode chegar depois de
 * um broadcast mais novo).
 */
export function acceptRoomState(current: RoomState | null, incoming: RoomState): boolean {
  return !current || incoming.roomId !== current.roomId || incoming.version >= current.version;
}
