import type { ClockPosition } from "./clock";
import { type Block, emomSequenceEnd } from "./model";
import { expandSequence } from "./sequence";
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

const minSec = (sec: number) => (sec % 60 === 0 ? `${sec / 60} min` : sec > 60 ? `${Math.floor(sec / 60)}min ${sec % 60}s` : `${sec} s`);

/**
 * Resumo da etapa com cargas por round (EMOM de um intervalo só): "A cada 2 min · 16 min · 2 repetições".
 * As repetições só entram quando todos os rounds têm o mesmo número. EMOM A/B/C e outros formatos: null.
 */
export function loadStepSummary(block: Block): string | null {
  const t = block.timer;
  if (t.format !== "emom") return null;
  let every = t.intervalSec;
  let total = t.intervalSec * t.intervals;
  const end = emomSequenceEnd(t);
  if (end) {
    const steps = t.sequence.filter((s) => s.durationSec > 0);
    if (steps.length !== 1 || steps[0].kind !== "work") return null;
    every = steps[0].durationSec;
    total = expandSequence(t.sequence, end).totalSec;
  }
  const parts = [`A cada ${minSec(every)}`, minSec(total)];
  const reps = block.loadSequence.map((s) => s.reps);
  if (reps.length && reps[0] && reps.every((r) => r === reps[0])) parts.push(`${reps[0]} ${reps[0] === "1" ? "repetição" : "repetições"}`);
  return parts.join(" · ");
}

/** Rounds do EMOM (um cartão de carga por round; na sequência A/B/C, um round = uma volta). Outro formato: null. */
export function emomRoundCount(block: Pick<Block, "timer">): number | null {
  const t = block.timer;
  if (t.format !== "emom") return null;
  const end = emomSequenceEnd(t);
  return end ? expandSequence(t.sequence, end).rounds || null : t.intervals;
}

export interface RoundNav {
  round: number;
  total: number;
  /** "intervalo" quando cada round tem mais de um intervalo (EMOM A/B/C): os botões andam um intervalo. */
  unit: "round" | "intervalo";
  /** Letra do intervalo na sequência (A, B…), quando houver. */
  part: string | null;
  /** Voltar um round sem sair da etapa. */
  prev: boolean;
  /** Passar para o próximo round sem sair da etapa (no último round, quem avança é "Avançar etapa"). */
  next: boolean;
}

/**
 * Botões de round do coach no EMOM: o relógio passa sozinho a cada intervalo; o coach pode adiantar
 * ou voltar um round dentro da mesma etapa (comandos "next"/"prev" com expectSegment).
 */
export function roundNav(segments: Segment[], pos: ClockPosition | null): RoundNav | null {
  const seg = pos?.segment;
  if (!pos || !seg || seg.kind === "prep" || seg.format !== "emom" || !seg.round || !seg.totalRounds || seg.totalRounds < 2) return null;
  if (pos.phase !== "running" && pos.phase !== "paused" && pos.phase !== "resting") return null;
  const before = segments[seg.index - 1];
  const after = segments[seg.index + 1];
  const several = segments.some((s) => s.blockIndex === seg.blockIndex && s.round === seg.round && s.index !== seg.index);
  return {
    round: seg.round,
    total: seg.totalRounds,
    unit: several ? "intervalo" : "round",
    part: several ? seg.part ?? null : null,
    prev: !!before && before.blockIndex === seg.blockIndex && before.kind !== "prep",
    next: !!after && after.blockIndex === seg.blockIndex,
  };
}
