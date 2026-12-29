import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, ChevronDown, Clock3, FileText, History, Link2, Pencil, Plus, RotateCcw, Send, Unlink, X } from 'lucide-react';
import { addDays, categoryLabel } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { ErrorNote } from './ui';
import { ProgramSheet } from './program-sheet';
import { teamName } from '../team-name';
import { isStudentWorkout } from './student-workout-builder';
import type { ClassItem, Program } from '../backend/types';

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const RANGE_DAYS = 14;
/** Dias anteriores que o coach pode abrir para repetir um treino (acesso global aos dias, 29/12/2026). */
const PAST_DAYS = 14;
const ddmm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const keyOf = (c: Pick<ClassItem, 'id' | 'slotId' | 'date'>) => c.id ?? `${c.slotId}:${c.date}`;
const dayLabel = (date: string, today: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  const ddmm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  if (date === today) return `Hoje · ${ddmm}`;
  if (date === addDays(today, 1)) return `Amanhã · ${ddmm}`;
  return `${WEEK[d.getUTCDay()]} · ${ddmm}`;
};

/**
 * App do coach (29/12/2026) — painel principal "Vincular treino".
 * 1. Lista os treinos cadastrados no Calendário (hoje e os próximos 13 dias; os 14 anteriores sob pedido).
 * 2. O coach escolhe um treino, o dia e o horário da aula que vai passar o treino na TV. O treino do próprio
 *    dia é o padrão automático (azul); usar o treino de outro dia pede confirmação da troca.
 * 3. Pode editar o horário (só aquele dia), a descrição do horário ("Turma das 7h") ou criar um horário avulso.
 * Treino em rascunho não aparece na TV: o painel avisa e quem pode publica dali mesmo.
 * Permissões conferidas no servidor: coach só nas próprias aulas; head coach/admin em todas.
 */
export function ClassLinkPanel({ roomId, today }: { roomId: string | null; today: string }) {
  const { backend } = useTimer();
  const me = useTimerMe();
  const qc = useQueryClient();
  const canAssign = useCan('class.assign');
  const canControl = useCan('session.control');
  const canPublish = useCan('program.publish');
  const until = addDays(today, RANGE_DAYS - 1);
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const manual = settings.data?.workout_link === 'manual';
  const programs = useQuery({ queryKey: timerKeys.programs(backend.kind, today, until), queryFn: () => backend.listPrograms(today, until) });
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, today, until), queryFn: () => backend.listClasses(today, until) });
  const [openId, setOpenId] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ key: string; field: 'label' | 'time'; value: string; confirming?: boolean } | null>(null);
  const [newTime, setNewTime] = useState('');
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [pickDay, setPickDay] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ p: Program; day: string; c: ClassItem | null; time: string | null } | null>(null);
  const [showPast, setShowPast] = useState(false);
  const pastFrom = addDays(today, -PAST_DAYS);
  const past = useQuery({ queryKey: timerKeys.programs(backend.kind, pastFrom, addDays(today, -1)), queryFn: () => backend.listPrograms(pastFrom, addDays(today, -1)), enabled: showPast });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers(), enabled: sheetId !== null });

  const usable = (p: Program) => p.status !== 'archived' && (p.status === 'published' || canAssign);
  const byKind = (a: Program, b: Program) => (a.kind === b.kind ? 0 : a.kind === 'main' ? -1 : 1);
  const visible = useMemo(
    () => (programs.data ?? []).filter(usable).sort((a, b) => a.date.localeCompare(b.date) || byKind(a, b)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [programs.data, canAssign],
  );
  // Dias anteriores: do mais recente para o mais antigo.
  const pastVisible = useMemo(
    () => (showPast ? (past.data ?? []).filter(usable).sort((a, b) => b.date.localeCompare(a.date) || byKind(a, b)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [past.data, showPast, canAssign],
  );
  const allPrograms = useMemo(() => [...visible, ...pastVisible], [visible, pastVisible]);
  const group = (list: Program[]) => {
    const map = new Map<string, Program[]>();
    for (const p of list) map.set(p.date, [...(map.get(p.date) ?? []), p]);
    return [...map.entries()];
  };
  const byDate = useMemo(() => [...group(visible), ...group(pastVisible)], [visible, pastVisible]);
  // Em cima só o treino de hoje; o resto fica em "Outros horários e treinos".
  const todayEntries = useMemo(() => byDate.filter(([d]) => d === today), [byDate, today]);
  const otherEntries = useMemo(() => byDate.filter(([d]) => d !== today), [byDate, today]);
  const [showOthers, setShowOthers] = useState(false);
  const [othersTab, setOthersTab] = useState<'calendario' | 'alunos'>('calendario');
  const roomClasses = useMemo(
    () => (classes.data ?? []).filter((c) => c.roomId === roomId && c.status !== 'cancelled').sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
    [classes.data, roomId],
  );
  const own = (c: ClassItem) => !!me.data?.memberId && c.coachId === me.data.memberId;
  const canEdit = (c: ClassItem) => canAssign || (own(c) && canControl);
  const canCreate = canAssign || (canControl && !!me.data?.memberId);
  const refresh = () => void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const ensure = async (c: ClassItem) => (c.id ? c : backend.ensureClass(c.slotId!, c.date));
  // Treino que a aula mostra hoje: vínculo explícito, senão o principal do dia (modo automático).
  const shownProgram = (c: ClassItem) => (c.programId ? allPrograms.find((p) => p.id === c.programId) ?? null : manual ? null : visible.find((p) => p.date === c.date && p.kind === 'main') ?? null);
  /** Treino padrão do dia (automático): o principal daquela data. */
  const dayDefault = (date: string) => visible.find((p) => p.date === date && p.kind === 'main') ?? null;
  // Dias com aula nesta sala (hoje em diante): o coach pode pôr o treino escolhido em qualquer um deles.
  const classDays = useMemo(() => [...new Set(roomClasses.map((c) => c.date))].sort(), [roomClasses]);
  const daysFor = (p: Program) => [...new Set([...classDays, ...(p.date >= today && p.date <= until ? [p.date] : [])])].sort();
  const defaultDay = (p: Program) => (p.date >= today && p.date <= until ? p.date : classDays[0] ?? today);
  /** Vincular: treino do próprio dia vai direto; de outro dia pede confirmação da troca. */
  const requestLink = (p: Program, c: ClassItem) => (p.date === c.date ? link.mutate({ c, programId: p.id }) : setConfirm({ p, day: c.date, c, time: null }));
  const requestCreate = (p: Program, day: string, time: string) => (p.date === day ? create.mutate({ p, day, time }) : setConfirm({ p, day, c: null, time }));

  const link = useMutation({
    mutationFn: async ({ c, programId }: { c: ClassItem; programId: string | null }) => {
      const real = await ensure(c);
      return backend.activateProgram(real.id!, programId, 'class', false);
    },
    onSuccess: () => {
      setConfirm(null);
      refresh();
    },
  });
  const saveEdit = useMutation({
    mutationFn: async ({ c, field, value }: { c: ClassItem; field: 'label' | 'time'; value: string }) => {
      const real = await ensure(c);
      return backend.updateClass(real.id!, field === 'label' ? { expectedRevision: real.revision, label: value.trim() || null } : { expectedRevision: real.revision, startTime: value });
    },
    onSuccess: () => {
      setEdit(null);
      refresh();
    },
  });
  const create = useMutation({
    mutationFn: async ({ p, day, time }: { p: Program; day: string; time: string }) => {
      const cls = await backend.createClass({ date: day, roomId: roomId!, startTime: time, durationMin: 60, title: 'Aula', coachId: me.data?.memberId ?? null, programId: null });
      return backend.activateProgram(cls.id!, p.id, 'class', false);
    },
    onSuccess: () => {
      setNewTime('');
      setConfirm(null);
      refresh();
    },
  });
  const publish = useMutation({ mutationFn: (p: Program) => backend.publishProgram(p.id, p.revision, null), onSuccess: refresh });
  const setMode = useMutation({ mutationFn: (value: 'auto' | 'manual') => backend.putSetting('workout_link', value), onSuccess: refresh });
  const busy = link.isPending || saveEdit.isPending || create.isPending;

  const renderSections = (entries: Array<[string, Program[]]>, testId: string) => (
  <div className="space-y-4" data-testid={testId}>
      {entries.map(([date, list], index) => {
        const firstPast = date < today && (index === 0 || entries[index - 1][0] >= today);
        return (
          <section key={date} data-testid={`link-date-${date}`}>
            {firstPast ? <p className="mb-2 flex items-center gap-1.5 border-t border-[var(--z3-border)] pt-3 text-xs font-extrabold text-[var(--z3-text-2)]"><History size={13} /> Dias anteriores</p> : null}
            <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[var(--z3-text-3)]">{dayLabel(date, today)}</p>
            <ul className="space-y-2">
              {list.map((p) => {
                const open = openId === p.id;
                const day = open && pickDay ? pickDay : defaultDay(p);
                const dayClasses = roomClasses.filter((c) => c.date === day);
                const linkedTimes = roomClasses.filter((c) => shownProgram(c)?.id === p.id).map((c) => (c.date === p.date ? c.startTime : `${c.startTime} (${ddmm(c.date)})`));
                const isDayDefault = p.kind === 'main';
                const steps = p.content.blocks.map((b) => b.name || categoryLabel(b)).filter(Boolean);
                return (
                  <li key={p.id} className={`rounded-2xl border ${open ? 'border-[var(--z3-select)]' : 'border-[var(--z3-border)]'}`} data-testid={`link-program-${p.id}`}>
                    <button type="button" className="flex w-full items-start gap-3 p-3 text-left" aria-expanded={open} onClick={() => { setOpenId(open ? null : p.id); setEdit(null); setPickDay(null); setConfirm(null); }} data-testid={`link-open-${p.id}`}>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <b className="truncate text-sm">{p.title}</b>
                          <span className={`rounded px-1.5 text-[10px] font-bold ${isDayDefault ? 'bg-[var(--z3-select-soft)] text-[var(--z3-select-ink)]' : 'bg-[var(--z3-surface-2)] text-[var(--z3-text-2)]'}`} data-testid="link-kind">{isDayDefault ? 'padrão do dia' : 'opcional'}</span>
                          {p.status !== 'published' ? <span className="rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-900">rascunho</span> : null}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-[var(--z3-text-3)]">{steps.length ? steps.slice(0, 4).join(' · ') : 'sem etapas'}{steps.length > 4 ? ` +${steps.length - 4}` : ''}</span>
                        <span className={`mt-1 block text-xs font-semibold ${linkedTimes.length ? 'text-[var(--z3-select-ink)]' : 'text-[var(--z3-text-3)]'}`} data-testid="link-program-times">
                          {linkedTimes.length ? `Na TV às ${linkedTimes.join(', ')}` : 'Ainda sem horário'}
                        </span>
                      </span>
                      <span className="z3-btn z3-btn-ghost !min-h-9 shrink-0 text-xs">{open ? 'Fechar' : 'Escolher horário'} <ChevronDown size={14} className={open ? 'rotate-180' : ''} /></span>
                    </button>

                    {open ? (
                      <div className="space-y-2 border-t border-[var(--z3-border)] p-3" data-testid="link-times">
                        <button type="button" className="z3-btn z3-btn-ghost !min-h-9 w-full text-xs" onClick={() => setSheetId(p.id)} data-testid={`link-sheet-${p.id}`}><FileText size={14} /> Ver treino completo ({p.content.blocks.length} etapa{p.content.blocks.length === 1 ? '' : 's'})</button>
                        {p.status !== 'published' ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 p-2 text-xs text-amber-900" data-testid="link-draft-warning">
                            <span>Rascunho: a TV só mostra treino publicado.</span>
                            {canPublish ? <button type="button" className="z3-btn z3-btn-primary !min-h-8 text-xs" disabled={publish.isPending} onClick={() => publish.mutate(p)} data-testid={`link-publish-${p.id}`}><Send size={13} /> Publicar agora</button> : null}
                          </div>
                        ) : null}
                        <div>
                          <p className="mb-1 text-[11px] font-bold text-[var(--z3-text-2)]">Dia da aula</p>
                          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Dia da aula" data-testid="link-days">
                            {daysFor(p).map((d) => {
                              const active = d === day;
                              const own = d === p.date;
                              return (
                                <button key={d} type="button" role="radio" aria-checked={active} className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-left text-[11px] leading-tight ${active ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)] font-bold' : 'border-[var(--z3-border)]'}`} onClick={() => { setPickDay(d); setConfirm(null); setEdit(null); }} data-testid={`link-day-${d}`}>
                                  {dayLabel(d, today)}
                                  <span className={`block text-[10px] font-semibold ${own ? 'text-[var(--z3-select-ink)]' : 'text-[var(--z3-text-3)]'}`}>{own ? 'dia do treino' : 'outro dia'}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {day !== p.date ? (
                          <p className="rounded-xl bg-[var(--z3-surface-2)] p-2 text-[11px] text-[var(--z3-text-2)]" data-testid="link-other-day-note">
                            Treino de <b>{ddmm(p.date)}</b> numa aula de <b>{ddmm(day)}</b>. O padrão deste dia é {dayDefault(day) ? <b className="text-[var(--z3-select-ink)]">{dayDefault(day)!.title}</b> : 'nenhum treino'}; ao vincular, você confirma a troca.
                          </p>
                        ) : null}
                        {confirm && confirm.p.id === p.id ? (
                          <div className="space-y-2 rounded-xl border border-[var(--z3-purple)] bg-[var(--z3-surface-2)] p-2.5 text-xs" role="group" aria-live="polite" aria-label="Confirmar troca de treino" data-testid="link-confirm">
                            <p>
                              Trocar o treino da aula de <b>{ddmm(confirm.day)} às {confirm.c?.startTime ?? confirm.time}</b>?
                              {' '}Sai <b>{(confirm.c ? shownProgram(confirm.c) : dayDefault(confirm.day))?.title ?? 'nenhum treino'}</b> e entra <b>{p.title}</b> (treino de {ddmm(p.date)}). A TV mostra o novo treino nesse horário.
                            </p>
                            <div className="flex gap-1.5">
                              <button type="button" className="z3-btn z3-btn-primary !min-h-9 flex-1 text-xs" disabled={busy} onClick={() => (confirm.c ? link.mutate({ c: confirm.c, programId: p.id }) : create.mutate({ p, day: confirm.day, time: confirm.time! }))} data-testid="link-confirm-yes"><Check size={13} /> Confirmar troca</button>
                              <button type="button" className="z3-btn z3-btn-ghost !min-h-9 text-xs" onClick={() => setConfirm(null)} data-testid="link-confirm-no">Cancelar</button>
                            </div>
                          </div>
                        ) : null}
                        {dayClasses.length === 0 ? <p className="text-xs text-[var(--z3-text-3)]">Nenhum horário de aula {canAssign ? 'nesta sala' : 'seu'} neste dia.</p> : null}
                        <ul className="space-y-1.5">
                          {dayClasses.map((c) => {
                            const key = keyOf(c);
                            const editable = canEdit(c) && c.status === 'scheduled';
                            const shown = shownProgram(c);
                            const here = shown?.id === p.id;
                            const explicit = c.programId === p.id;
                            const auto = !!shown && !c.programId;
                            const shownNote = shown && shown.date !== c.date ? ` · treino de ${ddmm(shown.date)}` : '';
                            const editing = edit?.key === key ? edit : null;
                            return (
                              <li key={key} className={`rounded-xl border p-2 ${here ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)]' : 'border-[var(--z3-border)]'}`} data-testid={`link-time-${c.startTime}`}>
                                <div className="flex items-center gap-2">
                                  <span className="z3-digits text-xl font-extrabold leading-none">{c.startTime}</span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-xs font-bold" data-testid="link-label">{c.label || c.title}</span>
                                    <span className="block truncate text-[11px] text-[var(--z3-text-3)]">
                                      {here ? (auto ? <span className="font-semibold text-[var(--z3-select-ink)]">este treino · padrão do dia</span> : `este treino${shownNote}`) : shown ? (auto ? <>agora: {shown.title} · <span className="font-semibold text-[var(--z3-select-ink)]">padrão do dia</span></> : `agora: ${shown.title}${shownNote}`) : 'sem treino'}
                                    </span>
                                  </span>
                                  {editable ? (
                                    explicit ? (
                                      <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5 text-xs" disabled={busy} onClick={() => link.mutate({ c, programId: null })} data-testid={`link-unlink-${c.startTime}`}>{manual ? <><Unlink size={13} /> Tirar</> : <><RotateCcw size={13} /> Padrão do dia</>}</button>
                                    ) : (
                                      <button type="button" className="z3-btn z3-btn-primary !min-h-9 !px-3 text-xs" disabled={busy} onClick={() => requestLink(p, c)} data-testid={`link-pick-${c.startTime}`}><Check size={13} /> Vincular</button>
                                    )
                                  ) : null}
                                </div>
                                {editable ? (
                                  editing ? (
                                    <>
                                    <form className="mt-2 flex gap-1.5" onSubmit={(e) => {
                                      e.preventDefault();
                                      // Mudar o horário pergunta antes (29/12/2026): o coach confirma sabendo o que muda.
                                      if (editing.field === 'time' && editing.value !== c.startTime && !editing.confirming) return setEdit({ ...editing, confirming: true });
                                      saveEdit.mutate({ c, field: editing.field, value: editing.value });
                                    }}>
                                      {editing.field === 'time' ? (
                                        <input type="time" className="z3-input !min-h-9 flex-1" required value={editing.value} onChange={(e) => setEdit({ ...editing, value: e.target.value, confirming: false })} aria-label={`Novo horário da aula das ${c.startTime}`} data-testid="link-time-input" />
                                      ) : (
                                        <input className="z3-input !min-h-9 flex-1" maxLength={40} autoFocus value={editing.value} placeholder={`Ex.: Turma Winx (sem nome: ${teamName(null, c.startTime)})`} onChange={(e) => setEdit({ ...editing, value: e.target.value })} aria-label="Descrição do horário" data-testid="link-label-input" />
                                      )}
                                      <button className="z3-btn z3-btn-primary !min-h-9 !px-2.5" type="submit" disabled={saveEdit.isPending} aria-label="Salvar" data-testid="link-edit-save"><Check size={15} /></button>
                                      <button className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" type="button" onClick={() => setEdit(null)} aria-label="Cancelar"><X size={15} /></button>
                                    </form>
                                    {editing.confirming ? (
                                      <div className="mt-2 rounded-xl border border-[#f2c94c] bg-[#fff8e1] p-2.5 text-xs text-[#5c4400]" role="alertdialog" aria-label="Confirmar mudança de horário" data-testid="time-confirm">
                                        <p className="font-extrabold">Tem certeza de mudar o horário?</p>
                                        <p className="mt-0.5">A aula das <b>{c.startTime}</b> passa para <b>{editing.value}</b> só em {ddmm(c.date)}, com o mesmo treino. A grade da semana e os outros horários continuam iguais.</p>
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                          <button type="button" className="z3-btn z3-btn-dark !min-h-9 text-xs" disabled={saveEdit.isPending} onClick={() => saveEdit.mutate({ c, field: 'time', value: editing.value })} data-testid="time-confirm-yes">Sim, mudar para {editing.value}</button>
                                          <button type="button" className="z3-btn z3-btn-ghost !min-h-9 text-xs" onClick={() => setEdit({ ...editing, confirming: false })} data-testid="time-confirm-no">Voltar</button>
                                        </div>
                                      </div>
                                    ) : null}
                                    </>
                                  ) : (
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                      <button type="button" className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--z3-text-2)] hover:bg-[var(--z3-surface-2)]" onClick={() => setEdit({ key, field: 'time', value: c.startTime })} data-testid={`link-edit-time-${c.startTime}`}><Clock3 size={12} className="mr-1 inline" />Editar horário</button>
                                      <button type="button" className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--z3-text-2)] hover:bg-[var(--z3-surface-2)]" onClick={() => setEdit({ key, field: 'label', value: c.label ?? '' })} data-testid={`link-edit-label-${c.startTime}`}><Pencil size={12} className="mr-1 inline" />{c.label ? 'Editar descrição' : 'Descrição (opcional)'}</button>
                                      {c.label ? <button type="button" className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--z3-text-2)] hover:bg-[var(--z3-surface-2)]" disabled={saveEdit.isPending} onClick={() => saveEdit.mutate({ c, field: 'label', value: '' })} data-testid={`link-label-reset-${c.startTime}`}><RotateCcw size={12} className="mr-1 inline" />Só o horário</button> : null}
                                    </div>
                                  )
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                        {canCreate && roomId ? (
                          <form className="flex flex-wrap items-center gap-1.5 pt-1" onSubmit={(e) => { e.preventDefault(); if (newTime) requestCreate(p, day, newTime); }} data-testid="link-new-time">
                            <span className="text-xs font-semibold text-[var(--z3-text-2)]">Outro horário em {ddmm(day)}:</span>
                            <input type="time" className="z3-input !min-h-9 w-[7.5rem]" value={newTime} onChange={(e) => setNewTime(e.target.value)} aria-label={`Horário avulso em ${ddmm(day)} para este treino`} data-testid="link-new-time-input" />
                            <button type="submit" className="z3-btn z3-btn-ghost !min-h-9 text-xs" disabled={!newTime || create.isPending} data-testid="link-new-time-save"><Plus size={13} /> Criar e vincular</button>
                          </form>
                        ) : null}
                        <p className="text-[11px] text-[var(--z3-text-3)]">Editar horário muda só este dia; a grade da semana continua igual.</p>
                        <ErrorNote error={link.error ?? saveEdit.error ?? create.error ?? publish.error} />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );

  return (
    <div className="z3-surface space-y-3 p-4" data-testid="class-link-panel">
      <div>
        <p className="z3-eyebrow flex items-center gap-1.5"><Link2 size={13} /> vincular treino ao horário</p>
        <p className="mt-1 text-xs text-[var(--z3-text-3)]">Treinos cadastrados no Calendário. Escolha o treino, o dia e o horário da aula: a TV mostra o horário e o treino. O treino do próprio dia fica como <b className="text-[var(--z3-select-ink)]">padrão do dia</b>; dá para usar o treino de outro dia (com confirmação).</p>
      </div>

      {canAssign ? (
        <div className="grid grid-cols-2 gap-1.5" data-testid="link-mode" role="radiogroup" aria-label="Aulas sem treino vinculado">
          {([['auto', 'Automático', 'sem vínculo = treino principal do dia'], ['manual', 'Manual', 'sem vínculo = “Aguardando o treino”']] as const).map(([value, label, hint]) => {
            const active = (manual ? 'manual' : 'auto') === value;
            return (
              <button key={value} type="button" role="radio" aria-checked={active} className={`rounded-xl border px-2 py-1.5 text-left text-xs ${active ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)] font-bold' : 'border-[var(--z3-border)]'}`} disabled={setMode.isPending || active} onClick={() => setMode.mutate(value)} data-testid={`link-mode-${value}`}>
                {label}
                <span className="block font-normal text-[var(--z3-text-3)]">{hint}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {programs.isLoading || classes.isLoading ? <div className="skeleton h-20 rounded-xl" /> : null}
      {!programs.isLoading && visible.length === 0 ? (
        <p className="flex items-start gap-2 rounded-xl bg-[var(--z3-surface-2)] p-3 text-sm text-[var(--z3-text-2)]" data-testid="link-no-programs">
          <CalendarDays size={16} className="mt-0.5 shrink-0" />
          <span>Nenhum treino {canAssign ? 'cadastrado' : 'publicado'} de hoje em diante. {canAssign ? 'Cadastre em Timer → Calendário (escolha o dia → Criar programação).' : 'Os treinos aparecem aqui quando o head coach publica no Calendário.'}</span>
        </p>
      ) : null}

      {renderSections(todayEntries, 'link-programs')}
      {!programs.isLoading && todayEntries.length === 0 && visible.length > 0 ? <p className="rounded-xl bg-[var(--z3-surface-2)] p-3 text-xs text-[var(--z3-text-2)]" data-testid="link-no-today">Nenhum treino cadastrado para hoje. Abra <b>Outros horários e treinos</b> para escolher um treino de outro dia ou um treino de aluno.</p> : null}

      {/* Outros horários (29/12/2026): o vínculo do dia fica em cima; outros dias e treinos de aluno, só ao abrir. */}
      <div className="rounded-2xl border border-[var(--z3-border)]" data-testid="link-others">
        <button type="button" className="flex w-full items-center gap-2 p-3 text-left text-sm font-extrabold" aria-expanded={showOthers} onClick={() => setShowOthers(!showOthers)} data-testid="link-others-toggle">
          <CalendarDays size={16} className="text-[var(--z3-cyan-ink)]" />
          <span className="min-w-0 flex-1">Outros horários e treinos<span className="block text-[11px] font-normal text-[var(--z3-text-3)]">Dias anteriores, amanhã, próximos dias do calendário e treinos de aluno</span></span>
          <ChevronDown size={16} className={showOthers ? 'rotate-180' : ''} />
        </button>
        {showOthers ? (
          <div className="space-y-3 border-t border-[var(--z3-border)] p-3">
            <div className="grid grid-cols-2 gap-1.5" role="tablist" aria-label="Outros treinos">
              {([['calendario', 'Calendário'], ['alunos', 'Treinos de aluno']] as const).map(([value, label]) => (
                <button key={value} type="button" role="tab" aria-selected={othersTab === value} className={`rounded-xl border px-2 py-2 text-xs font-bold ${othersTab === value ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)] text-[var(--z3-select-ink)]' : 'border-[var(--z3-border)] text-[var(--z3-text-2)]'}`} onClick={() => setOthersTab(value)} data-testid={`link-others-tab-${value}`}>{label}</button>
              ))}
            </div>
            {othersTab === 'calendario' ? (
              <>
                {otherEntries.length === 0 ? <p className="text-xs text-[var(--z3-text-3)]">Nenhum treino nos próximos dias.</p> : null}
                {renderSections(otherEntries, 'link-programs-other')}
          {!showPast ? (
          <button type="button" className="z3-btn z3-btn-ghost w-full text-xs" onClick={() => setShowPast(true)} data-testid="link-show-past"><History size={14} /> Ver treinos dos {PAST_DAYS} dias anteriores</button>
          ) : past.isLoading ? <div className="skeleton h-12 rounded-xl" /> : pastVisible.length === 0 ? <p className="text-center text-xs text-[var(--z3-text-3)]" data-testid="link-no-past">Nenhum treino nos {PAST_DAYS} dias anteriores.</p> : null}
              </>
            ) : (
              <StudentWorkoutPicker roomClasses={roomClasses} today={today} canEdit={canEdit} onDone={refresh} />
            )}
          </div>
        ) : null}
      </div>
      <ErrorNote error={programs.error ?? classes.error ?? past.error ?? setMode.error} />
      <ProgramSheet program={allPrograms.find((p) => p.id === sheetId) ?? null} classes={roomClasses.filter((c) => shownProgram(c)?.id === sheetId)} members={members.data ?? []} onClose={() => setSheetId(null)} />
    </div>
  );
}

/**
 * Treinos de aluno no app do coach (29/12/2026): os treinos criados na Área do profissional → Treinos de aluno
 * podem ir para um horário de aula. O treino entra como etapas desta aula (só neste horário); "Voltar ao treino
 * do dia" desfaz. O servidor confere a permissão (coach só nas próprias aulas).
 */
function StudentWorkoutPicker({ roomClasses, today, canEdit, onDone }: { roomClasses: ClassItem[]; today: string; canEdit: (c: ClassItem) => boolean; onDone: () => void }) {
  const { backend } = useTimer();
  const templates = useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates(), retry: false });
  const list = (templates.data ?? []).filter(isStudentWorkout);
  const [pickId, setPickId] = useState<string | null>(null);
  const [day, setDay] = useState(today);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const days = [...new Set([today, ...roomClasses.map((c) => c.date)])].sort();
  const dayClasses = roomClasses.filter((c) => c.date === day && c.status === 'scheduled' && canEdit(c));
  const picked = list.find((t) => t.id === pickId) ?? null;
  const apply = useMutation({
    mutationFn: async ({ c, use }: { c: ClassItem; use: boolean }) => {
      const real = c.id ? c : await backend.ensureClass(c.slotId!, c.date);
      const content = use && picked ? { ...picked.content, sources: [...picked.content.sources, { templateId: picked.id, name: picked.name.slice(0, 80), importedAt: new Date().toISOString() }].slice(-20) } : null;
      return backend.updateClass(real.id!, { expectedRevision: real.revision, override: content });
    },
    onSuccess: () => {
      setConfirmKey(null);
      onDone();
    },
  });
  return (
    <div className="space-y-2" data-testid="link-student-workouts">
      <p className="text-[11px] text-[var(--z3-text-3)]">Treinos criados na Área do profissional → Treinos de aluno. Ao usar numa aula, o treino entra só naquele horário.</p>
      {templates.isLoading ? <div className="skeleton h-12 rounded-xl" /> : null}
      {!templates.isLoading && list.length === 0 ? <p className="rounded-xl bg-[var(--z3-surface-2)] p-3 text-xs text-[var(--z3-text-2)]" data-testid="link-student-empty">Nenhum treino de aluno cadastrado ainda. O head coach cria em Treino dos alunos → Área do profissional → Treinos de aluno.</p> : null}
      <ul className="space-y-1.5">
        {list.map((t) => {
          const open = pickId === t.id;
          const total = t.content.blocks.length;
          return (
            <li key={t.id} className={`rounded-xl border ${open ? 'border-[var(--z3-select)]' : 'border-[var(--z3-border)]'}`} data-testid="link-student-workout">
              <button type="button" className="flex w-full items-center gap-2 p-2.5 text-left" aria-expanded={open} onClick={() => { setPickId(open ? null : t.id); setConfirmKey(null); }}>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-sm">{t.name}</b>
                  <span className="block truncate text-[11px] text-[var(--z3-text-3)]">{total} etapa(s) · {t.content.blocks.map((b) => b.name || categoryLabel(b)).slice(0, 4).join(' · ')}</span>
                </span>
                <span className="z3-btn z3-btn-ghost !min-h-8 shrink-0 text-xs">{open ? 'Fechar' : 'Usar numa aula'}</span>
              </button>
              {open ? (
                <div className="space-y-2 border-t border-[var(--z3-border)] p-2.5">
                  <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Dia da aula">
                    {days.map((d) => (
                      <button key={d} type="button" role="radio" aria-checked={d === day} className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-[11px] ${d === day ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)] font-bold' : 'border-[var(--z3-border)]'}`} onClick={() => { setDay(d); setConfirmKey(null); }}>{dayLabel(d, today)}</button>
                    ))}
                  </div>
                  {dayClasses.length === 0 ? <p className="text-xs text-[var(--z3-text-3)]">Nenhum horário seu nesta sala neste dia.</p> : null}
                  <ul className="space-y-1.5">
                    {dayClasses.map((c) => {
                      const key = keyOf(c);
                      return (
                        <li key={key} className="rounded-xl border border-[var(--z3-border)] p-2" data-testid={`link-student-time-${c.startTime}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="z3-digits text-xl font-extrabold leading-none">{c.startTime}</span>
                            <span className="min-w-[7rem] flex-1 text-xs text-[var(--z3-text-2)]">{c.label || c.title}{c.hasOverride ? ' · etapas próprias desta aula' : ''}</span>
                            {c.hasOverride ? <button type="button" className="z3-btn z3-btn-ghost !min-h-8 !px-2 text-[11px]" disabled={apply.isPending} onClick={() => apply.mutate({ c, use: false })} data-testid={`link-student-undo-${c.startTime}`}><RotateCcw size={12} /> Treino do dia</button> : null}
                            <button type="button" className="z3-btn z3-btn-primary !min-h-8 !px-2.5 text-xs" onClick={() => setConfirmKey(key)} data-testid={`link-student-use-${c.startTime}`}><Check size={13} /> Usar</button>
                          </div>
                          {confirmKey === key ? (
                            <div className="mt-2 space-y-2 rounded-xl border border-[var(--z3-purple)] bg-[var(--z3-surface-2)] p-2.5 text-xs" role="group" aria-label="Confirmar treino de aluno" data-testid="link-student-confirm">
                              <p>Usar <b>{t.name}</b> na aula de <b>{ddmm(c.date)} às {c.startTime}</b>? A TV mostra este treino só nesse horário; <b>Treino do dia</b> desfaz.</p>
                              <div className="flex gap-1.5">
                                <button type="button" className="z3-btn z3-btn-primary !min-h-9 flex-1 text-xs" disabled={apply.isPending} onClick={() => apply.mutate({ c, use: true })} data-testid="link-student-confirm-yes"><Check size={13} /> Confirmar</button>
                                <button type="button" className="z3-btn z3-btn-ghost !min-h-9 text-xs" onClick={() => setConfirmKey(null)}>Cancelar</button>
                              </div>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <ErrorNote error={templates.error ?? apply.error} />
    </div>
  );
}
