import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, Link2, Pencil, RotateCcw, X } from 'lucide-react';
import { addDays } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { ErrorNote, StatusChip } from './ui';
import type { ClassItem } from '../backend/types';

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const keyOf = (c: Pick<ClassItem, 'id' | 'slotId' | 'date'>) => c.id ?? `${c.slotId}:${c.date}`;
const dayLabel = (date: string, index: number) => {
  if (index === 0) return 'Hoje';
  if (index === 1) return 'Amanhã';
  const d = new Date(`${date}T12:00:00Z`);
  return `${WEEK[d.getUTCDay()]} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
};

/**
 * App do coach (29/12/2026): escolher o horário da aula (hoje ou nos próximos dias) e vincular o treino que o
 * head coach criou no Calendário. A TV mostra o horário (com a descrição, se houver) e o treino vinculado; sem
 * treino, mostra só "Aguardando o treino". A descrição do horário ("Turma das 7h") é opcional: o padrão é só o horário.
 * Permissões conferidas no servidor: coach só nas próprias aulas; head coach/admin em qualquer uma.
 */
export function ClassLinkPanel({ roomId, today }: { roomId: string | null; today: string }) {
  const { backend } = useTimer();
  const me = useTimerMe();
  const qc = useQueryClient();
  const canAssign = useCan('class.assign');
  const canControl = useCan('session.control');
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(today, i)), [today]);
  const [day, setDay] = useState(today);
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const manual = settings.data?.workout_link === 'manual';
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, day, day), queryFn: () => backend.listClasses(day, day) });
  const programs = useQuery({ queryKey: timerKeys.programs(backend.kind, day, day), queryFn: () => backend.listPrograms(day, day) });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const list = (classes.data ?? []).filter((c) => c.roomId === roomId && c.status !== 'cancelled').sort((a, b) => a.startTime.localeCompare(b.startTime));
  const dayPrograms = (programs.data ?? [])
    .filter((p) => p.status !== 'archived' && (p.status === 'published' || canAssign))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'main' ? -1 : 1));
  const main = dayPrograms.find((p) => p.kind === 'main') ?? null;
  const own = (c: ClassItem) => !!me.data?.memberId && c.coachId === me.data.memberId;
  const canEdit = (c: ClassItem) => canAssign || (own(c) && canControl);
  const coach = (id: string | null) => members.data?.find((m) => m.id === id)?.displayName ?? 'Sem escala atribuída';
  const refresh = () => void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const ensure = async (c: ClassItem) => (c.id ? c : backend.ensureClass(c.slotId!, c.date));

  const link = useMutation({
    mutationFn: async ({ c, programId }: { c: ClassItem; programId: string | null }) => {
      const real = await ensure(c);
      return backend.activateProgram(real.id!, programId, 'class', false);
    },
    onSuccess: refresh,
  });
  const [labelEdit, setLabelEdit] = useState<{ key: string; value: string } | null>(null);
  const saveLabel = useMutation({
    mutationFn: async ({ c, label }: { c: ClassItem; label: string | null }) => {
      const real = await ensure(c);
      return backend.updateClass(real.id!, { expectedRevision: real.revision, label });
    },
    onSuccess: () => {
      setLabelEdit(null);
      refresh();
    },
  });
  const setMode = useMutation({
    mutationFn: (value: 'auto' | 'manual') => backend.putSetting('workout_link', value),
    onSuccess: refresh,
  });

  const linkedText = (c: ClassItem) => {
    if (c.programId) return { text: `Treino: ${programs.data?.find((p) => p.id === c.programId)?.title ?? 'vinculado'}`, tone: 'ok' as const };
    if (manual) return { text: 'Sem treino vinculado · TV: “Aguardando o treino”', tone: 'empty' as const };
    return main ? { text: `Automático: ${main.title}`, tone: 'auto' as const } : { text: 'Sem treino publicado neste dia', tone: 'empty' as const };
  };

  return (
    <div className="z3-surface space-y-3 p-4" data-testid="class-link-panel">
      <div>
        <p className="z3-eyebrow flex items-center gap-1.5"><Link2 size={13} /> vincular treino ao horário</p>
        <p className="mt-1 text-xs text-[var(--z3-text-3)]">
          Escolha o dia e o horário da aula e vincule o treino criado no Calendário. A TV mostra o horário e o treino vinculado; sem treino, aparece só “Aguardando o treino”.
        </p>
      </div>

      {canAssign ? (
        <div className="rounded-2xl border border-[var(--z3-border)] p-2.5" data-testid="link-mode">
          <p className="text-xs font-bold">Treino nas aulas sem vínculo</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {([['auto', 'Automático', 'treino principal do dia'], ['manual', 'Manual', 'só o que o coach vincular']] as const).map(([value, label, hint]) => {
              const active = (manual ? 'manual' : 'auto') === value;
              return (
                <button key={value} type="button" className={`rounded-xl border px-2 py-1.5 text-left text-xs ${active ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)] font-bold' : 'border-[var(--z3-border)]'}`} aria-pressed={active} disabled={setMode.isPending || active} onClick={() => setMode.mutate(value)} data-testid={`link-mode-${value}`}>
                  {label}
                  <span className="block font-normal text-[var(--z3-text-3)]">{hint}</span>
                </button>
              );
            })}
          </div>
          <ErrorNote error={setMode.error} />
        </div>
      ) : null}

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Dia da aula" data-testid="link-days">
        {days.map((d, i) => (
          <button key={d} type="button" role="tab" aria-selected={day === d} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold ${day === d ? 'border-transparent bg-[var(--z3-graphite)] text-white' : 'border-[var(--z3-border)]'}`} onClick={() => { setDay(d); setLabelEdit(null); }} data-testid={`link-day-${d}`}>
            {dayLabel(d, i)}
          </button>
        ))}
      </div>

      {classes.isLoading ? <div className="skeleton h-16 rounded-xl" /> : null}
      {!classes.isLoading && list.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]" data-testid="link-empty">Nenhum horário de aula neste dia nesta sala.</p> : null}
      {!programs.isLoading && dayPrograms.length === 0 && list.length > 0 ? (
        <p className="flex items-center gap-1.5 rounded-xl bg-[var(--z3-surface-2)] p-2 text-xs text-[var(--z3-text-3)]" data-testid="link-no-programs">
          <CalendarDays size={14} /> O head coach ainda não criou{canAssign ? '' : ' (ou não publicou)'} treino para este dia no Calendário.
        </p>
      ) : null}

      <ul className="space-y-2" data-testid="link-rows">
        {list.map((c) => {
          const key = keyOf(c);
          const editable = canEdit(c);
          const linked = linkedText(c);
          const editingLabel = labelEdit?.key === key;
          return (
            <li key={key} className="rounded-2xl border border-[var(--z3-border)] p-2.5" data-testid={`link-row-${c.startTime}`}>
              <div className="flex items-start gap-3">
                <span className="z3-digits text-2xl font-extrabold leading-none">{c.startTime}</span>
                <div className="min-w-0 flex-1">
                  {editingLabel ? (
                    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); saveLabel.mutate({ c, label: labelEdit.value.trim() || null }); }}>
                      <input className="z3-input !min-h-9 flex-1" autoFocus maxLength={40} value={labelEdit.value} placeholder="Ex.: Turma das 7h" onChange={(e) => setLabelEdit({ key, value: e.target.value })} aria-label="Descrição do horário" data-testid="link-label-input" />
                      <button className="z3-btn z3-btn-primary !min-h-9 !px-2.5" type="submit" disabled={saveLabel.isPending} aria-label="Salvar descrição" data-testid="link-label-save"><Check size={15} /></button>
                      <button className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" type="button" onClick={() => setLabelEdit(null)} aria-label="Cancelar"><X size={15} /></button>
                    </form>
                  ) : (
                    <p className="flex items-center gap-1.5 truncate text-sm font-bold">
                      <span className="truncate" data-testid="link-label">{c.label || c.title}</span>
                      {editable ? (
                        <button type="button" className="shrink-0 rounded-lg p-1 text-[var(--z3-text-3)] hover:bg-[var(--z3-surface-2)]" onClick={() => setLabelEdit({ key, value: c.label ?? '' })} aria-label={`Editar descrição do horário ${c.startTime}`} data-testid={`link-label-edit-${c.startTime}`}><Pencil size={13} /></button>
                      ) : null}
                    </p>
                  )}
                  <p className="truncate text-xs text-[var(--z3-text-3)]">{coach(c.coachId)}{c.label ? ` · ${c.title}` : ''}</p>
                  <p className={`mt-0.5 truncate text-xs font-semibold ${linked.tone === 'ok' ? 'text-[var(--z3-select-ink)]' : linked.tone === 'empty' ? 'text-amber-700' : 'text-[var(--z3-text-2)]'}`} data-testid="link-status">{linked.text}</p>
                </div>
                <StatusChip status={c.status} />
              </div>
              {editable && c.status === 'scheduled' ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <select
                    className="z3-input !min-h-9 min-w-0 flex-1 text-sm"
                    value={c.programId ?? ''}
                    disabled={link.isPending}
                    onChange={(e) => link.mutate({ c, programId: e.target.value || null })}
                    aria-label={`Treino do horário ${c.startTime}`}
                    data-testid={`link-select-${c.startTime}`}
                  >
                    <option value="">{manual ? 'Sem treino vinculado' : 'Automático (treino principal do dia)'}</option>
                    {dayPrograms.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}{p.kind === 'main' ? ' · principal' : ' · opcional'}{p.status !== 'published' ? ' · rascunho' : ''}</option>
                    ))}
                  </select>
                  {c.label && !editingLabel ? (
                    <button type="button" className="z3-btn z3-btn-ghost !min-h-9 text-xs" disabled={saveLabel.isPending} onClick={() => saveLabel.mutate({ c, label: null })} data-testid={`link-label-reset-${c.startTime}`}><RotateCcw size={13} /> Só o horário</button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <ErrorNote error={link.error ?? saveLabel.error ?? classes.error ?? programs.error} />
    </div>
  );
}
