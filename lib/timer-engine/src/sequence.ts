/**
 * V1.6 — sequência ordenada de blocos (EMOM A, B, C…). Fonte única usada pela timeline,
 * pela estimativa de duração e pela prévia do editor, para não haver contas divergentes.
 *
 * EMOM clássico: cada bloco dura 1 minuto e a tarefa seguinte começa no minuto seguinte; o tempo
 * que sobra depois das repetições pertence ao próprio minuto. Um bloco pode ser um minuto inteiro
 * de REST. Durações diferentes de 60 s caracterizam um intervalo personalizado (tempo explícito).
 */
export interface SequenceStep {
  name: string;
  instruction: string;
  kind: "work" | "rest";
  durationSec: number;
}

export type SequenceEnd =
  /** Encerra exatamente no total; o último bloco pode ser parcial. */
  | { mode: "total"; totalSec: number }
  /** N voltas completas; descanso após a última volta é opcional (nunca cobrado duas vezes). */
  | { mode: "rounds"; rounds: number; restAfterLast: boolean };

export interface SequenceItem {
  round: number;
  totalRounds: number;
  /** Índice do bloco na sequência (0 = A). */
  stepIndex: number;
  letter: string;
  name: string;
  instruction: string;
  kind: "work" | "rest";
  startSec: number;
  durationSec: number;
  /** Último bloco cortado pelo total. */
  partial: boolean;
}

export interface SequencePlan {
  items: SequenceItem[];
  totalSec: number;
  rounds: number;
  /** Quantas vezes cada bloco aparece (A: 7, B: 7…). */
  countsByLetter: Record<string, number>;
  workCount: number;
  restCount: number;
}

export const MAX_SEQUENCE_ITEMS = 1000;

export function stepLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : `S${index + 1}`;
}

export function expandSequence(steps: SequenceStep[], end: SequenceEnd): SequencePlan {
  const items: SequenceItem[] = [];
  const valid = steps.filter((s) => s.durationSec > 0);
  if (!valid.length) return { items, totalSec: 0, rounds: 0, countsByLetter: {}, workCount: 0, restCount: 0 };
  const push = (round: number, stepIndex: number, startSec: number, durationSec: number, partial: boolean) => {
    const step = valid[stepIndex];
    items.push({ round, totalRounds: 0, stepIndex, letter: stepLetter(stepIndex), name: step.name, instruction: step.instruction, kind: step.kind, startSec, durationSec, partial });
  };
  let acc = 0;
  if (end.mode === "total") {
    let round = 1;
    outer: while (acc < end.totalSec && items.length < MAX_SEQUENCE_ITEMS) {
      for (let i = 0; i < valid.length; i += 1) {
        if (acc >= end.totalSec) break outer;
        const d = Math.min(valid[i].durationSec, end.totalSec - acc);
        push(round, i, acc, d, d < valid[i].durationSec);
        acc += d;
      }
      round += 1;
    }
  } else {
    // Descansos finais da última volta só entram se "descanso após a última volta" estiver marcado.
    let lastWork = valid.length - 1;
    while (lastWork > 0 && valid[lastWork].kind === "rest") lastWork -= 1;
    for (let round = 1; round <= end.rounds && items.length < MAX_SEQUENCE_ITEMS; round += 1) {
      const last = round === end.rounds && !end.restAfterLast ? lastWork : valid.length - 1;
      for (let i = 0; i <= last; i += 1) {
        push(round, i, acc, valid[i].durationSec, false);
        acc += valid[i].durationSec;
      }
    }
  }
  const rounds = items.length ? items[items.length - 1].round : 0;
  const countsByLetter: Record<string, number> = {};
  for (const item of items) {
    item.totalRounds = rounds;
    countsByLetter[item.letter] = (countsByLetter[item.letter] ?? 0) + 1;
  }
  return {
    items,
    totalSec: acc,
    rounds,
    countsByLetter,
    workCount: items.filter((i) => i.kind === "work").length,
    restCount: items.filter((i) => i.kind === "rest").length,
  };
}

/** Tabata: N × (trabalho + descanso); o último descanso só entra se configurado. */
export function tabataTotalSec(workSec: number, restSec: number, rounds: number, lastRest: boolean): number {
  return workSec * rounds + restSec * (lastRest ? rounds : Math.max(0, rounds - 1));
}
