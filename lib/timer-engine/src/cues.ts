import { type ClockState, effectiveDurationMs, projectedStarts } from "./clock";
import type { Segment } from "./timeline";

/** Categorias de aviso sonoro/visual. */
export const CUE_TYPES = [
  "prep_tick", // contagem dos últimos segundos da preparação
  "go", // largada
  "block_start",
  "interval", // troca de intervalo (EMOM/Tabata/Intervalos)
  "rest_start",
  "rest_end_tick", // contagem final do descanso
  "halfway",
  "last_minute",
  "last10",
  "final_tick", // 3-2-1 no fim de trabalho
  "block_end",
  "finish",
] as const;
export type CueType = (typeof CUE_TYPES)[number];

export interface Cue {
  /** Chave estável: o mesmo aviso nunca é reproduzido duas vezes. */
  key: string;
  type: CueType;
  /** Instante absoluto (ms do servidor). */
  atMs: number;
  segmentIndex: number;
}

/**
 * Lista os avisos com instante em [fromMs, toMs).
 * Só considera sessões em execução; avisos com instante anterior a `fromMs`
 * nunca são retornados — isso impede disparar alertas antigos após reconexão.
 */
export function dueCues(
  segments: Segment[],
  clock: ClockState,
  fromMs: number,
  toMs: number,
  sessionKey = "s",
): Cue[] {
  const starts = projectedStarts(segments, clock, fromMs);
  const cues: Cue[] = [];
  const push = (type: CueType, atMs: number, segmentIndex: number, suffix = "") => {
    if (atMs >= fromMs && atMs < toMs) {
      const offset = Math.round(atMs - (starts.get(segmentIndex) ?? 0));
      cues.push({ key: `${sessionKey}:${segmentIndex}:${type}${suffix}:${starts.get(segmentIndex)}:${offset}`, type, atMs, segmentIndex });
    }
  };
  for (const [index, start] of starts) {
    if (start > toMs) break;
    const segment = segments[index];
    const duration = effectiveDurationMs(segments, clock, index);
    const previous = segments[index - 1];
    // Início do segmento.
    if (segment.kind === "work") {
      if (previous?.kind === "prep") push("go", start, index);
      else if (previous?.kind === "rest") push("go", start, index);
      else if (previous && previous.blockIndex === segment.blockIndex && segment.round !== null) push("interval", start, index);
      else push("block_start", start, index);
    } else if (segment.kind === "rest") {
      push("rest_start", start, index);
    }
    if (duration === null) continue;
    const end = start + duration;
    const isLast = index === segments.length - 1;
    if (segment.kind === "prep") {
      for (const s of [3, 2, 1]) if (duration > s * 1000) push("prep_tick", end - s * 1000, index, `-${s}`);
      continue;
    }
    if (segment.kind === "rest") {
      if (segment.alerts.countdown) for (const s of [3, 2, 1]) if (duration > s * 1000) push("rest_end_tick", end - s * 1000, index, `-${s}`);
      continue;
    }
    // Trabalho.
    if (segment.alerts.halfway && duration >= 60_000) push("halfway", start + duration / 2, index);
    if (segment.alerts.lastMinute && duration >= 120_000) push("last_minute", end - 60_000, index);
    if (segment.alerts.last10 && duration >= 30_000) push("last10", end - 10_000, index);
    if (segment.alerts.countdown && duration > 3000) for (const s of [3, 2, 1]) push("final_tick", end - s * 1000, index, `-${s}`);
    if (isLast) push("finish", end, index);
    else if (segment.blockEnd) push("block_end", end, index);
  }
  return cues.sort((a, b) => a.atMs - b.atMs);
}

/**
 * Deduplicador de avisos por chave, com memória limitada.
 * Usado pelo dispositivo principal de áudio para nunca repetir um aviso
 * (ex.: estado reenviado pelo servidor ou reconexão).
 */
export class CueDeduper {
  private readonly seen = new Set<string>();
  constructor(private readonly max = 500) {}
  /** Retorna true se o aviso ainda não foi tocado (e o marca como tocado). */
  claim(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > this.max) {
      const first = this.seen.values().next().value;
      if (first !== undefined) this.seen.delete(first);
    }
    return true;
  }
  has(key: string): boolean {
    return this.seen.has(key);
  }
  export(): string[] {
    return [...this.seen];
  }
  import(keys: string[]): void {
    for (const key of keys.slice(-this.max)) this.seen.add(key);
  }
}
