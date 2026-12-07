import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Copy, CopyPlus, Plus, Settings2, Star, Trash2, Users } from 'lucide-react';
import {
  WEEKDAY_SHORT,
  addDays,
  emptyProgramContent,
  monthGrid,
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
  const classesOn = (date: string) => (classes.data ?? []).filter((c) => c.date === date);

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
            <DayPanel date={cursor} programs={byDate(programs.data, cursor)} classes={classesOn(cursor)} members={members.data ?? []} onCreate={() => create.mutate(cursor)} onCopy={(id, to) => copyDay.mutate({ id, to })} copied={copyDay.data ?? null} canEdit={canEdit} expanded />
          )}
        </Card>
        {view !== 'day' ? (
          <DayPanel date={selected} programs={byDate(programs.data, selected)} classes={classesOn(selected)} members={members.data ?? []} onCreate={() => create.mutate(selected)} onCopy={(id, to) => copyDay.mutate({ id, to })} copied={copyDay.data ?? null} canEdit={canEdit} loading={programs.isLoading} />
        ) : null}
      </div>
    </div>
  );
}

function DayPanel({ date, programs, classes, members, onCreate, onCopy, copied, canEdit, expanded, loading }: {
  date: string; programs: Program[]; classes: ClassItem[]; members: Member[]; onCreate: () => void; onCopy: (id: string, to: string) => void; copied: Program | null; canEdit: boolean; expanded?: boolean; loading?: boolean;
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
  const coach = (id: string | null) => members.find((m) => m.id === id)?.displayName ?? 'Sem coach';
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
          {canAssign ? <button className="z3-btn z3-btn-ghost !min-h-8" aria-pressed={adding} onClick={() => setAdding(!adding)} data-testid="button-add-time"><Plus size={14} /> Adicionar horário</button> : null}
        </div>
        {adding ? <AddTimeForm date={date} members={members} rooms={rooms} onDone={() => setAdding(false)} /> : null}
        {classes.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]">Nenhum horário na grade para este dia.</p> : null}
        {sorted.map((c) => (
          <div key={c.id ?? `${c.slotId}`} className="flex items-center gap-2 rounded-xl border border-[var(--z3-border)] pr-2">
            <button className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left hover:bg-[var(--z3-surface-2)]" onClick={() => open.mutate(c)} data-testid={`class-${c.startTime}`}>
              <span className="z3-digits text-2xl font-extrabold">{c.startTime}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{c.title}{rooms.length > 1 ? ` · ${roomName(c.roomId)}` : ''}</span>
                <span className="block truncate text-xs text-[var(--z3-text-3)]">{coach(c.coachId)}{c.programId ? ' · treino ativado' : ''}{c.hasOverride ? ` · adaptada${c.overrideByName ? ` por ${c.overrideByName}` : ''}` : ''}{c.slotId ? '' : ' · avulsa'}</span>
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

/** Horário avulso só nesta data (não cria recorrência na grade). Herda o treino padrão do dia. */
function AddTimeForm({ date, members, rooms, onDone }: { date: string; members: Member[]; rooms: Array<{ id: string; name: string }>; onDone: () => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [form, setForm] = useState({ startTime: '10:00', durationMin: 60, title: 'CrossFit', coachId: '' as string, roomId: rooms[0]?.id ?? '' });
  const create = useMutation({
    mutationFn: () => backend.createClass({ date, roomId: form.roomId || rooms[0]?.id || '', startTime: form.startTime, durationMin: form.durationMin, title: form.title.trim() || 'Aula', coachId: form.coachId || null, programId: null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      onDone();
    },
  });
  return (
    <div className="space-y-2 rounded-xl border border-[var(--z3-select)]/40 bg-[var(--z3-surface)] p-3" data-testid="add-time-form">
      <p className="text-xs text-[var(--z3-text-3)]">Horário avulso <b>somente neste dia</b>. Para repetir toda semana, use Professores → Gerenciar grade.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Horário"><input type="time" className="z3-input" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} data-testid="input-add-time" /></Field>
        <Field label="Duração (min)"><input type="number" min={5} max={240} className="z3-input" value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) || 60 })} /></Field>
        <Field label="Aula"><input className="z3-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <Field label="Professor">
          <select className="z3-input" value={form.coachId} onChange={(e) => setForm({ ...form, coachId: e.target.value })}>
            <option value="">Sem coach</option>
            {members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
          </select>
        </Field>
        {rooms.length > 1 ? (
          <Field label="Sala">
            <select className="z3-input" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
        ) : null}
      </div>
      <div className="flex gap-2">
        <button className="z3-btn z3-btn-primary" disabled={create.isPending || !form.startTime} onClick={() => create.mutate()} data-testid="button-save-time"><Plus size={15} /> Adicionar</button>
        <button className="z3-btn z3-btn-ghost" onClick={onDone}>Cancelar</button>
      </div>
      <ErrorNote error={create.error} />
    </div>
  );
}
