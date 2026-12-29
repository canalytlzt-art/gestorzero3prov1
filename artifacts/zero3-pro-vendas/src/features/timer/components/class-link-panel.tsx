import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, ChevronDown, Clock3, FileText, Link2, Pencil, Plus, RotateCcw, Send, Unlink, X } from 'lucide-react';
import { addDays, categoryLabel } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { ErrorNote } from './ui';
import { ProgramSheet } from './program-sheet';
import type { ClassItem, Program } from '../backend/types';

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const RANGE_DAYS = 14;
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
 * 1. Lista os treinos cadastrados no Calendário (hoje e os próximos 13 dias).
 * 2. O coach escolhe um treino e o horário da aula daquele dia que vai passar o treino na TV.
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
  const [edit, setEdit] = useState<{ key: string; field: 'label' | 'time'; value: string } | null>(null);
  const [newTime, setNewTime] = useState('');
  const [sheetId, setSheetId] = useState<string | null>(null);
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers(), enabled: sheetId !== null });

  const visible = useMemo(
    () => (programs.data ?? [])
      .filter((p) => p.status !== 'archived' && (p.status === 'published' || canAssign))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'main' ? -1 : 1)),
    [programs.data, canAssign],
  );
  const byDate = useMemo(() => {
    const map = new Map<string, Program[]>();
    for (const p of visible) map.set(p.date, [...(map.get(p.date) ?? []), p]);
    return [...map.entries()];
  }, [visible]);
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
  const shownProgram = (c: ClassItem) => (c.programId ? visible.find((p) => p.id === c.programId) ?? null : manual ? null : visible.find((p) => p.date === c.date && p.kind === 'main') ?? null);

  const link = useMutation({
    mutationFn: async ({ c, programId }: { c: ClassItem; programId: string | null }) => {
      const real = await ensure(c);
      return backend.activateProgram(real.id!, programId, 'class', false);
    },
    onSuccess: refresh,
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
    mutationFn: async ({ p, time }: { p: Program; time: string }) => {
      const cls = await backend.createClass({ date: p.date, roomId: roomId!, startTime: time, durationMin: 60, title: 'Aula', coachId: me.data?.memberId ?? null, programId: null });
      return backend.activateProgram(cls.id!, p.id, 'class', false);
    },
    onSuccess: () => {
      setNewTime('');
      refresh();
    },
  });
  const publish = useMutation({ mutationFn: (p: Program) => backend.publishProgram(p.id, p.revision, null), onSuccess: refresh });
  const setMode = useMutation({ mutationFn: (value: 'auto' | 'manual') => backend.putSetting('workout_link', value), onSuccess: refresh });
  const busy = link.isPending || saveEdit.isPending || create.isPending;

  return (
    <div className="z3-surface space-y-3 p-4" data-testid="class-link-panel">
      <div>
        <p className="z3-eyebrow flex items-center gap-1.5"><Link2 size={13} /> vincular treino ao horário</p>
        <p className="mt-1 text-xs text-[var(--z3-text-3)]">Treinos cadastrados no Calendário (próximos {RANGE_DAYS} dias). Escolha o treino e o horário da aula: a TV mostra o horário e o treino.</p>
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

      <div className="space-y-4" data-testid="link-programs">
        {byDate.map(([date, list]) => {
          const dayClasses = roomClasses.filter((c) => c.date === date);
          return (
            <section key={date} data-testid={`link-date-${date}`}>
              <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[var(--z3-text-3)]">{dayLabel(date, today)}</p>
              <ul className="space-y-2">
                {list.map((p) => {
                  const open = openId === p.id;
                  const linkedTimes = dayClasses.filter((c) => shownProgram(c)?.id === p.id).map((c) => c.startTime);
                  const steps = p.content.blocks.map((b) => b.name || categoryLabel(b)).filter(Boolean);
                  return (
                    <li key={p.id} className={`rounded-2xl border ${open ? 'border-[var(--z3-select)]' : 'border-[var(--z3-border)]'}`} data-testid={`link-program-${p.id}`}>
                      <button type="button" className="flex w-full items-start gap-3 p-3 text-left" aria-expanded={open} onClick={() => { setOpenId(open ? null : p.id); setEdit(null); }} data-testid={`link-open-${p.id}`}>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <b className="truncate text-sm">{p.title}</b>
                            <span className={`rounded px-1.5 text-[10px] font-bold ${p.kind === 'main' ? 'bg-[var(--z3-select-soft)] text-[var(--z3-select-ink)]' : 'bg-[var(--z3-surface-2)] text-[var(--z3-text-2)]'}`}>{p.kind === 'main' ? 'principal' : 'opcional'}</span>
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
                          {dayClasses.length === 0 ? <p className="text-xs text-[var(--z3-text-3)]">Nenhum horário de aula {canAssign ? 'nesta sala' : 'seu'} neste dia.</p> : null}
                          <ul className="space-y-1.5">
                            {dayClasses.map((c) => {
                              const key = keyOf(c);
                              const editable = canEdit(c) && c.status === 'scheduled';
                              const shown = shownProgram(c);
                              const here = shown?.id === p.id;
                              const explicit = c.programId === p.id;
                              const editing = edit?.key === key ? edit : null;
                              return (
                                <li key={key} className={`rounded-xl border p-2 ${here ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)]' : 'border-[var(--z3-border)]'}`} data-testid={`link-time-${c.startTime}`}>
                                  <div className="flex items-center gap-2">
                                    <span className="z3-digits text-xl font-extrabold leading-none">{c.startTime}</span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-xs font-bold" data-testid="link-label">{c.label || c.title}</span>
                                      <span className="block truncate text-[11px] text-[var(--z3-text-3)]">
                                        {here ? (explicit ? 'este treino' : 'este treino (automático)') : shown ? `outro treino: ${shown.title}` : 'sem treino'}
                                      </span>
                                    </span>
                                    {editable ? (
                                      explicit ? (
                                        <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5 text-xs" disabled={busy} onClick={() => link.mutate({ c, programId: null })} data-testid={`link-unlink-${c.startTime}`}><Unlink size={13} /> Tirar</button>
                                      ) : (
                                        <button type="button" className="z3-btn z3-btn-primary !min-h-9 !px-3 text-xs" disabled={busy} onClick={() => link.mutate({ c, programId: p.id })} data-testid={`link-pick-${c.startTime}`}><Check size={13} /> Vincular</button>
                                      )
                                    ) : null}
                                  </div>
                                  {editable ? (
                                    editing ? (
                                      <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); saveEdit.mutate({ c, field: editing.field, value: editing.value }); }}>
                                        {editing.field === 'time' ? (
                                          <input type="time" className="z3-input !min-h-9 flex-1" required value={editing.value} onChange={(e) => setEdit({ ...editing, value: e.target.value })} aria-label={`Novo horário da aula das ${c.startTime}`} data-testid="link-time-input" />
                                        ) : (
                                          <input className="z3-input !min-h-9 flex-1" maxLength={40} autoFocus value={editing.value} placeholder="Ex.: Turma das 7h" onChange={(e) => setEdit({ ...editing, value: e.target.value })} aria-label="Descrição do horário" data-testid="link-label-input" />
                                        )}
                                        <button className="z3-btn z3-btn-primary !min-h-9 !px-2.5" type="submit" disabled={saveEdit.isPending} aria-label="Salvar" data-testid="link-edit-save"><Check size={15} /></button>
                                        <button className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" type="button" onClick={() => setEdit(null)} aria-label="Cancelar"><X size={15} /></button>
                                      </form>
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
                            <form className="flex flex-wrap items-center gap-1.5 pt-1" onSubmit={(e) => { e.preventDefault(); if (newTime) create.mutate({ p, time: newTime }); }} data-testid="link-new-time">
                              <span className="text-xs font-semibold text-[var(--z3-text-2)]">Outro horário:</span>
                              <input type="time" className="z3-input !min-h-9 w-[7.5rem]" value={newTime} onChange={(e) => setNewTime(e.target.value)} aria-label="Horário avulso para este treino" data-testid="link-new-time-input" />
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
      <ErrorNote error={programs.error ?? classes.error ?? setMode.error} />
      <ProgramSheet program={visible.find((p) => p.id === sheetId) ?? null} classes={roomClasses.filter((c) => c.date === visible.find((p) => p.id === sheetId)?.date)} members={members.data ?? []} onClose={() => setSheetId(null)} />
    </div>
  );
}
