import { type Block, FORMAT_LABELS, categoryLabel, emomSequenceEnd, expandSequence, stepLetter } from '@workspace/timer-engine';

const fmtSec = (sec: number) => (sec % 60 === 0 ? `${sec / 60} min` : sec >= 60 ? `${Math.floor(sec / 60)}min ${sec % 60}s` : `${sec}s`);

export function timerSummary(block: Block): string {
  const t = block.timer;
  switch (t.format) {
    case 'none':
      return 'Sem cronômetro';
    case 'amrap':
      return `AMRAP ${fmtSec(t.durationSec)}`;
    case 'countdown':
      return `Regressivo ${fmtSec(t.durationSec)}`;
    case 'for_time':
      return `For Time${t.capSec ? ` · cap ${fmtSec(t.capSec)}` : ''}`;
    case 'rounds_for_time':
      return `${t.rounds} rounds For Time${t.capSec ? ` · cap ${fmtSec(t.capSec)}` : ''}`;
    case 'stopwatch':
      return `Cronômetro${t.capSec ? ` · limite ${fmtSec(t.capSec)}` : ''}`;
    case 'emom': {
      const end = emomSequenceEnd(t);
      if (end) {
        const plan = expandSequence(t.sequence, end);
        const letters = t.sequence.map((s, i) => (s.kind === 'rest' ? 'REST' : stepLetter(i))).join('/');
        return end.mode === 'total' ? `EMOM ${letters} · ${fmtSec(plan.totalSec)}` : `EMOM ${letters} × ${end.rounds} voltas (${fmtSec(plan.totalSec)})`;
      }
      return `${t.intervalSec === 60 ? 'EMOM' : `E${t.intervalSec % 60 === 0 ? t.intervalSec / 60 : `${t.intervalSec}s`}MOM`} × ${t.intervals}`;
    }
    case 'tabata':
      return `Tabata ${t.workSec}/${t.restSec} × ${t.rounds}${t.lastRest ? ' · último descanso' : ''}`;
    case 'intervals':
      return `Intervalos × ${t.repeat} (${t.steps.map((s) => `${s.durationSec}s`).join('/')})`;
    case 'strength':
      return `${t.sets} séries${t.restSec ? ` · desc. ${fmtSec(t.restSec)}` : ''}`;
  }
}

export function movementLine(m: Block['movements'][number]): string {
  const qty = m.calories ? `${m.calories} cal` : m.distance ? m.distance : m.reps;
  return [qty, m.name, m.load ? `(${m.load})` : '', m.percent ? `@ ${m.percent}` : ''].filter(Boolean).join(' ');
}

/** Bloco em leitura (Gestor, celular e TV). `privateNotes` só para professores. */
export function BlockView({ block, privateNotes = false, compact = false, highlight = false }: { block: Block; privateNotes?: boolean; compact?: boolean; highlight?: boolean }) {
  return (
    <article className={`rounded-2xl border p-4 ${highlight ? 'border-[var(--z3-cyan)] bg-[var(--z3-cyan-soft)]' : 'border-[var(--z3-border)] bg-[var(--z3-surface)]'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="z3-chip">{categoryLabel(block)}</span>
        <span className="text-xs font-bold text-[var(--z3-cyan-ink)]">{FORMAT_LABELS[block.timer.format]} · {timerSummary(block)}</span>
      </div>
      {block.name ? <h4 className="mt-2 text-base font-extrabold tracking-tight text-[var(--z3-text)]">{block.name}</h4> : null}
      {!compact && block.description ? <p className="mt-1 whitespace-pre-line text-sm leading-6 text-[var(--z3-text-2)]">{block.description}</p> : null}
      {!compact && block.movements.length > 0 ? (
        <ul className="mt-2 space-y-0.5 text-sm text-[var(--z3-text)]">
          {block.movements.map((m) => <li key={m.id}>• {movementLine(m)}</li>)}
        </ul>
      ) : null}
      {!compact && (block.variants.rx || block.variants.scaled || block.variants.beginner) ? (
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
          {block.variants.rx ? <div className="rounded-xl bg-[var(--z3-surface-2)] p-2"><b>RX</b> · {block.variants.rx}</div> : null}
          {block.variants.scaled ? <div className="rounded-xl bg-[var(--z3-surface-2)] p-2"><b>Scaled</b> · {block.variants.scaled}</div> : null}
          {block.variants.beginner ? <div className="rounded-xl bg-[var(--z3-surface-2)] p-2"><b>Iniciante</b> · {block.variants.beginner}</div> : null}
        </div>
      ) : null}
      {privateNotes && block.coachNotes ? (
        <p className="mt-3 rounded-xl border border-dashed border-[var(--z3-purple)] bg-[var(--z3-purple-soft)] p-2 text-xs text-[var(--z3-text)]">
          <b>Nota privada do professor:</b> {block.coachNotes}
        </p>
      ) : null}
    </article>
  );
}
