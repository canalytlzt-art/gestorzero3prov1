import type { Segment } from "./timeline";

/**
 * Máquina de estados do cronômetro.
 *
 * Nunca decrementa contadores: o estado guarda âncoras de tempo (ms do servidor)
 * e a posição é sempre calculada como função pura de (timeline, estado, agora).
 * Assim TV, celular e computador produzem o mesmo valor a partir do mesmo estado,
 * e não há deriva por setInterval, aba em segundo plano ou recarga da página.
 */
export type ClockStatus = "waiting" | "running" | "paused" | "finished" | "cancelled";

/** Fase exibida (derivada): equivale aos estados pedidos na especificação. */
export type ClockPhase =
  | "waiting" // Aguardando
  | "preparing" // Preparação
  | "running" // Em execução
  | "paused" // Pausado
  | "resting" // Descansando
  | "transition" // Em transição (aguardando o coach avançar)
  | "finished" // Finalizado
  | "cancelled"; // Cancelado

export interface ClockState {
  status: ClockStatus;
  segmentIndex: number;
  /** Início virtual do segmento atual (já descontadas as pausas). */
  segmentStartedAt: number | null;
  pausedAt: number | null;
  endedAt: number | null;
  /** Ajustes de duração por segmento (ms, pode ser negativo). */
  adjustmentsMs: Record<number, number>;
  /** Tempo realmente decorrido em cada segmento já concluído. */
  completedMs: Record<number, number>;
  /** Etapas que o coach mandou segurar no fim ("adiar transição"). Opcional p/ estados antigos. */
  holds?: Record<number, boolean>;
  /**
   * Memória por etapa (bloco): ponto exato em que o coach saiu dela. Ao voltar, a etapa
   * retorna PAUSADA no mesmo tempo (sem nova largada). Opcional p/ estados antigos.
   */
  stepMemory?: Record<number, { segmentIndex: number; elapsedMs: number }>;
}

export const CLOCK_ACTIONS = ["start", "pause", "resume", "next", "prev", "finish", "cancel", "reset", "hold", "stepNext", "stepPrev"] as const;
export type ClockAction = (typeof CLOCK_ACTIONS)[number];

export type ClockCommand =
  /**
   * expectSegment: etapa que o coach via ao tocar. Se a etapa já mudou (ex.: a preparação
   * terminou enquanto o comando viajava), "avançar"/"retornar" é recusado em vez de pular
   * uma etapa errada.
   */
  | { action: ClockAction; expectSegment?: number }
  | { action: "adjust"; deltaMs: number };

export interface ClockResult {
  ok: boolean;
  state: ClockState;
  code?: "invalid_transition" | "empty_timeline" | "no_duration" | "invalid_value";
  message?: string;
  warning?: "clamped_to_elapsed";
}

export interface ClockPosition {
  phase: ClockPhase;
  status: ClockStatus;
  segmentIndex: number;
  segment: Segment | null;
  /** Duração efetiva do segmento atual (com ajustes); null = aberto. */
  durationMs: number | null;
  elapsedMs: number;
  remainingMs: number | null;
  /** Valor principal do display: regressivo ou progressivo conforme o segmento. */
  displayMs: number;
  /** Tempo esportivo acumulado (sem preparação, salvo configuração). */
  sportElapsedMs: number;
  /** 0..1 dentro do segmento (null quando aberto). */
  segmentProgress: number | null;
  /** Segmento terminou e aguarda "avançar". */
  awaitingNext: boolean;
  /** Todos os segmentos terminaram (ainda não normalizado para finished). */
  complete: boolean;
}

export const MAX_ADJUST_MS = 60 * 60 * 1000;

export function initialClock(): ClockState {
  return {
    status: "waiting",
    segmentIndex: 0,
    segmentStartedAt: null,
    pausedAt: null,
    endedAt: null,
    adjustmentsMs: {},
    completedMs: {},
    holds: {},
  };
}

export function effectiveDurationMs(segments: Segment[], clock: ClockState, index: number): number | null {
  const segment = segments[index];
  if (!segment || segment.durationMs === null) return null;
  return Math.max(0, segment.durationMs + (clock.adjustmentsMs[index] ?? 0));
}

function sumSport(segments: Segment[], completed: Record<number, number>, before: number): number {
  let total = 0;
  for (let i = 0; i < before; i += 1) {
    if (segments[i]?.countsSport) total += completed[i] ?? 0;
  }
  return total;
}

/** Instante de referência: congelado quando pausado/encerrado. */
function referenceTime(clock: ClockState, now: number): number {
  if (clock.status === "paused" && clock.pausedAt !== null) return clock.pausedAt;
  if ((clock.status === "finished" || clock.status === "cancelled") && clock.endedAt !== null) return clock.endedAt;
  return now;
}

interface Walk {
  index: number;
  elapsedMs: number;
  completedMs: Record<number, number>;
  awaitingNext: boolean;
  complete: boolean;
}

/** Percorre segmentos de duração fixa já vencidos a partir da âncora. */
function walk(segments: Segment[], clock: ClockState, t: number): Walk {
  const completedMs = { ...clock.completedMs };
  let index = clock.segmentIndex;
  let elapsed = clock.segmentStartedAt === null ? 0 : Math.max(0, t - clock.segmentStartedAt);
  let awaitingNext = false;
  let complete = false;
  if (clock.status === "waiting") return { index, elapsedMs: 0, completedMs, awaitingNext, complete };
  while (index < segments.length) {
    const duration = effectiveDurationMs(segments, clock, index);
    if (duration === null || elapsed < duration) break;
    const segment = segments[index];
    const held = segment.holdAtEnd || !!clock.holds?.[index];
    if (held || index === segments.length - 1) {
      elapsed = duration;
      awaitingNext = held && index < segments.length - 1;
      complete = index === segments.length - 1;
      break;
    }
    completedMs[index] = duration;
    elapsed -= duration;
    index += 1;
  }
  return { index, elapsedMs: elapsed, completedMs, awaitingNext, complete };
}

export function position(segments: Segment[], clock: ClockState, now: number): ClockPosition {
  const t = referenceTime(clock, now);
  const w = walk(segments, clock, t);
  const segment = segments[w.index] ?? null;
  const durationMs = effectiveDurationMs(segments, clock, w.index);
  const remainingMs = durationMs === null ? null : Math.max(0, durationMs - w.elapsedMs);
  const sportBase = sumSport(segments, w.completedMs, w.index);
  const sportElapsedMs = sportBase + (segment?.countsSport ? w.elapsedMs : 0);
  let phase: ClockPhase;
  if (clock.status === "waiting") phase = "waiting";
  else if (clock.status === "cancelled") phase = "cancelled";
  else if (clock.status === "finished" || w.complete) phase = "finished";
  else if (clock.status === "paused") phase = "paused";
  else if (w.awaitingNext) phase = "transition";
  else if (segment?.kind === "prep") phase = "preparing";
  else if (segment?.kind === "rest") phase = "resting";
  else phase = "running";
  const displayMs = segment?.direction === "down" && remainingMs !== null ? remainingMs : w.elapsedMs;
  return {
    phase,
    status: clock.status,
    segmentIndex: w.index,
    segment,
    durationMs,
    elapsedMs: w.elapsedMs,
    remainingMs,
    displayMs,
    sportElapsedMs,
    segmentProgress: durationMs ? Math.min(1, w.elapsedMs / durationMs) : null,
    awaitingNext: w.awaitingNext,
    complete: w.complete,
  };
}

/**
 * Reescreve a âncora para o segmento atual (sem mudar o resultado de position).
 * Necessário antes de qualquer comando.
 */
export function normalize(segments: Segment[], clock: ClockState, now: number): ClockState {
  if (clock.status !== "running" && clock.status !== "paused") return clock;
  const t = referenceTime(clock, now);
  const w = walk(segments, clock, t);
  const next: ClockState = {
    ...clock,
    segmentIndex: w.index,
    segmentStartedAt: t - w.elapsedMs,
    completedMs: w.completedMs,
  };
  if (w.complete && clock.status === "running") {
    const duration = effectiveDurationMs(segments, clock, w.index) ?? w.elapsedMs;
    return {
      ...next,
      status: "finished",
      endedAt: (next.segmentStartedAt ?? t) + duration,
      completedMs: { ...w.completedMs, [w.index]: duration },
    };
  }
  return next;
}

const fail = (state: ClockState, code: NonNullable<ClockResult["code"]>, message: string): ClockResult => ({ ok: false, state, code, message });

/** Redutor determinístico: aplica um comando no instante `now` (ms do servidor). */
export function applyClock(segments: Segment[], current: ClockState, command: ClockCommand, now: number): ClockResult {
  const clock = normalize(segments, current, now);
  const live = clock.status === "running" || clock.status === "paused";
  if (
    (command.action === "next" || command.action === "prev" || command.action === "stepNext" || command.action === "stepPrev") &&
    "expectSegment" in command &&
    command.expectSegment !== undefined &&
    live &&
    command.expectSegment !== clock.segmentIndex
  ) {
    return fail(clock, "invalid_transition", "A etapa mudou antes do comando chegar. Confira o cronômetro e tente novamente.");
  }
  switch (command.action) {
    case "start": {
      if (clock.status !== "waiting") return fail(clock, "invalid_transition", "O cronômetro já foi iniciado.");
      if (segments.length === 0) return fail(clock, "empty_timeline", "Não há etapas para iniciar.");
      return { ok: true, state: { ...initialClock(), status: "running", segmentIndex: 0, segmentStartedAt: now } };
    }
    case "pause": {
      if (clock.status !== "running") return fail(clock, "invalid_transition", "Só é possível pausar um cronômetro em execução.");
      return { ok: true, state: { ...clock, status: "paused", pausedAt: now } };
    }
    case "resume": {
      if (clock.status !== "paused" || clock.pausedAt === null) return fail(clock, "invalid_transition", "O cronômetro não está pausado.");
      const shift = now - clock.pausedAt;
      return { ok: true, state: { ...clock, status: "running", pausedAt: null, segmentStartedAt: (clock.segmentStartedAt ?? now) + shift } };
    }
    case "next": {
      if (!live) return fail(clock, "invalid_transition", "Não há etapa em andamento para avançar.");
      const t = clock.status === "paused" && clock.pausedAt !== null ? clock.pausedAt : now;
      const elapsed = Math.max(0, t - (clock.segmentStartedAt ?? t));
      const completedMs = { ...clock.completedMs, [clock.segmentIndex]: elapsed };
      if (clock.segmentIndex >= segments.length - 1) {
        return { ok: true, state: { ...clock, completedMs, status: "finished", endedAt: t, pausedAt: null } };
      }
      return {
        ok: true,
        state: { ...clock, completedMs, segmentIndex: clock.segmentIndex + 1, segmentStartedAt: t },
      };
    }
    case "prev": {
      if (!live) return fail(clock, "invalid_transition", "Não há etapa em andamento para retornar.");
      const t = clock.status === "paused" && clock.pausedAt !== null ? clock.pausedAt : now;
      const target = Math.max(0, clock.segmentIndex - 1);
      const completedMs: Record<number, number> = {};
      for (const [key, value] of Object.entries(clock.completedMs)) {
        if (Number(key) < target) completedMs[Number(key)] = value;
      }
      const holds: Record<number, boolean> = {};
      for (const [key, value] of Object.entries(clock.holds ?? {})) if (Number(key) < target) holds[Number(key)] = value;
      return { ok: true, state: { ...clock, completedMs, holds, segmentIndex: target, segmentStartedAt: t } };
    }
    case "finish": {
      if (!live) return fail(clock, "invalid_transition", "A sessão não está em andamento.");
      const t = clock.status === "paused" && clock.pausedAt !== null ? clock.pausedAt : now;
      const elapsed = Math.max(0, t - (clock.segmentStartedAt ?? t));
      return {
        ok: true,
        state: { ...clock, status: "finished", endedAt: t, pausedAt: null, completedMs: { ...clock.completedMs, [clock.segmentIndex]: elapsed } },
      };
    }
    case "cancel": {
      if (clock.status === "finished" || clock.status === "cancelled") return fail(clock, "invalid_transition", "A sessão já foi encerrada.");
      const t = clock.status === "paused" && clock.pausedAt !== null ? clock.pausedAt : now;
      return { ok: true, state: { ...clock, status: "cancelled", endedAt: t, pausedAt: null } };
    }
    case "reset": {
      return { ok: true, state: initialClock() };
    }
    case "stepNext":
    case "stepPrev": {
      // Troca MANUAL de etapa (bloco). Guarda o ponto da etapa atual; ao voltar a uma etapa já
      // visitada, ela retorna pausada com o mesmo tempo restante (sem repetir a largada).
      if (!live) return fail(clock, "invalid_transition", "Não há etapa em andamento.");
      const t = clock.status === "paused" && clock.pausedAt !== null ? clock.pausedAt : now;
      const current = segments[clock.segmentIndex];
      if (!current) return fail(clock, "invalid_transition", "Etapa inválida.");
      const elapsed = Math.max(0, t - (clock.segmentStartedAt ?? t));
      const memory = { ...(clock.stepMemory ?? {}), [current.blockIndex]: { segmentIndex: clock.segmentIndex, elapsedMs: elapsed } };
      const lastBlock = segments[segments.length - 1].blockIndex;
      const targetBlock = current.blockIndex + (command.action === "stepNext" ? 1 : -1);
      if (targetBlock < 0) return fail(clock, "invalid_transition", "Esta já é a primeira etapa.");
      if (targetBlock > lastBlock) {
        // Avançar na última etapa encerra a aula (o quadro final fica retido na TV).
        return { ok: true, state: { ...clock, stepMemory: memory, completedMs: { ...clock.completedMs, [clock.segmentIndex]: elapsed }, status: "finished", endedAt: t, pausedAt: null } };
      }
      const saved = memory[targetBlock];
      const completedMs: Record<number, number> = {};
      const firstOfTarget = segments.find((segment) => segment.blockIndex === targetBlock)!.index;
      const targetIndex = saved ? saved.segmentIndex : firstOfTarget;
      for (const [key, value] of Object.entries({ ...clock.completedMs, [clock.segmentIndex]: elapsed })) {
        if (Number(key) < targetIndex) completedMs[Number(key)] = value;
      }
      const holds: Record<number, boolean> = {};
      for (const [key, value] of Object.entries(clock.holds ?? {})) if (Number(key) < firstOfTarget || segments[Number(key)]?.blockIndex === targetBlock) holds[Number(key)] = value;
      if (saved) {
        // Etapa já visitada: volta pausada no mesmo ponto.
        return { ok: true, state: { ...clock, stepMemory: memory, completedMs, holds, segmentIndex: saved.segmentIndex, status: "paused", pausedAt: t, segmentStartedAt: t - saved.elapsedMs } };
      }
      // Etapa nova: começa do início (com a sua largada) mantendo o estado (rodando ou pausado).
      return { ok: true, state: { ...clock, stepMemory: memory, completedMs, holds, segmentIndex: firstOfTarget, segmentStartedAt: t, ...(clock.status === "paused" ? { pausedAt: t } : {}) } };
    }
    case "hold": {
      // Adiar transição: a etapa atual não avança sozinha; aguarda "avançar".
      if (!live) return fail(clock, "invalid_transition", "Não há etapa em andamento para segurar.");
      if (segments[clock.segmentIndex]?.durationMs === null) return fail(clock, "no_duration", "Esta etapa já aguarda o coach.");
      return { ok: true, state: { ...clock, holds: { ...(clock.holds ?? {}), [clock.segmentIndex]: true } } };
    }
    case "adjust": {
      if (!live) return fail(clock, "invalid_transition", "Só é possível ajustar o tempo durante a sessão.");
      if (!Number.isFinite(command.deltaMs) || Math.abs(command.deltaMs) > MAX_ADJUST_MS || command.deltaMs === 0) {
        return fail(clock, "invalid_value", "Ajuste de tempo inválido.");
      }
      const base = segments[clock.segmentIndex]?.durationMs;
      if (base === null || base === undefined) return fail(clock, "no_duration", "Esta etapa não tem duração definida.");
      const t = clock.status === "paused" && clock.pausedAt !== null ? clock.pausedAt : now;
      const elapsed = Math.max(0, t - (clock.segmentStartedAt ?? t));
      const current = effectiveDurationMs(segments, clock, clock.segmentIndex) ?? base;
      let target = current + command.deltaMs;
      let warning: ClockResult["warning"];
      // Redução abaixo do já transcorrido: a etapa termina agora (nunca "volta no tempo").
      if (target < elapsed) {
        target = elapsed;
        warning = "clamped_to_elapsed";
      }
      target = Math.max(0, target);
      return {
        ok: true,
        state: { ...clock, adjustmentsMs: { ...clock.adjustmentsMs, [clock.segmentIndex]: target - base } },
        ...(warning ? { warning } : {}),
      };
    }
  }
}

/** Ações válidas no estado atual (usado para habilitar botões). */
export function allowedActions(clock: ClockState): Array<ClockAction | "adjust"> {
  switch (clock.status) {
    case "waiting":
      return ["start", "cancel", "reset"];
    case "running":
      return ["pause", "next", "prev", "stepNext", "stepPrev", "finish", "cancel", "reset", "adjust", "hold"];
    case "paused":
      return ["resume", "next", "prev", "stepNext", "stepPrev", "finish", "cancel", "reset", "adjust", "hold"];
    case "finished":
    case "cancelled":
      return ["reset"];
  }
}

/** Instantes absolutos (ms) de início de cada segmento a partir do atual (enquanto encadeados). */
export function projectedStarts(segments: Segment[], clock: ClockState, now: number): Map<number, number> {
  const starts = new Map<number, number>();
  if (clock.status !== "running") return starts;
  const normalized = normalize(segments, clock, now);
  if (normalized.status !== "running" || normalized.segmentStartedAt === null) return starts;
  let at = normalized.segmentStartedAt;
  for (let i = normalized.segmentIndex; i < segments.length; i += 1) {
    starts.set(i, at);
    const duration = effectiveDurationMs(segments, normalized, i);
    if (duration === null || segments[i].holdAtEnd || normalized.holds?.[i]) break;
    at += duration;
  }
  return starts;
}

export function formatClock(ms: number, opts: { tenths?: boolean } = {}): string {
  const safe = Math.max(0, ms);
  // Regressivo arredonda para cima (mostra 0:01 até o último instante); progressivo trunca.
  const totalSec = Math.floor(safe / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const base = h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  if (!opts.tenths) return base;
  return `${base}.${Math.floor((safe % 1000) / 100)}`;
}

/** Valor de display: regressivo usa teto em segundos para não mostrar 0:00 antes do fim. */
export function displaySeconds(pos: Pick<ClockPosition, "segment" | "remainingMs" | "elapsedMs">): number {
  if (pos.segment?.direction === "down" && pos.remainingMs !== null) return Math.ceil(pos.remainingMs / 1000);
  return Math.floor(pos.elapsedMs / 1000);
}
