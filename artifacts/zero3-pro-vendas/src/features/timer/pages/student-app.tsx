import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, LogOut, Maximize2, MessageCircle, PlayCircle } from 'lucide-react';
import { categoryLabel, zonedParts } from '@workspace/timer-engine';
import { BrandLogo } from '@/components/brand-logo';
import type { StudentWorkout, TimerBackend } from '../backend/types';
import { ErrorNote } from '../components/ui';
import { VideoLink, VideoOverlay, WorkoutTablet } from '../components/workout-tablet';
import { STATUS_CLASS, STATUS_LABEL } from './students';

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

/**
 * App do aluno (uma tela): perfil, treino do dia como aparece na aula (sem cronômetro) e
 * calendário com os treinos anteriores. Marca como feito só no próprio dia.
 */
export function StudentApp({ backend, onSignOut }: { backend: TimerBackend; onSignOut?: () => void }) {
  const qc = useQueryClient();
  const today = zonedParts(Date.now()).date;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const me = useQuery({ queryKey: ['student', backend.kind, 'me'], queryFn: () => backend.studentMe() });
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
        <div className="mx-auto mt-4 grid max-w-xl grid-cols-3 gap-2 text-center">
          {(['done', 'missed', 'pending'] as const).map((s) => (
            <div key={s} className="rounded-xl bg-white/10 px-2 py-2">
              <p className="text-xl font-extrabold">{all.filter((w) => w.status === s).length}</p>
              <p className="text-[11px] text-white/60">{s === 'done' ? 'Feitos no mês' : s === 'missed' ? 'Não feitos' : 'A fazer'}</p>
            </div>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-5">
        <ErrorNote error={me.error ?? list.error ?? todayList.error} />
        <section ref={workoutSection} className="scroll-mt-4">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--z3-cyan-ink,#0a7f95)]">{selected === today ? 'WOD de hoje' : fmtLong(selected)}</p>
          {dayList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--z3-border)] bg-white p-5 text-center text-sm text-[var(--z3-text-3)]" data-testid="student-no-workout">
              {selected === today ? 'Nenhum treino enviado para hoje.' : selected > today ? 'Nenhum treino escalado para este dia.' : 'Nenhum treino neste dia.'}
            </div>
          ) : (
            <div className="space-y-3">
              {dayList.map((w) => <WorkoutCard key={w.id} w={w} backend={backend} onSaved={() => qc.invalidateQueries({ queryKey: ['student', backend.kind, 'workouts'] })} />)}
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
      </main>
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
function WorkoutCard({ w, backend, onSaved }: { w: StudentWorkout; backend: TimerBackend; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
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
          onClose={() => setOpen(false)}
        />
      ) : null}
    </article>
  );
}
