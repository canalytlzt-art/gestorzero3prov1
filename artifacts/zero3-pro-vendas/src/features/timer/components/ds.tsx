import { useEffect, useState } from 'react';
import { type Block, type BlockCategory, type ClockPhase, categoryLabel } from '@workspace/timer-engine';

/**
 * Componentes compartilhados do Design System Zero3 PRO (TV, planejamento e Central de Comando).
 * Ciano = operação/cronômetro/categoria atual. Roxo = seleção, foco e Skill/Técnica.
 */

const SELECT_CATEGORIES: BlockCategory[] = ['skill', 'tecnica'];

export function categoryTone(category: BlockCategory, active = false): 'cyan' | 'purple' | 'neutral' {
  if (active) return 'cyan';
  if (SELECT_CATEGORIES.includes(category)) return 'purple';
  return 'neutral';
}

export function CategoryTag({ block, active = false, dark = false, size = 'sm' }: { block: Pick<Block, 'category' | 'customCategory'>; active?: boolean; dark?: boolean; size?: 'sm' | 'lg' }) {
  const tone = categoryTone(block.category, active);
  const styles = {
    cyan: 'bg-[var(--z3-cyan)] text-[var(--z3-graphite)] border-transparent',
    purple: dark ? 'bg-[var(--z3-purple)]/25 text-[#cdb9fa] border-[var(--z3-purple)]/50' : 'bg-[var(--z3-purple-soft)] text-[var(--z3-purple-ink)] border-[var(--z3-purple)]/40',
    neutral: dark ? 'bg-white/8 text-white/80 border-white/15' : 'bg-[var(--z3-surface-2)] text-[var(--z3-text-2)] border-[var(--z3-border)]',
  }[tone];
  const sizing = size === 'lg' ? 'px-[1vw] py-[0.5vh] text-[min(2vh,1.3vw)]' : 'px-2.5 py-0.5 text-[11px]';
  return <span className={`inline-flex items-center rounded-md border font-bold uppercase tracking-[0.1em] ${sizing} ${styles}`} data-testid="category-tag">{categoryLabel(block)}</span>;
}

const LIVE_LABEL: Record<ClockPhase, string> = {
  waiting: 'Aguardando',
  preparing: 'Preparação',
  running: 'Ao vivo',
  paused: 'Pausado',
  resting: 'Descanso',
  transition: 'Transição',
  finished: 'Finalizado',
  cancelled: 'Cancelado',
};

/** Selo de status ao vivo (ponto + rótulo). */
export function LiveBadge({ phase, dark = false, size = 'sm' }: { phase: ClockPhase; dark?: boolean; size?: 'sm' | 'lg' }) {
  const live = phase === 'running' || phase === 'preparing' || phase === 'resting';
  const color = phase === 'paused' ? 'var(--z3-phase-paused)' : phase === 'finished' ? 'var(--z3-phase-done)' : phase === 'preparing' ? 'var(--z3-phase-prep)' : phase === 'resting' ? 'var(--z3-purple)' : live ? 'var(--z3-cyan)' : 'var(--z3-phase-transition)';
  const sizing = size === 'lg' ? 'gap-[0.6vw] px-[1vw] py-[0.6vh] text-[min(2vh,1.3vw)]' : 'gap-1.5 px-2.5 py-1 text-[11px]';
  return (
    <span className={`inline-flex items-center rounded-md border font-extrabold uppercase tracking-[0.14em] ${sizing} ${dark ? 'border-white/15 bg-white/5 text-white' : 'border-[var(--z3-border)] bg-[var(--z3-surface)] text-[var(--z3-text)]'}`} data-testid="live-badge">
      <span className={`h-2 w-2 rounded-full ${live ? 'motion-safe:animate-pulse' : ''}`} style={{ background: color }} aria-hidden />
      {LIVE_LABEL[phase]}
    </span>
  );
}

/** Barra de progresso (etapa ou aula). */
export function ProgressTrack({ value, label, dark = false, tone = 'cyan', thick = false }: { value: number; label?: string; dark?: boolean; tone?: 'cyan' | 'purple'; thick?: boolean }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="w-full">
      {label ? (
        <div className={`mb-1 flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.12em] ${dark ? 'text-white/60' : 'text-[var(--z3-text-3)]'}`}>
          <span>{label}</span>
          <span className="tabular-nums">{pct}%</span>
        </div>
      ) : null}
      <div className={`${thick ? 'h-2.5' : 'h-1.5'} w-full overflow-hidden rounded-full ${dark ? 'bg-white/10' : 'bg-[var(--z3-border)]'}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%`, background: tone === 'purple' ? 'var(--z3-purple)' : 'var(--z3-cyan)' }} />
      </div>
    </div>
  );
}

export interface TimelineStep {
  id: string;
  block: Pick<Block, 'category' | 'customCategory' | 'name'>;
  label: string;
  durationLabel?: string;
  state: 'done' | 'current' | 'upcoming';
}

/** Linha do tempo das etapas: horizontal (TV) ou vertical (celular/planejamento). */
export function StepTimeline({ steps, orientation = 'horizontal', dark = false }: { steps: TimelineStep[]; orientation?: 'horizontal' | 'vertical'; dark?: boolean }) {
  if (orientation === 'vertical') {
    return (
      <ol className="space-y-1.5" data-testid="step-timeline">
        {steps.map((step, i) => (
          <li key={step.id} className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${step.state === 'current' ? 'border-[var(--z3-cyan)] bg-[var(--z3-cyan-soft)]' : step.state === 'done' ? 'border-transparent opacity-55' : dark ? 'border-white/10' : 'border-[var(--z3-border)]'}`}>
            <span className="z3-digits w-7 text-lg font-extrabold text-[var(--z3-text-3)]">{String(i + 1).padStart(2, '0')}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{step.label}</span></span>
            <CategoryTag block={step.block} active={step.state === 'current'} dark={dark} />
            {step.durationLabel ? <span className="z3-digits text-base font-bold tabular-nums">{step.durationLabel}</span> : null}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="flex w-full gap-[0.5vw]" data-testid="step-timeline">
      {steps.map((step) => {
        const tone = categoryTone(step.block.category as BlockCategory);
        return (
          <li key={step.id} className="min-w-0 flex-1">
            <div
              className="h-[0.8vh] rounded-full"
              style={{
                background: step.state === 'current' ? 'var(--z3-cyan)' : step.state === 'done' ? 'rgba(255,255,255,0.35)' : tone === 'purple' ? 'color-mix(in srgb, var(--z3-purple) 55%, transparent)' : 'rgba(255,255,255,0.12)',
              }}
            />
            <p className={`mt-[0.7vh] truncate text-[min(1.7vh,1.05vw)] font-bold uppercase tracking-[0.08em] ${step.state === 'current' ? 'text-white' : step.state === 'done' ? 'text-white/40' : 'text-white/65'}`}>
              {step.label}
              {step.durationLabel ? <span className="ml-[0.4vw] font-semibold normal-case tracking-normal opacity-70">{step.durationLabel}</span> : null}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export function StatTile({ label, value, tone = 'neutral', testId }: { label: string; value: string; tone?: 'neutral' | 'cyan' | 'purple' | 'warn' | 'danger'; testId?: string }) {
  const color = { neutral: 'text-[var(--z3-text)]', cyan: 'text-[var(--z3-cyan-ink)]', purple: 'text-[var(--z3-purple-ink)]', warn: 'text-amber-700', danger: 'text-red-700' }[tone];
  return (
    <div className="rounded-xl border border-[var(--z3-border)] bg-[var(--z3-surface)] px-3 py-2" data-testid={testId}>
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--z3-text-3)]">{label}</p>
      <p className={`z3-digits text-2xl font-extrabold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
export const fmtMinSec = (sec: number | null) => (sec === null ? '—' : `${Math.floor(sec / 60)}:${pad(Math.round(sec % 60))}`);

/** Campo de duração mm:ss (aceita "12", "12:30" ou "12m30s"). Foco em roxo. */
export function TimeField({ value, onChange, disabled, label, testId }: { value: number | null; onChange: (sec: number) => void; disabled?: boolean; label: string; testId?: string }) {
  const [text, setText] = useState(fmtMinSec(value));
  useEffect(() => setText(value === null ? '' : fmtMinSec(value)), [value]);
  const commit = (raw: string = text) => {
    const t = raw.trim().toLowerCase();
    const m = t.match(/^(\d{1,3})(?:\s*[:m]\s*(\d{1,2})\s*s?)?$/);
    if (!m) {
      setText(value === null ? '' : fmtMinSec(value));
      return;
    }
    const sec = Number(m[1]) * 60 + Math.min(59, Number(m[2] ?? 0));
    if (sec !== value) onChange(sec);
    setText(fmtMinSec(sec));
  };
  return (
    <input
      className="z3-input z3-digits !min-h-9 w-[84px] text-center text-lg font-bold tabular-nums"
      inputMode="numeric"
      aria-label={label}
      placeholder="mm:ss"
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      data-testid={testId}
    />
  );
}

export function SegmentedControl<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="z3-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
