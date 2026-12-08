import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Users } from 'lucide-react';
import { attendanceSummary } from '@workspace/timer-engine';
import { timerKeys, useTimer } from '../context';
import { type AttendanceCurrent, type ClassItem, TimerApiError } from '../backend/types';
import { ErrorNote } from './ui';

const draftKey = (classId: string) => `z3.v16.attendance.${classId}`;
type Draft = { value: number | null; baseRev: number };

function readDraft(classId: string): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(classId));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * Ficha de presença da ocorrência (V1.6): capacidade herdada da grade, inscritos/reservas só quando
 * informados, presentes confirmados (vazio = não informado, diferente de zero) e ocupação calculada.
 * Rascunho local por aula; conflito de revisão nunca sobrescreve em silêncio.
 */
export function AttendanceCard({ cls }: { cls: ClassItem }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const classId = cls.id!;
  const [saved, setSaved] = useState<AttendanceCurrent>({ presentCount: cls.presentCount ?? null, presentByName: cls.presentByName ?? null, presentAt: cls.presentAt ?? null, attendanceRev: cls.attendanceRev ?? 0 });
  const initialDraft = readDraft(classId);
  const recovered = initialDraft !== null && initialDraft.value !== (cls.presentCount ?? null);
  const [value, setValue] = useState<number | null>(recovered ? initialDraft!.value : (cls.presentCount ?? null));
  const [draftNotice, setDraftNotice] = useState(recovered);
  const [confirmOver, setConfirmOver] = useState(false);
  const [conflict, setConflict] = useState<AttendanceCurrent | null>(null);

  const dirty = value !== saved.presentCount;
  useEffect(() => {
    if (dirty) localStorage.setItem(draftKey(classId), JSON.stringify({ value, baseRev: saved.attendanceRev } satisfies Draft));
    else localStorage.removeItem(draftKey(classId));
  }, [classId, dirty, value, saved.attendanceRev]);

  const capacity = cls.capacity ?? null;
  const summary = attendanceSummary(value, capacity);
  const over = summary.over;

  const save = useMutation({
    mutationFn: (rev: number) => backend.setAttendance(classId, { presentCount: value, expectedRev: rev }),
    onSuccess: (c) => {
      setSaved({ presentCount: c.presentCount ?? null, presentByName: c.presentByName ?? null, presentAt: c.presentAt ?? null, attendanceRev: c.attendanceRev ?? 0 });
      setConflict(null);
      setDraftNotice(false);
      setConfirmOver(false);
      localStorage.removeItem(draftKey(classId));
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'audit'] });
    },
    onError: (err) => {
      if (err instanceof TimerApiError && err.code === 'attendance_conflict') {
        setConflict((err.details as { current?: AttendanceCurrent } | undefined)?.current ?? null);
      }
    },
  });

  const step = (d: number) => setValue((v) => Math.max(0, Math.min(5000, (v ?? 0) + d)));
  const disabled = cls.status === 'cancelled';

  return (
    <div className="z3-surface space-y-3 p-4" data-testid="attendance-card">
      <p className="flex items-center gap-2 font-bold"><Users size={16} /> Presença · {cls.startTime}</p>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-xl bg-[var(--z3-surface-2)] p-2"><dt className="text-xs text-[var(--z3-text-3)]">Capacidade (grade)</dt><dd className="font-bold" data-testid="attendance-capacity">{capacity ?? 'Não informada'}</dd></div>
        {cls.enrolledCount !== null && cls.enrolledCount !== undefined ? (
          <div className="rounded-xl bg-[var(--z3-surface-2)] p-2"><dt className="text-xs text-[var(--z3-text-3)]">Inscritos/reservas</dt><dd className="font-bold">{cls.enrolledCount}</dd></div>
        ) : null}
        <div className="rounded-xl bg-[var(--z3-surface-2)] p-2"><dt className="text-xs text-[var(--z3-text-3)]">Ocupação</dt><dd className="font-bold" data-testid="attendance-pct">{summary.pct === null ? '—' : `${summary.pct.toFixed(1).replace('.', ',')}%`}</dd></div>
      </dl>

      {disabled ? <p className="text-sm text-[var(--z3-text-3)]">Aula cancelada: presença não se aplica.</p> : (
        <>
          <div className="flex items-center gap-2">
            <button type="button" className="z3-btn z3-btn-ghost !min-h-[52px] !min-w-[52px]" onClick={() => step(-1)} aria-label="Menos um presente" data-testid="attendance-minus"><Minus size={18} /></button>
            <input
              className="z3-input z3-digits !min-h-[52px] w-28 text-center text-2xl font-extrabold"
              inputMode="numeric"
              placeholder="—"
              aria-label="Presentes confirmados"
              value={value ?? ''}
              onChange={(e) => { const raw = e.target.value.replace(/\D/g, ''); setValue(raw === '' ? null : Math.min(5000, Number(raw))); }}
              data-testid="attendance-input"
            />
            <button type="button" className="z3-btn z3-btn-ghost !min-h-[52px] !min-w-[52px]" onClick={() => step(1)} aria-label="Mais um presente" data-testid="attendance-plus"><Plus size={18} /></button>
            <button type="button" className="z3-btn z3-btn-ghost !min-h-9 text-xs" onClick={() => setValue(null)} disabled={value === null} data-testid="attendance-clear">Não informado</button>
          </div>
          <p className={`text-sm font-semibold ${over ? 'text-amber-700' : ''}`} data-testid="attendance-summary">{summary.text}</p>
          {over ? (
            <label className="flex items-center gap-2 rounded-xl border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900">
              <input type="checkbox" checked={confirmOver} onChange={(e) => setConfirmOver(e.target.checked)} data-testid="attendance-confirm-over" />
              Presentes acima da capacidade ({capacity}). Confirmo o número.
            </label>
          ) : null}
          {draftNotice ? <p className="rounded-xl bg-[var(--z3-select-soft)] p-2 text-xs" data-testid="attendance-draft">Rascunho recuperado deste aparelho (ainda não salvo).</p> : null}
          {conflict ? (
            <div className="rounded-xl border border-red-300 bg-red-50 p-2 text-sm text-red-900" data-testid="attendance-conflict">
              <p>{conflict.presentByName ?? 'Outra pessoa'} registrou <b>{conflict.presentCount ?? 'não informado'}</b>{conflict.presentAt ? ` às ${fmtTime(conflict.presentAt)}` : ''}. Nada foi sobrescrito.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="z3-btn z3-btn-ghost !min-h-9" onClick={() => { setSaved(conflict); setValue(conflict.presentCount); setConflict(null); }}>Usar o valor atual</button>
                <button type="button" className="z3-btn z3-btn-dark !min-h-9" onClick={() => save.mutate(conflict.attendanceRev)} data-testid="attendance-overwrite">Substituir por {value ?? 'não informado'}</button>
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="z3-btn z3-btn-primary !min-h-[48px]" disabled={!dirty || save.isPending || (over && !confirmOver)} onClick={() => save.mutate(saved.attendanceRev)} data-testid="attendance-save">Salvar presença</button>
            {saved.presentAt ? <span className="text-xs text-[var(--z3-text-3)]">Último registro: {saved.presentByName ?? 'Profissional'} · {fmtTime(saved.presentAt)}</span> : <span className="text-xs text-[var(--z3-text-3)]">Ainda não registrada.</span>}
          </div>
          {save.error && !(save.error instanceof TimerApiError && save.error.code === 'attendance_conflict') ? <ErrorNote error={save.error} /> : null}
        </>
      )}
    </div>
  );
}
