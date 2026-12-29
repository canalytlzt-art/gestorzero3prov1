import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Clock3, Copy, Dumbbell, Pencil, Plus, Save, Send, Trash2, X } from 'lucide-react';
import { blockSchema, emptyProgramContent, type Block, type BlockCategory, type TimerConfig } from '@workspace/timer-engine';
import { timerKeys, useTimer } from '../context';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field } from './ui';
import type { Template } from '../backend/types';

/**
 * Treinos de aluno (29/12/2026): criação rápida, separada do editor de aulas. O treino fica na biblioteca
 * geral com a categoria "Treino de aluno" (mesmo cadastro, sem tabela nova) e pode ser enviado a alunos ou grupos.
 */
export const STUDENT_WORKOUT_CATEGORY = 'Treino de aluno';
export const isStudentWorkout = (t: Pick<Template, 'category' | 'kind'>) => t.kind === 'workout' && t.category === STUDENT_WORKOUT_CATEGORY;

const KINDS: Array<{ value: BlockCategory; label: string }> = [
  { value: 'aquecimento', label: 'Aquecimento' },
  { value: 'mobilidade', label: 'Mobilidade' },
  { value: 'forca', label: 'Força' },
  { value: 'wod', label: 'WOD / Condicionamento' },
  { value: 'core', label: 'Core' },
  { value: 'acessorios', label: 'Acessórios' },
  { value: 'volta_calma', label: 'Volta à calma' },
  { value: 'descanso', label: 'Descanso' },
];
type Format = 'none' | 'countdown' | 'amrap' | 'for_time' | 'emom';
const FORMATS: Array<{ value: Format; label: string }> = [
  { value: 'none', label: 'Livre (sem cronômetro)' },
  { value: 'countdown', label: 'Tempo (regressivo)' },
  { value: 'amrap', label: 'AMRAP' },
  { value: 'for_time', label: 'For Time (tempo limite)' },
  { value: 'emom', label: 'EMOM (a cada minuto)' },
];

interface Step {
  key: string;
  category: BlockCategory;
  name: string;
  format: Format;
  minutes: number;
  text: string;
  /** Etapa feita no editor completo: mantém o cronômetro original. */
  original?: Block;
}

const uid = () => crypto.randomUUID();
const minutesOf = (t: TimerConfig, planned: number | null): number => {
  const sec = 'durationSec' in t && t.durationSec ? t.durationSec : 'capSec' in t && t.capSec ? t.capSec : 'totalSec' in t && t.totalSec ? t.totalSec : t.format === 'emom' ? t.intervalSec * t.intervals : planned ?? 0;
  return Math.round(sec / 60);
};
const formatOf = (t: TimerConfig): Format | null => (['none', 'countdown', 'amrap', 'for_time', 'emom'].includes(t.format) ? (t.format as Format) : null);

function timerFor(format: Format, minutes: number): TimerConfig {
  const sec = Math.max(1, minutes) * 60;
  switch (format) {
    case 'none':
      return { format };
    case 'countdown':
      return { format, durationSec: sec };
    case 'amrap':
      return { format, durationSec: sec };
    case 'for_time':
      return { format, capSec: sec };
    case 'emom':
      return { format, intervalSec: 60, intervals: Math.max(1, minutes), labels: [], sequence: [{ name: '', instruction: '', kind: 'work', durationSec: 60 }], endMode: 'total', totalSec: sec, rounds: null, restAfterLast: false } as TimerConfig;
  }
}

function toBlock(s: Step): Block {
  if (s.original && formatOf(s.original.timer) === null) return { ...s.original, category: s.category, name: s.name, description: s.text };
  return blockSchema.parse({
    ...(s.original ?? {}),
    id: s.original?.id ?? uid(),
    category: s.category,
    name: s.name.trim(),
    description: s.text.trim(),
    descriptionMode: 'full',
    timer: timerFor(s.format, s.minutes),
    plannedSec: s.format === 'none' ? Math.max(0, s.minutes) * 60 : null,
    loadSequence: [],
  });
}

function fromBlock(b: Block): Step {
  return { key: b.id, category: b.category, name: b.name, format: formatOf(b.timer) ?? 'none', minutes: minutesOf(b.timer, b.plannedSec), text: b.description, original: b };
}

const blankStep = (category: BlockCategory, name: string, format: Format, minutes: number): Step => ({ key: uid(), category, name, format, minutes, text: '' });
const STARTER: Step[] = [blankStep('aquecimento', 'Aquecimento', 'none', 10), blankStep('wod', 'Parte principal', 'amrap', 20), blankStep('volta_calma', 'Volta à calma', 'none', 5)];

export function StudentWorkoutLibrary({ onSend }: { onSend: (templateId: string) => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const templates = useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates() });
  const mine = useMemo(() => (templates.data ?? []).filter(isStudentWorkout).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [templates.data]);
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.templates(backend.kind) });
  const remove = useMutation({ mutationFn: (id: string) => backend.deleteTemplate(id), onSuccess: invalidate });
  const duplicate = useMutation({
    mutationFn: (t: Template) => backend.saveTemplate({ name: `${t.name} (cópia)`.slice(0, 80), category: STUDENT_WORKOUT_CATEGORY, description: t.description, content: { ...t.content, blocks: t.content.blocks.map((b) => ({ ...b, id: uid() })) }, favorite: false, kind: 'workout' }),
    onSuccess: invalidate,
  });

  if (editing) return <StudentWorkoutEditor template={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { void invalidate(); setEditing(null); }} />;

  return (
    <div className="space-y-3" data-testid="student-workout-library">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--z3-text-2)]">Monte o treino do aluno por etapas, com tempo e exercícios. Ele fica salvo na biblioteca como <b>Treino de aluno</b> e você envia quando quiser.</p>
        <button className="z3-btn z3-btn-primary" onClick={() => setEditing('new')} data-testid="button-new-student-workout"><Plus size={15} /> Novo treino de aluno</button>
      </div>
      <ErrorNote error={templates.error ?? remove.error ?? duplicate.error} />
      {templates.isLoading ? <div className="skeleton h-20 rounded-xl" /> : null}
      {!templates.isLoading && mine.length === 0 ? <EmptyState icon={<Dumbbell size={20} />} title="Nenhum treino de aluno ainda">Crie o primeiro: aquecimento, parte principal e volta à calma já vêm prontos para ajustar.</EmptyState> : null}
      <div className="grid gap-3 md:grid-cols-2" data-testid="student-workout-list">
        {mine.map((t) => {
          const total = t.content.blocks.reduce((sum, b) => sum + minutesOf(b.timer, b.plannedSec), 0);
          return (
            <Card key={t.id} className="!p-3" data-testid="student-workout-card">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]"><Dumbbell size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold">{t.name}</p>
                  <p className="text-xs text-[var(--z3-text-3)]">{t.content.blocks.length} etapa(s) · <Clock3 size={11} className="inline" /> ~{total} min</p>
                  {t.description ? <p className="mt-1 line-clamp-2 text-xs text-[var(--z3-text-2)]">{t.description}</p> : null}
                  <p className="mt-1 truncate text-[11px] text-[var(--z3-text-3)]">{t.content.blocks.map((b) => b.name || KINDS.find((k) => k.value === b.category)?.label || 'Etapa').join(' → ')}</p>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className="z3-btn z3-btn-primary !min-h-8 !text-xs" onClick={() => onSend(t.id)} data-testid="button-send-student-workout"><Send size={13} /> Enviar</button>
                <button className="z3-btn z3-btn-ghost !min-h-8 !text-xs" onClick={() => setEditing(t)} data-testid="button-edit-student-workout"><Pencil size={13} /> Editar</button>
                <button className="z3-btn z3-btn-ghost !min-h-8 !text-xs" disabled={duplicate.isPending} onClick={() => duplicate.mutate(t)} data-testid="button-duplicate-student-workout"><Copy size={13} /> Duplicar</button>
                <ConfirmButton className="z3-btn z3-btn-ghost !min-h-8 !text-xs" confirmLabel="Excluir da biblioteca" onConfirm={() => remove.mutate(t.id)} testId="button-delete-student-workout"><Trash2 size={13} /> Excluir</ConfirmButton>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function StudentWorkoutEditor({ template, onClose, onSaved }: { template: Template | null; onClose: () => void; onSaved: () => void }) {
  const { backend } = useTimer();
  const [name, setName] = useState(template?.name ?? '');
  const [goal, setGoal] = useState(template?.description ?? '');
  const [steps, setSteps] = useState<Step[]>(() => (template ? template.content.blocks.map(fromBlock) : STARTER.map((s) => ({ ...s, key: uid() }))));
  const total = steps.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
  const patch = (key: string, p: Partial<Step>) => setSteps((list) => list.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => setSteps((list) => { const next = [...list]; const j = i + d; if (j < 0 || j >= next.length) return list; [next[i], next[j]] = [next[j], next[i]]; return next; });
  const save = useMutation({
    mutationFn: () => {
      const content = { ...(template?.content ?? emptyProgramContent()), blocks: steps.map(toBlock), classDurationMin: Math.min(240, Math.max(5, total || 60)) };
      return backend.saveTemplate({ ...(template ? { id: template.id } : {}), name: name.trim(), category: STUDENT_WORKOUT_CATEGORY, description: goal.trim(), content, favorite: template?.favorite ?? false, kind: 'workout' });
    },
    onSuccess: onSaved,
  });
  const missing = !name.trim() ? 'Dê um nome ao treino.' : steps.length === 0 ? 'Adicione ao menos uma etapa.' : null;

  return (
    <Card data-testid="student-workout-editor">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="font-extrabold">{template ? 'Editar treino de aluno' : 'Novo treino de aluno'}</p>
        <button className="grid h-9 w-9 place-items-center rounded-xl hover:bg-[var(--z3-surface-2)]" onClick={onClose} aria-label="Fechar sem salvar"><X size={17} /></button>
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Field label="Nome do treino"><input className="z3-input" value={name} maxLength={80} placeholder="Ex.: Treino A · Força e condicionamento" onChange={(e) => setName(e.target.value)} data-testid="student-workout-name" /></Field>
        <Field label="Objetivo / observações (opcional)"><input className="z3-input" value={goal} maxLength={300} placeholder="Ex.: fazer 3x na semana, descanso de 1 dia" onChange={(e) => setGoal(e.target.value)} data-testid="student-workout-goal" /></Field>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-sm font-bold" data-testid="student-workout-total"><Clock3 size={15} /> Duração total: ~{total} min · {steps.length} etapa(s)</p>
      <ol className="mt-2 space-y-2" data-testid="student-workout-steps">
        {steps.map((s, i) => {
          const advanced = s.original && formatOf(s.original.timer) === null;
          return (
            <li key={s.key} className="rounded-2xl border border-[var(--z3-border)] p-3" data-testid="student-workout-step">
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--z3-graphite)] text-xs font-extrabold text-white">{i + 1}</span>
                <input className="z3-input min-w-0 flex-1 !min-h-9" value={s.name} maxLength={80} placeholder="Nome da etapa" onChange={(e) => patch(s.key, { name: e.target.value })} aria-label={`Nome da etapa ${i + 1}`} data-testid={`step-name-${i}`} />
                <span className="flex gap-1">
                  <button type="button" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-[var(--z3-surface-2)] disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir etapa"><ArrowUp size={14} /></button>
                  <button type="button" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-[var(--z3-surface-2)] disabled:opacity-30" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Descer etapa"><ArrowDown size={14} /></button>
                  <button type="button" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-red-50" onClick={() => setSteps(steps.filter((x) => x.key !== s.key))} aria-label={`Remover etapa ${i + 1}`} data-testid={`step-remove-${i}`}><Trash2 size={14} /></button>
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem]">
                <select className="z3-input !min-h-9" value={s.category} onChange={(e) => patch(s.key, { category: e.target.value as BlockCategory })} aria-label="Tipo da etapa" data-testid={`step-kind-${i}`}>
                  {KINDS.some((k) => k.value === s.category) ? null : <option value={s.category}>{s.category}</option>}
                  {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
                {advanced ? <p className="self-center text-xs text-[var(--z3-text-3)]">Formato feito no editor completo (mantido)</p> : (
                  <select className="z3-input !min-h-9" value={s.format} onChange={(e) => patch(s.key, { format: e.target.value as Format })} aria-label="Formato" data-testid={`step-format-${i}`}>
                    {FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                )}
                <label className="col-span-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--z3-text-2)] sm:col-span-1">
                  <input type="number" className="z3-input !min-h-9 w-20" min={0} max={240} value={s.minutes} disabled={!!advanced} onChange={(e) => patch(s.key, { minutes: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })} aria-label={`Duração da etapa ${i + 1} em minutos`} data-testid={`step-minutes-${i}`} /> min
                </label>
              </div>
              <textarea className="z3-input mt-2 min-h-20" value={s.text} maxLength={2000} placeholder={'Exercícios, um por linha. Ex.:\n10 burpees\n15 air squats\n200 m corrida'} onChange={(e) => patch(s.key, { text: e.target.value })} aria-label={`Exercícios da etapa ${i + 1}`} data-testid={`step-text-${i}`} />
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="student-workout-add">
        <button type="button" className="z3-chip" onClick={() => setSteps([...steps, blankStep('aquecimento', 'Aquecimento', 'none', 10)])}><Plus size={12} /> Aquecimento</button>
        <button type="button" className="z3-chip" onClick={() => setSteps([...steps, blankStep('forca', 'Força', 'none', 15)])}><Plus size={12} /> Força</button>
        <button type="button" className="z3-chip" onClick={() => setSteps([...steps, blankStep('wod', 'WOD', 'amrap', 15)])} data-testid="add-step-wod"><Plus size={12} /> WOD</button>
        <button type="button" className="z3-chip" onClick={() => setSteps([...steps, blankStep('core', 'Core', 'countdown', 5)])}><Plus size={12} /> Core</button>
        <button type="button" className="z3-chip" onClick={() => setSteps([...steps, blankStep('volta_calma', 'Volta à calma', 'none', 5)])}><Plus size={12} /> Volta à calma</button>
      </div>
      <ErrorNote error={save.error} />
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button className="z3-btn z3-btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="z3-btn z3-btn-primary" disabled={!!missing || save.isPending} onClick={() => save.mutate()} data-testid="button-save-student-workout"><Save size={15} /> {missing ?? 'Salvar na biblioteca'}</button>
      </div>
    </Card>
  );
}
