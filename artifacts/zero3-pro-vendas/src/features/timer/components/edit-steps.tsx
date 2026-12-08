import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CheckCircle2, Save, XCircle } from 'lucide-react';
import { contentIssues, type ProgramContent } from '@workspace/timer-engine';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import type { ClassItem, OverrideOutcome } from '../backend/types';
import { ClassPlanner } from './class-planner';
import { useCustomCategories } from '../live/use-categories';
import { ErrorNote } from './ui';

const keyOf = (c: Pick<ClassItem, 'id' | 'slotId' | 'date'>) => c.id ?? `${c.slotId}:${c.date}`;

/**
 * «Salvar para quais horários?» — o horário aberto vem marcado; outros horários da MESMA data podem ser escolhidos.
 * Só as aulas marcadas mudam: o treino padrão, a Biblioteca, outras datas e aulas já iniciadas ficam intactos.
 */
export function SaveScopeDialog({ open, date, current, content, onClose, onSaved }: {
  open: boolean; date: string; current: ClassItem; content: ProgramContent; onClose: () => void; onSaved: (outcomes: OverrideOutcome[]) => void;
}) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const me = useTimerMe();
  const canEditAny = useCan('class.edit_any');
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, date, date), queryFn: () => backend.listClasses(date, date), enabled: open });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers(), enabled: open });
  const [picked, setPicked] = useState<Set<string>>(new Set([keyOf(current)]));
  useEffect(() => {
    if (open) setPicked(new Set([keyOf(current)]));
  }, [open, current]);
  const rooms = me.data?.rooms ?? [];
  const list = useMemo(() => [...(classes.data ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.roomId.localeCompare(b.roomId)), [classes.data]);
  const showRoom = rooms.length > 1 || new Set(list.map((c) => c.roomId)).size > 1;
  const blockedReason = (c: ClassItem): string | null => {
    if (c.status === 'live') return 'em andamento';
    if (c.status === 'done') return 'realizada';
    if (c.status === 'cancelled') return 'cancelada';
    if (!canEditAny && c.coachId !== me.data?.memberId) return 'de outro professor';
    return null;
  };
  const save = useMutation({
    mutationFn: () => backend.applyClassOverride({ date, content, targets: list.filter((c) => picked.has(keyOf(c))).map((c) => (c.id ? { classId: c.id } : { slotId: c.slotId })) }),
    onSuccess: (outcomes) => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      onSaved(outcomes);
    },
  });
  const toggle = (c: ClassItem) => {
    const next = new Set(picked);
    if (next.has(keyOf(c))) next.delete(keyOf(c));
    else next.add(keyOf(c));
    setPicked(next);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { save.reset(); onClose(); } }}>
      <DialogContent className="max-w-lg" data-testid="save-scope-dialog">
        <DialogHeader>
          <DialogTitle>Salvar para quais horários?</DialogTitle>
          <DialogDescription>
            Somente os horários marcados de {date.split('-').reverse().join('/')} recebem estas etapas. O treino padrão do dia, a Biblioteca, outras datas e aulas já iniciadas não mudam.
          </DialogDescription>
        </DialogHeader>
        {classes.isLoading ? <div className="skeleton h-24 rounded-xl" /> : null}
        <ul className="max-h-[50dvh] space-y-1.5 overflow-y-auto" data-testid="save-scope-list">
          {list.map((c) => {
            const reason = blockedReason(c);
            const isCurrent = keyOf(c) === keyOf(current);
            return (
              <li key={keyOf(c)}>
                <label className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${picked.has(keyOf(c)) ? 'z3-row-selected border-[var(--z3-select)]' : 'border-[var(--z3-border)]'} ${reason ? 'opacity-55' : 'cursor-pointer'}`}>
                  <input type="checkbox" className="h-5 w-5" checked={picked.has(keyOf(c))} disabled={!!reason} onChange={() => toggle(c)} data-testid={`scope-${c.startTime}${showRoom ? `-${c.roomId}` : ''}`} />
                  <span className="z3-digits text-xl font-extrabold">{c.startTime}</span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block truncate font-bold">{c.title}{isCurrent ? ' · aberto' : ''}</span>
                    <span className="block truncate text-xs text-[var(--z3-text-3)]">
                      {members.data?.find((m) => m.id === c.coachId)?.displayName ?? 'Sem coach'}
                      {showRoom ? ` · ${rooms.find((r) => r.id === c.roomId)?.name ?? 'Sala'}` : ''}
                      {c.hasOverride ? ' · já adaptada' : ''}
                      {reason ? ` · ${reason}` : ''}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {save.data ? (
          <ul className="space-y-1 text-sm" data-testid="save-scope-result">
            {save.data.map((o, i) => (
              <li key={i} className="flex items-center gap-2">{o.ok ? <CheckCircle2 size={15} className="text-[var(--z3-cyan-ink)]" /> : <XCircle size={15} className="text-red-600" />}{o.startTime ?? '—'} · {o.ok ? 'salvo' : o.reason}</li>
            ))}
          </ul>
        ) : null}
        <ErrorNote error={save.error} />
        <div className="flex flex-wrap gap-2">
          <button className="z3-btn z3-btn-primary" disabled={!picked.size || save.isPending} onClick={() => save.mutate()} data-testid="button-confirm-save-scope"><Save size={15} /> Salvar em {picked.size} horário(s)</button>
          <button className="z3-btn z3-btn-ghost" onClick={onClose}>Voltar</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Editar etapas": abre preenchido (nomes, tempos, largada, instruções) e salva pelo «Salvar para quais horários?».
 * Separado dos controles ao vivo; salvar nunca reinicia o cronômetro que está no ar.
 */
export function EditStepsPanel({ cls, content, onDone }: { cls: ClassItem; content: ProgramContent; onDone: () => void }) {
  const cats = useCustomCategories();
  const [draft, setDraft] = useState<ProgramContent>(() => structuredClone(content));
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<OverrideOutcome[] | null>(null);
  const blocking = contentIssues(draft).some((i) => i.level === 'error');
  return (
    <div className="space-y-3" data-testid="edit-steps-panel">
      <LibraryLink onPick={(next) => setDraft(next)} />
      <div className="rounded-2xl border border-[var(--z3-select)]/50 bg-[var(--z3-select-soft)] p-3 text-sm">
        Editando as etapas a partir da aula das <b>{cls.startTime}</b>. Ao salvar você escolhe em quais horários de {cls.date.split('-').reverse().join('/')} aplicar.
      </div>
      <ClassPlanner value={draft} onChange={setDraft} startTime={cls.startTime} customCategories={cats.categories} onSaveCategory={cats.save} />
      {done ? <p className="rounded-xl bg-[var(--z3-cyan-soft)] px-3 py-2 text-sm" data-testid="edit-steps-saved">Salvo em {done.filter((o) => o.ok).length} horário(s){done.some((o) => !o.ok) ? `; ${done.filter((o) => !o.ok).length} não alterado(s)` : ''}.</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="z3-btn z3-btn-primary" disabled={blocking} onClick={() => setAsking(true)} data-testid="button-save-steps"><Save size={15} /> Salvar etapas…</button>
        {blocking ? <span className="self-center text-xs text-red-700">Corrija as etapas marcadas antes de salvar.</span> : null}
        <button className="z3-btn z3-btn-ghost" onClick={onDone}>{done ? 'Fechar' : 'Cancelar'}</button>
      </div>
      <SaveScopeDialog open={asking} date={cls.date} current={cls} content={draft} onClose={() => setAsking(false)} onSaved={(o) => { setDone(o); setAsking(false); if (o.every((x) => x.ok)) onDone(); }} />
    </div>
  );
}

/**
 * «Vincular treino da Biblioteca»: copia o modelo para ESTA aula (novos IDs de etapa).
 * O modelo da Biblioteca não muda e outras aulas não são afetadas; a origem fica registrada.
 */
function LibraryLink({ onPick }: { onPick: (content: ProgramContent) => void }) {
  const { backend } = useTimer();
  const canLibrary = useCan('library.use');
  const templates = useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates(), enabled: canLibrary });
  const [choice, setChoice] = useState('');
  if (!canLibrary) return null;
  const apply = () => {
    const t = (templates.data ?? []).find((x) => x.id === choice);
    if (!t) return;
    const copy = structuredClone(t.content);
    copy.blocks = copy.blocks.map((b) => ({ ...b, id: crypto.randomUUID(), movements: b.movements.map((m) => ({ ...m, id: crypto.randomUUID() })) }));
    copy.sources = [...(copy.sources ?? []).filter((x) => x.templateId !== t.id), { templateId: t.id, name: t.name.slice(0, 80), importedAt: new Date().toISOString() }].slice(-20);
    onPick(copy);
    setChoice('');
  };
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-[var(--z3-border)] p-3" data-testid="library-link">
      <label className="flex flex-col gap-1 text-xs font-semibold">Vincular treino da Biblioteca
        <select className="z3-input !min-h-9 w-72" value={choice} onChange={(e) => setChoice(e.target.value)} data-testid="select-library-template">
          <option value="">{templates.isLoading ? 'Carregando…' : 'Escolha um modelo'}</option>
          {(templates.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <button type="button" className="z3-btn z3-btn-dark !min-h-9" disabled={!choice} onClick={apply} data-testid="button-link-library"><BookOpen size={15} /> Usar nesta aula (cópia)</button>
      <span className="text-[11px] text-[var(--z3-text-3)]">Substitui as etapas deste rascunho; o modelo original não muda.</span>
    </div>
  );
}
