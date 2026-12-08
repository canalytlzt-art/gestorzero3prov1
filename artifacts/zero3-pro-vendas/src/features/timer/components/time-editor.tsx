import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { type ClockPosition, type ClockState, type Segment, displaySeconds, effectiveDurationMs, formatClock } from '@workspace/timer-engine';

/** Qual tempo o editor altera, em palavras do coach. */
export function timeTarget(segment: Segment): { label: string; hint: string; isCap: boolean; hasFuture: boolean } {
  if (segment.kind === 'prep') return { label: 'Tempo de preparação', hint: 'Restante da preparação.', isCap: false, hasFuture: false };
  if (segment.direction === 'up') return { label: 'Limite do For Time (time cap)', hint: 'Tempo total máximo; o tempo já feito é mantido.', isCap: true, hasFuture: false };
  const interval = segment.format === 'emom' || segment.format === 'tabata' || segment.format === 'intervals' || segment.format === 'strength';
  if (interval) return { label: segment.kind === 'rest' ? 'Duração do descanso atual' : 'Duração do intervalo atual', hint: 'Restante deste intervalo.', isCap: false, hasFuture: true };
  return { label: 'Restante da contagem regressiva', hint: 'Tempo que ainda falta nesta etapa.', isCap: false, hasFuture: false };
}

const split = (ms: number) => ({ m: Math.floor(ms / 60000), s: Math.floor((ms % 60000) / 1000) });

/**
 * Editar tempo (V1.6): minutos e segundos, atalhos ±10 s, prévia do novo total.
 * Cancelar não envia nada; confirmar aplica num único instante na sessão (coach e TV juntos).
 */
export function TimeEditor({ segments, clock, pos, onConfirm, onCancel, busy }: {
  segments: Segment[];
  clock: ClockState;
  pos: ClockPosition;
  onConfirm: (cmd: { valueMs: number; futureMs?: number }) => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  const segment = pos.segment!;
  const target = timeTarget(segment);
  const initial = target.isCap ? (pos.durationMs ?? 0) : displaySeconds(pos) * 1000;
  const [valueMs, setValueMs] = useState(initial);
  const [scope, setScope] = useState<'current' | 'future'>('current');
  const intervalMs = segment.durationMs ?? 60_000;
  const [futureMs, setFutureMs] = useState(intervalMs);
  const { m, s } = split(valueMs);
  const set = (next: number) => setValueMs(Math.max(0, Math.min(4 * 3_600_000, next)));

  // Prévia: total restante da etapa (bloco) depois da edição.
  const preview = useMemo(() => {
    const later = segments.filter((x) => x.blockIndex === segment.blockIndex && x.index > segment.index);
    const currentRemaining = target.isCap ? Math.max(0, valueMs - pos.elapsedMs) : valueMs;
    let rest = 0;
    let open = false;
    for (const x of later) {
      const d = scope === 'future' && x.kind === segment.kind && x.durationMs !== null ? futureMs : effectiveDurationMs(segments, clock, x.index);
      if (d === null) open = true;
      else rest += d;
    }
    const before = (pos.remainingMs ?? 0) + later.reduce((sum, x) => sum + (effectiveDurationMs(segments, clock, x.index) ?? 0), 0);
    return { after: currentRemaining + rest, before, open };
  }, [segments, segment, clock, pos, valueMs, futureMs, scope, target.isCap]);

  return (
    <div className="z3-surface space-y-3 p-3" role="dialog" aria-label="Editar tempo" data-testid="time-editor">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--z3-select-ink)]" data-testid="time-editor-target">{target.label}</p>
        <p className="text-[11px] text-[var(--z3-text-3)]">{target.hint} Atual: <b className="z3-digits">{formatClock(initial)}</b>{pos.armed ? ' · congelado (continua congelado)' : pos.phase === 'running' ? ' · rodando (continua rodando)' : ''}</p>
      </div>
      <div className="flex items-center justify-center gap-2">
        <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" onClick={() => set(valueMs - 10_000)} aria-label="Menos 10 segundos" data-testid="time-minus10"><Minus size={14} />10 s</button>
        <label className="sr-only" htmlFor="te-min">Minutos</label>
        <input id="te-min" inputMode="numeric" className="z3-input z3-digits !min-h-[52px] w-20 text-center text-2xl" value={m} onChange={(e) => set(Number(e.target.value.replace(/\D/g, '') || 0) * 60_000 + s * 1000)} data-testid="time-minutes" />
        <span className="text-2xl font-bold">:</span>
        <label className="sr-only" htmlFor="te-sec">Segundos</label>
        <input id="te-sec" inputMode="numeric" className="z3-input z3-digits !min-h-[52px] w-20 text-center text-2xl" value={String(s).padStart(2, '0')} onChange={(e) => set(m * 60_000 + Math.min(59, Number(e.target.value.replace(/\D/g, '') || 0)) * 1000)} data-testid="time-seconds" />
        <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" onClick={() => set(valueMs + 10_000)} aria-label="Mais 10 segundos" data-testid="time-plus10"><Plus size={14} />10 s</button>
      </div>
      {target.hasFuture ? (
        <div className="space-y-2">
          <div className="z3-segmented" role="radiogroup" aria-label="Alcance do ajuste">
            <button role="radio" aria-checked={scope === 'current'} onClick={() => setScope('current')} data-testid="time-scope-current">Só este intervalo</button>
            <button role="radio" aria-checked={scope === 'future'} onClick={() => setScope('future')} data-testid="time-scope-future">Este e os próximos</button>
          </div>
          {scope === 'future' ? (
            <label className="flex items-center justify-between gap-2 text-sm">Duração dos próximos ({segment.kind === 'rest' ? 'descansos' : 'intervalos'})
              <input inputMode="numeric" className="z3-input z3-digits !min-h-10 w-24 text-center" value={formatClock(futureMs)} onChange={(e) => {
                const [mm, ss] = e.target.value.split(':').map((v) => Number(v.replace(/\D/g, '') || 0));
                setFutureMs(Math.max(1000, (ss === undefined ? mm : mm * 60 + Math.min(59, ss)) * 1000));
              }} data-testid="time-future" />
            </label>
          ) : null}
        </div>
      ) : null}
      <p className="rounded-lg bg-[var(--z3-select-soft)] px-3 py-2 text-sm" data-testid="time-preview">
        Total restante da etapa: <b className="z3-digits">{formatClock(preview.before)}</b> → <b className="z3-digits">{formatClock(preview.after)}</b>{preview.open ? ' + partes sem tempo fixo' : ''}
        {!target.isCap && valueMs === 0 ? <span className="block text-xs text-amber-700">00:00 encerra esta parte agora.</span> : null}
      </p>
      <p className="text-[11px] text-[var(--z3-text-3)]">Vale só para esta aula; o treino da Biblioteca e o programado não mudam.</p>
      <div className="grid grid-cols-2 gap-2">
        <button className="z3-btn z3-btn-ghost !min-h-[52px]" onClick={onCancel} data-testid="time-cancel">Cancelar</button>
        <button className="z3-btn z3-btn-primary !min-h-[52px]" disabled={busy} onClick={() => onConfirm({ valueMs, ...(target.hasFuture && scope === 'future' ? { futureMs } : {}) })} data-testid="time-confirm">Confirmar</button>
      </div>
    </div>
  );
}
