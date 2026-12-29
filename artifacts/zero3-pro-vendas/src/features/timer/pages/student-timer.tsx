import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, Eye, EyeOff, ListChecks, Minimize2, Monitor, Pause, Play, Plus, RotateCcw, Timer, Tv, X } from 'lucide-react';
import {
  type BlockInput, type ClockCommand, type ProgramContent, type StudentScreen,
  allowedActions, applyClock, initialClock, position, programContentSchema, screenRemainingMs, studentRoom, studentScreenSchema, zonedParts,
} from '@workspace/timer-engine';
import { TimerApiError, type StudentMe, type StudentWorkout, type TimerBackend } from '../backend/types';
import { TvStage } from '../components/tv-stage';
import { ErrorNote } from '../components/ui';
import { useCuePlayer, useWakeLock } from '../audio/use-cue-player';
import { ServerClock, useFrame } from '../live/use-room';
import { primaryAction } from './command-center';
import { useStudentPrefs } from './student-prefs';

/**
 * Cronômetro do aluno (D7): o mesmo motor e a mesma tela da TV do box, em dimensão de celular.
 * - Fonte: treino do dia/calendário (etapas que o coach enviou) ou cronômetro rápido.
 * - "Mostrar treino" alterna entre o treino + cronômetro e só o cronômetro.
 * - "Esperar a TV": gera um link de 3 h para abrir na TV; cada comando no celular atualiza a TV.
 * O estado fica neste aparelho (localStorage) e sobrevive a recarregar a página.
 */
const KEY = 'zero3-student-timer-v2';
interface LocalTimer { screen: StudentScreen; createdAt: number }

function loadLocal(): LocalTimer | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as LocalTimer | null;
    if (!raw) return null;
    const parsed = studentScreenSchema.safeParse(raw.screen);
    return parsed.success && Number.isFinite(raw.createdAt) ? { screen: parsed.data, createdAt: raw.createdAt } : null;
  } catch {
    return null;
  }
}
function saveLocal(t: LocalTimer | null) {
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify(t));
    else localStorage.removeItem(KEY);
  } catch {
    // armazenamento bloqueado: segue só na memória
  }
}

export const studentScreenKey = (kind: string) => ['student', kind, 'screen'] as const;

export function StudentTimer({ backend, me, workouts }: { backend: TimerBackend; me: StudentMe | undefined; workouts: StudentWorkout[] }) {
  const [timer, setTimerState] = useState<LocalTimer | null>(loadLocal);
  const [open, setOpen] = useState(false);
  const [prefs] = useStudentPrefs();
  const setTimer = (t: LocalTimer | null) => {
    saveLocal(t);
    setTimerState(t);
  };
  const start = (title: string, content: ProgramContent) => {
    const createdAt = Date.now();
    setTimer({ createdAt, screen: studentScreenSchema.parse({ runId: `r${createdAt.toString(36)}`, title, content, clock: initialClock(), showWorkout: true, colorFlow: prefs.colorFlow }) });
    setOpen(true);
  };
  return (
    <div className="space-y-4" data-testid="student-timer">
      {timer ? (
        <button type="button" className="flex w-full items-center gap-3 rounded-2xl bg-[var(--z3-graphite,#15171d)] p-4 text-left text-white" onClick={() => setOpen(true)} data-testid="student-timer-resume">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-[#04bedf] to-[#8455ea]"><Play size={18} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs uppercase tracking-wide text-white/60">Cronômetro em uso</span>
            <span className="block truncate font-extrabold">{timer.screen.title}</span>
          </span>
          <span className="text-sm font-bold text-[var(--z3-cyan,#04bedf)]">Abrir</span>
        </button>
      ) : null}
      <WorkoutSource workouts={workouts} onPick={start} />
      <QuickBuilder onPick={start} />
      {timer && open ? (
        <TimerRun
          backend={backend}
          ownerName={me?.name.split(/\s+/)[0] ?? ''}
          timer={timer}
          onChange={(screen) => setTimer({ ...timer, screen })}
          onMinimize={() => setOpen(false)}
          onEnd={() => { setOpen(false); setTimer(null); }}
        />
      ) : null}
    </div>
  );
}

/** Treinos enviados pelo coach (hoje e anteriores, mais recentes primeiro) para rodar no cronômetro. */
function WorkoutSource({ workouts, onPick }: { workouts: StudentWorkout[]; onPick: (title: string, content: ProgramContent) => void }) {
  const today = zonedParts(Date.now()).date;
  const list = [...workouts].filter((w) => w.date <= today && (w.content?.blocks.length ?? 0) > 0).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return (
    <section className="rounded-2xl border border-[var(--z3-border)] bg-white p-4" data-testid="timer-source-workouts">
      <p className="flex items-center gap-2 text-sm font-extrabold"><ListChecks size={16} className="text-[var(--z3-cyan-ink,#056f83)]" /> Treino do calendário</p>
      <p className="mt-1 text-xs text-[var(--z3-text-3)]">O cronômetro puxa as etapas que o coach enviou, igual à TV do box.</p>
      {list.length === 0 ? <p className="mt-3 rounded-xl bg-[var(--z3-bg,#f3f5f8)] p-3 text-center text-xs text-[var(--z3-text-3)]">Nenhum treino com etapas neste mês. Use o cronômetro rápido abaixo.</p> : null}
      <ul className="mt-3 space-y-1.5">
        {list.map((w) => (
          <li key={w.id}>
            <button type="button" className="flex w-full items-center gap-3 rounded-xl border border-[var(--z3-border)] px-3 py-2.5 text-left hover:border-[var(--z3-cyan,#04bedf)]" onClick={() => onPick(w.title, w.content!)} data-testid="timer-use-workout">
              <span className="w-12 shrink-0 text-xs font-extrabold text-[var(--z3-cyan-ink,#056f83)]">{w.date === today ? 'Hoje' : `${w.date.slice(8)}/${w.date.slice(5, 7)}`}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{w.title}</span>
                <span className="block truncate text-[11px] text-[var(--z3-text-3)]">{w.content!.blocks.map((b) => b.name || b.category).join(' · ')}</span>
              </span>
              <Timer size={16} className="shrink-0 text-[var(--z3-text-3)]" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type QuickKind = 'countdown' | 'amrap' | 'for_time' | 'emom' | 'tabata';
const QUICK_LABEL: Record<QuickKind, string> = { countdown: 'Contagem', amrap: 'AMRAP', for_time: 'For Time', emom: 'EMOM', tabata: 'Tabata' };

function QuickBuilder({ onPick }: { onPick: (title: string, content: ProgramContent) => void }) {
  const [kind, setKind] = useState<QuickKind>('amrap');
  const [min, setMin] = useState('12');
  const [interval, setInterval] = useState('60');
  const [rounds, setRounds] = useState('10');
  const [work, setWork] = useState('20');
  const [rest, setRest] = useState('10');
  const [prep, setPrep] = useState('10');
  const n = (v: string, d: number) => Math.max(0, Math.round(Number(v.replace(',', '.')) || d));
  const build = (): { title: string; block: BlockInput } => {
    const minutes = Math.min(240, Math.max(1, n(min, 10)));
    switch (kind) {
      case 'countdown': return { title: `Contagem ${minutes} min`, block: { id: 'q', category: 'wod', name: `Contagem ${minutes}'`, timer: { format: 'countdown', durationSec: minutes * 60 } } };
      case 'amrap': return { title: `AMRAP ${minutes}`, block: { id: 'q', category: 'wod', name: `AMRAP ${minutes}'`, timer: { format: 'amrap', durationSec: minutes * 60 } } };
      case 'for_time': return { title: `For Time (cap ${minutes}')`, block: { id: 'q', category: 'wod', name: `For Time · cap ${minutes}'`, timer: { format: 'for_time', capSec: minutes * 60 } } };
      case 'emom': {
        const sec = Math.min(600, Math.max(10, n(interval, 60)));
        const r = Math.min(100, Math.max(1, n(rounds, 10)));
        return { title: `EMOM ${r}×${sec}s`, block: { id: 'q', category: 'wod', name: sec === 60 ? `EMOM ${r}'` : `E${sec}s × ${r}`, timer: { format: 'emom', intervalSec: sec, intervals: r, labels: [] } } };
      }
      case 'tabata': {
        const w = Math.min(600, Math.max(5, n(work, 20)));
        const rs = Math.min(600, Math.max(0, n(rest, 10)));
        const r = Math.min(100, Math.max(1, n(rounds, 8)));
        return { title: `Tabata ${r}×${w}/${rs}`, block: { id: 'q', category: 'wod', name: `Tabata ${w}s/${rs}s × ${r}`, timer: { format: 'tabata', workSec: w, restSec: rs, rounds: r } } };
      }
    }
  };
  const [error, setError] = useState<unknown>(null);
  const go = () => {
    try {
      const { title, block } = build();
      onPick(title, programContentSchema.parse({ defaultPrepSec: Math.min(120, n(prep, 10)), blocks: [block] }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? new Error('Confira os números do cronômetro.') : e);
    }
  };
  const field = (label: string, value: string, set: (v: string) => void, unit: string, id: string) => (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">{label}</span>
      <span className="relative block">
        <input className="z3-input pr-10" inputMode="numeric" value={value} onChange={(e) => set(e.target.value.replace(/[^\d]/g, ''))} data-testid={`quick-${id}`} />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--z3-text-3)]">{unit}</span>
      </span>
    </label>
  );
  return (
    <section className="rounded-2xl border border-[var(--z3-border)] bg-white p-4" data-testid="timer-quick">
      <p className="flex items-center gap-2 text-sm font-extrabold"><Timer size={16} className="text-[var(--z3-purple,#8455ea)]" /> Cronômetro rápido</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Formato">
        {(Object.keys(QUICK_LABEL) as QuickKind[]).map((k) => (
          <button key={k} type="button" className={`z3-chip ${kind === k ? '!border-[var(--z3-purple,#8455ea)] !bg-[var(--z3-purple-soft,#f1ebfd)] !text-[var(--z3-purple-ink,#6a3bd6)]' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); if (k === 'tabata') setRounds('8'); if (k === 'emom') setRounds('10'); }} data-testid={`quick-kind-${k}`}>{QUICK_LABEL[k]}</button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {kind === 'countdown' || kind === 'amrap' ? field('Duração', min, setMin, 'min', 'min') : null}
        {kind === 'for_time' ? field('Tempo limite (cap)', min, setMin, 'min', 'min') : null}
        {kind === 'emom' ? <>{field('A cada', interval, setInterval, 's', 'interval')}{field('Rounds', rounds, setRounds, 'x', 'rounds')}</> : null}
        {kind === 'tabata' ? <>{field('Trabalho', work, setWork, 's', 'work')}{field('Descanso', rest, setRest, 's', 'rest')}{field('Rounds', rounds, setRounds, 'x', 'rounds')}</> : null}
        {field('Preparação', prep, setPrep, 's', 'prep')}
      </div>
      <ErrorNote error={error} />
      <button type="button" className="z3-btn z3-btn-primary mt-3 w-full" onClick={go} data-testid="quick-start"><Play size={16} /> Abrir cronômetro</button>
    </section>
  );
}

const clockSource = new ServerClock();

/** Tela cheia do cronômetro: palco da TV + controles do aluno + link temporário da TV. */
function TimerRun({ backend, ownerName, timer, onChange, onMinimize, onEnd }: {
  backend: TimerBackend; ownerName: string; timer: LocalTimer; onChange: (s: StudentScreen) => void; onMinimize: () => void; onEnd: () => void;
}) {
  const qc = useQueryClient();
  const [prefs] = useStudentPrefs();
  const { screen, createdAt } = timer;
  const room = useMemo(() => studentRoom(screen, ownerName, createdAt), [screen, ownerName, createdAt]);
  const session = room.session!;
  const running = session.clock.status === 'running';
  useFrame(true, running ? undefined : 500);
  const now = Date.now();
  const pos = position(session.timeline, session.clock, now);
  const actions = allowedActions(session.clock);
  const primary = primaryAction(session.timeline, pos, actions);
  const cues = useCuePlayer(room, clockSource, prefs.sound);
  useWakeLock(running);
  const [tvOpen, setTvOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Link da TV aberto: cada mudança do estado vai para a TV (o tempo corre localmente lá).
  const tv = useQuery({ queryKey: studentScreenKey(backend.kind), queryFn: () => backend.studentScreen(), refetchInterval: 60_000 });
  const linkActive = !!tv.data && screenRemainingMs(tv.data.expiresAt, now) > 0;
  const lastSent = useRef<string>('');
  useEffect(() => {
    if (!linkActive) return;
    const payload = JSON.stringify(screen);
    if (payload === lastSent.current) return;
    const t = window.setTimeout(() => {
      lastSent.current = payload;
      backend.updateStudentScreen(screen, Date.now()).catch((e: unknown) => {
        if (e instanceof TimerApiError && e.status === 410) void qc.invalidateQueries({ queryKey: studentScreenKey(backend.kind) });
        else setError(e);
      });
    }, 120);
    return () => window.clearTimeout(t);
  }, [screen, linkActive, backend, qc]);

  // Cor do fundo segue a preferência do perfil.
  useEffect(() => {
    if (screen.colorFlow !== prefs.colorFlow) onChange({ ...screen, colorFlow: prefs.colorFlow });
  }, [prefs.colorFlow]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (command: ClockCommand) => {
    if (prefs.sound) void cues.unlock();
    const r = applyClock(session.timeline, session.clock, command, Date.now());
    if (!r.ok) {
      setError(new Error(r.message ?? 'Comando indisponível agora.'));
      return;
    }
    setError(null);
    onChange({ ...screen, clock: r.state as StudentScreen['clock'] });
  };
  const blockIndex = pos.segment?.blockIndex ?? 0;
  const block = session.content.blocks[blockIndex];
  const addRound = () => block && onChange({ ...screen, roundCounts: { ...screen.roundCounts, [block.id]: (screen.roundCounts[block.id] ?? 0) + 1 } });

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[var(--z3-graphite,#15171d)] text-white" role="dialog" aria-modal="true" aria-label="Cronômetro do aluno" data-testid="student-timer-run">
      <div className="relative min-h-0 flex-1">
        <div className="mx-auto flex h-full w-full max-w-[calc((100dvh-12rem)*16/9)] items-center portrait:max-w-none">
          <TvStage
            roomName={room.roomName}
            room={room}
            pos={pos}
            nowMs={now}
            fit
            heightClass="h-full"
            flash={cues.flash}
            forceLayout={screen.showWorkout ? undefined : 'timer_max'}
          />
        </div>
      </div>

      <div className="shrink-0 space-y-2 border-t border-white/10 bg-[#101216] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        <ErrorNote error={error} />
        <div className="grid grid-cols-[1fr_1.6fr_1fr] gap-2">
          <button type="button" className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl !border-white/15 !text-white" disabled={blockIndex === 0 || !actions.includes('stepPrev')} onClick={() => send({ action: 'stepPrev', expectSegment: pos.segmentIndex })} data-testid="timer-prev"><ChevronLeft size={18} /> Etapa</button>
          {primary ? (
            <button type="button" className={`z3-btn !min-h-[52px] !rounded-2xl text-base ${primary.dark ? '!bg-white !text-[#15171d]' : 'z3-btn-primary'}`} onClick={() => send(primary.cmd)} data-testid={`timer-${primary.testId}`}>{primary.dark ? <Pause size={16} /> : <Play size={16} />} {primary.label}</button>
          ) : (
            <button type="button" className="z3-btn z3-btn-primary !min-h-[52px] !rounded-2xl" onClick={() => send({ action: 'reset' })} data-testid="timer-restart"><RotateCcw size={16} /> Recomeçar</button>
          )}
          <button type="button" className={`z3-btn !min-h-[52px] !rounded-2xl ${pos.phase === 'transition' ? 'z3-btn-primary' : 'z3-btn-ghost !border-white/15 !text-white'}`} disabled={!actions.includes('stepNext')} onClick={() => send({ action: 'stepNext', expectSegment: pos.segmentIndex })} data-testid="timer-next">Etapa <ChevronRight size={18} /></button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="z3-chip !border-white/15 !bg-white/5 !text-white" onClick={onMinimize} aria-label="Minimizar cronômetro" data-testid="timer-minimize"><Minimize2 size={13} /> Voltar</button>
          <button type="button" className="z3-chip !border-white/15 !bg-white/5 !text-white" onClick={addRound} data-testid="timer-round"><Plus size={13} /> Round {block ? screen.roundCounts[block.id] ?? 0 : 0}</button>
          <button type="button" className="z3-chip !border-white/15 !bg-white/5 !text-white" aria-pressed={screen.showWorkout} onClick={() => onChange({ ...screen, showWorkout: !screen.showWorkout })} data-testid="timer-toggle-workout">{screen.showWorkout ? <EyeOff size={13} /> : <Eye size={13} />} {screen.showWorkout ? 'Só o timer' : 'Mostrar treino'}</button>
          <button type="button" className={`z3-chip ${linkActive ? '!border-[var(--z3-cyan,#04bedf)] !bg-[var(--z3-cyan,#04bedf)]/15 !text-[var(--z3-cyan,#04bedf)]' : '!border-white/15 !bg-white/5 !text-white'}`} onClick={() => setTvOpen((v) => !v)} aria-expanded={tvOpen} data-testid="timer-tv">{linkActive ? <Tv size={13} /> : <Monitor size={13} />} {linkActive ? 'TV ligada' : 'Esperar a TV'}</button>
          <button type="button" className="z3-chip !border-white/15 !bg-white/5 !text-white" onClick={() => { if (window.confirm('Recomeçar o treino do zero?')) send({ action: 'reset' }); }} data-testid="timer-reset"><RotateCcw size={13} /> Recomeçar</button>
          <button type="button" className="z3-chip ml-auto !border-white/15 !bg-white/5 !text-white" onClick={() => { if (window.confirm(linkActive ? 'Encerrar o treino e desligar a TV?' : 'Encerrar este cronômetro?')) { if (linkActive) void backend.closeStudentScreen().finally(() => qc.invalidateQueries({ queryKey: studentScreenKey(backend.kind) })); onEnd(); } }} data-testid="timer-end"><X size={13} /> Encerrar</button>
        </div>
        {tvOpen ? <TvLinkPanel backend={backend} screen={screen} /> : null}
      </div>
    </div>
  );
}

function fmtLeft(ms: number) {
  const m = Math.ceil(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/** "Esperar a TV": link de 3 h para abrir no navegador da TV (sem código e sem login). */
function TvLinkPanel({ backend, screen }: { backend: TimerBackend; screen: StudentScreen }) {
  const qc = useQueryClient();
  const tv = useQuery({ queryKey: studentScreenKey(backend.kind), queryFn: () => backend.studentScreen() });
  const open = useMutation({ mutationFn: () => backend.openStudentScreen(screen, Date.now()), onSuccess: (v) => qc.setQueryData(studentScreenKey(backend.kind), v) });
  const close = useMutation({ mutationFn: () => backend.closeStudentScreen(), onSuccess: () => qc.setQueryData(studentScreenKey(backend.kind), null) });
  const [copied, setCopied] = useState(false);
  const active = tv.data && screenRemainingMs(tv.data.expiresAt, Date.now()) > 0 ? tv.data : null;
  const url = active?.path ? `${window.location.origin}${active.path}` : null;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copie o link da TV:', url);
    }
  };
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm" data-testid="timer-tv-panel">
      <ErrorNote error={tv.error ?? open.error ?? close.error} />
      {active && url ? (
        <div className="space-y-2">
          <p className="text-xs text-white/70">Abra este link no navegador da TV e deixe em tela cheia. Vale por <b className="text-white">{fmtLeft(screenRemainingMs(active.expiresAt, Date.now()))}</b>; cada comando aqui aparece na TV.</p>
          <div className="flex gap-1.5">
            <input className="z3-input min-w-0 flex-1 !bg-white/10 !text-xs !text-white" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link da TV" data-testid="timer-tv-link" />
            <button type="button" className="z3-btn z3-btn-primary !min-h-[40px]" onClick={() => void copy()} data-testid="timer-tv-copy"><Copy size={14} /> {copied ? 'Copiado' : 'Copiar'}</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <a className="z3-chip !border-white/15 !bg-white/5 !text-white" href={url} target="_blank" rel="noreferrer" data-testid="timer-tv-open"><Tv size={13} /> Abrir aqui</a>
            <button type="button" className="z3-chip !border-white/15 !bg-white/5 !text-white" disabled={open.isPending} onClick={() => open.mutate()} data-testid="timer-tv-new">Gerar outro link</button>
            <button type="button" className="z3-chip !border-white/15 !bg-white/5 !text-white" disabled={close.isPending} onClick={() => close.mutate()} data-testid="timer-tv-close">Desligar a TV</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-white/70">Vai treinar perto de uma TV? Gere um link temporário (3 horas) e abra no navegador dela: o treino e o cronômetro aparecem igual à TV do box.</p>
          <button type="button" className="z3-btn z3-btn-primary w-full" disabled={open.isPending} onClick={() => open.mutate()} data-testid="timer-tv-create"><Tv size={15} /> Gerar link da TV (3 h)</button>
        </div>
      )}
    </div>
  );
}
