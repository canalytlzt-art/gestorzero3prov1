import { useId, useMemo, useState } from 'react';
import {
  BLOCK_CATEGORIES,
  CATEGORY_LABELS,
  MOVEMENTS,
  type Block,
  type BlockCategory,
  type ProgramContent,
  categoryLabel,
  contentIssues,
  insertBlock,
  stepTitle,
  moveBlock,
  planSchedule,
  setBlockDurationSec,
} from '@workspace/timer-engine';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, GripVertical, Moon, Plus, Trash2, Wand2 } from 'lucide-react';
import { BlockDetails, WodImport, newBlock } from './block-editor';
import { timerSummary } from './block-view';
import { CategoryTag, StatTile, TimeField, fmtMinSec } from './ds';
import { ConfirmButton } from './ui';

const newId = () => crypto.randomUUID();
const CUSTOM_PREFIX = 'custom:';

function InsertBar({ onInsert, label, testId }: { onInsert: (kind: 'step' | 'rest') => void; label: string; testId: string }) {
  return (
    <div className="group relative flex h-5 items-center" data-testid={testId}>
      <div className="h-px flex-1 bg-[var(--z3-border)] transition group-hover:bg-[var(--z3-select)]" />
      <div className="mx-2 flex gap-1 opacity-70 transition group-hover:opacity-100 focus-within:opacity-100">
        <button type="button" className="z3-chip !py-0.5 hover:!border-[var(--z3-select)] hover:!text-[var(--z3-select-ink)]" onClick={() => onInsert('step')} aria-label={`Inserir etapa ${label}`} data-testid={`${testId}-step`}><Plus size={12} /> Etapa</button>
        <button type="button" className="z3-chip !py-0.5 hover:!border-[var(--z3-select)] hover:!text-[var(--z3-select-ink)]" onClick={() => onInsert('rest')} aria-label={`Inserir descanso ${label}`} data-testid={`${testId}-rest`}><Moon size={12} /> Descanso</button>
      </div>
      <div className="h-px flex-1 bg-[var(--z3-border)] transition group-hover:bg-[var(--z3-select)]" />
    </div>
  );
}

/**
 * Planejamento personalizável da aula: duração total, etapas com horários previstos
 * (recalculados a cada alteração), inserção em qualquer posição e arrastar e soltar.
 */
export function ClassPlanner({
  value,
  onChange,
  startTime = null,
  customCategories = [],
  onSaveCategory,
  lockedBlockIds = [],
}: {
  value: ProgramContent;
  onChange: (c: ProgramContent) => void;
  startTime?: string | null;
  customCategories?: string[];
  onSaveCategory?: (name: string) => void;
  lockedBlockIds?: string[];
}) {
  const listId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const plan = useMemo(() => planSchedule(value, startTime), [value, startTime]);

  const setBlocks = (blocks: Block[]) => onChange({ ...value, blocks });
  const update = (id: string, next: Block) => setBlocks(value.blocks.map((b) => (b.id === id ? next : b)));
  const insertAt = (position: number, kind: 'step' | 'rest') => {
    const block = kind === 'rest' ? { ...newBlock('descanso', 'countdown'), name: 'Descanso', prepSec: 0, transition: 'auto' as const } : { ...newBlock('wod', 'countdown'), name: 'Nova etapa' };
    if (kind === 'rest' && block.timer.format === 'countdown') block.timer = { ...block.timer, durationSec: 120 };
    onChange(insertBlock(value, block, position));
    setSelected(block.id);
  };
  const categoryValue = (b: Block) => (b.category === 'personalizada' && b.customCategory ? `${CUSTOM_PREFIX}${b.customCategory}` : b.category);
  const setCategory = (b: Block, raw: string) => {
    if (raw.startsWith(CUSTOM_PREFIX)) update(b.id, { ...b, category: 'personalizada', customCategory: raw.slice(CUSTOM_PREFIX.length) });
    else update(b.id, { ...b, category: raw as BlockCategory, customCategory: raw === 'personalizada' ? b.customCategory : '' });
  };
  const exceeded = plan.exceededSec > 0;
  const issues = useMemo(() => contentIssues(value), [value]);
  const openStep = (id: string) => {
    setSelected(id);
    setExpanded(id);
    requestAnimationFrame(() => document.querySelector(`[data-block-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  return (
    <div className="space-y-3" data-testid="class-planner">
      <datalist id={listId}>{MOVEMENTS.flatMap((m) => [m.name, ...m.aliases.filter((a) => a.length > 3)]).map((n) => <option key={n} value={n} />)}</datalist>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] p-3">
        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--z3-text-3)]">
          Duração da aula
          <span className="flex items-center gap-1 text-sm normal-case tracking-normal text-[var(--z3-text)]">
            <input type="number" min={5} max={240} className="z3-input z3-digits !min-h-9 w-20 text-center text-lg font-bold" value={value.classDurationMin} onChange={(e) => onChange({ ...value, classDurationMin: Math.min(240, Math.max(5, Number(e.target.value) || 60)) })} data-testid="input-class-duration" /> min
          </span>
        </label>
        <StatTile label="Distribuído" value={fmtMinSec(plan.distributedSec)} tone="cyan" testId="stat-distributed" />
        <StatTile label="Disponível" value={fmtMinSec(plan.availableSec)}  testId="stat-available" />
        <StatTile label="Excedente" value={fmtMinSec(plan.exceededSec)} tone={exceeded ? 'danger' : 'neutral'} testId="stat-exceeded" />
        <div className="min-w-[180px] flex-1">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--z3-border)]" role="progressbar" aria-label="Tempo distribuído" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((plan.distributedSec / plan.totalSec) * 100)}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, (plan.distributedSec / plan.totalSec) * 100)}%`, background: exceeded ? 'var(--z3-danger)' : 'var(--z3-cyan)' }} />
          </div>
          <p className="mt-1 text-[11px] text-[var(--z3-text-3)]">
            {startTime ? `Aula ${startTime}–${fmtEnd(startTime, value.classDurationMin)} · ` : ''}
            {plan.undefinedCount ? `${plan.undefinedCount} etapa(s) sem duração definida · ` : ''}
            {exceeded ? 'A programação ultrapassa a duração da aula.' : 'Horários recalculados automaticamente.'}
          </p>
        </div>
      </div>

      {value.blocks.length ? (
        <nav className="flex gap-1.5 overflow-x-auto rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] p-1.5" aria-label="Sequência de etapas" data-testid="step-tabs">
          {value.blocks.map((block, index) => {
            const own = issues.filter((i) => i.blockId === block.id);
            const level = own.some((i) => i.level === 'error') ? 'error' : own.length ? 'warning' : null;
            const active = expanded === block.id || (expanded === null && selected === block.id);
            return (
              <button key={block.id} type="button" className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs font-semibold transition ${active ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft,#efe9fd)] text-[var(--z3-select-ink)]' : 'border-transparent hover:bg-[var(--z3-surface-2)]'}`} aria-current={active ? 'step' : undefined} onClick={() => openStep(block.id)} data-testid="step-tab" data-issue={level ?? undefined}>
                <span className="z3-digits text-sm font-extrabold">{index + 1}</span>
                <span className="max-w-[180px] truncate">{stepTitle(block)}</span>
                <span className="text-[10px] font-normal text-[var(--z3-text-3)]">{plan.rows[index]?.durationSec ? fmtMinSec(plan.rows[index].durationSec!) : 'livre'}</span>
                {level ? <AlertTriangle size={13} className={level === 'error' ? 'text-red-600' : 'text-amber-600'} aria-label={level === 'error' ? 'Etapa com erro' : 'Etapa com aviso'} /> : null}
              </button>
            );
          })}
        </nav>
      ) : null}
      {issues.length ? (
        <ul className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="step-issues">
          {issues.map((i) => (
            <li key={`${i.blockId}-${i.message}`}><button type="button" className="text-left hover:underline" onClick={() => openStep(i.blockId)}><b>Etapa {i.index + 1}{i.level === 'error' ? ' (corrigir)' : ''}:</b> {i.message}</button></li>
          ))}
        </ul>
      ) : null}

      <InsertBar label="no início" testId="insert-start" onInsert={(k) => insertAt(0, k)} />
      {value.blocks.map((block, index) => {
        const row = plan.rows[index];
        const isSel = selected === block.id;
        const open = expanded === block.id;
        return (
          <div key={block.id}>
            <div
              className={`rounded-2xl border bg-[var(--z3-surface)] transition ${isSel ? 'z3-row-selected border-[var(--z3-select)]' : 'border-[var(--z3-border)]'} ${dragOver === index && dragFrom !== null && dragFrom !== index ? 'ring-2 ring-[var(--z3-select)]' : ''}`}
              onClick={() => setSelected(block.id)}
              onDragOver={(e) => {
                if (dragFrom === null) return;
                e.preventDefault();
                setDragOver(index);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom !== null) onChange(moveBlock(value, dragFrom, index));
                setDragFrom(null);
                setDragOver(null);
              }}
              data-testid="planner-row"
              data-index={index}
              data-block-id={block.id}
            >
              <div className="grid grid-cols-[auto_auto_1fr] items-center gap-2 p-2 sm:p-3 lg:grid-cols-[auto_auto_minmax(160px,1.6fr)_minmax(140px,1fr)_auto_auto_minmax(120px,0.7fr)_auto]">
                <span
                  draggable
                  onDragStart={(e) => {
                    setDragFrom(index);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  className="cursor-grab rounded-md p-1 text-[var(--z3-text-3)] hover:bg-[var(--z3-surface-2)] active:cursor-grabbing"
                  aria-label="Arrastar para reordenar"
                  title="Arrastar para reordenar"
                  data-testid="drag-handle"
                >
                  <GripVertical size={16} />
                </span>
                <span className="z3-digits w-7 text-xl font-extrabold text-[var(--z3-cyan-ink)]">{String(index + 1).padStart(2, '0')}</span>
                <input className="z3-input !min-h-9 font-bold" value={block.name} placeholder={categoryLabel(block)} maxLength={80} aria-label="Título da etapa" onChange={(e) => update(block.id, { ...block, name: e.target.value })} data-testid="planner-name" />
                <select className="z3-input !min-h-9 col-span-2 lg:col-span-1" value={categoryValue(block)} aria-label="Tipo da etapa" onChange={(e) => setCategory(block, e.target.value)} data-testid="planner-category">
                  {BLOCK_CATEGORIES.filter((c) => c !== 'personalizada').map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
                  {customCategories.map((c) => <option key={c} value={`${CUSTOM_PREFIX}${c}`}>{c}</option>)}
                  <option value="personalizada">Personalizada…</option>
                </select>
                <TimeField
                  label={`Duração da etapa ${index + 1}`}
                  value={row?.durationSec ?? null}
                  disabled={lockedBlockIds.includes(block.id)}
                  onChange={(sec) => update(block.id, setBlockDurationSec(block, sec, value.defaultPrepSec))}
                  testId="planner-duration"
                />
                <span className="z3-digits whitespace-nowrap text-sm font-bold tabular-nums text-[var(--z3-text-2)]" data-testid="planner-times">
                  {row?.startTime ?? fmtMinSec(row?.startOffsetSec ?? 0)}–{row?.endTime ?? fmtMinSec(row?.endOffsetSec ?? 0)}
                  {row?.overflow ? <span className="ml-1 text-red-700" title="Ultrapassa a duração da aula">!</span> : null}
                </span>
                <select className="z3-input !min-h-9 hidden lg:block" value={block.transition} aria-label="Regra de transição" onChange={(e) => update(block.id, { ...block, transition: e.target.value as Block['transition'] })}>
                  <option value="confirm">Confirmar</option>
                  <option value="manual">Manual</option>
                  <option value="auto">Automática</option>
                </select>
                <div className="col-span-3 flex items-center justify-end gap-1 lg:col-span-1">
                  <span className="mr-auto truncate text-xs text-[var(--z3-text-3)] lg:hidden">{timerSummary(block)}</span>
                  <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" onClick={() => setExpanded(open ? null : block.id)} aria-expanded={open} aria-label="Detalhes da etapa" data-testid="planner-expand">{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                  <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" disabled={index === 0} onClick={() => onChange(moveBlock(value, index, index - 1))} aria-label="Mover para cima"><ArrowUp size={15} /></button>
                  <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" disabled={index === value.blocks.length - 1} onClick={() => onChange(moveBlock(value, index, index + 1))} aria-label="Mover para baixo"><ArrowDown size={15} /></button>
                  <button type="button" className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" onClick={() => { const copy = { ...structuredClone(block), id: newId(), movements: block.movements.map((m) => ({ ...m, id: newId() })) }; onChange(insertBlock(value, copy, index + 1)); setSelected(copy.id); }} aria-label="Duplicar etapa" data-testid="planner-duplicate"><Copy size={15} /></button>
                  <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9 !px-2.5" confirmLabel="Excluir" onConfirm={() => setBlocks(value.blocks.filter((b) => b.id !== block.id))} testId="planner-delete"><Trash2 size={15} /></ConfirmButton>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--z3-border)] px-3 py-1.5 text-xs text-[var(--z3-text-3)]">
                <CategoryTag block={block} />
                <span className="font-semibold text-[var(--z3-cyan-ink)]">{timerSummary(block)}</span>
                <span>· aviso {block.warnBeforeSec}s antes</span>
                {row?.source === 'planned' ? <span>· duração planejada (o cronômetro segue o formato)</span> : null}
                {row?.source === 'unset' ? <span className="text-amber-700">· defina a duração</span> : null}
              </div>
              {open ? <BlockDetails block={block} onChange={(b) => update(block.id, b)} listId={listId} lockTiming={lockedBlockIds.includes(block.id)} customCategories={customCategories} /> : null}
            </div>
            <InsertBar label={index === value.blocks.length - 1 ? 'no final' : `após a etapa ${index + 1}`} testId={index === value.blocks.length - 1 ? 'insert-end' : `insert-after-${index}`} onInsert={(k) => insertAt(index + 1, k)} />
          </div>
        );
      })}
      {value.blocks.length === 0 ? <p className="rounded-xl border border-dashed border-[var(--z3-border-strong)] p-4 text-center text-sm text-[var(--z3-text-3)]">Nenhuma etapa. Use “Etapa” ou “Descanso” acima para começar.</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="z3-btn z3-btn-ghost" onClick={() => setShowImport((v) => !v)} aria-pressed={showImport} data-testid="button-toggle-import"><Wand2 size={15} /> Colar WOD em texto</button>
        {onSaveCategory ? (
          <span className="flex items-center gap-2">
            <input className="z3-input !min-h-9 w-48" placeholder="Novo tipo de etapa" maxLength={40} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} data-testid="input-new-category" />
            <button type="button" className="z3-btn z3-btn-ghost" disabled={!newCategory.trim() || customCategories.includes(newCategory.trim())} onClick={() => { onSaveCategory(newCategory.trim()); setNewCategory(''); }} data-testid="button-save-category"><Plus size={15} /> Tipo</button>
          </span>
        ) : null}
      </div>
      {showImport ? <WodImport onApply={(blocks) => setBlocks([...value.blocks, ...blocks].slice(0, 40))} /> : null}
    </div>
  );
}

function fmtEnd(start: string, durationMin: number): string {
  const [h, m] = start.split(':').map(Number);
  const total = h * 60 + m + durationMin;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
