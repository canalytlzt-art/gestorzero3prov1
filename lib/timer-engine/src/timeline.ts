import { LIMITS, type Block, type ProgramContent, type TimerFormat, categoryLabel, emomSequenceEnd } from "./model";
import { expandSequence } from "./sequence";

export type SegmentKind = "prep" | "work" | "rest";

/**
 * Unidade mínima da linha do tempo. Cada bloco vira uma sequência de segmentos.
 * durationMs = null → segmento aberto (stopwatch/for time sem cap/bloco manual): só termina por comando.
 */
export interface Segment {
  index: number;
  blockIndex: number;
  blockId: string;
  format: TimerFormat;
  kind: SegmentKind;
  label: string;
  durationMs: number | null;
  direction: "up" | "down";
  /** Rodada/intervalo/série atual (1-based) quando aplicável. */
  round: number | null;
  totalRounds: number | null;
  /** Conta no tempo esportivo (a preparação não conta, salvo configuração). */
  countsSport: boolean;
  /** Ao terminar, aguarda comando "avançar" (transição manual entre blocos). */
  holdAtEnd: boolean;
  /** V1.6: letra do bloco na sequência do EMOM (A, B, C…); null fora de sequência. */
  part?: string | null;
  /** Para for time com cap: exibe também o tempo restante até o limite. */
  capMs: number | null;
  /** Último segmento do bloco. */
  blockEnd: boolean;
  /** Regra de transição do bloco ao terminar. */
  transition: Block["transition"];
  /** Aviso antecipado da troca de etapa (ms antes do fim do bloco). */
  warnBeforeMs: number;
  alerts: Block["alerts"];
}

export class TimelineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimelineError";
  }
}

type Draft = Omit<Segment, "index" | "blockIndex" | "blockId" | "format" | "holdAtEnd" | "blockEnd" | "alerts" | "transition" | "warnBeforeMs">;

const sec = (value: number) => value * 1000;

function coreSegments(block: Block): Draft[] {
  const t = block.timer;
  const name = block.name.trim() || categoryLabel(block);
  switch (t.format) {
    case "none":
      return [{ kind: "work", label: name, durationMs: null, direction: "up", round: null, totalRounds: null, countsSport: false, capMs: null }];
    case "amrap":
      return [{ kind: "work", label: name, durationMs: sec(t.durationSec), direction: "down", round: null, totalRounds: null, countsSport: true, capMs: null }];
    case "countdown":
      return [{ kind: "work", label: name, durationMs: sec(t.durationSec), direction: "down", round: null, totalRounds: null, countsSport: true, capMs: null }];
    case "for_time":
    case "stopwatch":
      return [{
        kind: "work",
        label: name,
        durationMs: t.capSec === null ? null : sec(t.capSec),
        direction: "up",
        round: null,
        totalRounds: null,
        countsSport: true,
        capMs: t.capSec === null ? null : sec(t.capSec),
      }];
    case "rounds_for_time":
      return [{
        kind: "work",
        label: name,
        durationMs: t.capSec === null ? null : sec(t.capSec),
        direction: "up",
        round: null,
        totalRounds: t.rounds,
        countsSport: true,
        capMs: t.capSec === null ? null : sec(t.capSec),
      }];
    case "emom": {
      const end = emomSequenceEnd(t);
      if (end) {
        return expandSequence(t.sequence, end).items.map((item) => ({
          kind: item.kind,
          label: `${item.letter} · ${item.name || (item.kind === "rest" ? "REST" : name)}`,
          durationMs: sec(item.durationSec),
          direction: "down" as const,
          round: item.round,
          totalRounds: item.totalRounds,
          countsSport: true,
          capMs: null,
          part: item.letter,
        }));
      }
      const out: Draft[] = [];
      for (let i = 0; i < t.intervals; i += 1) {
        const alt = t.labels.length ? t.labels[i % t.labels.length] : "";
        out.push({
          kind: "work",
          label: alt || name,
          durationMs: sec(t.intervalSec),
          direction: "down",
          round: i + 1,
          totalRounds: t.intervals,
          countsSport: true,
          capMs: null,
        });
      }
      return out;
    }
    case "tabata": {
      const out: Draft[] = [];
      for (let i = 0; i < t.rounds; i += 1) {
        out.push({ kind: "work", label: name, durationMs: sec(t.workSec), direction: "down", round: i + 1, totalRounds: t.rounds, countsSport: true, capMs: null });
        // Sem descanso após o último round, salvo "último descanso incluído" (V1.6).
        if (t.restSec > 0 && (i < t.rounds - 1 || t.lastRest)) {
          out.push({ kind: "rest", label: "Descanso", durationMs: sec(t.restSec), direction: "down", round: i + 1, totalRounds: t.rounds, countsSport: true, capMs: null });
        }
      }
      return out;
    }
    case "intervals": {
      const out: Draft[] = [];
      for (let r = 0; r < t.repeat; r += 1) {
        t.steps.forEach((step, stepIndex) => {
          const isFinalRest = r === t.repeat - 1 && stepIndex === t.steps.length - 1 && step.kind === "rest";
          if (isFinalRest) return;
          out.push({
            kind: step.kind,
            label: step.label || (step.kind === "rest" ? "Descanso" : name),
            durationMs: sec(step.durationSec),
            direction: "down",
            round: r + 1,
            totalRounds: t.repeat,
            countsSport: true,
            capMs: null,
          });
        });
      }
      return out;
    }
    case "strength": {
      const out: Draft[] = [];
      for (let s = 0; s < t.sets; s += 1) {
        out.push({
          kind: "work",
          label: `${name} · série ${s + 1}`,
          durationMs: t.workSec === null ? null : sec(t.workSec),
          direction: t.workSec === null ? "up" : "down",
          round: s + 1,
          totalRounds: t.sets,
          countsSport: true,
          capMs: null,
        });
        if (t.restSec > 0 && s < t.sets - 1) {
          out.push({ kind: "rest", label: "Descanso", durationMs: sec(t.restSec), direction: "down", round: s + 1, totalRounds: t.sets, countsSport: true, capMs: null });
        }
      }
      return out;
    }
  }
}

/** Compila o conteúdo em uma linha do tempo determinística. */
export function compileTimeline(content: ProgramContent): Segment[] {
  const segments: Segment[] = [];
  content.blocks.forEach((block, blockIndex) => {
    const drafts: Draft[] = [];
    // Largada (contagem antes do tempo oficial). Etapa de Descanso não ganha largada automática:
    // a largada não é descanso; só existe nela se o coach configurar explicitamente.
    const prepSec = block.timer.format === "none" ? 0 : (block.prepSec ?? (block.category === "descanso" ? 0 : content.defaultPrepSec));
    if (prepSec > 0) {
      drafts.push({
        kind: "prep",
        label: "Preparação",
        durationMs: sec(prepSec),
        direction: "down",
        round: null,
        totalRounds: null,
        countsSport: content.prepCountsAsSport,
        capMs: null,
      });
    }
    drafts.push(...coreSegments(block));
    drafts.forEach((draft, i) => {
      const blockEnd = i === drafts.length - 1;
      segments.push({
        ...draft,
        index: segments.length,
        blockIndex,
        blockId: block.id,
        format: block.timer.format,
        blockEnd,
        // Transição manual/confirmar: segura no fim do bloco até o coach avançar.
        holdAtEnd: blockEnd && block.transition !== "auto" && draft.durationMs !== null,
        alerts: block.alerts,
        transition: block.transition,
        warnBeforeMs: block.warnBeforeSec * 1000,
      });
      if (segments.length > LIMITS.maxSegments) {
        throw new TimelineError(`A programação excede ${LIMITS.maxSegments} etapas de cronômetro.`);
      }
    });
  });
  return segments;
}

export function blockSegmentRange(segments: Segment[], blockIndex: number): { first: number; last: number } | null {
  let first = -1;
  let last = -1;
  for (const segment of segments) {
    if (segment.blockIndex !== blockIndex) continue;
    if (first < 0) first = segment.index;
    last = segment.index;
  }
  return first < 0 ? null : { first, last };
}
