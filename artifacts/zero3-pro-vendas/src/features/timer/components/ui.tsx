import { useState, type ReactNode } from 'react';
import { AlertTriangle, Loader2, Wifi, WifiOff } from 'lucide-react';
import type { ClockPhase } from '@workspace/timer-engine';
import type { ConnectionStatus } from '../backend/types';

export const PHASE_META: Record<ClockPhase, { label: string; color: string; ink: string }> = {
  waiting: { label: 'Aguardando', color: 'var(--z3-phase-transition)', ink: 'var(--z3-graphite)' },
  preparing: { label: 'Preparação', color: 'var(--z3-phase-prep)', ink: 'var(--z3-graphite)' },
  running: { label: 'Em execução', color: 'var(--z3-phase-work)', ink: 'var(--z3-graphite)' },
  paused: { label: 'Pausado', color: 'var(--z3-phase-paused)', ink: 'var(--z3-graphite)' },
  resting: { label: 'Descanso', color: 'var(--z3-phase-rest)', ink: '#ffffff' },
  transition: { label: 'Em transição', color: 'var(--z3-phase-transition)', ink: 'var(--z3-graphite)' },
  finished: { label: 'Finalizado', color: 'var(--z3-phase-done)', ink: 'var(--z3-graphite)' },
  cancelled: { label: 'Cancelado', color: 'var(--z3-danger)', ink: '#ffffff' },
};

export function PhaseBadge({ phase, size = 'md' }: { phase: ClockPhase; size?: 'md' | 'lg' | 'xl' }) {
  const meta = PHASE_META[phase];
  const cls = size === 'xl' ? 'px-6 py-2 text-[clamp(1.2rem,2.4vw,2.6rem)]' : size === 'lg' ? 'px-4 py-1.5 text-base' : 'px-3 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-2 rounded-full font-extrabold uppercase tracking-[0.12em] ${cls}`} style={{ background: meta.color, color: meta.ink }} data-testid="phase-badge">
      <span className="h-2 w-2 rounded-full" style={{ background: meta.ink, opacity: 0.6 }} aria-hidden />
      {meta.label}
    </span>
  );
}

export function ConnectionPill({ status, extra }: { status: ConnectionStatus; extra?: string }) {
  const map = {
    online: { label: 'Conectado', cls: 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]', icon: <Wifi size={14} /> },
    connecting: { label: 'Conectando…', cls: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-2)]', icon: <Loader2 size={14} className="animate-spin" /> },
    reconnecting: { label: 'Reconectando…', cls: 'bg-amber-100 text-amber-900', icon: <Loader2 size={14} className="animate-spin" /> },
    offline: { label: 'Sem internet', cls: 'bg-red-100 text-red-800', icon: <WifiOff size={14} /> },
  } as const;
  const item = map[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${item.cls}`} role="status" aria-live="polite" data-testid="connection-status">
      {item.icon} {item.label}
      {extra ? <span className="font-medium opacity-80">· {extra}</span> : null}
    </span>
  );
}

export function PageHeader({ eyebrow, title, actions, children }: { eyebrow?: string; title: string; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        {eyebrow ? <p className="z3-eyebrow">{eyebrow}</p> : null}
        <h2 className="mt-1 font-[family-name:var(--z3-font-display)] text-[clamp(1.5rem,2.6vw,2.1rem)] font-extrabold tracking-[-0.04em] text-[var(--z3-text)]">{title}</h2>
        {children ? <div className="mt-1 text-sm text-[var(--z3-text-3)]">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ children, className = '', ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={`z3-surface p-4 sm:p-5 ${className}`} {...rest}>
      {children}
    </section>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--z3-radius-lg)] border border-dashed border-[var(--z3-border-strong)] bg-[var(--z3-surface-2)] px-6 py-10 text-center" data-testid="empty-state">
      {icon ? <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]">{icon}</div> : null}
      <p className="text-base font-bold text-[var(--z3-text)]">{title}</p>
      {children ? <div className="max-w-md text-sm leading-6 text-[var(--z3-text-3)]">{children}</div> : null}
      {action}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : 'Não foi possível concluir a operação.';
  return (
    <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {message}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm" htmlFor={htmlFor}>
      <span className="font-semibold text-[var(--z3-text-2)]">{label}</span>
      {children}
      {hint ? <span className="text-xs text-[var(--z3-text-3)]">{hint}</span> : null}
    </label>
  );
}

/** Botão com confirmação em dois toques (evita ativação acidental de ações destrutivas). */
export function ConfirmButton({
  children,
  confirmLabel,
  onConfirm,
  className = 'z3-btn z3-btn-ghost',
  disabled,
  testId,
}: {
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
  testId?: string;
}) {
  const [armed, setArmed] = useState(false);
  return armed ? (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="z3-btn z3-btn-danger" onClick={() => { setArmed(false); onConfirm(); }} data-testid={testId ? `${testId}-confirm` : undefined}>
        {confirmLabel}
      </button>
      <button type="button" className="z3-btn z3-btn-ghost" onClick={() => setArmed(false)}>
        Voltar
      </button>
    </span>
  ) : (
    <button type="button" className={className} disabled={disabled} onClick={() => setArmed(true)} data-testid={testId}>
      {children}
    </button>
  );
}

export function StatusChip({ status }: { status: 'draft' | 'published' | 'archived' | 'scheduled' | 'live' | 'done' | 'cancelled' }) {
  const map = {
    draft: ['Rascunho', 'bg-amber-100 text-amber-900'],
    published: ['Publicada', 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]'],
    archived: ['Arquivada', 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]'],
    scheduled: ['Agendada', 'bg-[var(--z3-surface-2)] text-[var(--z3-text-2)]'],
    live: ['Ao vivo', 'bg-[var(--z3-graphite)] text-[var(--z3-cyan)]'],
    done: ['Concluída', 'bg-green-100 text-green-900'],
    cancelled: ['Cancelada', 'bg-red-100 text-red-800'],
  } as const;
  const [label, cls] = map[status];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${cls}`}>{label}</span>;
}

export function formatDuration(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.round((totalSec % 3600) / 60);
  return h ? `${h}h${m ? ` ${m}min` : ''}` : `${m} min`;
}
