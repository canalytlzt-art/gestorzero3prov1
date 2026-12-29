import { useId, useState } from 'react';
import {
  BLOCK_CATEGORIES,
  CATEGORY_LABELS,
  FORMAT_LABELS,
  MOVEMENTS,
  TIMER_FORMATS,
  type Block,
  type BlockCategory,
  type ProgramContent,
  type TimerConfig,
  type TimerFormat,
  blockSchema,
  categoryLabel,
  estimateProgramSec,
  stepTitle,
  findMovement,
  formatClock,
  parseWodText,
  tabataTotalSec,
  formatLoadSequence,
  parseLoadSequence,
} from '@workspace/timer-engine';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, FileText, Plus, Trash2, Wand2 } from 'lucide-react';
import { ConfirmButton, Field, formatDuration } from './ui';
import { timerSummary } from './block-view';
import { StaffInfoEditor } from './staff-info';
import { SequenceEditor, legacyToSequence } from './sequence-editor';

const newId = () => crypto.randomUUID();

export function defaultTimer(format: TimerFormat): TimerConfig {
  switch (format) {
    case 'none':
      return { format };
    case 'amrap':
      return { format, durationSec: 12 * 60 };
    case 'countdown':
      return { format, durationSec: 5 * 60 };
    case 'for_time':
      return { format, capSec: 15 * 60 };
    case 'rounds_for_time':
      return { format, rounds: 5, capSec: 20 * 60 };
    case 'stopwatch':
      return { format, capSec: null };
    case 'emom':
      // V1.6: EMOM nasce em sequência (A, B…) encerrada pela duração total.
      return { format, intervalSec: 60, intervals: 10, labels: [], sequence: [{ name: '', instruction: '', kind: 'work', durationSec: 60 }, { name: '', instruction: '', kind: 'work', durationSec: 60 }], endMode: 'total', totalSec: 10 * 60, rounds: null, restAfterLast: false };
    case 'tabata':
      return { format, workSec: 20, restSec: 10, rounds: 8, lastRest: false };
    case 'intervals':
      return { format, repeat: 5, steps: [{ label: 'Trabalho', kind: 'work', durationSec: 40 }, { label: 'Descanso', kind: 'rest', durationSec: 20 }] };
    case 'strength':
      return { format, sets: 5, restSec: 120, workSec: null };
  }
}

export function newBlock(category: BlockCategory = 'wod', format: TimerFormat = 'amrap'): Block {
  return blockSchema.parse({ id: newId(), category, timer: defaultTimer(format) });
}

function NumberInput({ value, onChange, min = 0, max, label, suffix, testId }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string; suffix?: string; testId?: string }) {
  return (
    <Field label={label}>
      <span className="flex items-center gap-2">
        <input type="number" inputMode="numeric" className="z3-input" value={value} min={min} max={max} onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))} data-testid={testId} />
        {suffix ? <span className="text-xs font-semibold text-[var(--z3-text-3)]">{suffix}</span> : null}
      </span>
    </Field>
  );
}

/** Minutos + segundos (ajuste rápido de tempo). */
function DurationInput({ label, sec, onChange, allowNull, testId }: { label: string; sec: number | null; onChange: (v: number | null) => void; allowNull?: boolean; testId?: string }) {
  const enabled = sec !== null;
  const m = Math.floor((sec ?? 0) / 60);
  const s = (sec ?? 0) % 60;
  return (
    <Field label={label}>
      <span className="flex flex-wrap items-center gap-2">
        {allowNull ? (
          <label className="flex items-center gap-1 text-xs font-semibold text-[var(--z3-text-2)]">
            <input type="checkbox" checked={enabled} onChange={(e) => onChange(e.target.checked ? 600 : null)} /> definir
          </label>
        ) : null}
        <input aria-label={`${label} minutos`} type="number" min={0} max={240} className="z3-input w-20" disabled={!enabled} value={m} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0) * 60 + s)} data-testid={testId ? `${testId}-min` : undefined} />
        <span className="text-xs">min</span>
        <input aria-label={`${label} segundos`} type="number" min={0} max={59} className="z3-input w-20" disabled={!enabled} value={s} onChange={(e) => onChange(m * 60 + Math.min(59, Math.max(0, Number(e.target.value) || 0)))} data-testid={testId ? `${testId}-sec` : undefined} />
        <span className="text-xs">s</span>
      </span>
    </Field>
  );
}

export function TimerConfigEditor({ timer, onChange }: { timer: TimerConfig; onChange: (t: TimerConfig) => void }) {
  const set = (patch: Partial<TimerConfig>) => onChange({ ...timer, ...patch } as TimerConfig);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Formato">
        <select className="z3-input" value={timer.format} onChange={(e) => onChange(defaultTimer(e.target.value as TimerFormat))} data-testid="select-timer-format">
          {TIMER_FORMATS.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
        </select>
      </Field>
      {timer.format === 'amrap' || timer.format === 'countdown' ? <DurationInput label="Duração" sec={timer.durationSec} onChange={(v) => set({ durationSec: Math.max(1, v ?? 1) } as Partial<TimerConfig>)} testId="duration" /> : null}
      {timer.format === 'for_time' || timer.format === 'stopwatch' || timer.format === 'rounds_for_time' ? <DurationInput label="Time cap" sec={timer.capSec} allowNull onChange={(v) => set({ capSec: v === null ? null : Math.max(1, v) } as Partial<TimerConfig>)} /> : null}
      {timer.format === 'rounds_for_time' ? <NumberInput label="Rounds" value={timer.rounds} min={1} max={100} onChange={(v) => set({ rounds: Math.max(1, v) } as Partial<TimerConfig>)} /> : null}
      {timer.format === 'emom' && timer.sequence.length && timer.endMode !== 'intervals' ? (
        <SequenceEditor timer={timer} onChange={(t) => onChange(t)} />
      ) : null}
      {timer.format === 'emom' && !(timer.sequence.length && timer.endMode !== 'intervals') ? (
        <>
          <div className="sm:col-span-2 lg:col-span-3"><button type="button" className="z3-btn z3-btn-ghost" onClick={() => onChange(legacyToSequence(timer))} data-testid="emom-to-sequence">Montar sequência A, B, C…</button></div>
          <DurationInput label="Intervalo (EMOM = 1 min, E2MOM = 2 min…)" sec={timer.intervalSec} onChange={(v) => set({ intervalSec: Math.max(1, v ?? 60) } as Partial<TimerConfig>)} />
          <NumberInput label="Quantidade de intervalos" value={timer.intervals} min={1} max={120} onChange={(v) => set({ intervals: Math.max(1, v) } as Partial<TimerConfig>)} />
          <Field label="Movimentos alternados (um por linha)" hint="Minuto 1 usa a 1ª linha, minuto 2 a 2ª…">
            <textarea className="z3-input min-h-[84px]" value={timer.labels.join('\n')} onChange={(e) => set({ labels: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 20) } as Partial<TimerConfig>)} />
          </Field>
        </>
      ) : null}
      {timer.format === 'tabata' ? (
        <>
          <NumberInput label="Trabalho" suffix="s" value={timer.workSec} min={1} onChange={(v) => set({ workSec: Math.max(1, v) } as Partial<TimerConfig>)} />
          <NumberInput label="Descanso" suffix="s" value={timer.restSec} min={0} onChange={(v) => set({ restSec: v } as Partial<TimerConfig>)} />
          <NumberInput label="Rounds" value={timer.rounds} min={1} max={100} onChange={(v) => set({ rounds: Math.max(1, v) } as Partial<TimerConfig>)} />
          <Field label="Último descanso" hint={`Total: ${formatClock(tabataTotalSec(timer.workSec, timer.restSec, timer.rounds, timer.lastRest) * 1000)}`}>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={timer.lastRest} onChange={(e) => set({ lastRest: e.target.checked } as Partial<TimerConfig>)} data-testid="tabata-last-rest" /> Incluir descanso após a última rodada</label>
          </Field>
        </>
      ) : null}
      {timer.format === 'strength' ? (
        <>
          <NumberInput label="Séries" value={timer.sets} min={1} max={30} onChange={(v) => set({ sets: Math.max(1, v) } as Partial<TimerConfig>)} />
          <DurationInput label="Descanso entre séries" sec={timer.restSec} onChange={(v) => set({ restSec: v ?? 0 } as Partial<TimerConfig>)} />
          <DurationInput label="Tempo de execução (opcional)" sec={timer.workSec} allowNull onChange={(v) => set({ workSec: v === null ? null : Math.max(1, v) } as Partial<TimerConfig>)} />
        </>
      ) : null}
      {timer.format === 'intervals' ? (
        <div className="sm:col-span-2 lg:col-span-3">
          <NumberInput label="Repetições da sequência" value={timer.repeat} min={1} max={100} onChange={(v) => set({ repeat: Math.max(1, v) } as Partial<TimerConfig>)} />
          <div className="mt-2 space-y-2">
            {timer.steps.map((step, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <input className="z3-input w-40" aria-label="Rótulo" value={step.label} onChange={(e) => set({ steps: timer.steps.map((s, j) => (j === i ? { ...s, label: e.target.value } : s)) } as Partial<TimerConfig>)} />
                <select className="z3-input w-32" aria-label="Tipo" value={step.kind} onChange={(e) => set({ steps: timer.steps.map((s, j) => (j === i ? { ...s, kind: e.target.value as 'work' | 'rest' } : s)) } as Partial<TimerConfig>)}>
                  <option value="work">Trabalho</option>
                  <option value="rest">Descanso</option>
                </select>
                <input type="number" min={1} className="z3-input w-24" aria-label="Segundos" value={step.durationSec} onChange={(e) => set({ steps: timer.steps.map((s, j) => (j === i ? { ...s, durationSec: Math.max(1, Number(e.target.value) || 1) } : s)) } as Partial<TimerConfig>)} />
                <button type="button" className="z3-btn z3-btn-ghost" disabled={timer.steps.length <= 1} onClick={() => set({ steps: timer.steps.filter((_, j) => j !== i) } as Partial<TimerConfig>)} aria-label="Remover etapa"><Trash2 size={15} /></button>
              </div>
            ))}
            <button type="button" className="z3-btn z3-btn-ghost" disabled={timer.steps.length >= 20} onClick={() => set({ steps: [...timer.steps, { label: '', kind: 'work', durationSec: 30 }] } as Partial<TimerConfig>)}><Plus size={15} /> Etapa</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MovementsEditor({ block, onChange, listId }: { block: Block; onChange: (b: Block) => void; listId: string }) {
  const update = (index: number, patch: Partial<Block['movements'][number]>) =>
    onChange({ ...block, movements: block.movements.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  return (
    <div className="space-y-2">
      {block.movements.map((m, i) => (
        <div key={m.id} className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--z3-border)] p-2 sm:grid-cols-[1fr_2fr_1.3fr_1fr_auto]">
          <input className="z3-input" placeholder="Reps/qtd" aria-label="Repetições" value={m.reps || m.calories || m.distance} onChange={(e) => update(i, m.calories ? { calories: e.target.value } : m.distance ? { distance: e.target.value } : { reps: e.target.value })} />
          <input
            className="z3-input"
            placeholder="Movimento (aceita nome personalizado)"
            aria-label="Movimento"
            list={listId}
            value={m.name}
            onChange={(e) => update(i, { name: e.target.value, movementId: findMovement(e.target.value)?.id ?? null })}
            data-testid="input-movement"
          />
          <input className="z3-input" placeholder="Carga (ex.: 43/30 kg)" aria-label="Carga" value={m.load} onChange={(e) => update(i, { load: e.target.value })} />
          <select className="z3-input" aria-label="Unidade" value={m.calories ? 'cal' : m.distance ? 'm' : 'reps'} onChange={(e) => {
            const qty = m.reps || m.calories || m.distance;
            update(i, e.target.value === 'cal' ? { calories: qty, reps: '', distance: '', unit: 'cal' } : e.target.value === 'm' ? { distance: qty, reps: '', calories: '', unit: 'm' } : { reps: qty, calories: '', distance: '', unit: '' });
          }}>
            <option value="reps">reps</option>
            <option value="cal">cal</option>
            <option value="m">distância</option>
          </select>
          <button type="button" className="z3-btn z3-btn-ghost" aria-label="Remover movimento" onClick={() => onChange({ ...block, movements: block.movements.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
        </div>
      ))}
      <button type="button" className="z3-btn z3-btn-ghost" disabled={block.movements.length >= 40} onClick={() => onChange({ ...block, movements: [...block.movements, { id: newId(), name: '', movementId: null, reps: '', load: '', percent: '', distance: '', calories: '', unit: '', notes: '' }] })} data-testid="button-add-movement">
        <Plus size={15} /> Movimento
      </button>
    </div>
  );
}

function BlockEditorCard({ block, index, total, expanded, onToggle, onChange, onMove, onDuplicate, onRemove, listId, lockTiming }: {
  block: Block; index: number; total: number; expanded: boolean; onToggle: () => void; onChange: (b: Block) => void; onMove: (dir: -1 | 1) => void; onDuplicate: () => void; onRemove: () => void; listId: string; lockTiming?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)]" data-testid="block-editor-card">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expanded}>
          {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          <span className="z3-digits text-xl font-extrabold text-[var(--z3-cyan-ink)]">{String(index + 1).padStart(2, '0')}</span>
          <span className="z3-chip">{categoryLabel(block)}</span>
          <span className="truncate font-bold">{block.name || 'Sem nome'}</span>
          <span className="hidden truncate text-xs text-[var(--z3-text-3)] sm:inline">· {timerSummary(block)}</span>
        </button>
        <div className="flex items-center gap-1">
          <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Mover para cima"><ArrowUp size={15} /></button>
          <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" disabled={index === total - 1} onClick={() => onMove(1)} aria-label="Mover para baixo"><ArrowDown size={15} /></button>
          <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" onClick={onDuplicate} aria-label="Duplicar bloco"><Copy size={15} /></button>
          <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" confirmLabel="Remover" onConfirm={onRemove}><Trash2 size={15} /></ConfirmButton>
        </div>
      </div>
      {expanded ? <BlockDetails block={block} onChange={onChange} listId={listId} lockTiming={lockTiming} /> : null}
    </div>
  );
}

/**
 * Detalhes completos de uma etapa (reutilizado pelo planejador da aula), na ordem da montagem:
 * Tipo e Título → Descrição para a TV → Observações do Coach (internas) → Formato e tempo → extras.
 */
export function BlockDetails({ block, onChange, listId, lockTiming, customCategories = [] }: { block: Block; onChange: (b: Block) => void; listId: string; lockTiming?: boolean; customCategories?: string[] }) {
  return (
      <div className="space-y-4 border-t border-[var(--z3-border)] p-4" data-testid="block-details">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Tipo" hint="Aquecimento, Técnica, WOD… (o formato do cronômetro é escolhido abaixo).">
            <select className="z3-input" value={block.category} onChange={(e) => onChange({ ...block, category: e.target.value as BlockCategory })} data-testid="select-category">
              {BLOCK_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </Field>
          {block.category === 'personalizada' ? (
            <Field label="Nome do tipo" hint="Tipos salvos aparecem como sugestão.">
              <input className="z3-input" list={`${listId}-cats`} value={block.customCategory} maxLength={40} onChange={(e) => onChange({ ...block, customCategory: e.target.value })} data-testid="input-custom-category" />
              <datalist id={`${listId}-cats`}>{customCategories.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          ) : null}
          <Field label="Título" hint={`Na TV: ${stepTitle(block)}`}><input className="z3-input" value={block.name} maxLength={80} placeholder="Ex.: Power Snatch" onChange={(e) => onChange({ ...block, name: e.target.value })} data-testid="input-block-name" /></Field>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[var(--z3-text-2)]">Descrição para a TV</span>
            <div className="z3-segmented" role="radiogroup" aria-label="Tipo de descrição">
              <button type="button" role="radio" aria-checked={block.descriptionMode !== 'full'} onClick={() => onChange({ ...block, descriptionMode: 'short' })} data-testid="description-short">Curta</button>
              <button type="button" role="radio" aria-checked={block.descriptionMode === 'full'} onClick={() => onChange({ ...block, descriptionMode: 'full' })} data-testid="description-full">Completa</button>
            </div>
          </div>
          <textarea className={`z3-input ${block.descriptionMode === 'full' ? 'min-h-[180px]' : 'min-h-[96px]'}`} value={block.description} maxLength={4000} placeholder={'Ex.: 5 x 2 Power Snatch @ 70%\nFoco na extensão completa do quadril'} onChange={(e) => onChange({ ...block, description: e.target.value })} data-testid="input-block-description" />
          <p className="text-xs text-[var(--z3-text-3)]">{block.descriptionMode === 'full' ? 'Completa: texto longo em várias linhas; na TV quebra linha ou pagina sem cobrir o relógio.' : 'Curta: destaque grande na TV.'} A descrição não altera a contagem.</p>
        </div>
        <Field label="Observações do Coach (internas)" hint="Só a equipe vê; nunca aparecem na TV.">
          <textarea className="z3-input min-h-[64px] border-dashed" value={block.coachNotes} placeholder="Ex.: corrigir pegada e posição de recepção" onChange={(e) => onChange({ ...block, coachNotes: e.target.value })} data-testid="input-coach-notes" />
        </Field>
        <div className="space-y-3 rounded-2xl border border-[var(--z3-border)] p-3">
          <p className="text-sm font-semibold text-[var(--z3-text-2)]">Formato e tempo</p>
          {lockTiming ? (
            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Esta etapa já começou: o tempo não pode ser reconfigurado. Use os botões de +/− tempo na Central de Comando.</p>
          ) : (
            <TimerConfigEditor timer={block.timer} onChange={(timer) => onChange({ ...block, timer })} />
          )}
          {block.timer.format === 'none' ? <p className="text-xs text-[var(--z3-text-3)]">Etapa livre: sem cronômetro; a TV mostra o relógio de Brasília.</p> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Preparação (s)" hint={block.category === 'descanso' ? 'Descanso não tem preparação automática; preencha só se quiser.' : 'Contagem "Começa em" antes da etapa. Vazio = padrão da aula (10 s).'}>
              <input type="number" min={0} max={120} className="z3-input" value={block.prepSec ?? ''} placeholder={block.category === 'descanso' ? 'sem preparação' : 'padrão'} onChange={(e) => onChange({ ...block, prepSec: e.target.value === '' ? null : Math.min(120, Math.max(0, Number(e.target.value))) })} data-testid="input-prep-sec" />
            </Field>
            <Field label="Ao terminar a etapa">
              <select className="z3-input" value={block.transition} onChange={(e) => onChange({ ...block, transition: e.target.value as Block['transition'] })}>
                <option value="confirm">Avisar e aguardar confirmação</option>
                <option value="manual">Aguardar o coach (sem aviso)</option>
                <option value="auto">Seguir automaticamente</option>
              </select>
            </Field>
            <Field label="Aviso antecipado (s)" hint="Contagem antes da troca de etapa (0 = sem aviso).">
              <input type="number" min={0} max={120} className="z3-input" value={block.warnBeforeSec} onChange={(e) => onChange({ ...block, warnBeforeSec: Math.min(120, Math.max(0, Number(e.target.value) || 0)) })} data-testid="input-warn-before" />
            </Field>
            <fieldset className="flex flex-wrap gap-3 text-xs font-semibold text-[var(--z3-text-2)]">
              <legend className="mb-1 text-sm">Alertas</legend>
              {(['countdown', 'halfway', 'lastMinute', 'last10'] as const).map((key) => (
                <label key={key} className="flex items-center gap-1">
                  <input type="checkbox" checked={block.alerts[key]} onChange={(e) => onChange({ ...block, alerts: { ...block.alerts, [key]: e.target.checked } })} />
                  {{ countdown: '3-2-1', halfway: 'Metade', lastMinute: 'Último minuto', last10: 'Últimos 10 s' }[key]}
                </label>
              ))}
            </fieldset>
          </div>
        </div>
        <details className="rounded-2xl border border-[var(--z3-border)] p-3">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--z3-text-2)]">Mais opções: movimentos, versões e informações ao profissional</summary>
          <div className="mt-3 space-y-4">
            <div>
              <p className="mb-2 text-sm font-semibold text-[var(--z3-text-2)]">Movimentos estruturados</p>
              <MovementsEditor block={block} onChange={onChange} listId={listId} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {(['rx', 'scaled', 'beginner'] as const).map((v) => (
                <Field key={v} label={{ rx: 'Versão RX', scaled: 'Versão Scaled', beginner: 'Versão iniciante' }[v]}>
                  <textarea className="z3-input min-h-[64px]" value={block.variants[v]} onChange={(e) => onChange({ ...block, variants: { ...block.variants, [v]: e.target.value } })} />
                </Field>
              ))}
            </div>
            <LoadSequenceField block={block} onChange={onChange} />
            <StaffInfoEditor value={block.staffInfo} onChange={(staffInfo) => onChange({ ...block, staffInfo })} title="Informações ao profissional desta etapa" />
          </div>
        </details>
      </div>
  );
}

export function WodImport({ onApply }: { onApply: (blocks: Block[]) => void }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<ReturnType<typeof parseWodText> | null>(null);
  return (
    <div className="rounded-2xl border border-dashed border-[var(--z3-cyan-strong)] bg-[var(--z3-cyan-soft)] p-4">
      <p className="flex items-center gap-2 text-sm font-bold"><Wand2 size={16} /> Colar WOD em texto</p>
      <p className="mt-1 text-xs text-[var(--z3-text-2)]">O texto vira blocos editáveis. Nada é inventado: tempos, cargas e movimentos só são preenchidos quando aparecem no texto, e as interpretações ficam listadas para revisão.</p>
      <textarea className="z3-input mt-3 min-h-[120px] font-mono text-xs" value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} placeholder={'Aquecimento\n3 rounds\n200 m Run\n\nWOD: AMRAP 12\n10 Thrusters (43/30 kg)\n12 C2B'} data-testid="input-wod-text" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="z3-btn z3-btn-dark" disabled={!text.trim()} onClick={() => setResult(parseWodText(text, newId))} data-testid="button-parse-wod"><FileText size={15} /> Interpretar</button>
        {result ? <button type="button" className="z3-btn z3-btn-primary" disabled={!result.blocks.length} onClick={() => { onApply(result.blocks); setText(''); setResult(null); }} data-testid="button-apply-wod">Adicionar {result.blocks.length} bloco(s)</button> : null}
      </div>
      {result ? (
        <div className="mt-3 space-y-1 text-xs">
          {result.blocks.map((b) => <p key={b.id}>• <b>{categoryLabel(b)}</b> — {b.name || 'Sem nome'} · {timerSummary(b)} · {b.movements.length} movimento(s)</p>)}
          {result.notes.length ? <div className="mt-2 rounded-xl bg-amber-50 p-2 text-amber-900"><b>Sugestões para revisar:</b>{result.notes.map((n, i) => <p key={i}>– {n}</p>)}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Editor completo de um conteúdo de aula (programação diária, adaptação de aula ou modelo). */
export function ProgramContentEditor({ value, onChange, lockedBlockIds = [] }: { value: ProgramContent; onChange: (c: ProgramContent) => void; lockedBlockIds?: string[] }) {
  const listId = useId();
  const [expanded, setExpanded] = useState<string | null>(value.blocks[0]?.id ?? null);
  const [showImport, setShowImport] = useState(false);
  const setBlocks = (blocks: Block[]) => onChange({ ...value, blocks });
  const estimate = estimateProgramSec(value);
  return (
    <div className="space-y-3">
      <datalist id={listId}>{MOVEMENTS.flatMap((m) => [m.name, ...m.aliases.filter((a) => a.length > 3)]).map((n) => <option key={n} value={n} />)}</datalist>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--z3-surface-2)] px-4 py-3 text-sm">
        <span><b>{value.blocks.length}</b> bloco(s) · duração estimada <b>{formatDuration(estimate.knownSec)}</b>{estimate.openBlocks ? ` + ${estimate.openBlocks} bloco(s) manuais` : ''}</span>
        <label className="flex items-center gap-2 text-xs font-semibold">
          Preparação padrão
          <input type="number" min={0} max={120} className="z3-input !min-h-8 w-20" value={value.defaultPrepSec} onChange={(e) => onChange({ ...value, defaultPrepSec: Math.min(120, Math.max(0, Number(e.target.value) || 0)) })} /> s
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input type="checkbox" checked={value.prepCountsAsSport} onChange={(e) => onChange({ ...value, prepCountsAsSport: e.target.checked })} /> somar preparação ao tempo esportivo
        </label>
      </div>
      {value.blocks.map((block, index) => (
        <BlockEditorCard
          key={block.id}
          block={block}
          index={index}
          total={value.blocks.length}
          listId={listId}
          expanded={expanded === block.id}
          lockTiming={lockedBlockIds.includes(block.id)}
          onToggle={() => setExpanded(expanded === block.id ? null : block.id)}
          onChange={(b) => setBlocks(value.blocks.map((x) => (x.id === block.id ? b : x)))}
          onMove={(dir) => {
            const next = [...value.blocks];
            const [item] = next.splice(index, 1);
            next.splice(index + dir, 0, item);
            setBlocks(next);
          }}
          onDuplicate={() => {
            const copy = { ...structuredClone(block), id: newId(), movements: block.movements.map((m) => ({ ...m, id: newId() })) };
            const next = [...value.blocks];
            next.splice(index + 1, 0, copy);
            setBlocks(next);
            setExpanded(copy.id);
          }}
          onRemove={() => setBlocks(value.blocks.filter((b) => b.id !== block.id))}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <AddBlockMenu onAdd={(b) => { setBlocks([...value.blocks, b]); setExpanded(b.id); }} disabled={value.blocks.length >= 40} />
        <button type="button" className="z3-btn z3-btn-ghost" onClick={() => setShowImport((v) => !v)} data-testid="button-toggle-import"><Wand2 size={15} /> Colar WOD em texto</button>
      </div>
      {showImport ? <WodImport onApply={(blocks) => setBlocks([...value.blocks, ...blocks].slice(0, 40))} /> : null}
    </div>
  );
}

const QUICK_ADD: Array<[BlockCategory, TimerFormat, string]> = [
  ['aquecimento', 'countdown', 'Aquecimento'],
  ['mobilidade', 'countdown', 'Mobilidade'],
  ['skill', 'emom', 'Skill'],
  ['forca', 'strength', 'Força'],
  ['wod', 'amrap', 'WOD'],
  ['condicionamento', 'tabata', 'Tabata'],
  ['descanso', 'countdown', 'Descanso'],
  ['volta_calma', 'countdown', 'Volta à calma'],
  ['briefing', 'none', 'Briefing'],
];

function AddBlockMenu({ onAdd, disabled }: { onAdd: (b: Block) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className="z3-btn z3-btn-primary" disabled={disabled} onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="button-add-block"><Plus size={16} /> Adicionar bloco</button>
      {open ? (
        <div className="absolute left-0 z-20 mt-2 grid w-64 gap-1 rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] p-2 shadow-[var(--z3-shadow-lg)]">
          {QUICK_ADD.map(([category, format, label]) => (
            <button key={label} type="button" className="rounded-xl px-3 py-2 text-left text-sm font-semibold hover:bg-[var(--z3-surface-2)]" onClick={() => { const b = newBlock(category, format); b.name = label; onAdd(b); setOpen(false); }}>
              {label} <span className="text-xs font-normal text-[var(--z3-text-3)]">· {FORMAT_LABELS[format]}</span>
            </button>
          ))}
          <button type="button" className="rounded-xl px-3 py-2 text-left text-sm font-semibold hover:bg-[var(--z3-surface-2)]" onClick={() => { onAdd(newBlock('personalizada', 'none')); setOpen(false); }}>Categoria personalizada</button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * TV V7 — sequência de cargas por rodada (% da carga de referência e repetições). O texto livre é
 * lido ao sair do campo; a prévia mostra como os cartões aparecem na TV.
 */
function LoadSequenceField({ block, onChange }: { block: Block; onChange: (b: Block) => void }) {
  const [text, setText] = useState(() => formatLoadSequence(block.loadSequence));
  const parsed = parseLoadSequence(text);
  const commit = () => {
    const next = parseLoadSequence(text);
    setText(formatLoadSequence(next));
    if (JSON.stringify(next) !== JSON.stringify(block.loadSequence)) onChange({ ...block, loadSequence: next });
  };
  return (
    <Field label="Sequência de cargas na TV (% por rodada)" hint={text.trim() ? (parsed.length ? `${parsed.length} rodada(s): a TV mostra um cartão por rodada e destaca a atual.` : 'Não entendi. Exemplo: 50% x2, 60% x2, 70% x2') : 'Opcional. Ex.: 50% x2, 60% x2, 70% x2, 75% x2 (uma rodada por item; use ponto para decimal).'}>
      <input className="z3-input" value={text} placeholder="50% x2, 60% x2, 70% x2" onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} data-testid="load-sequence-input" />
      {parsed.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="load-sequence-preview">
          {parsed.map((p, i) => (
            <span key={i} className="rounded-lg border border-[var(--z3-border)] bg-[var(--z3-surface-2)] px-2 py-1 text-xs"><b className="text-[var(--z3-text-3)]">R{i + 1}</b> <b>{String(p.percent).replace('.', ',')}%</b>{p.reps ? ` · ${p.reps} reps` : ''}</span>
          ))}
        </div>
      ) : null}
    </Field>
  );
}
