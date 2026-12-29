import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Dumbbell, LogOut, Maximize2, MessageCircle, PlayCircle, Timer, UserRound } from 'lucide-react';
import { type PrBest, bestPrs, categoryLabel, suggestedLoads, zonedParts } from '@workspace/timer-engine';
import { BrandLogo } from '@/components/brand-logo';
import type { StudentMe, StudentWorkout, TimerBackend } from '../backend/types';
import { ErrorNote } from '../components/ui';
import { LoadChips, VideoLink, VideoOverlay, WorkoutTablet } from '../components/workout-tablet';
import { STATUS_CLASS, STATUS_LABEL } from './students';
import { StudentPr, studentPrKey } from './student-pr';
import { StudentTimer } from './student-timer';
import { useStudentPrefs } from './student-prefs';

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fmtLong = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return `${day} de ${MONTHS[m! - 1]}${y !== Number(zonedParts(Date.now()).date.slice(0, 4)) ? ` de ${y}` : ''}`;
};
const lastDay = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y!, m!, 0)).getUTCDate()).padStart(2, '0')}`;
};
const shiftMonth = (ym: string, delta: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
/** Cor do dia no calendário: concluído = azul da marca, em andamento = cinza, não concluído = vermelho (tons claros). */
const DAY_TONE: Record<StudentWorkout['status'], string> = {
  done: 'bg-[#dff6fb] text-[#056f83] border-[#9fe3f1]',
  pending: 'bg-[#eceef2] text-[#3d424d] border-[#d3d7de]',
  missed: 'bg-[#fdeaea] text-[#b42323] border-[#f5c2c2]',
};
const DAY_LABEL: Record<StudentWorkout['status'], string> = { done: 'Concluído', pending: 'Em andamento', missed: 'Não concluído' };
// Regra (servidor): pendente só no dia ou depois; passou o dia sem concluir → não concluído (vermelho).
/** Situação do dia: algum não feito → vermelho; senão algum em andamento → cinza; senão concluído. */
const dayStatus = (ws: StudentWorkout[]): StudentWorkout['status'] | null =>
  !ws.length ? null : ws.some((w) => w.status === 'missed') ? 'missed' : ws.some((w) => w.status === 'pending') ? 'pending' : 'done';

type Section = 'treino' | 'timer' | 'pr' | 'perfil';
const SECTIONS: Array<{ id: Section; label: string; hint: string; icon: typeof Timer }> = [
  { id: 'treino', label: 'Treino', hint: 'WOD do dia e calendário', icon: CalendarDays },
  { id: 'timer', label: 'Timer', hint: 'Cronômetro e TV', icon: Timer },
  { id: 'pr', label: 'PR', hint: 'Cargas e calculadora', icon: Dumbbell },
  { id: 'perfil', label: 'Perfil', hint: 'Dados e preferências', icon: UserRound },
];
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

/**
 * App do aluno (celular primeiro): treino do dia e calendário, cronômetro (com TV temporária), PR e
 * perfil. O menu fica escondido no botão 03 da barra inferior e abre as quatro áreas.
 */
export function StudentApp({ backend, onSignOut }: { backend: TimerBackend; onSignOut?: () => void }) {
  const [section, setSection] = useState<Section>(() => {
    try {
      const s = sessionStorage.getItem('zero3-student-section');
      return s === 'timer' || s === 'pr' || s === 'perfil' ? s : 'treino';
    } catch {
      return 'treino';
    }
  });
  const go = (s: Section) => {
    setSection(s);
    try {
      sessionStorage.setItem('zero3-student-section', s);
    } catch {
      // sem sessionStorage
    }
    window.scrollTo({ top: 0 });
  };
  const qc = useQueryClient();
  const today = zonedParts(Date.now()).date;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const me = useQuery({ queryKey: ['student', backend.kind, 'me'], queryFn: () => backend.studentMe() });
  const prs = useQuery({ queryKey: studentPrKey(backend.kind), queryFn: () => backend.studentPrs() });
  const best = useMemo(() => bestPrs(prs.data ?? []), [prs.data]);
  const from = `${month}-01`;
  // Mês inteiro: treinos futuros já escalados aparecem em cinza (em andamento = do dia em diante).
  const to = lastDay(month);
  const list = useQuery({ queryKey: ['student', backend.kind, 'workouts', from, to], queryFn: () => backend.studentWorkouts(from, to) });
  const todayList = useQuery({ queryKey: ['student', backend.kind, 'workouts', today, today], queryFn: () => backend.studentWorkouts(today, today) });
  const byDay = useMemo(() => {
    const map = new Map<string, StudentWorkout[]>();
    for (const w of list.data ?? []) map.set(w.date, [...(map.get(w.date) ?? []), w]);
    return map;
  }, [list.data]);
  const all = list.data ?? [];
  const firstWeekday = new Date(`${from}T12:00:00Z`).getUTCDay();
  const days = Array.from({ length: Number(lastDay(month).slice(8)) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const dayList = selected === today ? todayList.data ?? [] : byDay.get(selected) ?? [];
  const workoutSection = useRef<HTMLElement>(null);
  const pickDay = (d: string) => {
    setSelected(d);
    // Mostra já o treino do dia escolhido (o que foi escalado, feito ou não).
    requestAnimationFrame(() => workoutSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (me.data?.mustChangePassword) {
    return <StudentPasswordGate backend={backend} name={me.data.name} onSignOut={onSignOut} onDone={() => void qc.invalidateQueries({ queryKey: ['student', backend.kind, 'me'] })} />;
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--z3-bg,#f3f5f8)] text-[var(--z3-text)]" data-testid="student-app">
      <header className="z3-brand-header bg-[var(--z3-graphite,#15171d)] px-4 pb-5 pt-4 text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <BrandLogo tone="dark" height={22} />
          {onSignOut ? <button onClick={onSignOut} className="grid h-9 w-9 place-items-center rounded-full text-white/70 hover:bg-white/10" aria-label="Sair da conta" data-testid="student-sign-out"><LogOut size={16} /></button> : null}
        </div>
        <div className="mx-auto mt-4 flex max-w-xl items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#04bedf] to-[#8455ea] text-lg font-extrabold text-white ring-2 ring-white/15">{(me.data?.name ?? '?').slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold" data-testid="student-name">{me.data?.name ?? 'Carregando…'}</p>
            <p className="truncate text-xs text-white/60">{me.data?.groups.length ? me.data.groups.join(' · ') : 'Aluno Zero3 PRO'}</p>
          </div>
        </div>
        {section === 'treino' ? <div className="mx-auto mt-4 grid max-w-xl grid-cols-3 gap-2 text-center">
          {(['done', 'missed', 'pending'] as const).map((s) => (
            <div key={s} className="rounded-xl bg-white/10 px-2 py-2">
              <p className="text-xl font-extrabold">{all.filter((w) => w.status === s).length}</p>
              <p className="text-[11px] text-white/60">{s === 'done' ? 'Feitos no mês' : s === 'missed' ? 'Não feitos' : 'A fazer'}</p>
            </div>
          ))}
        </div> : null}
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 pb-32 pt-5">
        <ErrorNote error={me.error ?? list.error ?? todayList.error} />
        {section === 'timer' ? <StudentTimer backend={backend} me={me.data} workouts={[...(todayList.data ?? []), ...all.filter((w) => w.date !== today)]} /> : null}
        {section === 'pr' ? <StudentPr backend={backend} /> : null}
        {section === 'perfil' ? <StudentProfile me={me.data} onSignOut={onSignOut} /> : null}
        {section === 'treino' ? <>
        <section ref={workoutSection} className="scroll-mt-4">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--z3-cyan-ink,#0a7f95)]">{selected === today ? 'WOD de hoje' : fmtLong(selected)}</p>
          {dayList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--z3-border)] bg-white p-5 text-center text-sm text-[var(--z3-text-3)]" data-testid="student-no-workout">
              {selected === today ? 'Nenhum treino enviado para hoje.' : selected > today ? 'Nenhum treino escalado para este dia.' : 'Nenhum treino neste dia.'}
            </div>
          ) : (
            <div className="space-y-3">
              {dayList.map((w) => <WorkoutCard key={w.id} w={w} backend={backend} best={best} onSaved={() => qc.invalidateQueries({ queryKey: ['student', backend.kind, 'workouts'] })} />)}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--z3-border)] bg-white p-4" data-testid="student-calendar">
          <div className="mb-3 flex items-center justify-between">
            <button className="grid h-9 w-9 place-items-center rounded-full hover:bg-[var(--z3-bg,#f3f5f8)]" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior"><ChevronLeft size={18} /></button>
            <p className="text-sm font-extrabold capitalize">{MONTHS[Number(month.slice(5)) - 1]} {month.slice(0, 4)}</p>
            <button className="grid h-9 w-9 place-items-center rounded-full hover:bg-[var(--z3-bg,#f3f5f8)] disabled:opacity-30" disabled={month > today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Próximo mês"><ChevronRight size={18} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[var(--z3-text-3)]">{WEEK.map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }, (_, i) => <span key={`e${i}`} />)}
            {days.map((d) => {
              const ws = byDay.get(d) ?? [];
              const st = dayStatus(ws);
              const future = d > today && ws.length === 0;
              const tone = st ? DAY_TONE[st] : 'border-transparent hover:bg-[var(--z3-bg,#f3f5f8)]';
              return (
                <button
                  key={d}
                  disabled={future}
                  onClick={() => pickDay(d)}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-xl border text-sm font-semibold transition ${tone} ${d === selected ? 'ring-2 ring-[var(--z3-purple,#8455ea)] ring-offset-1' : ''} ${future ? 'opacity-30' : ''}`}
                  data-testid={`student-day-${d}`}
                  data-status={st ?? 'none'}
                  aria-pressed={d === selected}
                  aria-label={`${fmtLong(d)}${ws.length ? `: ${ws.map((w) => `${w.title} — ${DAY_LABEL[w.status]}`).join(', ')}` : ''}`}
                >
                  {Number(d.slice(8))}
                  {d === today ? <span className="absolute bottom-1 h-1 w-1 rounded-full bg-current" aria-hidden /> : null}
                  {ws.length > 1 ? <span className="absolute right-1 top-0.5 text-[9px] font-bold opacity-70">{ws.length}</span> : null}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-3 text-[11px] text-[var(--z3-text-3)]" data-testid="student-calendar-legend">
            {(['done', 'pending', 'missed'] as const).map((k) => <span key={k} className="flex items-center gap-1"><span className={`h-3 w-3 rounded border ${DAY_TONE[k]}`} /> {DAY_LABEL[k]}</span>)}
          </div>
          <MonthList list={all} selected={selected} onPick={pickDay} />
        </section>
        {selected !== today ? <button className="z3-btn w-full" onClick={() => { setSelected(today); setMonth(today.slice(0, 7)); }}>Voltar para hoje</button> : null}
        </> : null}
      </main>
      <BottomBar section={section} onGo={go} />
    </div>
  );
}

/** Barra inferior discreta: o botão 03 no centro abre Treino, Timer, PR e Perfil. */
function BottomBar({ section, onGo }: { section: Section; onGo: (s: Section) => void }) {
  const [open, setOpen] = useState(false);
  const current = SECTIONS.find((s) => s.id === section)!;
  const [clock, setClock] = useState(() => zonedParts(Date.now()).time.slice(0, 5));
  useEffect(() => {
    const id = window.setInterval(() => setClock(zonedParts(Date.now()).time.slice(0, 5)), 15_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      {open ? <button type="button" className="fixed inset-0 z-40 bg-[#15171d]/45 backdrop-blur-[2px]" aria-label="Fechar menu" onClick={() => setOpen(false)} /> : null}
      {open ? (
        <nav className="z3-sheet-in fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 mx-auto grid max-w-sm grid-cols-2 gap-2 px-4" aria-label="Menu do aluno" data-testid="student-menu">
          {SECTIONS.map(({ id, label, hint, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`flex items-center gap-3 rounded-2xl border p-3 text-left shadow-lg transition ${section === id ? 'border-[var(--z3-purple,#8455ea)] bg-[#f6f2fe]' : 'border-[var(--z3-border)] bg-white hover:border-[var(--z3-cyan,#04bedf)]'}`}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => { onGo(id); setOpen(false); }}
              data-testid={`student-nav-${id}`}
            >
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${section === id ? 'bg-[var(--z3-purple,#8455ea)] text-white' : 'bg-[#15171d] text-[var(--z3-cyan,#04bedf)]'}`}><Icon size={18} /></span>
              <span className="min-w-0"><span className="block text-sm font-extrabold">{label}</span><span className="block truncate text-[11px] text-[var(--z3-text-3)]">{hint}</span></span>
            </button>
          ))}
        </nav>
      ) : null}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-[#15171d]/95 pb-[env(safe-area-inset-bottom)] text-white backdrop-blur" data-testid="student-bottom-bar">
        <div className="relative mx-auto flex h-16 max-w-xl items-center justify-between px-5">
          <span className="flex items-center gap-2 text-sm font-bold text-white/85" data-testid="student-section-label"><current.icon size={16} className="text-[var(--z3-cyan,#04bedf)]" /> {current.label}</span>
          <button
            type="button"
            className={`absolute left-1/2 top-0 grid h-16 w-16 -translate-x-1/2 -translate-y-5 place-items-center rounded-full border-4 border-[#15171d] bg-gradient-to-br from-[#04bedf] to-[#8455ea] shadow-[0_8px_24px_rgba(132,85,234,0.45)] transition ${open ? 'scale-95' : ''}`}
            aria-label={open ? 'Fechar menu do aluno' : 'Abrir menu do aluno'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            data-testid="student-menu-button"
          >
            <img src={`${basePath}/brand/zero3-03-grafismo.svg`} alt="" className="w-9 select-none" draggable={false} />
          </button>
          <span className="z3-digits text-sm font-bold text-white/60" aria-label="Horário de Brasília">{clock}</span>
        </div>
      </div>
    </>
  );
}

const ROUNDING_LABEL = { 1: '1 kg', 0.5: '0,5 kg', 2.5: '2,5 kg' } as const;

/** Perfil do aluno: dados cadastrados pelo box e preferências deste aparelho. */
function StudentProfile({ me, onSignOut }: { me: StudentMe | undefined; onSignOut?: () => void }) {
  const [prefs, setPrefs] = useStudentPrefs();
  const chip = (active: boolean) => `z3-chip ${active ? '!border-[var(--z3-purple,#8455ea)] !bg-[var(--z3-purple-soft,#f1ebfd)] !text-[var(--z3-purple-ink,#6a3bd6)]' : ''}`;
  return (
    <div className="space-y-4" data-testid="student-profile">
      <section className="rounded-2xl border border-[var(--z3-border)] bg-white p-4">
        <p className="text-sm font-extrabold">Seus dados</p>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-[var(--z3-text-3)]">Nome</dt><dd className="truncate font-semibold">{me?.name ?? '—'}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-[var(--z3-text-3)]">E-mail</dt><dd className="truncate font-semibold">{me?.email ?? '—'}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-[var(--z3-text-3)]">Grupos</dt><dd className="truncate font-semibold">{me?.groups.length ? me.groups.join(', ') : 'Nenhum'}</dd></div>
        </dl>
        <p className="mt-3 text-[11px] text-[var(--z3-text-3)]">Nome, e-mail e grupos são cadastrados pelo box. Para mudar, fale com o seu coach.</p>
      </section>
      <section className="space-y-4 rounded-2xl border border-[var(--z3-border)] bg-white p-4">
        <p className="text-sm font-extrabold">Preferências deste aparelho</p>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">Arredondar cargas do PR</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {([1, 0.5, 2.5] as const).map((r) => <button key={r} type="button" className={chip(prefs.rounding === r)} aria-pressed={prefs.rounding === r} onClick={() => setPrefs({ rounding: r })} data-testid={`profile-rounding-${r}`}>{ROUNDING_LABEL[r]}</button>)}
          </div>
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">Cor do cronômetro</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {([['roxo', 'Termina no roxo'], ['azul', 'Termina no azul'], ['cinza', 'Sempre cinza']] as const).map(([v, l]) => <button key={v} type="button" className={chip(prefs.colorFlow === v)} aria-pressed={prefs.colorFlow === v} onClick={() => setPrefs({ colorFlow: v })} data-testid={`profile-color-${v}`}>{l}</button>)}
          </div>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span><span className="block text-sm font-semibold">Som do cronômetro</span><span className="block text-[11px] text-[var(--z3-text-3)]">Bipes de largada, último minuto e fim, como na TV.</span></span>
          <input type="checkbox" className="h-5 w-5 accent-[#8455ea]" checked={prefs.sound} onChange={(e) => setPrefs({ sound: e.target.checked })} data-testid="profile-sound" />
        </label>
      </section>
      {onSignOut ? <button type="button" className="z3-btn w-full" onClick={onSignOut} data-testid="profile-sign-out"><LogOut size={16} /> Sair da conta</button> : null}
    </div>
  );
}

/** Lista rápida do mês: o que foi escalado e a situação de cada treino. */
function MonthList({ list, selected, onPick }: { list: StudentWorkout[]; selected: string; onPick: (d: string) => void }) {
  if (!list.length) return null;
  return (
    <ul className="mt-4 space-y-1.5 border-t border-[var(--z3-border)] pt-3" data-testid="student-month-list">
      {list.map((w) => (
        <li key={w.id}>
          <button type="button" onClick={() => onPick(w.date)} className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs ${DAY_TONE[w.status]} ${w.date === selected ? 'ring-2 ring-[var(--z3-purple,#8455ea)]' : ''}`}>
            <span className="w-12 shrink-0 font-extrabold">{w.date.slice(8)}/{w.date.slice(5, 7)}</span>
            <span className="min-w-0 flex-1 truncate font-semibold">{w.title}</span>
            <span className="shrink-0 font-bold">{DAY_LABEL[w.status]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function MarkControls({ w, backend, onSaved }: { w: StudentWorkout; backend: TimerBackend; onSaved: () => void }) {
  const [comment, setComment] = useState(w.comment ?? '');
  const mark = useMutation({ mutationFn: (done: boolean) => backend.markStudentWorkout(w.id, done, comment.trim() || null), onSuccess: onSaved });
  if (!w.canMark) return w.comment ? <p className="text-xs text-[var(--z3-text-2)]">💬 {w.comment}</p> : null;
  return (
    <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
      {w.status !== 'done' ? <input className="z3-input" placeholder="Como foi? Carga, tempo… (opcional)" value={comment} maxLength={400} onChange={(e) => setComment(e.target.value)} /> : w.comment ? <p className="text-xs text-[var(--z3-text-2)]">💬 {w.comment}</p> : null}
      <ErrorNote error={mark.error} />
      {w.status === 'done' ? (
        <button className="z3-btn w-full" disabled={mark.isPending} onClick={() => mark.mutate(false)} data-testid="button-unmark-workout">Desmarcar</button>
      ) : (
        <button className="z3-btn z3-btn-primary w-full" disabled={mark.isPending} onClick={() => mark.mutate(true)} data-testid="button-mark-workout"><Check size={16} /> Marcar como concluído</button>
      )}
    </div>
  );
}

/** Resumo do treino; tocar abre o "tablet" (tela cheia, com vídeos e comentários). */
function WorkoutCard({ w, backend, best, onSaved }: { w: StudentWorkout; backend: TimerBackend; best: Map<string, PrBest>; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [prefs] = useStudentPrefs();
  const loads = useMemo(() => suggestedLoads(w.content, best, prefs.rounding), [w.content, best, prefs.rounding]);
  const [video, setVideo] = useState<StudentWorkout['videos'][number] | null>(null);
  const blocks = w.content?.blocks ?? [];
  const status = <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${STATUS_CLASS[w.status]}`} data-testid="student-workout-status">{STATUS_LABEL[w.status]}</span>;
  return (
    <article className="overflow-hidden rounded-2xl border border-[var(--z3-border)] bg-white" data-testid="student-workout">
      <button type="button" className="block w-full p-4 text-left transition hover:bg-[var(--z3-bg,#f3f5f8)]/60" onClick={() => setOpen(true)} data-testid="button-open-tablet">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-base font-extrabold">{w.title}</p>
            <p className="text-xs text-[var(--z3-text-3)]">{w.createdByName ? `${w.createdByName} · ` : ''}{w.targetName}</p>
          </div>
          {status}
        </div>
        {blocks.length ? (
          <ol className="mt-3 flex flex-wrap gap-1.5">
            {blocks.map((b, i) => <li key={b.id} className="rounded-lg bg-[var(--z3-bg,#f3f5f8)] px-2 py-1 text-[11px] font-semibold"><span className="mr-1 text-[var(--z3-cyan-ink,#056f83)]">{String(i + 1).padStart(2, '0')}</span>{b.name || categoryLabel(b)}</li>)}
          </ol>
        ) : w.notes ? <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-[var(--z3-text-2)]">{w.notes}</p> : null}
        <p className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold text-[var(--z3-text-2)]">
          <span className="inline-flex items-center gap-1 text-[var(--z3-cyan-ink,#056f83)]"><Maximize2 size={13} /> Abrir treino</span>
          {w.videos.length ? <span className="inline-flex items-center gap-1 text-[var(--z3-purple-ink,#6a3bd6)]"><PlayCircle size={13} /> {w.videos.length} vídeo{w.videos.length === 1 ? '' : 's'}</span> : null}
          <span className="inline-flex items-center gap-1"><MessageCircle size={13} /> {w.commentCount ? `${w.commentCount} comentário${w.commentCount === 1 ? '' : 's'}` : 'Comentar'}</span>
        </p>
      </button>
      {loads.length ? <div className="px-4 pb-3"><LoadChips loads={loads} compact /></div> : null}
      {w.videos.length ? (
        <div className="flex flex-wrap gap-1.5 px-4 pb-3">{w.videos.map((v, i) => <VideoLink key={`${v.url}-${i}`} video={v} onOpen={() => setVideo(v)} />)}</div>
      ) : null}
      <div className="px-4 pb-4"><MarkControls w={w} backend={backend} onSaved={onSaved} /></div>
      {video ? <VideoOverlay video={video} onClose={() => setVideo(null)} /> : null}
      {open ? (
        <WorkoutTablet
          workoutId={w.id}
          as="student"
          backend={backend}
          title={w.title}
          subtitle={[fmtLong(w.date), w.createdByName, w.targetName].filter(Boolean).join(' · ')}
          badge={status}
          notes={w.notes}
          content={w.content}
          videos={w.videos}
          footer={<MarkControls w={w} backend={backend} onSaved={onSaved} />}
          loads={loads}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </article>
  );
}

/**
 * Primeiro acesso (29/12/2026): a senha criada pela equipe (padrão 1234567890) é provisória.
 * O aluno escolhe a própria senha antes de ver os treinos; a senha vai direto para o Clerk.
 */
function StudentPasswordGate({ backend, name, onDone, onSignOut }: { backend: TimerBackend; name: string; onDone: () => void; onSignOut?: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const save = useMutation({ mutationFn: () => backend.changeStudentPassword(password), onSuccess: onDone });
  const local = password.length > 0 && password.length < 8 ? 'A senha precisa de pelo menos 8 caracteres.'
    : password === '1234567890' ? 'Escolha uma senha diferente da senha padrão.'
      : confirm.length > 0 && confirm !== password ? 'As duas senhas não são iguais.' : null;
  const ready = password.length >= 8 && password === confirm && !local;
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[var(--z3-graphite,#15171d)] px-4 py-10 text-white" data-testid="student-password-gate">
      <form className="w-full max-w-sm space-y-4" onSubmit={(event) => { event.preventDefault(); if (ready) save.mutate(); }}>
        <BrandLogo tone="dark" variant="primary" height={64} className="mx-auto" />
        <div className="text-center">
          <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#04bedf]">Primeiro acesso</p>
          <h1 className="mt-1 text-2xl font-extrabold">Olá, {name.split(' ')[0]}! Crie sua senha</h1>
          <p className="mt-2 text-sm text-white/65">A senha que você recebeu é provisória. Escolha uma senha só sua para continuar.</p>
        </div>
        <label className="block text-xs font-bold text-white/75">Nova senha
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-white/15 bg-white/10 px-3 text-base text-white outline-none focus:border-[#04bedf]" data-testid="student-password-new" />
        </label>
        <label className="block text-xs font-bold text-white/75">Repita a nova senha
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-white/15 bg-white/10 px-3 text-base text-white outline-none focus:border-[#04bedf]" data-testid="student-password-confirm" />
        </label>
        {local ? <p className="text-xs font-semibold text-[#ffb4b4]" role="alert">{local}</p> : null}
        {save.error ? <p className="text-xs font-semibold text-[#ffb4b4]" role="alert">{save.error instanceof Error ? save.error.message : 'Não foi possível trocar a senha.'}</p> : null}
        <button type="submit" disabled={!ready || save.isPending} className="h-12 w-full rounded-xl bg-[#04bedf] text-sm font-extrabold text-[#15171d] disabled:opacity-50" data-testid="student-password-save">{save.isPending ? 'Salvando…' : 'Salvar e entrar'}</button>
        {onSignOut ? <button type="button" onClick={onSignOut} className="w-full text-xs font-semibold text-white/55 underline">Sair</button> : null}
      </form>
    </div>
  );
}
