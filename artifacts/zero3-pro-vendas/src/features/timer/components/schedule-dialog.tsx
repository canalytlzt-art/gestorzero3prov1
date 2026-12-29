import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarPlus } from 'lucide-react';
import { WEEKDAY_SHORT, findClassConflicts, timeToMinutes, weekdayOf } from '@workspace/timer-engine';
import { timerKeys, useTimer } from '../context';
import type { Member, Room } from '../backend/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorNote, Field } from './ui';

type Mode = 'date' | 'weekly';

/**
 * Grade separada da alocação do professor (V1.5): cria o HORÁRIO da sala; o professor é opcional
 * ("A definir") e pode ser atribuído, trocado ou retirado depois sem recriar a aula.
 */
export function ScheduleDialog({ open, onOpenChange, rooms, members, initialDate, initialRoomId }: {
  open: boolean; onOpenChange: (o: boolean) => void; rooms: Room[]; members: Member[]; initialDate: string; initialRoomId?: string | null;
}) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>('date');
  const [form, setForm] = useState({ roomId: initialRoomId ?? '', title: 'CrossFit', date: initialDate, start: '18:00', end: '19:00', coachId: '', weekdays: [weekdayOf(initialDate)], until: '' });
  const roomId = form.roomId || initialRoomId || rooms[0]?.id || '';
  const duration = timeToMinutes(form.end) - timeToMinutes(form.start);
  const errors: string[] = [];
  if (!roomId) errors.push('Cadastre uma sala em Administrativo → Salas e TVs.');
  if (!form.title.trim()) errors.push('Informe a modalidade.');
  if (!form.start || !form.end || duration < 5) errors.push('O fim deve ser pelo menos 5 minutos depois do início.');
  if (duration > 240) errors.push('Duração máxima de 4 horas.');
  if (mode === 'weekly' && !form.weekdays.length) errors.push('Escolha ao menos um dia da semana.');
  if (mode === 'weekly' && form.until && form.until < form.date) errors.push('O término é anterior ao início.');

  // Conflitos da data específica: mesma sala no horário ou o mesmo professor em outra aula.
  const day = useQuery({ queryKey: timerKeys.classes(backend.kind, form.date, form.date), queryFn: () => backend.listClasses(form.date, form.date), enabled: open && mode === 'date' });
  const dateConflicts = useMemo(() => {
    if (mode !== 'date' || duration < 5) return [];
    const draft = { key: 'novo', date: form.date, startTime: form.start, durationMin: duration, roomId, coachId: form.coachId || null, status: 'scheduled' };
    const others = (day.data ?? []).map((c) => ({ ...c, key: c.id ?? `${c.slotId}:${c.date}` }));
    return findClassConflicts([draft, ...others]).filter((c) => c.keys.includes('novo')).map((c) => {
      const other = others.find((o) => c.keys.includes(o.key));
      return `${c.reason === 'sala' ? 'Sala ocupada' : 'Professor em outra aula'}: ${other?.startTime ?? ''} ${other?.title ?? ''}`;
    });
  }, [mode, day.data, form.date, form.start, form.coachId, duration, roomId]);

  const gradeConfig = { memberId: form.coachId || null, title: form.title.trim(), roomId, startDate: form.date, endDate: form.until || null, weekdays: form.weekdays, times: [form.start], durationMin: duration, capacity: null };
  const preview = useQuery({
    queryKey: ['timer', backend.kind, 'grade-preview', JSON.stringify(gradeConfig)],
    queryFn: () => backend.previewGrade(gradeConfig),
    enabled: open && mode === 'weekly' && errors.length === 0,
  });
  const weeklyConflicts = (preview.data?.conflicts ?? []).map((c) => `${c.reason === 'sala' ? 'Sala ocupada' : 'Professor em outra aula'}: ${WEEKDAY_SHORT[c.weekday]} ${c.startTime}`);
  const duplicates = preview.data?.duplicates ?? [];

  const save = useMutation({
    mutationFn: async () => {
      if (mode === 'date') {
        await backend.createClass({ date: form.date, roomId, startTime: form.start, durationMin: duration, title: form.title.trim(), coachId: form.coachId || null, programId: null });
        return 1;
      }
      const result = await backend.createGrade(gradeConfig);
      return result.created.length;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      onOpenChange(false);
    },
  });
  const conflicts = mode === 'date' ? dateConflicts : weeklyConflicts;
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto" data-testid="schedule-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CalendarPlus size={18} /> Novo horário</DialogTitle>
          <DialogDescription>Crie o horário da sala. O professor pode ficar “A definir” e ser atribuído, trocado ou retirado depois, sem recriar a aula.</DialogDescription>
        </DialogHeader>
        <div className="z3-segmented" role="tablist" aria-label="Tipo de criação">
          <button role="tab" aria-selected={mode === 'date'} onClick={() => setMode('date')} data-testid="schedule-mode-date">Data específica</button>
          <button role="tab" aria-selected={mode === 'weekly'} onClick={() => setMode('weekly')} data-testid="schedule-mode-weekly">Repetir semanalmente</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Sala">
            <select className="z3-input" value={roomId} onChange={(e) => set({ roomId: e.target.value })} data-testid="schedule-room">
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Modalidade"><input className="z3-input" maxLength={60} value={form.title} onChange={(e) => set({ title: e.target.value })} data-testid="schedule-title" /></Field>
          <Field label={mode === 'date' ? 'Data' : 'Início da repetição'}><input type="date" className="z3-input" value={form.date} onChange={(e) => set({ date: e.target.value, weekdays: mode === 'date' ? [weekdayOf(e.target.value)] : form.weekdays })} data-testid="schedule-date" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Início"><input type="time" className="z3-input" value={form.start} onChange={(e) => set({ start: e.target.value })} data-testid="schedule-start" /></Field>
            <Field label="Fim"><input type="time" className="z3-input" value={form.end} onChange={(e) => set({ end: e.target.value })} data-testid="schedule-end" /></Field>
          </div>
          <Field label="Professor (opcional)">
            <select className="z3-input" value={form.coachId} onChange={(e) => set({ coachId: e.target.value })} data-testid="schedule-coach">
              <option value="">Sem escala atribuída (definir depois)</option>
              {members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
            </select>
          </Field>
          {mode === 'weekly' ? <Field label="Término (opcional)"><input type="date" className="z3-input" value={form.until} onChange={(e) => set({ until: e.target.value })} data-testid="schedule-until" /></Field> : null}
        </div>
        {mode === 'weekly' ? (
          <div>
            <p className="mb-1 text-sm font-semibold text-[var(--z3-text-2)]">Dias da semana</p>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button key={d} type="button" className="z3-btn z3-btn-ghost z3-btn-select !min-h-9 !px-3" aria-pressed={form.weekdays.includes(d)} onClick={() => set({ weekdays: form.weekdays.includes(d) ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d] })} data-testid={`schedule-weekday-${d}`}>{WEEKDAY_SHORT[d]}</button>
              ))}
            </div>
            {preview.data && !preview.data.errors.length ? <p className="mt-2 text-xs text-[var(--z3-text-3)]">{preview.data.classCount} aula(s) {form.until ? 'no período' : 'nas próximas 12 semanas (sem data final)'}.{duplicates.length ? ` ${duplicates.length} horário(s) já existem e não serão duplicados.` : ''}</p> : null}
          </div>
        ) : null}
        {errors.length ? <ul className="list-disc pl-5 text-xs text-[var(--z3-text-3)]" data-testid="schedule-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
        {conflicts.length ? (
          <div className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-900" data-testid="schedule-conflicts">
            <p className="flex items-center gap-1 font-bold"><AlertTriangle size={14} /> Conflitos encontrados</p>
            <ul className="mt-1 list-disc pl-4">{conflicts.map((c, i) => <li key={`${c}-${i}`}>{c}</li>)}</ul>
            <p className="mt-1">Você ainda pode salvar; o conflito fica sinalizado no calendário.</p>
          </div>
        ) : null}
        <ErrorNote error={save.error ?? preview.error} />
        <div className="flex justify-end gap-2">
          <button className="z3-btn z3-btn-ghost" onClick={() => onOpenChange(false)}>Cancelar</button>
          <button className="z3-btn z3-btn-primary" disabled={errors.length > 0 || save.isPending} onClick={() => save.mutate()} data-testid="schedule-save">{mode === 'date' ? 'Criar horário' : 'Criar repetição'}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
