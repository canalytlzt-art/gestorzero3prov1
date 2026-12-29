import type { ClockPosition } from "./clock";
import type { Block } from "./model";
import type { DisplaySettings } from "./room";
import type { Segment } from "./timeline";

/**
 * TV V7 — cor progressiva pela etapa, sequência de cargas por % e dados do anel do cronômetro.
 * Funções puras derivadas do estado sincronizado (todas as TVs da sala calculam o mesmo).
 */

export type TvColorFlow = DisplaySettings["colorFlow"];
export const TV_COLOR_FLOWS: TvColorFlow[] = ["roxo", "azul", "cinza"];
export const TV_COLOR_FLOW_LABELS: Record<TvColorFlow, string> = {
  roxo: "Termina no roxo",
  azul: "Termina no azul",
  cinza: "Sempre cinza",
};

/**
 * Progresso da ETAPA atual (bloco inteiro, não a rodada): 0 no início, 1 no fim.
 * - EMOM/Tabata/intervalos: soma das rodadas do bloco, sem voltar ao início a cada rodada.
 * - For Time com time cap: decorrido / cap. Sem cap (ou etapa sem tempo): null = fundo neutro.
 * - Preparação: 0. Pausa: congela (a posição já vem congelada). Etapa terminada aguardando o
 *   coach e aula finalizada: 1 (permanece na cor final).
 */
export function stepColorProgress(timeline: Segment[], pos: ClockPosition | null): number | null {
  if (!pos || !pos.segment) return null;
  if (pos.phase === "waiting" || pos.phase === "cancelled") return null;
  if (pos.phase === "finished" || pos.phase === "transition" || pos.awaitingNext) return 1;
  const seg = pos.segment;
  const segments = timeline.filter((s) => s.blockIndex === seg.blockIndex && s.kind !== "prep");
  if (!segments.length || segments.some((s) => s.format === "none")) return null;
  if (seg.kind === "prep") return 0;
  let total = 0;
  let done = 0;
  for (const s of segments) {
    const duration = s.index === pos.segmentIndex ? pos.durationMs : s.durationMs;
    if (duration === null || duration <= 0) return null;
    total += duration;
    if (s.index < pos.segmentIndex) done += duration;
    else if (s.index === pos.segmentIndex) done += Math.min(Math.max(0, pos.elapsedMs), duration);
  }
  return total > 0 ? Math.min(1, done / total) : null;
}

/** Peso das camadas de fundo (azul e roxo, somam 1); null = fundo neutro/fixo. */
export function tvBackgroundMix(flow: TvColorFlow, progress: number | null): { blue: number; purple: number } | null {
  if (flow === "cinza" || progress === null) return null;
  const purple = flow === "roxo" ? progress : 1 - progress;
  return { blue: 1 - purple, purple };
}

/** Tempo restante da etapa (bloco inteiro) em ms, para "ETAPA mm:ss"; null quando aberto. */
export function stepRemainingMs(timeline: Segment[], pos: ClockPosition | null): number | null {
  if (!pos || !pos.segment) return null;
  const seg = pos.segment;
  let remaining = 0;
  for (const s of timeline) {
    if (s.blockIndex !== seg.blockIndex || s.kind === "prep" || s.index < pos.segmentIndex) continue;
    if (s.index === pos.segmentIndex) {
      if (seg.kind === "prep") continue;
      if (pos.remainingMs === null) return null;
      remaining += pos.remainingMs;
    } else {
      if (s.durationMs === null) return null;
      remaining += s.durationMs;
    }
  }
  return remaining;
}

export type LoadStep = Block["loadSequence"][number];

/**
 * Lê a sequência de cargas digitada pelo coach. Aceita vírgula, ponto e vírgula ou quebra de linha
 * entre rodadas e, em cada uma, o percentual com repetições opcionais:
 * "50%x2, 60%x2", "50% 2 reps", "70%", "75 x 3", "80%-1". Itens inválidos são ignorados.
 */
export function parseLoadSequence(text: string): LoadStep[] {
  const out: LoadStep[] = [];
  for (const raw of text.split(/[,;\n]+/)) {
    const m = raw.trim().match(/^(\d{1,3}(?:[.,]\d+)?)\s*%?\s*(?:[x×*\-–]|\s)?\s*(\d{1,3}(?:\s*[-/]\s*\d{1,3})?)?\s*(?:reps?|repetiç(?:ão|ões)|rep\.?)?$/i);
    if (!m) continue;
    const percent = Number(m[1].replace(",", "."));
    if (!(percent >= 1 && percent <= 200)) continue;
    out.push({ percent, reps: (m[2] ?? "").replace(/\s+/g, "") });
    if (out.length >= 30) break;
  }
  return out;
}

/** Texto editável da sequência ("50% x2, 60% x2"). */
export function formatLoadSequence(steps: LoadStep[]): string {
  return steps.map((s) => `${s.percent}%${s.reps ? ` x${s.reps}` : ""}`).join(", ");
}

/** Índice do cartão em destaque: rodada atual do segmento (1-based) dentro do bloco exibido. */
export function currentLoadIndex(block: Block, pos: ClockPosition | null, isCurrentBlock: boolean): number | null {
  if (!isCurrentBlock || !pos?.segment || !block.loadSequence.length) return null;
  if (pos.segment.kind === "prep") return 0;
  const round = pos.segment.round;
  if (!round || round < 1) return 0;
  return Math.min(round - 1, block.loadSequence.length - 1);
}
