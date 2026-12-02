import { z } from "zod";
import type { ClockPosition } from "./clock";
import { DATE_RE, TIME_RE, zonedParts } from "./schedule";

/**
 * Avisos institucionais exibidos temporariamente na TV.
 * O agendamento é uma função pura do relógio: o mesmo aviso aparece nos mesmos instantes
 * em qualquer TV, e avisos de janelas passadas nunca são "recuperados" após reconexão.
 */
export const NOTICE_ANIMATIONS = ["fade", "slide", "rise", "institutional"] as const;
export const NOTICE_PRESENTATIONS = ["fullscreen", "band", "side", "modal"] as const;

export const NOTICE_ANIMATION_LABELS: Record<(typeof NOTICE_ANIMATIONS)[number], string> = {
  fade: "Fade",
  slide: "Deslizamento lateral",
  rise: "Entrada suave",
  institutional: "Transição institucional",
};
export const NOTICE_PRESENTATION_LABELS: Record<(typeof NOTICE_PRESENTATIONS)[number], string> = {
  fullscreen: "Tela cheia",
  band: "Faixa inferior",
  side: "Painel lateral",
  modal: "Modal de destaque",
};

export const noticeSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(80).default(""),
  message: z.string().max(400).default(""),
  active: z.boolean().default(true),
  startDate: z.string().regex(DATE_RE).nullable().default(null),
  endDate: z.string().regex(DATE_RE).nullable().default(null),
  /** Janela diária de exibição (Brasília). null = dia todo. */
  startTime: z.string().regex(TIME_RE).nullable().default(null),
  endTime: z.string().regex(TIME_RE).nullable().default(null),
  /** Salas onde aparece; vazio = todas. */
  rooms: z.array(z.string().max(64)).max(20).default([]),
  /** "interval": a cada N minutos · "frequency": N vezes por hora (intervalo calculado). */
  mode: z.enum(["interval", "frequency"]).default("interval"),
  intervalMin: z.number().int().min(1).max(240).default(15),
  perHour: z.number().int().min(1).max(60).default(4),
  durationSec: z.number().int().min(3).max(120).default(10),
  animation: z.enum(NOTICE_ANIMATIONS).default("fade"),
  presentation: z.enum(NOTICE_PRESENTATIONS).default("band"),
  /** 1 = baixa, 2 = normal, 3 = alta. */
  priority: z.number().int().min(1).max(3).default(2),
});
export type Notice = z.infer<typeof noticeSchema>;
export type NoticeInput = z.input<typeof noticeSchema>;

/** Converte avisos antigos ({ id, text, active }) para o formato atual. */
export function normalizeNotice(raw: unknown): Notice | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const legacy = typeof value.text === "string" && value.message === undefined;
  const parsed = noticeSchema.safeParse(legacy ? { ...value, message: value.text, title: value.title ?? "" } : value);
  return parsed.success ? parsed.data : null;
}

export function normalizeNotices(raw: unknown): Notice[] {
  return Array.isArray(raw) ? raw.map(normalizeNotice).filter((n): n is Notice => n !== null) : [];
}

/** Intervalo planejado (ms). Frequência por hora é convertida: 4×/h = 15 min, 3×/h = 20 min. */
export function noticeIntervalMs(notice: Pick<Notice, "mode" | "intervalMin" | "perHour">): number {
  return notice.mode === "frequency" ? Math.round(3_600_000 / notice.perHour) : notice.intervalMin * 60_000;
}

export const perHourToIntervalMin = (perHour: number) => Math.round((60 / Math.max(1, perHour)) * 100) / 100;
export const intervalToPerHour = (intervalMin: number) => Math.round((60 / Math.max(1, intervalMin)) * 100) / 100;

/** Validação de agenda: a apresentação precisa caber no intervalo (sem exibições sobrepostas). */
export function validateNotice(notice: Notice): string[] {
  const errors: string[] = [];
  const interval = noticeIntervalMs(notice);
  if (notice.durationSec * 1000 >= interval) errors.push("A duração da apresentação precisa ser menor que o intervalo entre exibições.");
  if (notice.startDate && notice.endDate && notice.endDate < notice.startDate) errors.push("A data de encerramento é anterior à data de início.");
  if ((notice.startTime === null) !== (notice.endTime === null)) errors.push("Informe o horário inicial e final da janela, ou deixe ambos vazios.");
  if (notice.startTime && notice.endTime && notice.endTime <= notice.startTime) errors.push("O horário final precisa ser depois do inicial.");
  if (!notice.title.trim() && !notice.message.trim()) errors.push("Informe um título ou uma mensagem.");
  return errors;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** O aviso pode aparecer agora nesta sala (ativo, dentro do período e da janela diária)? */
export function isNoticeEligible(notice: Notice, nowMs: number, roomId: string | null): boolean {
  if (!notice.active) return false;
  if (notice.rooms.length && (!roomId || !notice.rooms.includes(roomId))) return false;
  const now = zonedParts(nowMs);
  if (notice.startDate && now.date < notice.startDate) return false;
  if (notice.endDate && now.date > notice.endDate) return false;
  if (notice.startTime && notice.endTime) {
    if (now.minutes < minutesOf(notice.startTime) || now.minutes >= minutesOf(notice.endTime)) return false;
  }
  return true;
}

function hashOffset(id: string, modulo: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % Math.max(1, modulo);
}

export interface NoticeSlot {
  /** Chave estável da exibição (evita repetir a mesma). */
  key: string;
  startMs: number;
  endMs: number;
  /** Até quando a exibição ainda pode ser feita com atraso (início da próxima). */
  deadlineMs: number;
}

/**
 * Exibição corrente/mais recente do aviso. Cada aviso tem um deslocamento estável
 * (derivado do id) para que vários avisos não apareçam ao mesmo tempo.
 */
export function noticeSlot(notice: Notice, nowMs: number): NoticeSlot {
  const interval = noticeIntervalMs(notice);
  const offset = hashOffset(notice.id, interval);
  const startMs = Math.floor((nowMs - offset) / interval) * interval + offset;
  return { key: `${notice.id}:${startMs}`, startMs, endMs: startMs + notice.durationSec * 1000, deadlineMs: startMs + interval };
}

/** Próximas exibições (prévia da distribuição na próxima hora). */
export function noticeDistribution(notice: Notice, fromMs: number, windowMs = 3_600_000): number[] {
  const interval = noticeIntervalMs(notice);
  const first = noticeSlot(notice, fromMs).startMs;
  const out: number[] = [];
  for (let t = first < fromMs ? first + interval : first; t < fromMs + windowMs && out.length < 120; t += interval) {
    if (isNoticeEligible(notice, t, notice.rooms[0] ?? null)) out.push(t);
  }
  return out;
}

/**
 * Política de segurança do cronômetro:
 * - "blocked": preparação, largada, últimos segundos e transição crítica → adiar aviso;
 * - "compact": atividade em andamento → só faixa inferior ou painel lateral;
 * - "full": sem sessão, pausado, aguardando ou finalizado → qualquer apresentação.
 */
export type NoticeAllowance = "blocked" | "compact" | "full";

export function noticeAllowance(pos: ClockPosition | null, warningShown = false): NoticeAllowance {
  if (!pos) return "full";
  switch (pos.phase) {
    case "waiting":
    case "paused":
    case "finished":
    case "cancelled":
      return "full";
    case "preparing":
    case "transition":
      return "blocked";
    default: {
      if (warningShown) return "blocked";
      if (pos.segment?.direction === "down" && pos.remainingMs !== null && pos.remainingMs <= 10_000) return "blocked";
      if (pos.segment && pos.elapsedMs < 3_000) return "blocked"; // largada
      return "compact";
    }
  }
}

/** Ajusta a apresentação conforme a política (cronômetro sempre visível em atividade). */
export function effectivePresentation(notice: Notice, allowance: NoticeAllowance): Notice["presentation"] | null {
  if (allowance === "blocked") return null;
  if (allowance === "compact" && (notice.presentation === "fullscreen" || notice.presentation === "modal")) return "band";
  return notice.presentation;
}

/**
 * Aviso a exibir agora: entre os elegíveis cuja exibição está aberta, o de maior prioridade.
 * `lateOk` permite mostrar com atraso (até o início da próxima janela) um aviso adiado.
 */
export function dueNotice(
  notices: Notice[],
  nowMs: number,
  roomId: string | null,
  shownKeys: ReadonlySet<string>,
  lateOk = true,
): { notice: Notice; slot: NoticeSlot } | null {
  const candidates: Array<{ notice: Notice; slot: NoticeSlot }> = [];
  for (const notice of notices) {
    if (!isNoticeEligible(notice, nowMs, roomId)) continue;
    const slot = noticeSlot(notice, nowMs);
    if (shownKeys.has(slot.key)) continue;
    const open = nowMs < slot.endMs || (lateOk && nowMs < slot.deadlineMs - notice.durationSec * 1000);
    if (open) candidates.push({ notice, slot });
  }
  candidates.sort((a, b) => b.notice.priority - a.notice.priority || a.slot.startMs - b.slot.startMs);
  return candidates[0] ?? null;
}
