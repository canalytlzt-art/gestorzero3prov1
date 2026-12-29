import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Copy, CopyPlus, MapPin, Plus, Settings2, Star, Trash2, Users } from 'lucide-react';
import {
  WEEKDAY_SHORT,
  addDays,
  emptyProgramContent,
  findClassConflicts,
  monthGrid,
  monthTotals,
  weekDates,
  weekStart,
  zonedParts,
} from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader, StatusChip } from '../components/ui';
import type { ClassItem, Member, Program } from '../backend/types';
import { ProgramSheet } from '../components/program-sheet';
import { ProgramKindBadge } from './program-editor';
import { ClassActionsDialog } from './professors';
import { ScheduleDialog } from '../components/schedule-dialog';

const classKey = (c: ClassItem) => c.id ?? `${c.slotId}:${c.date}`;
/** Aulas em conflito (mesma sala no horário ou mesmo professor em duas aulas). */
function conflictKeys(classes: ClassItem[]): Set<string> {
  const keys = new Set<string>();
  for (const c of findClassConflicts(classes.map((x) => ({ ...x, key: classKey(x) })))) c.keys.forEach((k) => keys.add(k));
  return keys;
}

/** Data com aulas válidas e SEM treino padrão publicado (um opcional sozinho não resolve). Sem aulas: neutra. */
export function dayLacksTraining(programs: Program[], classes: ClassItem[]): boolean {
  const hasClasses = classes.some((c) => c.status !== 'cancelled');
  const hasMain = programs.some((p) => p.kind === 'main' && p.status === 'published');
  return hasClasses && !hasMain;
}
const sortPrograms = (list: Program[]) => [...list].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'main' ? -1 : 1));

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
  const me = useTimerMe();
  const rooms = me.data?.rooms ?? [];
  // Sala = categoria de local no calendário e na semana (mesmo ID de Administrativo → Salas).
  const [roomFilter, setRoomFilter] = useState<string>('all');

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

  const byDate = (list: Program[] | undefined, date: string) => sortPrograms((list ?? []).filter((p) => p.date === date));
  const inRoom = (c: ClassItem) => roomFilter === 'all' || c.roomId === roomFilter;
  const classesOn = (date: string) => (classes.data ?? []).filter((c) => c.date === date && inRoom(c));

  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const create = useMutation({
    mutationFn: (date: string) => backend.createProgram({ date, title: `Treino ${fmtDay(date, { weekday: 'long', day: '2-digit', month: '2-digit' })}`, content: emptyProgramContent() }),
    onSuccess: (program) => {
      void invalidate();
      setLocation(`${base}/programa/${program.id}`);
    },
  });
  const copyDay = useMutation({ mutationFn: ({ id, to }: { id: string; to: string }) => backend.copyProgram(id, to), onSuccess: () => void invalidate() });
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
      {rooms.length ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Sala" data-testid="room-filter">
          <MapPin size={15} className="text-[var(--z3-text-3)]" />
          {[{ id: 'all', name: 'Todas as salas' }, ...rooms].map((r) => (
            <button key={r.id} className="z3-btn z3-btn-ghost z3-btn-select !min-h-8 !px-3 !text-[13px]" aria-pressed={roomFilter === r.id} onClick={() => setRoomFilter(r.id)} data-testid={`room-filter-${r.id}`}>{r.name}</button>
          ))}
        </div>
      ) : null}
      <ErrorNote error={programs.error ?? classes.error ?? create.error ?? copyDay.error ?? copyWeek.error} />
      {copyWeek.isSuccess ? <p className="mb-3 rounded-xl bg-[var(--z3-cyan-soft)] px-4 py-2 text-sm">{copyWeek.data.length} programação(ões) copiadas como rascunho para a próxima semana.</p> : null}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <Card className="!p-3">
          {view !== 'day' ? (
            <div className="grid grid-cols-7 gap-1.5" data-testid={`calendar-${view}`}>
              {[1, 2, 3, 4, 5, 6, 0].map((wd) => <div key={wd} className="px-1 pb-1 text-center text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">{WEEKDAY_SHORT[wd]}</div>)}
              {range.days.map((date) => {
                const dayPrograms = byDate(programs.data, date);
                const outside = view === 'month' && date.slice(5, 7) !== cursor.slice(5, 7);
                const isSel = date === selected;
                const lacking = !classes.isLoading && !programs.isLoading && dayLacksTraining(dayPrograms, classesOn(date));
                return (
                  <button
                    key={date}
                    onClick={() => setSelected(date)}
                    className={`flex flex-col items-stretch gap-1 rounded-xl border p-1.5 text-left transition ${view === 'week' ? 'min-h-[180px]' : 'min-h-[84px]'} ${isSel ? 'border-[var(--z3-select)] ring-2 ring-[var(--z3-select)]/35' : 'border-[var(--z3-border)]'} ${outside ? 'opacity-45' : ''} ${lacking ? 'z3-day-lacking' : date === today ? 'bg-[var(--z3-cyan-soft)]' : 'bg-[var(--z3-surface)] hover:bg-[var(--z3-surface-2)]'}`}
                    aria-pressed={isSel}
                    data-lacking={lacking || undefined}
                    data-testid={`calendar-day-${date}`}
                  >
                    <span className="flex items-center justify-between text-xs font-bold">{Number(date.slice(8))}{date === today ? <span className="text-[9px] uppercase tracking-wide text-[var(--z3-cyan-ink)]">hoje</span> : null}</span>
                    {lacking ? <span className="truncate rounded-md bg-[var(--z3-lacking-chip)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--z3-lacking-ink)]" data-testid="chip-sem-treino">Aula sem treino</span> : null}
                    {dayPrograms.slice(0, view === 'week' ? 4 : 2).map((p) => (
                      <span key={p.id} className={`truncate rounded-md px-1.5 py-0.5 text-[10px] font-bold ${p.status === 'published' ? (p.kind === 'alternative' ? 'bg-[var(--z3-purple)] text-white' : 'bg-[var(--z3-graphite)] text-white') : 'border border-dashed border-amber-500 bg-amber-50 text-amber-900'}`}>{p.kind === 'alternative' ? 'Opcional · ' : ''}{p.title}</span>
                    ))}
                    {view === 'week' ? <span className="mt-auto flex items-center gap-1 text-[10px] text-[var(--z3-text-3)]"><Users size={11} /> {classesOn(date).length} aulas</span> : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <DayPanel roomFilter={roomFilter} date={cursor} programs={byDate(programs.data, cursor)} classes={classesOn(cursor)} members={members.data ?? []} onCreate={() => create.mutate(cursor)} onCopy={(id, to) => copyDay.mutate({ id, to })} copied={copyDay.data ?? null} canEdit={canEdit} expanded />
          )}
        </Card>
        <div className="space-y-4">
        <MonthTotalsCard month={(view === 'month' ? cursor : selected).slice(0, 7)} roomFilter={roomFilter} />
        {view !== 'day' ? (
          <DayPanel roomFilter={roomFilter} date={selected} programs={byDate(programs.data, selected)} classes={classesOn(selected)} members={members.data ?? []} onCreate={() => create.mutate(selected)} onCopy={(id, to) => copyDay.mutate({ id, to })} copied={copyDay.data ?? null} canEdit={canEdit} loading={programs.isLoading} />
        ) : null}
        </div>
      </div>
    </div>
  );
}

function DayPanel({ date, programs, classes, members, onCreate, onCopy, copied, canEdit, expanded, loading, roomFilter }: {
  roomFilter: string; date: string; programs: Program[]; classes: ClassItem[]; members: Member[]; onCreate: () => void; onCopy: (id: string, to: string) => void; copied: Program | null; canEdit: boolean; expanded?: boolean; loading?: boolean;
}) {
  const { base, backend } = useTimer();
  const me = useTimerMe();
  const canAssign = useCan('class.assign');
  const [, setLocation] = useLocation();
  const [copyTarget, setCopyTarget] = useState(addDays(date, 1));
  const [sheet, setSheet] = useState<string | null>(null);
  const [managing, setManaging] = useState<ClassItem | null>(null);
  const [adding, setAdding] = useState(false);
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const open = useMutation({
    mutationFn: (cls: ClassItem) => (cls.id ? Promise.resolve(cls) : backend.ensureClass(cls.slotId!, cls.date)),
    onSuccess: (cls) => {
      void invalidate();
      setLocation(`${base}/aula/${cls.id}`);
    },
  });
  const makeMain = useMutation({ mutationFn: (id: string) => backend.makeMainProgram(id), onSuccess: () => void invalidate() });
  const remove = useMutation({ mutationFn: (p: Program) => backend.archiveProgram(p.id, p.revision), onSuccess: () => void invalidate() });
  const rooms = me.data?.rooms ?? [];
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? '';
  const coach = (id: string | null) => (id ? members.find((m) => m.id === id)?.displayName ?? 'Professor indisponível' : 'Sem escala atribuída');
  const conflicts = conflictKeys(classes);
  const main = programs.find((p) => p.kind === 'main') ?? null;
  const lacking = dayLacksTraining(programs, classes);
  const sorted = [...classes].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.roomId.localeCompare(b.roomId));
  return (
    <Card className={expanded ? '!border-0 !shadow-none' : ''} data-testid="day-panel">
      <p className="z3-eyebrow">{fmtDay(date, { weekday: 'long' })}</p>
      <h3 className="text-xl font-extrabold tracking-tight">{fmtDay(date, { day: '2-digit', month: 'long', year: 'numeric' })}</h3>
      {lacking && !loading ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--z3-lacking-border)] bg-[var(--z3-lacking)] px-3 py-2 text-sm text-[var(--z3-lacking-ink)]" data-testid="banner-sem-treino">
          <span className="flex items-center gap-2 font-bold"><AlertTriangle size={15} /> Aula sem treino</span>
          <span className="text-xs">{main ? 'O treino padrão ainda é rascunho: publique para as aulas usarem.' : 'Há aulas neste dia e nenhum treino padrão publicado.'}</span>
          {canEdit ? (main
            ? <Link href={`${base}/programa/${main.id}`} className="z3-btn z3-btn-dark !min-h-8" data-testid="button-open-main">Abrir treino padrão</Link>
            : <button className="z3-btn z3-btn-dark !min-h-8" onClick={onCreate} data-testid="button-create-training">Criar treino</button>) : null}
        </div>
      ) : null}
      <div className="mt-4 space-y-2">
        <p className="text-sm font-bold text-[var(--z3-text-2)]">Programação do dia</p>
        {loading ? <div className="skeleton h-14 rounded-xl" /> : null}
        {!loading && programs.length === 0 && !lacking ? (
          <EmptyState icon={<CalendarDays size={20} />} title="Sem programação" action={canEdit ? <button className="z3-btn z3-btn-primary" onClick={onCreate} data-testid="button-create-program"><Plus size={15} /> Criar treino</button> : undefined}>
            {canEdit ? 'O primeiro treino criado na data será o padrão; os demais entram como opcionais.' : 'Nenhuma programação publicada para este dia.'}
          </EmptyState>
        ) : null}
        {programs.map((p) => (
          <div key={p.id} className="rounded-xl border border-[var(--z3-border)] p-3" data-testid={p.kind === 'main' ? 'program-main' : 'program-optional'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button className="text-left font-bold hover:underline" onClick={() => setSheet(p.id)} data-testid="link-program">{p.title}</button>
              <span className="flex flex-wrap gap-1"><ProgramKindBadge kind={p.kind} /><StatusChip status={p.status} /></span>
            </div>
            <p className="mt-1 text-xs text-[var(--z3-text-3)]"><button className="font-bold text-[var(--z3-purple-ink)] hover:underline" onClick={() => setSheet(p.id)} data-testid="button-open-sheet">Ver ficha</button> · <Link href={`${base}/programa/${p.id}`} className="hover:underline">editar</Link> · {p.content.blocks.length} etapa(s){p.publishAt ? ` · divulgação ${new Date(p.publishAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : ''}</p>
            {canEdit ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <input type="date" className="z3-input !min-h-8 w-40" value={copyTarget} onChange={(e) => setCopyTarget(e.target.value)} aria-label="Copiar para a data" />
                <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => onCopy(p.id, copyTarget)} data-testid="button-copy-day"><Copy size={14} /> Copiar</button>
                {p.kind === 'alternative' ? (
                  <ConfirmButton className="z3-btn z3-btn-ghost !min-h-8" confirmLabel="Trocar o padrão do dia" onConfirm={() => makeMain.mutate(p.id)} testId="button-day-make-main"><Star size={14} /> Definir como principal</ConfirmButton>
                ) : null}
                <ConfirmButton className="z3-btn z3-btn-ghost !min-h-8" confirmLabel={p.kind === 'main' ? 'Remover (o dia fica sem padrão)' : 'Remover opcional'} onConfirm={() => remove.mutate(p)} testId="button-remove-program"><Trash2 size={14} /> Remover</ConfirmButton>
              </div>
            ) : null}
          </div>
        ))}
        {copied ? <p className="rounded-xl bg-[var(--z3-cyan-soft)] px-3 py-2 text-xs" data-testid="copy-result">Copiado para {copied.date.split('-').reverse().join('/')} como {copied.kind === 'main' ? '«Padrão»' : '«Opcional» (o destino já tinha treino padrão; nada foi sobrescrito)'} — em rascunho.</p> : null}
        {canEdit && programs.length > 0 ? <button className="z3-btn z3-btn-ghost" onClick={onCreate} data-testid="button-create-optional"><Plus size={15} /> {main ? 'Adicionar opcional' : 'Criar treino'}</button> : null}
        <ErrorNote error={makeMain.error ?? remove.error} />
      </div>
      <div className="mt-5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-[var(--z3-text-2)]">Horários do dia ({classes.length})</p>
          {canAssign ? <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => setAdding(true)} data-testid="button-add-time"><Plus size={14} /> Novo horário</button> : null}
        </div>
        {canAssign ? <ScheduleDialog key={`${date}-${adding}`} open={adding} onOpenChange={setAdding} rooms={rooms} members={members} initialDate={date} initialRoomId={roomFilter === 'all' ? null : roomFilter} /> : null}
        {classes.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]">Nenhum horário na grade para este dia.</p> : null}
        {sorted.map((c) => (
          <div key={c.id ?? `${c.slotId}`} className="flex items-center gap-2 rounded-xl border border-[var(--z3-border)] pr-2">
            <button className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left hover:bg-[var(--z3-surface-2)]" onClick={() => open.mutate(c)} data-testid={`class-${c.startTime}`}>
              <span className="z3-digits text-2xl font-extrabold">{c.startTime}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{c.title} · {roomName(c.roomId) || 'Sala não associada'}</span>
                <span className="flex flex-wrap gap-1">
                  {c.needsSubstitute ? <span className="rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-900" data-testid="chip-needs-substitute">Precisa de substituto</span> : null}
                  {!c.coachId && c.status !== 'cancelled' ? <span className="rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-900" data-testid="chip-no-scale">Sem escala</span> : null}
                  {conflicts.has(classKey(c)) ? <span className="rounded bg-red-100 px-1.5 text-[10px] font-bold text-red-800" data-testid="chip-conflict">Conflito</span> : null}
                  {c.movedFromId ? <span className="rounded bg-[var(--z3-surface-2)] px-1.5 text-[10px] font-bold" data-testid="chip-moved">Remarcada</span> : null}
                </span>
                <span className="block truncate text-xs text-[var(--z3-text-3)]">{c.startTime}–{endTime(c.startTime, c.durationMin)} · {coach(c.coachId)}{c.programId ? ' · treino ativado' : ''}{c.hasOverride ? ` · adaptada${c.overrideByName ? ` por ${c.overrideByName}` : ''}` : ''}{c.slotId ? '' : ' · avulsa'}</span>
              </span>
              <StatusChip status={c.status} />
            </button>
            {canAssign ? <button className="z3-btn z3-btn-ghost !min-h-8 !px-2" onClick={() => setManaging(c)} aria-label={`Gerenciar ${c.startTime}`} data-testid="button-manage-time"><Settings2 size={15} /></button> : null}
          </div>
        ))}
        <ErrorNote error={open.error} />
      </div>
      <ProgramSheet program={programs.find((p) => p.id === sheet) ?? null} classes={classes} members={members} onClose={() => setSheet(null)} />
      <ClassActionsDialog cls={managing} onClose={() => setManaging(null)} members={members} />
    </Card>
  );
}

const endTime = (start: string, min: number) => {
  const [h, m] = start.split(':').map(Number);
  const total = h * 60 + m + min;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Lateral do mês: Realizadas, Restantes e Em andamento (canceladas fora; remarcadas só na nova data). */
function MonthTotalsCard({ month, roomFilter }: { month: string; roomFilter: string }) {
  const { backend, base } = useTimer();
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState<'done' | 'remaining' | 'live' | null>(null);
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, from, to), queryFn: () => backend.listClasses(from, to), refetchInterval: 60_000 });
  const list = (classes.data ?? []).filter((c) => roomFilter === 'all' || c.roomId === roomFilter);
  const totals = monthTotals(list, month, Date.now());
  const label = new Date(`${from}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const rows: Array<['done' | 'remaining' | 'live', string, ClassItem[]]> = [['done', 'Realizadas', totals.done], ['remaining', 'Restantes', totals.remaining], ['live', 'Em andamento', totals.live]];
  const openClass = async (c: ClassItem) => {
    const real = c.id ? c : await backend.ensureClass(c.slotId!, c.date);
    setLocation(`${base}/aula/${real.id}`);
  };
  return (
    <Card data-testid="month-totals">
      <p className="z3-eyebrow">totais do mês</p>
      <h3 className="text-lg font-extrabold capitalize">{label}</h3>
      {classes.isLoading ? <div className="skeleton mt-2 h-16 rounded-xl" /> : null}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {rows.map(([key, name, items]) => (
          <button key={key} className="rounded-xl border border-[var(--z3-border)] p-2 text-left hover:bg-[var(--z3-surface-2)]" aria-pressed={open === key} onClick={() => setOpen(open === key ? null : key)} data-testid={`month-total-${key}`}>
            <span className="block text-[11px] font-bold uppercase text-[var(--z3-text-3)]">{name}</span>
            <span className="z3-digits text-3xl font-extrabold">{items.length}</span>
          </button>
        ))}
      </div>
      {open ? (
        <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto text-sm" data-testid="month-total-list">
          {rows.find(([k]) => k === open)![2].map((c) => (
            <li key={classKey(c)}><button className="w-full rounded-lg px-2 py-1 text-left hover:bg-[var(--z3-surface-2)]" onClick={() => void openClass(c)}>{c.date.split('-').reverse().slice(0, 2).join('/')} · <b>{c.startTime}</b> · {c.title}</button></li>
          ))}
          {rows.find(([k]) => k === open)![2].length === 0 ? <li className="text-xs text-[var(--z3-text-3)]">Nenhuma aula.</li> : null}
        </ul>
      ) : null}
      <p className="mt-2 text-[11px] text-[var(--z3-text-3)]">Horário de Brasília. Canceladas não contam; remarcadas contam só na nova data.</p>
    </Card>
  );
}
