import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { BookCopy, CalendarPlus, Copy, Eye, Link2, Pencil, Plus, Save, Search, Star, Trash2 } from 'lucide-react';
import {
  FORMAT_LABELS,
  TIMER_FORMATS,
  type Block,
  type ProgramContent,
  type TimerFormat,
  categoryLabel,
  emptyProgramContent,
  planSchedule,
  programContentSchema,
  zonedParts,
} from '@workspace/timer-engine';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { timerKeys, useCan, useTimer } from '../context';
import { ClassPlanner } from '../components/class-planner';
import { BlockView, timerSummary } from '../components/block-view';
import { fmtMinSec } from '../components/ds';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader } from '../components/ui';
import { useCustomCategories } from '../live/use-categories';
import type { Template } from '../backend/types';

/** Tipos de modelo da biblioteca (campo `category` do modelo). */
export const TEMPLATE_CATEGORIES: Array<[string, string]> = [
  ['wod', 'WOD'],
  ['workout', 'Workout'],
  ['aula', 'Aula completa'],
  ['aquecimento', 'Aquecimento'],
  ['skill', 'Skill'],
  ['forca', 'Bloco de força'],
  ['mobilidade', 'Mobilidade'],
  ['tecnica', 'Bloco técnico'],
  ['descanso', 'Descanso personalizado'],
  ['outros', 'Outros'],
  ['quick', 'Cronômetro rápido (favorito)'],
];
export const templateCategoryLabel = (c: string) => TEMPLATE_CATEGORIES.find(([v]) => v === c)?.[1] ?? c;

const newId = () => crypto.randomUUID();
const cloneBlocks = (blocks: Block[]) => blocks.map((b) => ({ ...structuredClone(b), id: newId(), movements: b.movements.map((m) => ({ ...m, id: newId() })) }));
const formatsOf = (t: Template) => [...new Set(t.content.blocks.map((b) => b.timer.format))];

function useTemplates() {
  const { backend } = useTimer();
  return useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates() });
}

function TemplateFilters({ search, setSearch, category, setCategory, format, setFormat }: { search: string; setSearch: (v: string) => void; category: string; setCategory: (v: string) => void; format: string; setFormat: (v: string) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr]">
      <label className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--z3-text-3)]" />
        <input className="z3-input !pl-9" placeholder="Buscar por nome" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar modelo" data-testid="library-search" />
      </label>
      <select className="z3-input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filtrar por categoria" data-testid="library-category">
        <option value="">Todas as categorias</option>
        {TEMPLATE_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select className="z3-input" value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Filtrar por formato" data-testid="library-format">
        <option value="">Todos os formatos</option>
        {TIMER_FORMATS.filter((f) => f !== 'none').map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
      </select>
    </div>
  );
}

function filterTemplates(list: Template[], search: string, category: string, format: string) {
  const q = search.trim().toLowerCase();
  return list.filter((t) => (!q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)) && (!category || t.category === category) && (!format || formatsOf(t).includes(format as TimerFormat)));
}

function TemplateSummary({ t }: { t: Template }) {
  const plan = planSchedule(t.content);
  return (
    <p className="text-xs text-[var(--z3-text-3)]">
      {templateCategoryLabel(t.category)} · {t.content.blocks.length} etapa(s) · {fmtMinSec(plan.distributedSec)} min
      {formatsOf(t).length ? ` · ${formatsOf(t).map((f) => FORMAT_LABELS[f]).join(', ')}` : ''}
    </p>
  );
}

// ---------------------------------------------------------------- Biblioteca

export function LibraryPage() {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const canEditProgram = useCan('program.edit');
  const canUse = useCan('library.use');
  const list = useTemplates();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [format, setFormat] = useState('');
  const [viewing, setViewing] = useState<Template | null>(null);
  const [using, setUsing] = useState<Template | null>(null);
  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.templates(backend.kind) });
  const save = useMutation({ mutationFn: (t: Template) => backend.saveTemplate(t), onSuccess: invalidate });
  const duplicate = useMutation({ mutationFn: (t: Template) => backend.saveTemplate({ name: `${t.name} (cópia)`, category: t.category, description: t.description, content: { ...t.content, blocks: cloneBlocks(t.content.blocks) }, favorite: false, kind: t.kind }), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: (id: string) => backend.deleteTemplate(id), onSuccess: invalidate });
  const items = filterTemplates(list.data ?? [], search, category, format);

  return (
    <div>
      <PageHeader
        eyebrow="configurações · biblioteca"
        title="Biblioteca de workouts e modelos"
        actions={canUse ? <Link href={`${base}/biblioteca/novo`} className="z3-btn z3-btn-primary" data-testid="button-new-template"><Plus size={15} /> Novo modelo</Link> : undefined}
      >
        Prepare treinos reutilizáveis com antecedência. Nada é salvo aqui automaticamente: só o que você salvar como modelo.
      </PageHeader>
      <ErrorNote error={list.error ?? save.error ?? duplicate.error ?? remove.error} />
      <Card className="mb-4"><TemplateFilters {...{ search, setSearch, category, setCategory, format, setFormat }} /></Card>
      {items.length === 0 ? <EmptyState icon={<BookCopy size={20} />} title={list.data?.length ? 'Nenhum modelo com esses filtros' : 'Biblioteca vazia'}>Crie um modelo novo, use “Salvar como modelo” no editor de treino ou favorite um cronômetro rápido.</EmptyState> : null}
      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3" data-testid="library-list">
        {items.map((t) => (
          <Card key={t.id} className="flex flex-col" data-testid="library-item">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-bold">{t.name}</p>
                <TemplateSummary t={t} />
              </div>
              <button className="z3-chip" aria-pressed={t.favorite} onClick={() => save.mutate({ ...t, favorite: !t.favorite })} aria-label="Favoritar"><Star size={13} fill={t.favorite ? 'currentColor' : 'none'} /> {t.favorite ? 'Favorito' : 'Favoritar'}</button>
            </div>
            {t.description ? <p className="mt-2 line-clamp-2 text-sm text-[var(--z3-text-2)]">{t.description}</p> : null}
            <ol className="mt-3 space-y-1 text-sm">
              {t.content.blocks.slice(0, 4).map((b, i) => <li key={b.id} className="truncate"><span className="z3-digits mr-2 font-bold text-[var(--z3-cyan-ink)]">{String(i + 1).padStart(2, '0')}</span>{b.name || categoryLabel(b)} <span className="text-xs text-[var(--z3-text-3)]">· {timerSummary(b)}</span></li>)}
            </ol>
            <div className="mt-auto flex flex-wrap gap-2 pt-3">
              <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setViewing(t)} data-testid="button-view-template"><Eye size={14} /> Ver</button>
              <Link href={`${base}/biblioteca/${t.id}`} className="z3-btn z3-btn-ghost !min-h-9"><Pencil size={14} /> Editar</Link>
              <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => duplicate.mutate(t)} disabled={duplicate.isPending}><Copy size={14} /> Duplicar</button>
              {canEditProgram && t.kind === 'workout' ? <button className="z3-btn z3-btn-dark !min-h-9" onClick={() => setUsing(t)} data-testid="button-use-template"><CalendarPlus size={14} /> Utilizar em uma programação</button> : null}
              <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9" confirmLabel="Excluir modelo" onConfirm={() => remove.mutate(t.id)}><Trash2 size={14} /></ConfirmButton>
            </div>
          </Card>
        ))}
      </div>
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewing?.name}</DialogTitle>
            <DialogDescription>{viewing ? <TemplateSummary t={viewing} /> : null}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">{viewing?.content.blocks.map((b) => <BlockView key={b.id} block={b} privateNotes />)}</div>
        </DialogContent>
      </Dialog>
      <UseTemplateDialog template={using} onClose={() => setUsing(null)} onCreated={(id) => setLocation(`${base}/programa/${id}`)} />
    </div>
  );
}

/** "Utilizar em uma programação": cria um treino diário (cópia editável) a partir do modelo. */
function UseTemplateDialog({ template, onClose, onCreated }: { template: Template | null; onClose: () => void; onCreated: (programId: string) => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [date, setDate] = useState(zonedParts(Date.now()).date);
  const create = useMutation({
    mutationFn: () => backend.createProgram({
      date,
      title: template!.name,
      content: { ...template!.content, blocks: cloneBlocks(template!.content.blocks), sources: [...(template!.content.sources ?? []), { templateId: template!.id, name: template!.name, importedAt: new Date().toISOString() }] },
    }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      onClose();
      onCreated(p.id);
    },
  });
  return (
    <Dialog open={!!template} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Utilizar “{template?.name}” em uma programação</DialogTitle>
          <DialogDescription>Cria um treino do dia (rascunho) com uma cópia editável. O modelo da biblioteca não é alterado. Se a data já tiver treino principal, este entra como alternativo.</DialogDescription>
        </DialogHeader>
        <Field label="Data"><input type="date" className="z3-input" value={date} onChange={(e) => setDate(e.target.value)} data-testid="use-template-date" /></Field>
        <p className="text-xs text-[var(--z3-text-3)]">Sala/modalidade: a programação é diária e vale para as aulas do dia; ative-a por aula ou sala pelo calendário.</p>
        <ErrorNote error={create.error} />
        <button className="z3-btn z3-btn-primary" disabled={create.isPending} onClick={() => create.mutate()} data-testid="button-confirm-use-template"><CalendarPlus size={15} /> Criar treino a partir do modelo</button>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Editor de modelo

export function TemplateEditorPage({ id }: { id: string }) {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const cats = useCustomCategories();
  const list = useTemplates();
  const isNew = id === 'novo';
  const existing = list.data?.find((t) => t.id === id) ?? null;
  const [draft, setDraft] = useState<{ name: string; category: string; description: string; content: ProgramContent; favorite: boolean } | null>(null);
  useEffect(() => {
    if (draft) return;
    if (isNew) setDraft({ name: '', category: 'wod', description: '', content: emptyProgramContent(), favorite: false });
    else if (existing) setDraft({ name: existing.name, category: existing.category, description: existing.description, content: existing.content, favorite: existing.favorite });
  }, [isNew, existing, draft]);
  const save = useMutation({
    mutationFn: () => backend.saveTemplate({ ...(isNew ? {} : { id }), ...draft!, kind: existing?.kind ?? 'workout' }),
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: timerKeys.templates(backend.kind) });
      setLocation(`${base}/biblioteca/${t.id}`);
    },
  });
  if (!draft) return list.isLoading ? <div className="skeleton h-64 rounded-3xl" /> : <EmptyState title="Modelo não encontrado" />;
  return (
    <div>
      <PageHeader
        eyebrow="biblioteca · modelo"
        title={draft.name || 'Novo modelo'}
        actions={<button className="z3-btn z3-btn-primary" disabled={!draft.name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="button-save-template-editor"><Save size={15} /> Salvar modelo</button>}
      >
        <Link href={`${base}/biblioteca`} className="underline">Biblioteca</Link> · alterar o modelo não muda treinos que já o utilizaram.
      </PageHeader>
      <ErrorNote error={save.error} />
      <Card className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Nome"><input className="z3-input" value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="input-template-name" /></Field>
        <Field label="Categoria do modelo">
          <select className="z3-input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
            {TEMPLATE_CATEGORIES.filter(([v]) => v !== 'quick').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Descrição"><input className="z3-input" value={draft.description} maxLength={600} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
      </Card>
      <ClassPlanner value={draft.content} onChange={(content) => setDraft({ ...draft, content })} customCategories={cats.categories} onSaveCategory={cats.save} />
    </div>
  );
}

// ---------------------------------------------------------------- Vincular treino

/**
 * Janela "Vincular treino": escolhe um modelo e importa uma CÓPIA para o treino em edição.
 * Com conteúdo existente: adicionar etapas, importar todas ou substituir (com confirmação).
 */
export function LinkWorkoutDialog({ open, onOpenChange, value, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; value: ProgramContent; onApply: (next: ProgramContent) => void }) {
  const list = useTemplates();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [format, setFormat] = useState('');
  const [selected, setSelected] = useState<Template | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const items = useMemo(() => filterTemplates((list.data ?? []).filter((t) => t.kind === 'workout'), search, category, format), [list.data, search, category, format]);
  useEffect(() => setPicked(new Set(selected?.content.blocks.map((b) => b.id) ?? [])), [selected]);
  const hasContent = value.blocks.length > 0;
  const source = () => ({ templateId: selected!.id, name: selected!.name, importedAt: new Date().toISOString() });
  const chosenBlocks = () => cloneBlocks(selected!.content.blocks.filter((b) => picked.has(b.id)));
  const apply = (mode: 'append' | 'all' | 'replace') => {
    if (!selected) return;
    const blocks = mode === 'append' ? chosenBlocks() : cloneBlocks(selected.content.blocks);
    const sources = [...(value.sources ?? []), source()].slice(-20);
    const next = mode === 'replace' ? programContentSchema.parse({ ...selected.content, blocks, sources }) : { ...value, blocks: [...value.blocks, ...blocks].slice(0, 40), sources };
    onApply(next);
    onOpenChange(false);
    setSelected(null);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto" data-testid="link-workout-dialog">
        <DialogHeader>
          <DialogTitle>Vincular treino da biblioteca</DialogTitle>
          <DialogDescription>Importa uma cópia editável. O modelo original permanece intacto e fica registrado como origem.</DialogDescription>
        </DialogHeader>
        <TemplateFilters {...{ search, setSearch, category, setCategory, format, setFormat }} />
        <div className="grid gap-3 md:grid-cols-[1fr_1.2fr]">
          <ul className="max-h-[48vh] space-y-1.5 overflow-y-auto pr-1">
            {items.length === 0 ? <li className="text-sm text-[var(--z3-text-3)]">Nenhum modelo encontrado.</li> : null}
            {items.map((t) => (
              <li key={t.id}>
                <button className={`w-full rounded-xl border px-3 py-2 text-left ${selected?.id === t.id ? 'z3-row-selected border-[var(--z3-select)]' : 'border-[var(--z3-border)] hover:bg-[var(--z3-surface-2)]'}`} onClick={() => setSelected(t)} data-testid="link-workout-item">
                  <span className="block font-bold">{t.name}</span>
                  <TemplateSummary t={t} />
                </button>
              </li>
            ))}
          </ul>
          <div className="rounded-2xl border border-[var(--z3-border)] p-3">
            {!selected ? <p className="text-sm text-[var(--z3-text-3)]">Selecione um modelo para ver a prévia.</p> : (
              <>
                <p className="font-bold">{selected.name}</p>
                <TemplateSummary t={selected} />
                <ul className="mt-2 max-h-[30vh] space-y-1 overflow-y-auto text-sm">
                  {selected.content.blocks.map((b) => (
                    <li key={b.id} className="flex items-center gap-2">
                      <input type="checkbox" className="z3-toggle" checked={picked.has(b.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(b.id); else n.delete(b.id); return n; })} aria-label={`Incluir ${b.name}`} />
                      <span className="truncate">{b.name || categoryLabel(b)} <span className="text-xs text-[var(--z3-text-3)]">· {timerSummary(b)}</span></span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  {hasContent ? (
                    <>
                      <button className="z3-btn z3-btn-primary !min-h-10" disabled={!picked.size} onClick={() => apply('append')} data-testid="link-append"><Plus size={14} /> Adicionar como nova etapa ({picked.size})</button>
                      <button className="z3-btn z3-btn-ghost !min-h-10" onClick={() => apply('all')} data-testid="link-all"><Link2 size={14} /> Importar todas as etapas</button>
                      <ConfirmButton className="z3-btn z3-btn-ghost !min-h-10" confirmLabel="Substituir todo o conteúdo" onConfirm={() => apply('replace')} testId="link-replace">Substituir conteúdo</ConfirmButton>
                    </>
                  ) : (
                    <button className="z3-btn z3-btn-primary !min-h-10" onClick={() => apply('replace')} data-testid="link-import"><Link2 size={14} /> Importar modelo</button>
                  )}
                </div>
                {hasContent ? <p className="mt-2 text-xs text-[var(--z3-text-3)]">O treino já tem {value.blocks.length} etapa(s): nada é sobrescrito sem confirmação.</p> : null}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
