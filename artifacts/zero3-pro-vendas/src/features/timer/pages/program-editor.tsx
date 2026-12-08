import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { Archive, BookmarkPlus, BookOpen, Eye, EyeOff, Link2, Monitor, Save, Send, Star } from 'lucide-react';
import { type ProgramContent, contentIssues, publicProgramContent } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer } from '../context';
import { ClassPlanner } from '../components/class-planner';
import { useCustomCategories } from '../live/use-categories';
import { BlockView } from '../components/block-view';
import { TvStage } from '../components/tv-stage';
import { Card, ConfirmButton, ErrorNote, Field, PageHeader, StatusChip } from '../components/ui';
import type { Program } from '../backend/types';
import { LinkWorkoutDialog } from './library';
import { StaffInfoEditor, StaffInfoView } from '../components/staff-info';

export function ProgramKindBadge({ kind }: { kind: Program['kind'] }) {
  return kind === 'alternative'
    ? <span className="z3-chip !border-[var(--z3-purple)]/50 !bg-[var(--z3-purple-soft)] !text-[var(--z3-purple-ink)]" data-testid="badge-alternative">Opcional</span>
    : <span className="z3-chip !border-[var(--z3-cyan)]/50 !bg-[var(--z3-cyan-soft)] !text-[var(--z3-cyan-ink)]" data-testid="badge-main">Padrão</span>;
}

/** "YYYY-MM-DDTHH:MM" em Brasília → ISO UTC (Brasil sem horário de verão desde 2019: UTC−03:00). */
export const saoPauloLocalToIso = (value: string) => new Date(`${value}:00-03:00`).toISOString();
export const isoToSaoPauloLocal = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 16);

export function ProgramEditorPage({ id }: { id: string }) {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const canEdit = useCan('program.edit');
  const canPublish = useCan('program.publish');
  const canAssign = useCan('class.assign');
  const canLibrary = useCan('library.use');
  const query = useQuery({ queryKey: timerKeys.program(backend.kind, id), queryFn: () => backend.getProgram(id) });
  const [draft, setDraft] = useState<{ title: string; date: string; content: ProgramContent } | null>(null);
  const [publishAt, setPublishAt] = useState('');
  const [preview, setPreview] = useState<'tv' | 'list' | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const program = query.data;
  const cats = useCustomCategories();

  useEffect(() => {
    if (program && !draft) setDraft({ title: program.title, date: program.date, content: program.content });
  }, [program, draft]);

  const dirty = !!program && !!draft && JSON.stringify({ t: draft.title, d: draft.date, c: draft.content }) !== JSON.stringify({ t: program.title, d: program.date, c: program.content });
  const refresh = (p: Program) => {
    qc.setQueryData(timerKeys.program(backend.kind, id), p);
    void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  };
  const save = useMutation({ mutationFn: () => backend.updateProgram(id, { expectedRevision: program!.revision, ...draft! }), onSuccess: (p) => { refresh(p); setDraft({ title: p.title, date: p.date, content: p.content }); } });
  const publish = useMutation({ mutationFn: () => backend.publishProgram(id, program!.revision, publishAt ? saoPauloLocalToIso(publishAt) : null), onSuccess: refresh });
  const unpublish = useMutation({ mutationFn: () => backend.unpublishProgram(id, program!.revision), onSuccess: refresh });
  const makeMain = useMutation({ mutationFn: () => backend.makeMainProgram(id), onSuccess: refresh });
  const archive = useMutation({ mutationFn: () => backend.archiveProgram(id, program!.revision), onSuccess: refresh });
  const saveTemplate = useMutation({ mutationFn: () => backend.saveTemplate({ name: draft!.title, category: 'wod', description: `Salvo a partir de ${program!.date}`, content: draft!.content, favorite: false, kind: 'workout' }) });
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, program?.date ?? '', program?.date ?? ''), queryFn: () => backend.listClasses(program!.date, program!.date), enabled: !!program });
  const link = useMutation({
    mutationFn: async () => {
      const list = classes.data ?? [];
      let skipped = 0;
      for (const c of list) {
        // Exceções deliberadas (outro treino ativado ou etapas adaptadas), aulas em andamento/realizadas/canceladas ficam como estão.
        if ((c.programId && c.programId !== id) || c.hasOverride || c.status !== 'scheduled') {
          if (c.programId !== id) skipped += 1;
          continue;
        }
        if (c.programId === id) continue;
        const cls = c.id ? c : await backend.ensureClass(c.slotId!, c.date);
        await backend.updateClass(cls.id!, { expectedRevision: cls.revision, programId: id });
      }
      return skipped;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }),
  });

  if (query.isLoading || !draft) return <div className="skeleton h-64 rounded-3xl" />;
  if (query.error || !program) return <ErrorNote error={query.error ?? new Error('Programação não encontrada.')} />;
  const busy = save.isPending || publish.isPending || unpublish.isPending;

  return (
    <div>
      <PageHeader
        eyebrow="editor de aulas e WODs"
        title={draft.title || 'Programação'}
        actions={
          <>
            <ProgramKindBadge kind={program.kind} />
            <StatusChip status={program.status} />
            <button className="z3-btn z3-btn-ghost" onClick={() => setPreview(preview === 'tv' ? null : 'tv')} data-testid="button-preview-tv"><Monitor size={15} /> Prévia na TV</button>
            {canEdit ? <button className="z3-btn z3-btn-dark" disabled={!dirty || busy || contentIssues(draft.content).some((i) => i.level === 'error')} title={contentIssues(draft.content).some((i) => i.level === 'error') ? 'Corrija as etapas marcadas antes de salvar.' : undefined} onClick={() => save.mutate()} data-testid="button-save-program"><Save size={15} /> {dirty ? 'Salvar rascunho' : 'Salvo'}</button> : null}
          </>
        }
      >
        <Link href={`${base}/calendario`} className="underline">Calendário</Link> · revisão {program.revision} · alterações aqui afetam aulas que ainda usam esta programação base (aulas adaptadas e aulas em andamento não mudam).
      </PageHeader>
      <ErrorNote error={makeMain.error ?? save.error ?? publish.error ?? unpublish.error ?? archive.error ?? link.error ?? saveTemplate.error} />
      {preview === 'tv' ? (
        <div className="mb-4 overflow-hidden rounded-[18px] shadow-[var(--z3-shadow-lg)]" data-testid="program-tv-preview">
          <TvStage roomName="Prévia" room={null} pos={null} nowMs={Date.now()} preview idle={{ title: draft.title, subtitle: `Prévia · ${program.date}`, content: publicProgramContent(draft.content) }} institutional="Prévia — conteúdo público (sem notas privadas)." />
        </div>
      ) : null}
      <div className="grid gap-4 2xl:grid-cols-[2.2fr_1fr]">
        <div className="space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Título"><input className="z3-input" value={draft.title} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, title: e.target.value })} data-testid="input-program-title" /></Field>
              <Field label="Data"><input type="date" className="z3-input" value={draft.date} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></Field>
            </div>
          </Card>
          {canEdit ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] px-4 py-3">
              <p className="text-sm text-[var(--z3-text-2)]">
                {draft.content.sources.length ? <>Origem: {draft.content.sources.map((s) => s.name).join(', ')}</> : 'Monte as etapas abaixo ou traga um treino pronto da biblioteca.'}
              </p>
              <button className="z3-btn z3-btn-ghost" onClick={() => setLinkOpen(true)} data-testid="button-link-workout"><BookOpen size={15} /> Vincular treino</button>
            </div>
          ) : null}
          <LinkWorkoutDialog open={linkOpen} onOpenChange={setLinkOpen} value={draft.content} onApply={(content) => setDraft({ ...draft, content })} />
          {canEdit ? (
            <ClassPlanner value={draft.content} onChange={(content) => setDraft({ ...draft, content })} customCategories={cats.categories} onSaveCategory={cats.save} />
          ) : (
            <div className="space-y-3">{draft.content.blocks.map((b) => <BlockView key={b.id} block={b} privateNotes />)}</div>
          )}
          {canEdit ? (
            <StaffInfoEditor value={draft.content.staffInfo} onChange={(staffInfo) => setDraft({ ...draft, content: { ...draft.content, staffInfo } })} title="Informações ao profissional (gerais do treino)" testId="program-staff-info" />
          ) : (
            <StaffInfoView info={draft.content.staffInfo} title="Informações ao profissional (gerais)" />
          )}
        </div>
        <div className="space-y-4">
          {canPublish ? (
            <Card data-testid="publish-panel">
              <p className="font-bold">Publicação</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">Rascunhos nunca aparecem na TV nem para coaches. Salve antes de publicar.</p>
              {program.status !== 'published' ? (
                <>
                  <Field label="Divulgar em (opcional, horário de Brasília)"><input type="datetime-local" className="z3-input mt-1" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} /></Field>
                  <button className="z3-btn z3-btn-primary mt-3 w-full" disabled={dirty || busy || draft.content.blocks.length === 0} onClick={() => publish.mutate()} data-testid="button-publish"><Send size={15} /> {publishAt ? 'Agendar divulgação' : 'Publicar agora'}</button>
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm">{program.publishAt ? `Divulgação: ${new Date(program.publishAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : 'Publicada.'}</p>
                  <ConfirmButton className="z3-btn z3-btn-ghost mt-3 w-full" confirmLabel="Retirar publicação" onConfirm={() => unpublish.mutate()} testId="button-unpublish"><EyeOff size={15} /> Retirar publicação</ConfirmButton>
                </>
              )}
            </Card>
          ) : null}
          {canAssign ? (
            <Card>
              <p className="font-bold">Aulas do dia</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">Cada aula tem execução própria. Vincular usa esta programação como base; adaptações por aula continuam independentes.</p>
              <ul className="mt-2 space-y-1 text-sm">
                {(classes.data ?? []).map((c) => <li key={c.id ?? c.slotId} className="flex justify-between"><span>{c.startTime} · {c.title}</span><span className="text-xs text-[var(--z3-text-3)]">{c.programId === id ? 'vinculada' : c.programId ? 'outra programação' : '—'}</span></li>)}
              </ul>
              <button className="z3-btn z3-btn-ghost mt-3 w-full" disabled={link.isPending || !classes.data?.length} onClick={() => link.mutate()} data-testid="button-link-classes"><Link2 size={15} /> Vincular a todas as aulas do dia</button>
              {link.isSuccess ? <p className="mt-2 text-xs text-[var(--z3-cyan-ink)]">Aulas vinculadas.{link.data ? ` ${link.data} aula(s) com exceção, em andamento ou cancelada(s) foram preservadas.` : ''}</p> : null}
            </Card>
          ) : null}
          {canEdit ? (
            <Card data-testid="kind-panel">
              <p className="font-bold">Treino do dia</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">
                {program.kind === 'main'
                  ? 'Treino padrão do dia: vale para todas as aulas desta data que não tiverem outro treino ativado.'
                  : 'Treino opcional: só é usado nas aulas em que for ativado. O treino padrão do dia não muda.'}
              </p>
              {program.kind === 'alternative' ? (
                <ConfirmButton className="z3-btn z3-btn-ghost mt-3 w-full" confirmLabel="Tornar principal" onConfirm={() => makeMain.mutate()} testId="button-make-main"><Star size={15} /> Definir como principal</ConfirmButton>
              ) : null}
            </Card>
          ) : null}
          <Card>
            <p className="font-bold">Mais ações</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="z3-btn z3-btn-ghost" onClick={() => setPreview(preview === 'list' ? null : 'list')}><Eye size={15} /> Visão pública</button>
              {canLibrary ? <button className="z3-btn z3-btn-ghost" disabled={saveTemplate.isPending} onClick={() => saveTemplate.mutate()} data-testid="button-save-template"><BookmarkPlus size={15} /> Salvar como modelo</button> : null}
              {canEdit ? <ConfirmButton confirmLabel="Arquivar" onConfirm={() => archive.mutate()}><Archive size={15} /> Arquivar</ConfirmButton> : null}
            </div>
            {saveTemplate.isSuccess ? <p className="mt-2 text-xs text-[var(--z3-cyan-ink)]">Salvo na biblioteca (somente porque você pediu).</p> : null}
            {preview === 'list' ? <div className="mt-3 space-y-2">{publicProgramContent(draft.content).blocks.map((b) => <BlockView key={b.id} block={b} compact={false} />)}</div> : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
