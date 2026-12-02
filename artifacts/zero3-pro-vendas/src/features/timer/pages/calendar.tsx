import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, CopyPlus, Plus, Users } from 'lucide-react';
import {
  WEEKDAY_SHORT,
  addDays,
  emptyProgramContent,
  monthGrid,
  weekDates,
  weekStart,
  zonedParts,
} from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer } from '../context';
import { Card, EmptyState, ErrorNote, PageHeader, StatusChip } from '../components/ui';
import type { ClassItem, Member, Program } from '../backend/types';
import { ProgramSheet } from '../components/program-sheet';
import { ProgramKindBadge } from './program-editor';

type View = 'month' | 'week' | 'day';

const fmtDay = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...opts });

export function CalendarPage({ initialView = 'month' }: { initialView?: View }) {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const today = zonedParts(Date.now()).date;
  const [view, setView] = useState<View>(initialView);
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const canEdit = useCan('program.edit');

  const [year, month] = cursor.split('-').map(Number);
  const range = useMemo(() => {
    if (view === 'month') {
      const grid = monthGrid(year, month);
      return { from: grid[0], to: grid[grid.length - 1], days: grid };
    }
    if (view === 'week') {
      const start = weekStart(cursor);
      return { from: start, to: addDays(start, 6), days: weekDates(start) };
    }
    return { from: cursor, to: cursor, days: [cursor] };
  }, [view, cursor, year, month]);

  const programs = useQuery({ queryKey: timerKeys.programs(backend.kind, range.from, range.to), queryFn: () => backend.listPrograms(range.from, range.to) });
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, range.from, range.to), queryFn: () => backend.listClasses(range.from, range.to) });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });

  const byDate = (list: Program[] | undefined, date: string) => (list ?? []).filter((p) => p.date === date);
  const classesOn = (date: string) => (classes.data ?? []).filter((c) => c.date === date);

  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const create = useMutation({
    mutationFn: (date: string) => backend.createProgram({ date, title: `Treino ${fmtDay(date, { weekday: 'long', day: '2-digit', month: '2-digit' })}`, content: emptyProgramContent() }),
    onSuccess: (program) => {
      void invalidate();
      setLocation(`${base}/programa/${program.id}`);
    },
  });
  const copyDay = useMutation({ mutationFn: ({ id, to }: { id: string; to: string }) => backend.copyProgram(id, to), onSuccess: invalidate });
  const copyWeek = useMutation({ mutationFn: () => backend.copyWeek(weekStart(cursor), addDays(weekStart(cursor), 7)), onSuccess: invalidate });

  const move = (dir: -1 | 1) => {
    if (view === 'month') {
      const d = new Date(Date.UTC(year, month - 1 + dir, 1));
      setCursor(d.toISOString().slice(0, 10));
    } else setCursor(addDays(cursor, dir * (view === 'week' ? 7 : 1)));
  };
  const title = view === 'month' ? fmtDay(`${cursor.slice(0, 7)}-15`, { month: 'long', year: 'numeric' }) : view === 'week' ? `Semana de ${fmtDay(range.from, { day: '2-digit', month: 'short' })} a ${fmtDay(range.to, { day: '2-digit', month: 'short' })}` : fmtDay(cursor, { weekday: 'long', day: '2-digit', month: 'long' });

  return (
    <div>
      <PageHeader
        eyebrow={view === 'week' ? 'programação semanal' : 'calendário de treinos'}
        title={title}
        actions={
          <>
            <div className="z3-segmented" role="tablist" aria-label="Visualização">
              {(['month', 'week', 'day'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} data-testid={`view-${v}`}>
                  {{ month: 'Mensal', week: 'Semanal', day: 'Diária' }[v]}
                </button>
              ))}
            </div>
            <button className="z3-btn z3-btn-ghost !px-3" onClick={() => move(-1)} aria-label="Anterior"><ChevronLeft size={16} /></button>
            <button className="z3-btn z3-btn-ghost" onClick={() => { setCursor(today); setSelected(today); }}>Hoje</button>
            <button className="z3-btn z3-btn-ghost !px-3" onClick={() => move(1)} aria-label="Próximo"><ChevronRight size={16} /></button>
            {view === 'week' && canEdit ? (
              <button className="z3-btn z3-btn-dark" onClick={() => copyWeek.mutate()} disabled={copyWeek.isPending} data-testid="button-duplicate-week"><CopyPlus size={15} /> Duplicar para a próxima semana</button>
            ) : null}
          </>
        }
      >
        Datas e horários em America/Sao_Paulo. Rascunhos ficam visíveis só para quem pode editar.
      </PageHeader>
      <ErrorNote error={programs.error ?? classes.error ?? create.error ?? copyDay.error ?? copyWeek.error} />
      {copyWeek.isSuccess ? <p className="mb-3 rounded-xl bg-[var(--z3-cyan-soft)] px-4 py-2 text-sm">{copyWeek.data.length} programação(ões) copiadas como rascunho para a próxima semana.</p> : null}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card className="!p-3">
          {view !== 'day' ? (
            <div className="grid grid-cols-7 gap-1.5" data-testid={`calendar-${view}`}>
              {[1, 2, 3, 4, 5, 6, 0].map((wd) => <div key={wd} className="px-1 pb-1 text-center text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">{WEEKDAY_SHORT[wd]}</div>)}
              {range.days.map((date) => {
                const dayPrograms = byDate(programs.data, date);
                const outside = view === 'month' && date.slice(5, 7) !== cursor.slice(5, 7);
                const isSel = date === selected;
                return (
                  <button
                    key={date}
                    onClick={() => setSelected(date)}
                    className={`flex flex-col items-stretch gap-1 rounded-xl border p-1.5 text-left transition ${view === 'week' ? 'min-h-[180px]' : 'min-h-[84px]'} ${isSel ? 'border-[var(--z3-select)] ring-2 ring-[var(--z3-select)]/35' : 'border-[var(--z3-border)]'} ${outside ? 'opacity-45' : ''} ${date === today ? 'bg-[var(--z3-cyan-soft)]' : 'bg-[var(--z3-surface)] hover:bg-[var(--z3-surface-2)]'}`}
                    aria-pressed={isSel}
                    data-testid={`calendar-day-${date}`}
                  >
                    <span className="text-xs font-bold">{Number(date.slice(8))}</span>
                    {dayPrograms.slice(0, view === 'week' ? 4 : 2).map((p) => (
                      <span key={p.id} className={`truncate rounded-md px-1.5 py-0.5 text-[10px] font-bold ${p.status === 'published' ? (p.kind === 'alternative' ? 'bg-[var(--z3-purple)] text-white' : 'bg-[var(--z3-graphite)] text-white') : 'border border-dashed border-amber-500 bg-amber-50 text-amber-900'}`}>{p.kind === 'alternative' ? 'Alt · ' : ''}{p.title}</span>
                    ))}
                    {view === 'week' ? <span className="mt-auto flex items-center gap-1 text-[10px] text-[var(--z3-text-3)]"><Users size={11} /> {classesOn(date).length} aulas</span> : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <DayPanel date={cursor} programs={byDate(programs.data, cursor)} classes={classesOn(cursor)} members={members.data ?? []} onCreate={() => create.mutate(cursor)} onCopy={(id, to) => copyDay.mutate({ id, to })} canEdit={canEdit} expanded />
          )}
        </Card>
        {view !== 'day' ? (
          <DayPanel date={selected} programs={byDate(programs.data, selected)} classes={classesOn(selected)} members={members.data ?? []} onCreate={() => create.mutate(selected)} onCopy={(id, to) => copyDay.mutate({ id, to })} canEdit={canEdit} loading={programs.isLoading} />
        ) : null}
      </div>
    </div>
  );
}

function DayPanel({ date, programs, classes, members, onCreate, onCopy, canEdit, expanded, loading }: {
  date: string; programs: Program[]; classes: ClassItem[]; members: Member[]; onCreate: () => void; onCopy: (id: string, to: string) => void; canEdit: boolean; expanded?: boolean; loading?: boolean;
}) {
  const { base, backend } = useTimer();
  const [, setLocation] = useLocation();
  const [copyTarget, setCopyTarget] = useState(addDays(date, 1));
  const [sheet, setSheet] = useState<string | null>(null);
  const qc = useQueryClient();
  const open = useMutation({
    mutationFn: (cls: ClassItem) => (cls.id ? Promise.resolve(cls) : backend.ensureClass(cls.slotId!, cls.date)),
    onSuccess: (cls) => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      setLocation(`${base}/aula/${cls.id}`);
    },
  });
  const coach = (id: string | null) => members.find((m) => m.id === id)?.displayName ?? 'Sem coach';
  return (
    <Card className={expanded ? '!border-0 !shadow-none' : ''} data-testid="day-panel">
      <p className="z3-eyebrow">{fmtDay(date, { weekday: 'long' })}</p>
      <h3 className="text-xl font-extrabold tracking-tight">{fmtDay(date, { day: '2-digit', month: 'long', year: 'numeric' })}</h3>
      <div className="mt-4 space-y-2">
        <p className="text-sm font-bold text-[var(--z3-text-2)]">Programação do dia</p>
        {loading ? <div className="skeleton h-14 rounded-xl" /> : null}
        {!loading && programs.length === 0 ? (
          <EmptyState icon={<CalendarDays size={20} />} title="Sem programação" action={canEdit ? <button className="z3-btn z3-btn-primary" onClick={onCreate} data-testid="button-create-program"><Plus size={15} /> Criar programação</button> : undefined}>
            {canEdit ? 'Monte o treino base deste dia.' : 'Nenhuma programação publicada para este dia.'}
          </EmptyState>
        ) : null}
        {programs.map((p) => (
          <div key={p.id} className="rounded-xl border border-[var(--z3-border)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button className="text-left font-bold hover:underline" onClick={() => setSheet(p.id)} data-testid="link-program">{p.title}</button>
              <span className="flex flex-wrap gap-1"><ProgramKindBadge kind={p.kind} /><StatusChip status={p.status} /></span>
            </div>
            <p className="mt-1 text-xs text-[var(--z3-text-3)]"><button className="font-bold text-[var(--z3-purple-ink)] hover:underline" onClick={() => setSheet(p.id)} data-testid="button-open-sheet">Ver ficha</button> · <Link href={`${base}/programa/${p.id}`} className="hover:underline">editar</Link> · {p.content.blocks.length} bloco(s){p.publishAt ? ` · divulgação ${new Date(p.publishAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : ''}</p>
            {canEdit ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <input type="date" className="z3-input !min-h-8 w-40" value={copyTarget} onChange={(e) => setCopyTarget(e.target.value)} aria-label="Copiar para a data" />
                <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => onCopy(p.id, copyTarget)} data-testid="button-copy-day"><Copy size={14} /> Copiar dia</button>
              </div>
            ) : null}
          </div>
        ))}
        {canEdit && programs.length > 0 ? <button className="z3-btn z3-btn-ghost" onClick={onCreate}><Plus size={15} /> Outra programação</button> : null}
      </div>
      <div className="mt-5 space-y-2">
        <p className="text-sm font-bold text-[var(--z3-text-2)]">Aulas ({classes.length})</p>
        {classes.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]">Nenhum horário na grade para este dia.</p> : null}
        {classes.map((c) => (
          <button key={c.id ?? `${c.slotId}`} className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--z3-border)] px-3 py-2 text-left hover:bg-[var(--z3-surface-2)]" onClick={() => open.mutate(c)} data-testid={`class-${c.startTime}`}>
            <span className="z3-digits text-2xl font-extrabold">{c.startTime}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{c.title}</span>
              <span className="block truncate text-xs text-[var(--z3-text-3)]">{coach(c.coachId)}{c.hasOverride ? ' · adaptada' : ''}</span>
            </span>
            <StatusChip status={c.status} />
          </button>
        ))}
        <ErrorNote error={open.error} />
      </div>
      <ProgramSheet program={programs.find((p) => p.id === sheet) ?? null} classes={classes} members={members} onClose={() => setSheet(null)} />
    </Card>
  );
}
