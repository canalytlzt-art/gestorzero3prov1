import { z } from "zod";
import type { ClockPosition } from "./clock";
import { addDays, DATE_RE, TIME_RE, weekdayOf, zonedParts } from "./schedule";

/**
 * Avisos da TV com avatares (Gabriel Lorenzetti e Guilherme Caixalto).
 * Módulo aditivo, desligado por flag. Tudo aqui é função pura: catálogo, elenco, recorrência
 * em horário de Brasília, janela permitida pela fase da aula e fila determinística por TV.
 * O cronômetro nunca depende deste módulo.
 */

// ------------------------------------------------------------------ catálogo

export const AVATAR_IDS = ["gabriel-lorenzetti", "guilherme-caixalto"] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];
export const OUTFITS = ["tee", "hoodie"] as const;
export type Outfit = (typeof OUTFITS)[number];
export const POSES = ["stand", "seated"] as const;
export type Pose = (typeof POSES)[number];
export const GESTURES = ["alert_attention", "wave", "point_side", "point_down_seat", "celebrate", "look_partner", "nod", "idle"] as const;
export type GestureId = (typeof GESTURES)[number];
export const SLOTS = ["left", "right"] as const;
export type Slot = (typeof SLOTS)[number];

export const AVATAR_LABELS: Record<AvatarId, string> = { "gabriel-lorenzetti": "Gabriel Lorenzetti", "guilherme-caixalto": "Guilherme Caixalto" };
export const OUTFIT_LABELS: Record<Outfit, string> = { tee: "Camiseta", hoodie: "Moletom" };
export const POSE_LABELS: Record<Pose, string> = { stand: "Em pé", seated: "Sentado no aviso" };
export const GESTURE_LABELS: Record<GestureId, string> = {
  alert_attention: "Atenção",
  wave: "Acenar",
  point_side: "Apontar ao lado",
  point_down_seat: "Apontar para o aviso",
  celebrate: "Comemorar",
  look_partner: "Olhar o parceiro",
  nod: "Acenar com a cabeça",
  idle: "Neutro",
};

/**
 * Quadros 2D disponíveis (recortes das pranchas aprovadas). Cada quadro é uma combinação fixa de
 * figurino + pose + gesto; o que não existe cai para o quadro neutro do MESMO avatar e figurino,
 * ou para aviso só em texto. Nunca troca de pessoa.
 */
export interface AvatarFrame { outfit: Outfit; pose: Pose; gesture: GestureId; file: string }
export const AVATAR_FRAMES: Record<AvatarId, AvatarFrame[]> = Object.fromEntries(
  AVATAR_IDS.map((id) => [id, [
    { outfit: "tee", pose: "stand", gesture: "alert_attention", file: `${id}/tee-stand-alert.webp` },
    { outfit: "tee", pose: "stand", gesture: "wave", file: `${id}/tee-stand-wave.webp` },
    { outfit: "tee", pose: "stand", gesture: "point_side", file: `${id}/tee-stand-point-side.webp` },
    { outfit: "hoodie", pose: "seated", gesture: "idle", file: `${id}/hoodie-seated-idle.webp` },
    { outfit: "hoodie", pose: "seated", gesture: "point_down_seat", file: `${id}/hoodie-seated-point-down.webp` },
    { outfit: "hoodie", pose: "stand", gesture: "celebrate", file: `${id}/hoodie-stand-celebrate.webp` },
  ]]),
) as Record<AvatarId, AvatarFrame[]>;

/** Quadro neutro por figurino (fallback): camiseta = em pé/atenção; moletom = sentado/neutro. */
const NEUTRAL: Record<Outfit, { pose: Pose; gesture: GestureId }> = {
  tee: { pose: "stand", gesture: "alert_attention" },
  hoodie: { pose: "seated", gesture: "idle" },
};
/** Gestos sem quadro próprio que reaproveitam um quadro do mesmo figurino e pose (o movimento é feito na animação). */
const GESTURE_ALIASES: Partial<Record<GestureId, GestureId>> = { look_partner: "alert_attention", nod: "alert_attention", idle: "alert_attention" };

export interface ResolvedFrame { frame: AvatarFrame | null; exact: boolean; reason: string | null }

export function resolveFrame(avatarId: AvatarId, outfit: Outfit, pose: Pose, gesture: GestureId): ResolvedFrame {
  const frames = AVATAR_FRAMES[avatarId] ?? [];
  const find = (p: Pose, g: GestureId) => frames.find((f) => f.outfit === outfit && f.pose === p && f.gesture === g) ?? null;
  const exact = find(pose, gesture);
  if (exact) return { frame: exact, exact: true, reason: null };
  const alias = GESTURE_ALIASES[gesture];
  const aliased = alias ? find(pose, alias) : null;
  if (aliased) return { frame: aliased, exact: false, reason: `Gesto "${GESTURE_LABELS[gesture]}" usa o quadro "${GESTURE_LABELS[aliased.gesture]}" com movimento leve.` };
  const neutral = find(NEUTRAL[outfit].pose, NEUTRAL[outfit].gesture);
  if (neutral) return { frame: neutral, exact: false, reason: `Sem quadro para ${OUTFIT_LABELS[outfit]} · ${POSE_LABELS[pose]} · ${GESTURE_LABELS[gesture]}: usa o neutro do mesmo figurino.` };
  return { frame: null, exact: false, reason: "Sem quadro disponível: aviso só em texto." };
}

// ------------------------------------------------------------------ elenco

export const CAST_MODES = ["gabriel", "guilherme", "duo"] as const;
export type CastMode = (typeof CAST_MODES)[number];
export const CAST_MODE_LABELS: Record<CastMode, string> = { gabriel: "Gabriel", guilherme: "Guilherme", duo: "Os dois" };

export const castMemberSchema = z.object({
  avatarId: z.enum(AVATAR_IDS),
  outfit: z.enum(OUTFITS).default("tee"),
  pose: z.enum(POSES).default("stand"),
  gestureId: z.enum(GESTURES).default("alert_attention"),
  slot: z.enum(SLOTS).default("left"),
});
export type CastMember = z.infer<typeof castMemberSchema>;

export const DUO_PRESETS = ["side_by_side", "stand_and_seated", "look_and_reply", "celebrate_together"] as const;
export type DuoPreset = (typeof DUO_PRESETS)[number];
export const DUO_PRESET_LABELS: Record<DuoPreset, string> = {
  side_by_side: "Lado a lado",
  stand_and_seated: "Em pé + sentado no aviso",
  look_and_reply: "Olhar e resposta",
  celebrate_together: "Comemoração conjunta",
};
/** Presets de dupla: Gabriel à esquerda, Guilherme à direita (sem espelhar logo, tênis ou tatuagem). */
export function duoPreset(preset: DuoPreset): CastMember[] {
  const g = (o: Partial<CastMember>): CastMember => castMemberSchema.parse({ avatarId: "gabriel-lorenzetti", slot: "left", ...o });
  const u = (o: Partial<CastMember>): CastMember => castMemberSchema.parse({ avatarId: "guilherme-caixalto", slot: "right", ...o });
  switch (preset) {
    case "side_by_side": return [g({ outfit: "tee", gestureId: "wave" }), u({ outfit: "tee", gestureId: "alert_attention" })];
    case "stand_and_seated": return [g({ outfit: "tee", gestureId: "point_side" }), u({ outfit: "hoodie", pose: "seated", gestureId: "idle" })];
    case "look_and_reply": return [g({ outfit: "tee", gestureId: "point_side" }), u({ outfit: "tee", gestureId: "nod" })];
    case "celebrate_together": return [g({ outfit: "hoodie", gestureId: "celebrate" }), u({ outfit: "hoodie", gestureId: "celebrate" })];
  }
}

export const AVATAR_OF_MODE: Record<Exclude<CastMode, "duo">, AvatarId> = { gabriel: "gabriel-lorenzetti", guilherme: "guilherme-caixalto" };

/** Valida o elenco contra o modo: IDs únicos, quantidade certa, slots sem colisão. */
export function castErrors(mode: CastMode, cast: CastMember[]): string[] {
  const errors: string[] = [];
  const ids = cast.map((c) => c.avatarId);
  if (new Set(ids).size !== ids.length) errors.push("Cada pessoa aparece uma única vez no aviso.");
  if (mode === "duo") {
    if (cast.length !== 2 || !ids.includes("gabriel-lorenzetti") || !ids.includes("guilherme-caixalto")) errors.push("No modo dupla, escolha Gabriel e Guilherme.");
    if (cast.length === 2 && cast[0].slot === cast[1].slot) errors.push("Gabriel e Guilherme não podem ocupar a mesma posição.");
  } else if (cast.length !== 1 || cast[0].avatarId !== AVATAR_OF_MODE[mode]) {
    errors.push(`No modo ${CAST_MODE_LABELS[mode]}, o elenco tem só ${AVATAR_LABELS[AVATAR_OF_MODE[mode]]}.`);
  }
  return errors;
}

/** Elenco padrão para um modo (avisos antigos/sem elenco viram Gabriel). */
export function defaultCast(mode: CastMode): CastMember[] {
  if (mode === "duo") return duoPreset("side_by_side");
  return [castMemberSchema.parse({ avatarId: AVATAR_OF_MODE[mode], slot: mode === "gabriel" ? "left" : "right" })];
}

// ------------------------------------------------------------------ aviso

export const NOTICE_TEXT_MAX = 85;
export const AVATAR_NOTICE_TYPES = ["aviso", "lembrete", "coletivo"] as const;
export const AVATAR_NOTICE_TYPE_LABELS: Record<(typeof AVATAR_NOTICE_TYPES)[number], string> = { aviso: "Aviso", lembrete: "Lembrete", coletivo: "Ação coletiva" };
export const AVATAR_WINDOWS = ["free", "prep", "during", "post"] as const;
export type AvatarWindow = (typeof AVATAR_WINDOWS)[number];
export const AVATAR_WINDOW_LABELS: Record<AvatarWindow, string> = { free: "Tela Livre", prep: "Preparação", during: "Durante a aula", post: "Pós-aula" };
export const AVATAR_NOTICE_STATUSES = ["draft", "scheduled", "paused", "ended"] as const;
export type AvatarNoticeStatus = (typeof AVATAR_NOTICE_STATUSES)[number];
export const AVATAR_STATUS_LABELS: Record<AvatarNoticeStatus | "active", string> = { draft: "Rascunho", scheduled: "Programado", active: "Ativo", paused: "Pausado", ended: "Encerrado" };

/** Quanto tempo uma ocorrência continua válida depois do horário (TV desligada/ocupada). */
export const OCCURRENCE_VALIDITY_MS = 10 * 60_000;

export const avatarNoticeInputSchema = z
  .object({
    title: z.string().trim().min(1, "Informe o título.").max(60),
    /** Texto curto exibido literalmente (nunca como HTML). */
    text: z.string().trim().min(1, "Escreva o texto do aviso.").max(NOTICE_TEXT_MAX, `Use no máximo ${NOTICE_TEXT_MAX} caracteres.`),
    type: z.enum(AVATAR_NOTICE_TYPES).default("aviso"),
    /** 1 = baixa, 2 = normal, 3 = alta (passa na frente e não é adiada na contagem crítica). */
    priority: z.number().int().min(1).max(3).default(2),
    startDate: z.string().regex(DATE_RE),
    time: z.string().regex(TIME_RE),
    repeat: z.enum(["none", "weekly"]).default("none"),
    /** Dias da semana (0 = domingo) quando semanal. */
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    endDate: z.string().regex(DATE_RE).nullable().default(null),
    durationSec: z.number().int().min(3).max(15).default(6),
    windows: z.array(z.enum(AVATAR_WINDOWS)).min(1, "Escolha ao menos uma janela.").default(["free"]),
    /** Salas de destino (vazio = todas) e TVs específicas (vazio = todas as TVs das salas). */
    rooms: z.array(z.string().min(1).max(64)).max(20).default([]),
    devices: z.array(z.string().min(1).max(64)).max(40).default([]),
    castMode: z.enum(CAST_MODES).default("gabriel"),
    cast: z.array(castMemberSchema).max(2).default([]),
  })
  .superRefine((n, ctx) => {
    if (n.repeat === "weekly" && n.weekdays.length === 0) ctx.addIssue({ code: "custom", path: ["weekdays"], message: "Escolha os dias da semana." });
    if (n.endDate && n.endDate < n.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "A data final é anterior à inicial." });
    for (const msg of castErrors(n.castMode, n.cast.length ? n.cast : defaultCast(n.castMode))) ctx.addIssue({ code: "custom", path: ["cast"], message: msg });
  })
  .transform((n) => ({ ...n, cast: n.cast.length ? n.cast : defaultCast(n.castMode), weekdays: [...new Set(n.weekdays)].sort() }));
export type AvatarNoticeInput = z.input<typeof avatarNoticeInputSchema>;
export type AvatarNoticeFields = z.output<typeof avatarNoticeInputSchema>;

export interface AvatarNotice extends AvatarNoticeFields {
  id: string;
  status: AvatarNoticeStatus;
  revision: number;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Normaliza um aviso antigo/sem elenco: Gabriel por padrão, sem migração destrutiva. */
export function normalizeCast<T extends { castMode?: CastMode | null; cast?: CastMember[] | null }>(n: T): { castMode: CastMode; cast: CastMember[] } {
  const castMode = n.castMode ?? "gabriel";
  const cast = n.cast && n.cast.length && castErrors(castMode, n.cast).length === 0 ? n.cast : defaultCast(castMode);
  return { castMode, cast };
}

/** Texto seguro: remove controles e normaliza espaços (a TV renderiza como texto, nunca HTML). */
export function sanitizeNoticeText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
}

// ------------------------------------------------------------------ ocorrências

export interface Occurrence {
  noticeId: string;
  /** Chave estável da ocorrência (data+hora de Brasília, ou "now-<id>" para envio imediato). */
  occurrenceKey: string;
  startMs: number;
  expiresMs: number;
  priority: number;
  /** Envio imediato: destino conferido pelo admin (substitui salas/TVs do aviso). */
  target?: { rooms: string[]; devices: string[] };
}

export function brtMs(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00-03:00`);
}

/** Ocorrências programadas que se sobrepõem a [fromMs, toMs]. Só "scheduled" gera ocorrências. */
export function occurrencesBetween(n: AvatarNotice, fromMs: number, toMs: number): Occurrence[] {
  if (n.status !== "scheduled") return [];
  const out: Occurrence[] = [];
  const firstDate = zonedParts(fromMs - OCCURRENCE_VALIDITY_MS).date;
  const lastDate = zonedParts(toMs).date;
  for (let d = firstDate < n.startDate ? n.startDate : firstDate; d <= lastDate; d = addDays(d, 1)) {
    if (n.endDate && d > n.endDate) break;
    if (n.repeat === "none" && d !== n.startDate) continue;
    if (n.repeat === "weekly" && !n.weekdays.includes(weekdayOf(d))) continue;
    const startMs = brtMs(d, n.time);
    const expiresMs = startMs + OCCURRENCE_VALIDITY_MS;
    if (expiresMs > fromMs && startMs <= toMs) out.push({ noticeId: n.id, occurrenceKey: `${d}T${n.time}`, startMs, expiresMs, priority: n.priority });
    if (n.repeat === "none") break;
  }
  return out;
}

/** Status mostrado no painel: "Ativo" quando programado e há ocorrência válida agora. */
export function displayStatus(n: AvatarNotice, nowMs: number): AvatarNoticeStatus | "active" {
  if (n.status !== "scheduled") return n.status;
  if (occurrencesBetween(n, nowMs, nowMs).length) return "active";
  const lastDate = n.repeat === "none" ? n.startDate : n.endDate;
  if (lastDate && brtMs(lastDate, n.time) + OCCURRENCE_VALIDITY_MS < nowMs) return "ended";
  return "scheduled";
}

/** Chave de exibição por destino (dedup de retry/reconexão/reload). */
export const deliveryKey = (noticeId: string, occurrenceKey: string, target: string) => `${noticeId}|${occurrenceKey}|${target}`;

/**
 * Destino do aviso: a sala. A TV abre só pelo link da sala (o pareamento por código e a escolha de
 * TVs pareadas foram retirados em 28/12/2026), então `devices` gravado em avisos antigos é ignorado:
 * todas as TVs abertas com o link da sala recebem.
 */
export function targetsDevice(n: Pick<AvatarNotice, "rooms" | "devices">, roomId: string, _deviceId: string | null): boolean {
  return !n.rooms.length || n.rooms.includes(roomId);
}

// ------------------------------------------------------------------ janela da aula

/** Em qual janela a TV está agora, pela posição do relógio da sala (estado autorizado, não render). */
export function windowOf(pos: ClockPosition | null): AvatarWindow {
  if (!pos || !pos.segment || pos.phase === "waiting") return "free";
  if (pos.phase === "finished" || pos.phase === "cancelled") return "post";
  if (pos.phase === "preparing") return "prep";
  if (pos.segment.format === "none" && pos.segment.kind !== "prep") return "free";
  return "during";
}

/** Contagem crítica: preparação ou fim de etapa cronometrada nos últimos 10 s. Avisos comuns esperam. */
export function isCriticalCountdown(pos: ClockPosition | null): boolean {
  if (!pos || pos.status !== "running" || pos.remainingMs === null) return false;
  if (pos.phase !== "preparing" && pos.phase !== "running" && pos.phase !== "resting") return false;
  return pos.remainingMs <= 10_000;
}

export type QueueItem<N> = { notice: N; occurrence: Occurrence; key: string };

/**
 * Fila da TV: ocorrências válidas agora, para este destino, ainda não exibidas, na janela permitida.
 * Ordem estável: prioridade (alta primeiro), horário, id. Limitada a `limit` itens.
 * Em contagem crítica só passam avisos de prioridade alta.
 */
export function avatarQueue<N extends AvatarNotice>(
  notices: N[],
  extra: Occurrence[],
  opts: { roomId: string; deviceId: string | null; target: string; nowMs: number; pos: ClockPosition | null; displayed: ReadonlySet<string>; limit?: number },
): QueueItem<N>[] {
  const win = windowOf(opts.pos);
  const critical = isCriticalCountdown(opts.pos);
  const byId = new Map(notices.map((n) => [n.id, n]));
  // Programadas: só avisos "scheduled" geram (occurrencesBetween). Envio imediato: ocorrência própria
  // criada pelo admin, vale para o destino conferido, independente do status de agenda.
  const scheduled = notices.flatMap((n) => occurrencesBetween(n, opts.nowMs, opts.nowMs));
  const manual = extra.filter((o) => o.startMs <= opts.nowMs && o.expiresMs > opts.nowMs);
  return [...scheduled, ...manual]
    .map((o) => ({ occurrence: o, notice: byId.get(o.noticeId), key: deliveryKey(o.noticeId, o.occurrenceKey, opts.target) }))
    .filter((q): q is QueueItem<N> => !!q.notice)
    .filter(({ notice, occurrence, key }) => targetsDevice(occurrence.target ?? notice, opts.roomId, opts.deviceId) && notice.windows.includes(win) && !opts.displayed.has(key))
    .filter(({ notice }) => !critical || notice.priority >= 3)
    .sort((a, b) => b.notice.priority - a.notice.priority || a.occurrence.startMs - b.occurrence.startMs || a.notice.id.localeCompare(b.notice.id) || a.occurrence.occurrenceKey.localeCompare(b.occurrence.occurrenceKey))
    .slice(0, opts.limit ?? 5);
}

export const AVATAR_LOG_EVENTS = ["created", "edited", "scheduled", "paused", "ended", "sent", "displayed", "expired", "failed"] as const;
export type AvatarLogEvent = (typeof AVATAR_LOG_EVENTS)[number];
export const AVATAR_LOG_LABELS: Record<AvatarLogEvent, string> = {
  created: "Criado", edited: "Editado", scheduled: "Programado", paused: "Pausado", ended: "Encerrado",
  sent: "Enviado", displayed: "Exibido", expired: "Expirado", failed: "Falhou",
};
