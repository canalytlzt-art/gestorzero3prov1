import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { type TimerConfig, emomSequenceEnd, expandSequence, formatClock, stepLetter } from '@workspace/timer-engine';

type Emom = Extract<TimerConfig, { format: 'emom' }>;
type Step = Emom['sequence'][number];

const fmt = (sec: number) => formatClock(sec * 1000);

function MmSs({ sec, onChange, label, testId }: { sec: number; onChange: (v: number) => void; label: string; testId?: string }) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (
    <span className="flex items-center gap-1">
      <input aria-label={`${label} minutos`} type="number" min={0} max={240} className="z3-input !min-h-9 w-16" value={m} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0) * 60 + s)} data-testid={testId ? `${testId}-min` : undefined} />
      <span className="text-xs">:</span>
      <input aria-label={`${label} segundos`} type="number" min={0} max={59} className="z3-input !min-h-9 w-16" value={s} onChange={(e) => onChange(m * 60 + Math.min(59, Math.max(0, Number(e.target.value) || 0)))} data-testid={testId ? `${testId}-sec` : undefined} />
    </span>
  );
}

/** Converte um EMOM legado (intervalSec × intervals + labels) para a sequência equivalente. */
export function legacyToSequence(t: Emom): Emom {
  const labels = t.labels.length ? t.labels : [''];
  return {
    ...t,
    sequence: labels.map((name) => ({ name, instruction: '', kind: 'work' as const, durationSec: t.intervalSec })),
    endMode: 'total',
    totalSec: t.intervalSec * t.intervals,
    rounds: null,
  };
}

/**
 * EMOM em sequência (V1.6): blocos A, B, C… em ordem, cada um trabalho ou REST com tempo explícito.
 * Encerramento por duração total (último bloco pode ser parcial) ou por número de voltas.
 */
export function SequenceEditor({ timer, onChange }: { timer: Emom; onChange: (t: Emom) => void }) {
  const steps = timer.sequence;
  const set = (patch: Partial<Emom>) => onChange({ ...timer, ...patch });
  const setStep = (i: number, patch: Partial<Step>) => set({ sequence: steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => {
    const next = [...steps];
    const [item] = next.splice(i, 1);
    next.splice(i + d, 0, item);
    set({ sequence: next });
  };
  const end = emomSequenceEnd(timer);
  const plan = end ? expandSequence(steps, end) : null;
  const custom = steps.some((s) => s.durationSec !== 60);
  const lastRound = plan?.items.filter((i) => i.round === plan.rounds) ?? [];

  return (
    <div className="space-y-3 sm:col-span-2 lg:col-span-3" data-testid="sequence-editor">
      <p className="text-xs text-[var(--z3-text-3)]">
        EMOM clássico: uma nova tarefa começa a cada minuto e o tempo que sobra depois das repetições pertence àquele minuto. Um bloco pode ser um minuto inteiro de REST.
        {custom ? <b className="block text-[var(--z3-select-ink)]">Intervalo personalizado: há blocos com duração diferente de 1:00.</b> : null}
      </p>
      <ol className="space-y-2">
        {steps.map((step, i) => (
          <li key={i} className={`grid gap-2 rounded-xl border p-2 sm:grid-cols-[auto_1fr_auto_auto_auto] sm:items-center ${step.kind === 'rest' ? 'border-[var(--z3-purple)]/40 bg-[var(--z3-select-soft)]' : 'border-[var(--z3-border)]'}`} data-testid={`sequence-step-${i}`}>
            <span className="z3-digits text-xl font-extrabold text-[var(--z3-select-ink)]">{stepLetter(i)}</span>
            <div className="grid gap-1">
              <input className="z3-input !min-h-9" placeholder={step.kind === 'rest' ? 'REST' : 'Nome (ex.: 12 Wall Ball)'} aria-label={`Nome do bloco ${stepLetter(i)}`} maxLength={80} value={step.name} onChange={(e) => setStep(i, { name: e.target.value })} />
              <input className="z3-input !min-h-9 text-xs" placeholder="Instrução (opcional)" aria-label={`Instrução do bloco ${stepLetter(i)}`} maxLength={400} value={step.instruction} onChange={(e) => setStep(i, { instruction: e.target.value })} />
            </div>
            <select className="z3-input !min-h-9" aria-label="Tipo" value={step.kind} onChange={(e) => setStep(i, { kind: e.target.value as Step['kind'] })}>
              <option value="work">Trabalho</option>
              <option value="rest">Descanso (REST)</option>
            </select>
            <MmSs label={`Duração do bloco ${stepLetter(i)}`} sec={step.durationSec} onChange={(v) => setStep(i, { durationSec: Math.max(1, v) })} />
            <span className="flex gap-1">
              <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir"><ArrowUp size={14} /></button>
              <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Descer"><ArrowDown size={14} /></button>
              <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2" disabled={steps.length <= 1} onClick={() => set({ sequence: steps.filter((_, j) => j !== i) })} aria-label="Remover bloco"><Trash2 size={14} /></button>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="z3-btn z3-btn-ghost" disabled={steps.length >= 20} onClick={() => set({ sequence: [...steps, { name: '', instruction: '', kind: 'work', durationSec: 60 }] })} data-testid="sequence-add-work"><Plus size={15} /> Bloco de trabalho</button>
        <button type="button" className="z3-btn z3-btn-ghost" disabled={steps.length >= 20} onClick={() => set({ sequence: [...steps, { name: 'REST', instruction: '', kind: 'rest', durationSec: 60 }] })} data-testid="sequence-add-rest"><Plus size={15} /> REST</button>
      </div>

      <div className="rounded-xl border border-[var(--z3-border)] p-3">
        <p className="text-sm font-bold">Como encerrar</p>
        <div className="z3-segmented mt-2" role="radiogroup" aria-label="Encerramento">
          <button role="radio" aria-checked={timer.endMode === 'total'} onClick={() => set({ endMode: 'total', totalSec: timer.totalSec ?? Math.max(60, steps.reduce((a, s) => a + s.durationSec, 0) * 3) })} data-testid="sequence-end-total">Duração total</button>
          <button role="radio" aria-checked={timer.endMode === 'rounds'} onClick={() => set({ endMode: 'rounds', rounds: timer.rounds ?? 5 })} data-testid="sequence-end-rounds">Número de voltas</button>
        </div>
        {timer.endMode === 'total' ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">Total <MmSs label="Duração total" sec={timer.totalSec ?? 0} onChange={(v) => set({ totalSec: Math.max(1, v) })} testId="sequence-total" /> <span className="text-xs text-[var(--z3-text-3)]">Encerra exatamente no total; o último bloco pode ser parcial.</span></div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">Voltas <input type="number" min={1} max={100} className="z3-input !min-h-9 w-20" value={timer.rounds ?? 1} onChange={(e) => set({ rounds: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} data-testid="sequence-rounds" /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={timer.restAfterLast} onChange={(e) => set({ restAfterLast: e.target.checked })} data-testid="sequence-rest-after-last" /> Descanso após a última volta</label>
          </div>
        )}
      </div>

      {plan ? (
        <div className="rounded-xl bg-[var(--z3-select-soft)] p-3 text-sm" data-testid="sequence-preview">
          <p className="font-bold">
            Prévia: {fmt(plan.totalSec)} · {plan.rounds} volta(s) · {Object.entries(plan.countsByLetter).map(([l, n]) => `${l}×${n}`).join(', ')} · {plan.restCount} descanso(s)
          </p>
          <p className="mt-1 text-xs">
            Última volta ({plan.rounds}): {lastRound.map((i) => `${i.letter}${i.partial ? ` (parcial ${fmt(i.durationSec)})` : ''} no minuto ${Math.floor(i.startSec / 60) + 1}`).join(' · ')}
          </p>
          <ol className="mt-2 grid max-h-48 grid-cols-2 gap-x-4 overflow-y-auto text-xs sm:grid-cols-3">
            {plan.items.map((i, k) => (
              <li key={k} className={i.kind === 'rest' ? 'text-[var(--z3-select-ink)]' : ''}>
                <span className="z3-digits">{fmt(i.startSec)}</span> · V{i.round} · <b>{i.letter}</b> {i.name || (i.kind === 'rest' ? 'REST' : '')}{i.partial ? ' (parcial)' : ''}
              </li>
            ))}
          </ol>
        </div>
      ) : <p className="text-xs text-amber-700">Defina a duração total ou o número de voltas para ver a prévia.</p>}
    </div>
  );
}
