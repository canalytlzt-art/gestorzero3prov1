import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CalendarRange, ChevronRight, Layers, Plus, Save, Trash2, UserPlus, Users, X } from 'lucide-react';
import { WEEKDAY_LABELS, WEEKDAY_SHORT, addDays, planSeriesUpdate, seriesKeyOf, type GradePlan, type SeriesUpdate, zonedParts } from '@workspace/timer-engine';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader, StatusChip } from '../components/ui';
import { SegmentedControl, StatTile } from '../components/ds';
import type { Absence, ClassItem, GradeConfig, Member, RecurrenceScope, Slot } from '../backend/types';

const PRESET_TIMES = ['05:00', '06:00', '07:00', '08:00', '09:00', '10:00', '12:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];
const fmtDate = (d: string) => d.split('-').reverse().join('/');
/** Item da lista para os horários sem professor (escalar depois). */
const UNASSIGNED = '__sem_escala__';
export const NO_SCALE_LABEL = 'Sem escala atribuída';
/** Próxima data do horário (a partir de hoje ou do início da vigência). */
function nextSlotDate(s: Slot, today: string): string {
  let date = s.startDate && s.startDate > today ? s.startDate : today;
  for (let i = 0; i < 7 && new Date(`${date}T12:00:00Z`).getUTCDay() !== s.weekday; i += 1) date = addDays(date, 1);
  return date;
}
/** Horário ativo que ainda tem aula pela frente (uma série dividida pode terminar antes da próxima ocorrência). */
const slotHasFuture = (s: Slot, today: string) => s.active && (!s.endDate || nextSlotDate(s, today) <= s.endDate);

/** Gestão de Professores: outra interface para a MESMA grade oficial do calendário. */
export function ProfessorsPage() {
  const { backend } = useTimer();
  const me = useTimerMe();
  const canManage = useCan('class.assign');
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const slots = useQuery({ queryKey: timerKeys.slots(backend.kind), queryFn: () => backend.listSlots() });
  const absences = useQuery({ queryKey: ['timer', backend.kind, 'absences'], queryFn: () => backend.listAbsences() });
  const ownId = me.data?.memberId ?? null;
  const visibleMembers = (members.data ?? []).filter((m) => m.active && (canManage || m.id === ownId));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const unassignedSelected = canManage && selectedId === UNASSIGNED;
  const selected = unassignedSelected ? null : visibleMembers.find((m) => m.id === (selectedId ?? visibleMembers[0]?.id)) ?? null;
  const [tab, setTab] = useState<'grade' | 'aulas' | 'ferias'>('grade');
  const [wizard, setWizard] = useState(false);
  const today = zonedParts(Date.now()).date;
  const unassignedCount = (slots.data ?? []).filter((s) => !s.defaultCoachId && slotHasFuture(s, today)).length;

  return (
    <div>
      <PageHeader
        eyebrow="timer · professores"
        title="Gestão de professores"
        actions={canManage ? <button className="z3-btn z3-btn-primary" onClick={() => setWizard(true)} data-testid="button-manage-grade"><CalendarRange size={15} /> Gerenciar grade</button> : undefined}
      >
        A grade criada aqui é a mesma do calendário: não há cadastro duplicado de aulas. {canManage ? '' : 'Você visualiza apenas a sua grade.'}
      </PageHeader>
      <ErrorNote error={members.error ?? slots.error} />
      {visibleMembers.length === 0 && !canManage ? <EmptyState icon={<Users size={20} />} title="Nenhum professor cadastrado">Cadastre profissionais em Configurações → Administrativo.</EmptyState> : null}
      <div className="grid gap-4 xl:grid-cols-[300px_1fr] [&>*]:min-w-0">
        <Card className="!p-2">
          <ul className="space-y-1" data-testid="professor-list">
            {canManage ? (
              <li>
                <button className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${unassignedSelected ? 'z3-row-selected' : 'hover:bg-[var(--z3-surface-2)]'}`} onClick={() => { setSelectedId(UNASSIGNED); if (tab === 'ferias') setTab('grade'); }} data-testid="professor-unassigned">
                  <span className="grid h-9 w-9 place-items-center rounded-full border border-dashed border-amber-500 bg-amber-50 text-amber-800"><UserPlus size={15} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{NO_SCALE_LABEL}</span>
                    <span className="block truncate text-xs text-[var(--z3-text-3)]">{unassignedCount ? `${unassignedCount} horário(s) para escalar` : 'Nenhum horário sem professor'}</span>
                  </span>
                </button>
              </li>
            ) : null}
            {visibleMembers.length === 0 ? <li className="px-3 py-2 text-xs text-[var(--z3-text-3)]">Nenhum professor cadastrado. Cadastre em Configurações → Administrativo; os horários podem ficar sem escala até lá.</li> : null}
            {visibleMembers.map((m) => {
              const count = (slots.data ?? []).filter((s) => s.defaultCoachId === m.id && slotHasFuture(s, zonedParts(Date.now()).date)).length;
              const away = (absences.data ?? []).some((a) => a.memberId === m.id && a.endDate >= zonedParts(Date.now()).date);
              return (
                <li key={m.id}>
                  <button className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${!unassignedSelected && selected?.id === m.id ? 'z3-row-selected' : 'hover:bg-[var(--z3-surface-2)]'}`} onClick={() => setSelectedId(m.id)} data-testid="professor-item">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--z3-graphite)] text-xs font-extrabold text-white">{m.displayName.slice(0, 1)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{m.displayName}</span>
                      <span className="block truncate text-xs text-[var(--z3-text-3)]">{m.role === 'head_coach' ? 'Head Coach' : 'Coach'}{m.modality ? ` · ${m.modality}` : ''} · {count} horário(s){away ? ' · ausência programada' : ''}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
        {unassignedSelected ? (
          <div className="space-y-3" data-testid="unassigned-panel">
            <SegmentedControl value={tab === 'ferias' ? 'grade' : tab} onChange={(v) => setTab(v as typeof tab)} label="Seção sem escala" options={[{ value: 'grade', label: 'Grade recorrente' }, { value: 'aulas', label: 'Próximas aulas' }]} />
            {tab === 'aulas' ? <MemberClasses member={null} canManage={canManage} members={members.data ?? []} /> : <MemberSlots member={null} canManage={canManage} />}
          </div>
        ) : selected ? (
          <div className="space-y-3">
            <SegmentedControl value={tab} onChange={(v) => setTab(v as typeof tab)} label="Seção do professor" options={[{ value: 'grade', label: 'Grade recorrente' }, { value: 'aulas', label: 'Próximas aulas' }, { value: 'ferias', label: 'Férias e substituições' }]} />
            {tab === 'grade' ? <MemberSlots member={selected} canManage={canManage} /> : null}
            {tab === 'aulas' ? <MemberClasses member={selected} canManage={canManage} members={members.data ?? []} /> : null}
            {tab === 'ferias' ? <MemberAbsences member={selected} canManage={canManage} members={members.data ?? []} absences={absences.data ?? []} /> : null}
          </div>
        ) : null}
      </div>
      {canManage ? <GradeWizard open={wizard} onOpenChange={setWizard} members={members.data ?? []} initialMemberId={selected?.id ?? null} /> : null}
    </div>
  );
}

/** Grade recorrente de um professor, ou dos horários sem escala (member = null). */
function MemberSlots({ member, canManage }: { member: Member | null; canManage: boolean }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const slots = useQuery({ queryKey: timerKeys.slots(backend.kind), queryFn: () => backend.listSlots() });
  const today = zonedParts(Date.now()).date;
  const end = useMutation({ mutationFn: (slotId: string) => backend.endRecurring(slotId, today, 'all'), onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }) });
  const [editing, setEditing] = useState<ClassItem | null>(null);
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  /** Próxima ocorrência do horário (para editar a grade a partir dela). */
  const nextOccurrence = (s: Slot): ClassItem => {
    const date = nextSlotDate(s, today);
    return { id: null, date, slotId: s.id, roomId: s.roomId, startTime: s.startTime, durationMin: s.durationMin, title: s.title, coachId: s.defaultCoachId, programId: null, hasOverride: false, status: 'scheduled', revision: 0, capacity: s.capacity ?? null };
  };
  const own = (slots.data ?? []).filter((s) => (member ? s.defaultCoachId === member.id : !s.defaultCoachId) && slotHasFuture(s, today)).sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  // Recorrências em grupo: horários criados juntos (mesmo seriesId) ficam num cartão só.
  const groups = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of own) map.set(seriesKeyOf(s), [...(map.get(seriesKeyOf(s)) ?? []), s]);
    return [...map.entries()].map(([key, items]) => ({ key, items }));
  }, [own]);
  const [series, setSeries] = useState<string | null>(null);
  const [seriesDone, setSeriesDone] = useState<string | null>(null);
  useEffect(() => setSeriesDone(null), [member?.id]);
  return (
    <Card>
      <p className="font-bold">{member ? `Horários recorrentes de ${member.displayName}` : `Horários recorrentes · ${NO_SCALE_LABEL.toLowerCase()}`}</p>
      {!member ? <p className="mt-1 text-xs text-[var(--z3-text-3)]">Horários criados sem professor. Use “Escalar professor” para definir quem dá a aula (só um dia ou a grade daqui em diante).</p> : null}
      {own.length === 0 ? <p className="mt-2 text-sm text-[var(--z3-text-3)]">{member ? 'Sem horários ativos. Use “Gerenciar grade”.' : 'Nenhum horário sem escala.'}</p> : null}
      <div className="mt-3 space-y-3">
      {groups.map((g) => (
      <div key={g.key} className="rounded-2xl border border-[var(--z3-border)]" data-testid="series-group">
        <button type="button" className="flex w-full items-center gap-3 rounded-t-2xl bg-[var(--z3-surface-2)] px-3 py-2.5 text-left transition hover:bg-[var(--z3-cyan-soft)] disabled:cursor-default disabled:hover:bg-[var(--z3-surface-2)]" disabled={!canManage} onClick={() => setSeries(g.key)} aria-label={canManage ? 'Editar esta recorrência' : undefined} data-testid="button-open-series">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--z3-purple)] text-white"><Layers size={16} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold">Recorrência · {g.items[0].title} · {g.items[0].durationMin} min</span>
            <span className="block truncate text-xs text-[var(--z3-text-2)]">{seriesDays(g.items)}</span>
            <span className="block truncate text-[11px] text-[var(--z3-text-3)]">{g.items.length} horário(s) · {periodLabel(g.items)}</span>
          </span>
          {canManage ? <span className="hidden shrink-0 items-center gap-1 text-xs font-bold text-[var(--z3-cyan-ink)] sm:inline-flex">Editar recorrência <ChevronRight size={14} /></span> : null}
        </button>
      <div className="overflow-x-auto px-2 pb-1">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="text-left text-xs text-[var(--z3-text-3)]"><th className="py-1">Dia</th><th>Horário</th><th>Aula</th><th>Vigência</th><th>Vagas</th><th /></tr></thead>
          <tbody>
            {g.items.map((s) => (
              <tr key={s.id} className="border-t border-[var(--z3-border)]" data-testid="member-slot-row">
                <td className="py-1.5">{WEEKDAY_LABELS[s.weekday]}</td>
                <td className="z3-digits text-lg font-bold">{s.startTime}</td>
                <td>{s.title} · {s.durationMin} min</td>
                <td className="text-xs">{s.startDate ? fmtDate(s.startDate) : 'sempre'} → {s.endDate ? fmtDate(s.endDate) : 'sem fim'}</td>
                <td>{s.capacity ?? 'Não informado'}</td>
                <td className="text-right">{canManage ? (
                  <span className="inline-flex gap-1">
                    {member ? (
                      <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => setEditing(nextOccurrence(s))} data-testid="button-edit-slot">Editar / trocar professor</button>
                    ) : (
                      <button className="z3-btn z3-btn-primary !min-h-8" onClick={() => setEditing(nextOccurrence(s))} data-testid="button-assign-slot"><UserPlus size={14} /> Escalar professor</button>
                    )}
                    <ConfirmButton className="z3-btn z3-btn-ghost !min-h-8" confirmLabel="Excluir da grade a partir de hoje" onConfirm={() => end.mutate(s.id)} testId="button-delete-slot"><Trash2 size={14} /> Excluir</ConfirmButton>
                  </span>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
      ))}
      </div>
      <p className="mt-2 text-xs text-[var(--z3-text-3)]">{canManage ? 'Clique na recorrência para mudar tudo de uma vez (professor, horários, dias, período). ' : ''}Excluir remove o horário da grade semanal a partir de hoje. Aulas já realizadas, treinos e histórico são preservados.</p>
      <ErrorNote error={end.error} />
      <ClassActionsDialog cls={editing} onClose={() => setEditing(null)} members={members.data ?? []} initialScope="following" />
      {seriesDone ? <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800" role="status" data-testid="series-done">{seriesDone}</p> : null}
      {series ? <SeriesDialog seriesKey={series} slots={slots.data ?? []} members={members.data ?? []} onClose={() => setSeries(null)} onSaved={(msg) => { setSeries(null); setSeriesDone(msg); }} /> : null}
    </Card>
  );
}

const byDayTime = (a: { weekday: number; startTime: string }, b: { weekday: number; startTime: string }) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime);
/** "Seg 11:30, 12:00 · Qua 11:30" */
function seriesDays(items: Array<{ weekday: number; startTime: string }>) {
  const days = new Map<number, string[]>();
  for (const s of [...items].sort(byDayTime)) days.set(s.weekday, [...(days.get(s.weekday) ?? []), s.startTime]);
  return [...days.entries()].map(([d, t]) => `${WEEKDAY_SHORT[d]} ${t.join(', ')}`).join(' · ');
}
function periodLabel(items: Slot[]) {
  const start = items.map((s) => s.startDate ?? '').sort()[0];
  const ends = items.map((s) => s.endDate ?? '9999');
  const end = ends.sort()[ends.length - 1];
  return `${start ? fmtDate(start) : 'sempre'} → ${end === '9999' ? 'sem fim' : fmtDate(end)}`;
}

/**
 * Editar recorrência (29/12/2026): muda o grupo inteiro de uma vez, a partir de uma data.
 * Aulas antes dessa data, já realizadas, treinos e histórico continuam como estão.
 */
function SeriesDialog({ seriesKey, slots, members, onClose, onSaved }: { seriesKey: string; slots: Slot[]; members: Member[]; onClose: () => void; onSaved: (message: string) => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const today = zonedParts(Date.now()).date;
  const [from, setFrom] = useState(today);
  const current = useMemo(() => slots.filter((s) => seriesKeyOf(s) === seriesKey && s.active && (!s.endDate || s.endDate >= (from < today ? today : from))).sort(byDayTime), [slots, seriesKey, from, today]);
  const base = current[0] ?? slots.find((s) => seriesKeyOf(s) === seriesKey);
  const initialEnd = useMemo(() => { const e = current.map((s) => s.endDate ?? '9999').sort(); return e.length ? (e[e.length - 1] === '9999' ? null : e[e.length - 1]) : null; }, [current]);
  const [coachId, setCoachId] = useState<string | null>(base?.defaultCoachId ?? null);
  const [title, setTitle] = useState(base?.title ?? '');
  const [duration, setDuration] = useState(base?.durationMin ?? 60);
  const [capacity, setCapacity] = useState<string>(base?.capacity ? String(base.capacity) : '');
  const [endDate, setEndDate] = useState<string | null>(initialEnd);
  const [wanted, setWanted] = useState(() => current.map((s) => ({ weekday: s.weekday, startTime: s.startTime })));
  const [addDay, setAddDay] = useState(base?.weekday ?? 1);
  const [addTime, setAddTime] = useState('');
  const keyOf = (w: { weekday: number; startTime: string }) => `${w.weekday}|${w.startTime}`;
  const add = (items: Array<{ weekday: number; startTime: string }>) => setWanted((prev) => { const have = new Set(prev.map(keyOf)); return [...prev, ...items.filter((i) => !have.has(keyOf(i)))].sort(byDayTime); });
  const days = [...new Set(wanted.map((w) => w.weekday))];

  // Só envia o que mudou: não divide a recorrência à toa.
  const input: SeriesUpdate = {
    from,
    slots: wanted,
    ...(coachId !== (base?.defaultCoachId ?? null) ? { coachId } : {}),
    ...(title.trim() !== base?.title ? { title: title.trim() } : {}),
    ...(duration !== base?.durationMin ? { durationMin: duration } : {}),
    ...((capacity ? Number(capacity) : null) !== (base?.capacity ?? null) ? { capacity: capacity ? Number(capacity) : null } : {}),
    ...(endDate !== initialEnd ? { endDate } : {}),
  };
  const preview = planSeriesUpdate(slots, seriesKey, input, today, () => 'previa');
  const nothing = preview.summary.changed + preview.summary.added + preview.summary.removed === 0;
  const save = useMutation({
    mutationFn: (payload: SeriesUpdate) => backend.updateSeries(seriesKey, payload),
    onSuccess: (r, payload) => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      const who = payload.coachId !== undefined ? ` Professor: ${members.find((m) => m.id === payload.coachId)?.displayName ?? NO_SCALE_LABEL} (a recorrência aparece na grade dele).` : '';
      onSaved(payload.slots.length ? `Recorrência atualizada: ${r.summary.changed} alterado(s), ${r.summary.added} novo(s), ${r.summary.removed} retirado(s).${who}` : 'Recorrência encerrada. Aulas anteriores e o histórico foram mantidos.');
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto" data-testid="series-dialog">
        <DialogHeader>
          <DialogTitle>Editar recorrência</DialogTitle>
          <DialogDescription>Tudo o que mudar aqui vale para o grupo inteiro ({current.length} horário(s)) a partir da data escolhida. Aulas anteriores, realizadas e o histórico não mudam.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vale a partir de"><input type="date" className="z3-input" value={from} min={today} onChange={(e) => setFrom(e.target.value || today)} data-testid="series-from" /></Field>
            <Field label="Professor">
              <select className="z3-input" value={coachId ?? ''} onChange={(e) => setCoachId(e.target.value || null)} data-testid="series-coach">
                <option value="">{NO_SCALE_LABEL}</option>
                {members.filter((m) => m.active || m.id === coachId).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
              </select>
            </Field>
            <Field label="Aula (modalidade)"><input className="z3-input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} data-testid="series-title" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Duração (min)"><input type="number" className="z3-input" min={5} max={240} value={duration} onChange={(e) => setDuration(Number(e.target.value))} data-testid="series-duration" /></Field>
              <Field label="Vagas"><input type="number" className="z3-input" min={1} max={500} value={capacity} placeholder="—" onChange={(e) => setCapacity(e.target.value)} data-testid="series-capacity" /></Field>
            </div>
          </div>
          <div className="flex flex-col gap-1.5 text-sm" role="group" aria-label="Período">
            <span className="font-semibold text-[var(--z3-text-2)]">Período</span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-[var(--z3-text-2)]">até</span>
              <input type="date" className="z3-input w-auto" value={endDate ?? ''} min={from} disabled={endDate === null} onChange={(e) => setEndDate(e.target.value || null)} data-testid="series-end" />
              <label className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" checked={endDate === null} onChange={(e) => setEndDate(e.target.checked ? null : addDays(from, 60))} data-testid="series-no-end" /> sem data final</label>
              {[1, 2, 12].map((m) => <button key={m} type="button" className="z3-chip" onClick={() => setEndDate(addDays(from, m === 12 ? 364 : m * 30))} data-testid={`series-end-${m}`}>{m === 12 ? '1 ano' : `${m} ${m === 1 ? 'mês' : 'meses'}`}</button>)}
            </div>
            <span className="text-xs text-[var(--z3-text-3)]">Recorrências de 1, 2 meses ou 1 ano: mude só a data final para estender ou encurtar o grupo todo.</span>
          </div>
          <div className="flex flex-col gap-1.5 text-sm" role="group" aria-label="Dias e horários do grupo">
            <span className="font-semibold text-[var(--z3-text-2)]">Dias e horários do grupo</span>
            <div className="space-y-2">
              {wanted.length === 0 ? <p className="text-sm text-amber-800">Sem horários: salvar encerra a recorrência a partir da data escolhida.</p> : null}
              <ul className="flex flex-wrap gap-1.5" data-testid="series-slots">
                {wanted.map((w) => (
                  <li key={keyOf(w)} className="inline-flex items-center gap-1 rounded-full border border-[var(--z3-border)] bg-[var(--z3-surface)] py-1 pl-3 pr-1 text-sm font-bold">
                    {WEEKDAY_SHORT[w.weekday]} <span className="z3-digits">{w.startTime}</span>
                    <button type="button" className="grid h-6 w-6 place-items-center rounded-full hover:bg-red-50" onClick={() => setWanted(wanted.filter((x) => keyOf(x) !== keyOf(w)))} aria-label={`Tirar ${WEEKDAY_LABELS[w.weekday]} ${w.startTime}`} data-testid={`series-remove-${w.weekday}-${w.startTime}`}><X size={13} /></button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-1.5">
                <select className="z3-input w-auto" value={addDay} onChange={(e) => setAddDay(Number(e.target.value))} aria-label="Dia da semana" data-testid="series-add-day">
                  {WEEKDAY_LABELS.map((l, i) => <option key={l} value={i}>{l}</option>)}
                </select>
                <input type="time" className="z3-input w-[7.5rem]" value={addTime} onChange={(e) => setAddTime(e.target.value)} aria-label="Horário" data-testid="series-add-time" />
                <button type="button" className="z3-btn z3-btn-ghost" disabled={!addTime} onClick={() => add([{ weekday: addDay, startTime: addTime }])} data-testid="series-add"><Plus size={14} /> Adicionar</button>
                {days.length > 1 ? <button type="button" className="z3-btn z3-btn-ghost" disabled={!addTime} onClick={() => add(days.map((d) => ({ weekday: d, startTime: addTime })))} data-testid="series-add-all">Em todos os dias ({days.map((d) => WEEKDAY_SHORT[d]).join(', ')})</button> : null}
              </div>
            </div>
          </div>
          <div className={`rounded-xl px-3 py-2 text-sm ${preview.errors.length ? 'bg-red-50 text-red-800' : 'bg-[var(--z3-surface-2)]'}`} role="status" data-testid="series-preview">
            {preview.errors.length ? preview.errors.join(' ') : nothing ? 'Nada mudou ainda.' : `A partir de ${fmtDate(from < today ? today : from)}: ${preview.summary.changed} horário(s) alterado(s), ${preview.summary.added} novo(s), ${preview.summary.removed} retirado(s).`}
          </div>
          <ErrorNote error={save.error} />
          <div className="flex flex-wrap justify-between gap-2">
            <ConfirmButton className="z3-btn z3-btn-ghost text-red-700" confirmLabel={`Encerrar a recorrência inteira a partir de ${fmtDate(from)}`} onConfirm={() => save.mutate({ from, slots: [] })} testId="button-series-end"><Trash2 size={14} /> Excluir recorrência</ConfirmButton>
            <div className="flex gap-2">
              <button type="button" className="z3-btn z3-btn-ghost" onClick={onClose}>Fechar</button>
              <button type="button" className="z3-btn z3-btn-primary" disabled={nothing || preview.errors.length > 0 || save.isPending} onClick={() => save.mutate(input)} data-testid="button-series-save"><Save size={15} /> Salvar no grupo todo</button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MemberClasses({ member, canManage, members }: { member: Member | null; canManage: boolean; members: Member[] }) {
  const { backend } = useTimer();
  const today = zonedParts(Date.now()).date;
  const to = addDays(today, 13);
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, today, to), queryFn: () => backend.listClasses(today, to) });
  const [editing, setEditing] = useState<ClassItem | null>(null);
  const own = (classes.data ?? []).filter((c) => (member ? c.coachId === member.id : !c.coachId && c.status !== 'cancelled'));
  return (
    <Card>
      <p className="font-bold">Próximas aulas (14 dias){member ? '' : ` · ${NO_SCALE_LABEL.toLowerCase()}`}</p>
      <ul className="mt-2 space-y-1.5">
        {own.length === 0 ? <li className="text-sm text-[var(--z3-text-3)]">Nenhuma aula no período.</li> : null}
        {own.map((c) => (
          <li key={`${c.id ?? c.slotId}-${c.date}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--z3-border)] px-3 py-2">
            <span className="w-28 text-xs font-semibold text-[var(--z3-text-3)]">{WEEKDAY_SHORT[new Date(`${c.date}T12:00:00Z`).getUTCDay()]} {fmtDate(c.date)}</span>
            <span className="z3-digits text-2xl font-extrabold">{c.startTime}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{c.title}{c.substituted ? ' · substituição' : ''}</span>
            <StatusChip status={c.status} />
            {canManage ? (member ? (
              <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => setEditing(c)} data-testid="button-class-actions">Gerenciar</button>
            ) : (
              <button className="z3-btn z3-btn-primary !min-h-8" disabled={c.status !== 'scheduled'} onClick={() => setEditing(c)} data-testid="button-assign-class"><UserPlus size={14} /> Escalar professor</button>
            )) : null}
          </li>
        ))}
      </ul>
      <ClassActionsDialog cls={editing} onClose={() => setEditing(null)} members={members} />
    </Card>
  );
}

function MemberAbsences({ member, canManage, members, absences }: { member: Member; canManage: boolean; members: Member[]; absences: Absence[] }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const today = zonedParts(Date.now()).date;
  const [form, setForm] = useState<Omit<Absence, 'id' | 'memberId'>>({ startDate: today, endDate: addDays(today, 6), reason: 'ferias', substituteMemberId: null, notes: null });
  const inv = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const create = useMutation({ mutationFn: () => backend.createAbsence({ ...form, memberId: member.id }), onSuccess: inv });
  const remove = useMutation({ mutationFn: (id: string) => backend.deleteAbsence(id), onSuccess: inv });
  const own = absences.filter((a) => a.memberId === member.id);
  return (
    <Card className="space-y-3">
      <p className="font-bold">Férias, afastamentos e substituições</p>
      <p className="text-xs text-[var(--z3-text-3)]">Com substituto, as aulas do período passam para ele; sem substituto, ficam suspensas (canceladas) apenas no período.</p>
      <ul className="space-y-1">
        {own.length === 0 ? <li className="text-sm text-[var(--z3-text-3)]">Nenhuma ausência registrada.</li> : null}
        {own.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--z3-border)] px-3 py-2 text-sm">
            <span><b>{{ ferias: 'Férias', afastamento: 'Afastamento', outro: 'Ausência' }[a.reason]}</b> · {fmtDate(a.startDate)} a {fmtDate(a.endDate)} · {a.substituteMemberId ? `substituto: ${members.find((m) => m.id === a.substituteMemberId)?.displayName ?? '—'}` : 'aulas suspensas'}</span>
            {canManage ? <ConfirmButton className="z3-btn z3-btn-ghost !min-h-8" confirmLabel="Remover" onConfirm={() => remove.mutate(a.id)}><Trash2 size={14} /></ConfirmButton> : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div className="grid gap-2 sm:grid-cols-5">
          <select className="z3-input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as Absence['reason'] })} aria-label="Motivo"><option value="ferias">Férias</option><option value="afastamento">Afastamento</option><option value="outro">Outro</option></select>
          <input type="date" className="z3-input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} aria-label="Início" />
          <input type="date" className="z3-input" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} aria-label="Fim" />
          <select className="z3-input" value={form.substituteMemberId ?? ''} onChange={(e) => setForm({ ...form, substituteMemberId: e.target.value || null })} aria-label="Substituto">
            <option value="">Sem substituto (suspender)</option>
            {members.filter((m) => m.active && m.id !== member.id).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
          </select>
          <button className="z3-btn z3-btn-dark" disabled={create.isPending} onClick={() => create.mutate()} data-testid="button-add-absence"><Plus size={15} /> Registrar</button>
        </div>
      ) : null}
      <ErrorNote error={create.error ?? remove.error} />
    </Card>
  );
}

// ---------------------------------------------------------------- Ações por aula

/** Editar/cancelar/excluir uma aula com alcance: só esta, esta e as próximas, toda a recorrência futura. */
export function ClassActionsDialog({ cls, onClose, members, initialScope = 'this' }: { cls: ClassItem | null; onClose: () => void; members: Member[]; initialScope?: RecurrenceScope }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [scope, setScope] = useState<RecurrenceScope>(initialScope);
  useEffect(() => setScope(initialScope), [cls, initialScope]);
  const scopeText = { this: `somente em ${cls ? fmtDate(cls.date) : ''}`, following: `de ${cls ? fmtDate(cls.date) : ''} em diante (grade semanal)`, all: 'em toda a recorrência futura (grade semanal)' }[scope];
  const [change, setChange] = useState<{ startTime?: string; durationMin?: number; coachId?: string | null }>({});
  const inv = () => {
    void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
    onClose();
    setChange({});
    setScope(initialScope);
  };
  const ensure = async (c: ClassItem) => (c.id ? c : backend.ensureClass(c.slotId!, c.date));
  const apply = useMutation({
    mutationFn: async () => {
      if (!cls) return;
      if (cls.slotId) return backend.changeRecurring(cls.slotId, cls.date, scope, change);
      const real = await ensure(cls);
      return backend.updateClass(real.id!, { expectedRevision: real.revision, ...change });
    },
    onSuccess: inv,
  });
  const cancel = useMutation({
    mutationFn: async (mode: 'cancel' | 'remove' | 'restore' | 'end') => {
      if (!cls) return;
      if (mode === 'end' && cls.slotId) return backend.endRecurring(cls.slotId, cls.date, scope === 'all' ? 'all' : 'following');
      const real = await ensure(cls);
      return backend.cancelClass(real.id!, mode === 'end' ? 'cancel' : mode);
    },
    onSuccess: inv,
  });
  const locked = cls?.status === 'live' || cls?.status === 'done';
  return (
    <Dialog open={!!cls} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg" data-testid="class-actions-dialog">
        <DialogHeader>
          <DialogTitle>{cls ? `${cls.startTime} · ${cls.title} — ${fmtDate(cls.date)}` : ''}</DialogTitle>
          <DialogDescription>Cancelar ou excluir não apaga a série, o treino do dia nem o histórico. Aulas realizadas e sessões anteriores são preservadas.</DialogDescription>
        </DialogHeader>
        {locked ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Aula em andamento ou realizada: não pode ser alterada.</p> : (
          <div className="space-y-3">
            {cls?.slotId ? <SegmentedControl value={scope} onChange={(v) => setScope(v as RecurrenceScope)} label="Alcance" options={[{ value: 'this', label: 'Só neste dia' }, { value: 'following', label: 'Grade: deste dia em diante' }, { value: 'all', label: 'Grade: toda a recorrência' }]} /> : <p className="text-xs text-[var(--z3-text-3)]">Horário avulso: alterações valem só para este dia.</p>}
            <p className="rounded-xl bg-[var(--z3-surface-2)] px-3 py-2 text-xs" data-testid="scope-summary">Alcance: <b>{scopeText}</b>.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Horário"><input type="time" className="z3-input" defaultValue={cls?.startTime} onChange={(e) => setChange({ ...change, startTime: e.target.value })} /></Field>
              <Field label="Duração (min)"><input type="number" min={5} max={240} className="z3-input" defaultValue={cls?.durationMin} onChange={(e) => setChange({ ...change, durationMin: Number(e.target.value) || undefined })} /></Field>
              <Field label="Professor">
                <select className="z3-input" defaultValue={cls?.coachId ?? ''} onChange={(e) => setChange({ ...change, coachId: e.target.value || null })} data-testid="class-coach">
                  <option value="">{NO_SCALE_LABEL}</option>
                  {members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
                </select>
              </Field>
            </div>
            <MoveClassForm cls={cls} onDone={inv} />
            <div className="flex flex-wrap gap-2">
              {scope === 'this' || !cls?.slotId ? (
                <button className="z3-btn z3-btn-primary" disabled={!Object.keys(change).length || apply.isPending} onClick={() => apply.mutate()} data-testid="button-apply-class-change"><Save size={15} /> Aplicar só neste dia</button>
              ) : (
                <ConfirmButton className="z3-btn z3-btn-primary" disabled={!Object.keys(change).length || apply.isPending} confirmLabel={`Confirmar: ${scopeText}`} onConfirm={() => apply.mutate()} testId="button-apply-class-change"><Save size={15} /> Aplicar na grade</ConfirmButton>
              )}
              {cls?.status === 'cancelled' ? (
                <button className="z3-btn z3-btn-ghost" onClick={() => cancel.mutate('restore')}>Reativar aula</button>
              ) : (
                <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Cancelar esta aula" onConfirm={() => cancel.mutate('cancel')} testId="button-cancel-class">Cancelar aula</ConfirmButton>
              )}
              {scope === 'this' || !cls?.slotId ? (
                <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel={`Excluir só em ${cls ? fmtDate(cls.date) : ''}`} onConfirm={() => cancel.mutate('remove')} testId="button-remove-class"><Trash2 size={14} /> Excluir só neste dia</ConfirmButton>
              ) : (
                <ConfirmButton className="z3-btn z3-btn-danger" confirmLabel={`Excluir da grade ${scope === 'all' ? '(toda a recorrência futura)' : `de ${cls ? fmtDate(cls.date) : ''} em diante`}`} onConfirm={() => cancel.mutate('end')} testId="button-end-recurrence"><Trash2 size={14} /> Excluir da grade</ConfirmButton>
              )}
            </div>
          </div>
        )}
        <ErrorNote error={apply.error ?? cancel.error} />
      </DialogContent>
    </Dialog>
  );
}

/** Remarcar UMA ocorrência (outra data/horário): a original sai dos totais e a nova conta na nova data. */
function MoveClassForm({ cls, onDone }: { cls: ClassItem | null; onDone: () => void }) {
  const { backend } = useTimer();
  const [target, setTarget] = useState<{ date: string; time: string }>({ date: '', time: '' });
  const move = useMutation({
    mutationFn: () => backend.moveClass({ classId: cls?.id ?? null, slotId: cls?.id ? null : cls?.slotId ?? null, date: cls!.date, toDate: target.date, toStartTime: target.time || undefined }),
    onSuccess: () => {
      setTarget({ date: '', time: '' });
      onDone();
    },
  });
  if (!cls || cls.status !== 'scheduled') return null;
  return (
    <div className="rounded-xl border border-[var(--z3-border)] p-3" data-testid="move-class">
      <p className="text-sm font-bold">Remarcar só esta aula</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Field label="Nova data"><input type="date" className="z3-input" value={target.date} onChange={(e) => setTarget({ ...target, date: e.target.value })} data-testid="input-move-date" /></Field>
        <Field label="Novo horário"><input type="time" className="z3-input" value={target.time || cls.startTime} onChange={(e) => setTarget({ ...target, time: e.target.value })} data-testid="input-move-time" /></Field>
        <ConfirmButton className="z3-btn z3-btn-dark" disabled={!target.date || move.isPending} confirmLabel={`Remarcar para ${target.date ? fmtDate(target.date) : ''}`} onConfirm={() => move.mutate()} testId="button-move-class">Remarcar</ConfirmButton>
      </div>
      <p className="mt-1 text-[11px] text-[var(--z3-text-3)]">Professor, treino e adaptação acompanham a aula. A data original deixa de contar.</p>
      <ErrorNote error={move.error} />
    </div>
  );
}

// ---------------------------------------------------------------- Assistente de grade

export function GradeWizard({ open, onOpenChange, members, initialMemberId }: { open: boolean; onOpenChange: (o: boolean) => void; members: Member[]; initialMemberId: string | null }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const me = useTimerMe();
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const canSettings = useCan('settings.manage');
  const today = zonedParts(Date.now()).date;
  // memberId: undefined = segue o professor selecionado na página; null = escolhido "sem escala".
  const [config, setConfig] = useState<Omit<GradeConfig, 'memberId'> & { memberId?: string | null }>({ memberId: undefined, title: 'CrossFit', roomId: me.data?.rooms[0]?.id ?? '', startDate: today, endDate: addDays(today, 30), weekdays: [1, 2, 3, 4, 5], times: [], durationMin: 60, capacity: null });
  const [customTime, setCustomTime] = useState('');
  const [plan, setPlan] = useState<GradePlan | null>(null);
  const [presetId, setPresetId] = useState('');
  const cfg: GradeConfig = { ...config, memberId: config.memberId === undefined ? initialMemberId : config.memberId, roomId: config.roomId || me.data?.rooms[0]?.id || '' };
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const set = (patch: Partial<typeof config>) => {
    setConfig({ ...config, ...patch });
    setPlan(null);
  };
  const preview = useMutation({ mutationFn: () => backend.previewGrade(cfg), onSuccess: setPlan });
  const create = useMutation({
    mutationFn: () => backend.createGrade(cfg),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'absences'] });
    },
  });
  const presets = settings.data?.grade_presets ?? [];
  const savePreset = useMutation({
    mutationFn: () => backend.putSetting('grade_presets', [...presets, { id: crypto.randomUUID(), name: `${members.find((m) => m.id === cfg.memberId)?.displayName ?? NO_SCALE_LABEL} · ${cfg.title} · ${cfg.weekdays.map((d) => WEEKDAY_SHORT[d]).join('/')}`, config: { memberId: cfg.memberId, title: cfg.title, roomId: cfg.roomId, weekdays: cfg.weekdays, times: cfg.times, durationMin: cfg.durationMin, capacity: cfg.capacity ?? null } }].slice(-20)),
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.settings(backend.kind) }),
  });
  const rooms = me.data?.rooms ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setPlan(null); create.reset(); } }}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto" data-testid="grade-wizard">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CalendarClock size={18} /> Gerenciar grade</DialogTitle>
          <DialogDescription>Crie horários recorrentes na grade oficial. Revise a prévia antes de confirmar; horários já cadastrados não são duplicados.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Professor (opcional)">
            <select className="z3-input" value={cfg.memberId ?? ''} onChange={(e) => set({ memberId: e.target.value || null })} data-testid="grade-member">
              <option value="">{NO_SCALE_LABEL} (definir depois)</option>
              {members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
            </select>
          </Field>
          <Field label="Modalidade / aula"><input className="z3-input" value={cfg.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} data-testid="grade-title" /></Field>
          <Field label="Sala">
            <select className="z3-input" value={cfg.roomId} onChange={(e) => set({ roomId: e.target.value })}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          </Field>
          <Field label="Data inicial"><input type="date" className="z3-input" value={cfg.startDate} onChange={(e) => set({ startDate: e.target.value })} data-testid="grade-start" /></Field>
          <Field label="Data final (opcional)">
            <input type="date" className="z3-input" value={cfg.endDate ?? ''} onChange={(e) => set({ endDate: e.target.value || null })} data-testid="grade-end" />
            <span className="mt-1 block text-[11px] text-[var(--z3-text-3)]">Vazio = repete sem data final.</span>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Duração (min)"><input type="number" min={5} max={240} className="z3-input" value={cfg.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) || 60 })} /></Field>
            <Field label="Vagas"><input type="number" min={1} max={500} className="z3-input" placeholder="—" value={cfg.capacity ?? ''} onChange={(e) => set({ capacity: e.target.value ? Number(e.target.value) : null })} /></Field>
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm font-semibold text-[var(--z3-text-2)]">Dias da semana</p>
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} type="button" className="z3-btn z3-btn-ghost z3-btn-select !min-h-9 !px-3" aria-pressed={cfg.weekdays.includes(d)} onClick={() => set({ weekdays: toggle(cfg.weekdays, d) })} data-testid={`grade-weekday-${d}`}>{WEEKDAY_SHORT[d]}</button>)}
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm font-semibold text-[var(--z3-text-2)]">Horários (selecione vários)</p>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set([...PRESET_TIMES, ...cfg.times])].sort().map((t) => <button key={t} type="button" className="z3-btn z3-btn-ghost z3-btn-select z3-digits !min-h-9 !px-3 !text-base" aria-pressed={cfg.times.includes(t)} onClick={() => set({ times: toggle(cfg.times, t) })} data-testid={`grade-time-${t}`}>{t}</button>)}
            <span className="flex items-center gap-1">
              <input type="time" className="z3-input !min-h-9 w-28" value={customTime} onChange={(e) => setCustomTime(e.target.value)} aria-label="Horário personalizado" />
              <button type="button" className="z3-btn z3-btn-ghost !min-h-9" disabled={!customTime} onClick={() => { set({ times: [...new Set([...cfg.times, customTime])] }); setCustomTime(''); }}><Plus size={14} /> Horário</button>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="z3-btn z3-btn-dark" disabled={preview.isPending || !cfg.times.length || !cfg.weekdays.length || !cfg.roomId} onClick={() => preview.mutate()} data-testid="grade-preview">Pré-visualizar</button>
          {!cfg.times.length ? <span className="self-center text-xs text-[var(--z3-text-3)]" data-testid="grade-hint">Selecione ao menos um horário.</span> : !cfg.roomId ? <span className="self-center text-xs text-[var(--z3-text-3)]">Cadastre uma sala em Salas e TVs.</span> : null}
          {canSettings ? <button className="z3-btn z3-btn-ghost" disabled={savePreset.isPending || !cfg.times.length} onClick={() => savePreset.mutate()} data-testid="grade-save-preset"><Save size={14} /> Salvar configuração</button> : null}
        </div>
        {presets.length ? (
          <label className="flex flex-wrap items-center gap-2 text-xs text-[var(--z3-text-3)]" data-testid="grade-preset">
            <span>Carregar configuração salva <b>(opcional)</b>:</span>
            <select className="z3-input !min-h-8 !w-auto max-w-full !py-1 text-xs" value={presetId} onChange={(e) => { setPresetId(e.target.value); const p = presets.find((x) => x.id === e.target.value); if (p) set({ ...p.config, startDate: config.startDate, endDate: config.endDate }); }} data-testid="grade-preset-select">
              <option value="">Não usar</option>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        ) : null}
        <ErrorNote error={preview.error ?? create.error ?? savePreset.error} />
        {plan ? (
          <div className="space-y-2 rounded-2xl border border-[var(--z3-border)] p-3" data-testid="grade-plan">
            {plan.errors.length ? <ErrorNote error={new Error(plan.errors.join(' '))} /> : (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <StatTile label="Dias" value={String(plan.days.length)} testId="grade-days" />
                  <StatTile label="Aulas previstas" value={String(plan.classCount)} tone="cyan" testId="grade-classes" />
                  <StatTile label="Já cadastradas" value={String(plan.duplicates.length)} tone={plan.duplicates.length ? 'warn' : 'neutral'} />
                  <StatTile label="Conflitos" value={String(plan.conflicts.length)} tone={plan.conflicts.length ? 'danger' : 'neutral'} />
                </div>
                {cfg.memberId === null ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="grade-no-scale">Os horários ficam <b>sem escala atribuída</b>; escale depois em Gestão de professores → {NO_SCALE_LABEL}.</p> : null}
                {plan.duplicates.length ? <p className="text-xs text-amber-800">Não serão duplicados: {plan.duplicates.map((d) => `${WEEKDAY_SHORT[d.weekday]} ${d.startTime}`).join(', ')}.</p> : null}
                {plan.conflicts.length ? <p className="text-xs text-red-700">Conflitos: {plan.conflicts.map((c) => `${WEEKDAY_SHORT[c.weekday]} ${c.startTime} (${c.reason === 'sala' ? 'sala ocupada' : 'professor em outra aula'})`).join(', ')}.</p> : null}
                <p className="text-xs text-[var(--z3-text-3)]">Períodos suspensos (férias/afastamento): {plan.suspendedDays.length ? plan.suspendedDays.map(fmtDate).join(', ') : 'nenhum'} · Feriados configurados: {plan.holidayDays.length ? plan.holidayDays.map(fmtDate).join(', ') : 'nenhum'}.</p>
                {create.isSuccess ? <p className="text-sm font-semibold text-[var(--z3-cyan-ink)]" data-testid="grade-created">{create.data.created.length} horário(s) recorrente(s) criado(s) na grade oficial.</p> : (
                  <button className="z3-btn z3-btn-primary" disabled={create.isPending || plan.newSlots.length === 0} onClick={() => create.mutate()} data-testid="grade-confirm"><CalendarRange size={15} /> Confirmar e criar {plan.newSlots.length} horário(s)</button>
                )}
              </>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function useMembersById() {
  const { backend } = useTimer();
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  return useMemo(() => new Map((members.data ?? []).map((m) => [m.id, m])), [members.data]);
}

