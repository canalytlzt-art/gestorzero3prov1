import type { ClockPosition } from "./clock";
import { type Block, type ProgramContent, estimateBlockSec } from "./model";
import { timeToMinutes } from "./schedule";
import type { Segment } from "./timeline";

/**
 * Planejamento da aula: duração de cada etapa, horários previstos e saldo de tempo.
 * A duração de uma etapa inclui a preparação do bloco.
 */
export type DurationSource = "timer" | "planned" | "derived" | "unset";

export interface BlockDuration {
  /** Duração considerada no planejamento (s); null = indefinida (bloco aberto sem plano). */
  sec: number | null;
  /** De onde vem o valor e o que a edição altera. */
  source: DurationSource;
  /** Preparação incluída (s). */
  prepSec: number;
  /** Duração do cronômetro quando difere do planejado (para avisos). */
  timerSec: number | null;
}

const prepOf = (block: Block, defaultPrepSec: number) => (block.timer.format === "none" ? 0 : block.prepSec ?? defaultPrepSec);

/** Duração de planejamento de uma etapa e qual campo ela controla. */
export function blockDurationSec(block: Block, defaultPrepSec = 10): BlockDuration {
  const prepSec = prepOf(block, defaultPrepSec);
  const timerSec = estimateBlockSec(block, defaultPrepSec);
  const t = block.timer;
  const singleDuration = t.format === "amrap" || t.format === "countdown" || ((t.format === "for_time" || t.format === "stopwatch" || t.format === "rounds_for_time") && t.capSec !== null);
  if (singleDuration) return { sec: timerSec, source: "timer", prepSec, timerSec };
  // Conteúdos salvos antes da V1.2 podem não ter plannedSec/classDurationMin.
  if (block.plannedSec !== null && block.plannedSec !== undefined) return { sec: block.plannedSec, source: "planned", prepSec, timerSec };
  if (timerSec !== null) return { sec: timerSec, source: "derived", prepSec, timerSec };
  return { sec: null, source: "unset", prepSec, timerSec };
}

/**
 * Aplica uma nova duração (s, incluindo preparação) à etapa.
 * - Formatos de duração única (AMRAP, Countdown, For Time/Stopwatch com cap): altera o cronômetro.
 * - Demais (blocos abertos ou compostos como EMOM/Tabata): altera só a duração planejada.
 */
export function setBlockDurationSec(block: Block, totalSec: number, defaultPrepSec = 10): Block {
  const sec = Math.max(0, Math.round(totalSec));
  const prep = prepOf(block, defaultPrepSec);
  const core = Math.max(1, sec - prep);
  const t = block.timer;
  if (t.format === "amrap" || t.format === "countdown") return { ...block, timer: { ...t, durationSec: core }, plannedSec: null };
  if ((t.format === "for_time" || t.format === "stopwatch" || t.format === "rounds_for_time") && t.capSec !== null) {
    return { ...block, timer: { ...t, capSec: core }, plannedSec: null };
  }
  return { ...block, plannedSec: sec };
}

export interface ScheduleRow {
  blockId: string;
  index: number;
  durationSec: number | null;
  source: DurationSource;
  /** Deslocamento (s) desde o início da aula. */
  startOffsetSec: number;
  endOffsetSec: number;
  /** Horários previstos HH:MM quando o início da aula é conhecido. */
  startTime: string | null;
  endTime: string | null;
  /** A etapa termina depois do fim previsto da aula. */
  overflow: boolean;
}

export interface ScheduleSummary {
  rows: ScheduleRow[];
  totalSec: number;
  distributedSec: number;
  availableSec: number;
  exceededSec: number;
  /** Etapas sem duração definida (contadas como 0). */
  undefinedCount: number;
}

const fmtTime = (minutesOfDay: number) => {
  const m = ((Math.floor(minutesOfDay) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Recalcula início/fim previstos e o saldo de tempo da aula. */
export function planSchedule(content: ProgramContent, classStartTime: string | null = null): ScheduleSummary {
  const totalSec = (content.classDurationMin ?? 60) * 60;
  const base = classStartTime ? timeToMinutes(classStartTime) : null;
  let cursor = 0;
  let undefinedCount = 0;
  const rows: ScheduleRow[] = content.blocks.map((block, index) => {
    const d = blockDurationSec(block, content.defaultPrepSec);
    if (d.sec === null) undefinedCount += 1;
    const start = cursor;
    cursor += d.sec ?? 0;
    return {
      blockId: block.id,
      index,
      durationSec: d.sec,
      source: d.source,
      startOffsetSec: start,
      endOffsetSec: cursor,
      startTime: base === null ? null : fmtTime(base + start / 60),
      endTime: base === null ? null : fmtTime(base + cursor / 60),
      overflow: cursor > totalSec,
    };
  });
  return {
    rows,
    totalSec,
    distributedSec: cursor,
    availableSec: Math.max(0, totalSec - cursor),
    exceededSec: Math.max(0, cursor - totalSec),
    undefinedCount,
  };
}

/** Insere um bloco em qualquer posição (0 = início; blocks.length = final). */
export function insertBlock(content: ProgramContent, block: Block, position: number): ProgramContent {
  const blocks = [...content.blocks];
  blocks.splice(Math.max(0, Math.min(position, blocks.length)), 0, block);
  return { ...content, blocks };
}

/** Move um bloco da posição `from` para `to` (arrastar e soltar). */
export function moveBlock(content: ProgramContent, from: number, to: number): ProgramContent {
  if (from === to || from < 0 || from >= content.blocks.length) return content;
  const blocks = [...content.blocks];
  const [item] = blocks.splice(from, 1);
  blocks.splice(Math.max(0, Math.min(to, blocks.length)), 0, item);
  return { ...content, blocks };
}

/**
 * Progresso geral da aula (0..1) a partir da posição do cronômetro e do plano.
 * Blocos concluídos contam pela duração planejada; o atual, pela fração de segmentos percorridos.
 */
export function classProgress(content: ProgramContent, timeline: Segment[], pos: ClockPosition | null): number {
  if (!pos || pos.phase === "waiting") return 0;
  if (pos.phase === "finished") return 1;
  const summary = planSchedule(content);
  const total = Math.max(summary.totalSec, summary.distributedSec, 1);
  const blockIndex = pos.segment?.blockIndex ?? 0;
  const done = summary.rows.slice(0, blockIndex).reduce((sum, row) => sum + (row.durationSec ?? 0), 0);
  const blockSegments = timeline.filter((s) => s.blockIndex === blockIndex);
  const position = blockSegments.findIndex((s) => s.index === pos.segmentIndex);
  const fraction = blockSegments.length ? (Math.max(0, position) + (pos.segmentProgress ?? 0.5)) / blockSegments.length : 0;
  const current = (summary.rows[blockIndex]?.durationSec ?? 0) * Math.min(1, fraction);
  return Math.min(1, (done + current) / total);
}

/** Tempo até a próxima troca de etapa (ms) e se o aviso antecipado deve aparecer. */
export function transitionWarning(timeline: Segment[], pos: ClockPosition | null): { show: boolean; remainingMs: number | null; nextBlockIndex: number | null } {
  if (!pos || !pos.segment) return { show: false, remainingMs: null, nextBlockIndex: null };
  const segment = pos.segment;
  const next = timeline[pos.segmentIndex + 1];
  const nextBlockIndex = next && next.blockIndex !== segment.blockIndex ? next.blockIndex : null;
  if (pos.phase === "transition") return { show: true, remainingMs: 0, nextBlockIndex: next?.blockIndex ?? null };
  if (!segment.blockEnd || !next || pos.remainingMs === null || pos.phase === "paused") return { show: false, remainingMs: pos.remainingMs, nextBlockIndex };
  const show = (segment.warnBeforeMs ?? 0) > 0 && pos.remainingMs <= segment.warnBeforeMs && pos.remainingMs > 0;
  return { show, remainingMs: pos.remainingMs, nextBlockIndex };
}
