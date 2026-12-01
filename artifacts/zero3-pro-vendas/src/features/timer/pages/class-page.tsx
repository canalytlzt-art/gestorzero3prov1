import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { Pencil, Play, RotateCcw, Save, Upload } from 'lucide-react';
import type { ProgramContent } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { ClassPlanner } from '../components/class-planner';
import { useCustomCategories } from '../live/use-categories';
import { BlockView } from '../components/block-view';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader, StatusChip } from '../components/ui';

/** Instância de aula: execução própria; adaptações valem só para este horário. */
export function ClassPage({ id }: { id: string }) {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const me = useTimerMe();
  const canEditAny = useCan('class.edit_any');
  const canEditOwn = useCan('class.edit_own');
  const canAssign = useCan('class.assign');
  const canEditProgram = useCan('program.edit');
  const detail = useQuery({ queryKey: timerKeys.class(backend.kind, id), queryFn: () => backend.getClass(id) });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const [editing, setEditing] = useState<ProgramContent | null>(null);
  const cats = useCustomCategories();
  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });

  const cls = detail.data?.class;
  const own = !!cls && !!me.data?.memberId && cls.coachId === me.data.memberId;
  const canAdapt = canEditAny || (own && canEditOwn);
  const saveOverride = useMutation({ mutationFn: (override: ProgramContent | null) => backend.updateClass(id, { expectedRevision: cls!.revision, override }), onSuccess: () => { setEditing(null); void invalidate(); } });
  const assign = useMutation({ mutationFn: (coachId: string | null) => backend.updateClass(id, { expectedRevision: cls!.revision, coachId }), onSuccess: invalidate });
  const applyToDay = useMutation({
    mutationFn: async () => {
      const program = await backend.getProgram(detail.data!.program!.id);
      return backend.updateProgram(program.id, { expectedRevision: program.revision, content: detail.data!.content! });
    },
    onSuccess: invalidate,
  });

  if (detail.isLoading) return <div className="skeleton h-64 rounded-3xl" />;
  if (detail.error || !detail.data || !cls) return <ErrorNote error={detail.error ?? new Error('Aula não encontrada.')} />;
  const { content, source, program } = detail.data;
  const coachName = members.data?.find((m) => m.id === cls.coachId)?.displayName ?? 'Sem coach definido';
  const live = cls.status === 'live';

  return (
    <div>
      <PageHeader
        eyebrow={`aula · ${new Date(`${cls.date}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'long' })}`}
        title={`${cls.startTime} · ${cls.title}`}
        actions={
          <>
            <StatusChip status={cls.status} />
            {content ? (
              <button className="z3-btn z3-btn-primary" onClick={() => setLocation(`${base}/comando?aula=${cls.id}`)} data-testid="button-start-in-room"><Play size={15} /> {live ? 'Abrir Central de Comando' : 'Preparar na sala'}</button>
            ) : null}
          </>
        }
      >
        Coach: <b>{coachName}</b> · conteúdo: {source === 'override' ? 'adaptado para esta aula' : source === 'program' ? `programação base “${program?.title}”` : 'sem programação publicada'}
      </PageHeader>
      <ErrorNote error={saveOverride.error ?? assign.error ?? applyToDay.error} />
      <div className="grid gap-4 2xl:grid-cols-[2.2fr_1fr]">
        <div className="space-y-3">
          {editing ? (
            <>
              <div className="rounded-2xl border border-[var(--z3-cyan-strong)] bg-[var(--z3-cyan-soft)] p-3 text-sm">
                Você está adaptando <b>somente a aula das {cls.startTime}</b>. As outras aulas do dia e a programação base não serão alteradas.
              </div>
              <ClassPlanner value={editing} onChange={setEditing} startTime={cls.startTime} customCategories={cats.categories} onSaveCategory={cats.save} />
              <div className="flex flex-wrap gap-2">
                <button className="z3-btn z3-btn-primary" disabled={saveOverride.isPending} onClick={() => saveOverride.mutate(editing)} data-testid="button-save-override"><Save size={15} /> Salvar adaptação desta aula</button>
                <button className="z3-btn z3-btn-ghost" onClick={() => setEditing(null)}>Cancelar</button>
              </div>
            </>
          ) : content ? (
            content.blocks.map((b) => <BlockView key={b.id} block={b} privateNotes />)
          ) : (
            <EmptyState title="Sem programação para esta aula">Vincule uma programação publicada pelo calendário ou crie a programação do dia.</EmptyState>
          )}
        </div>
        <div className="space-y-4">
          {canAdapt && content && !editing ? (
            <Card>
              <p className="font-bold">Adaptar esta aula</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">Altere descrições, movimentos, tempos, descansos e versões RX/Scaled apenas para este horário.</p>
              {live ? <p className="mt-2 rounded-xl bg-amber-50 p-2 text-xs text-amber-900">Aula em andamento: ajustes ao vivo são feitos pela Central de Comando (sem alterações silenciosas).</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="z3-btn z3-btn-dark" disabled={live} onClick={() => setEditing(structuredClone(content))} data-testid="button-adapt-class"><Pencil size={15} /> Adaptar</button>
                {source === 'override' ? <ConfirmButton confirmLabel="Voltar à base" onConfirm={() => saveOverride.mutate(null)}><RotateCcw size={15} /> Usar programação base</ConfirmButton> : null}
              </div>
            </Card>
          ) : null}
          {canAssign ? (
            <Card>
              <Field label="Coach responsável">
                <select className="z3-input" value={cls.coachId ?? ''} disabled={assign.isPending} onChange={(e) => assign.mutate(e.target.value || null)} data-testid="select-class-coach">
                  <option value="">Sem coach</option>
                  {(members.data ?? []).filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
                </select>
              </Field>
              <p className="mt-2 text-xs text-[var(--z3-text-3)]">Troca de professor vale só para esta aula. Para mudar a grade fixa, use Salas e dispositivos.</p>
            </Card>
          ) : null}
          {canEditProgram && source === 'override' && program ? (
            <Card>
              <p className="font-bold">Aplicar à programação do dia</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">Ação explícita: substitui a programação base “{program.title}”. Afeta aulas futuras que usam a base; aulas adaptadas ou já iniciadas não mudam.</p>
              <ConfirmButton className="z3-btn z3-btn-ghost mt-3" confirmLabel="Confirmar substituição" onConfirm={() => applyToDay.mutate()} testId="button-apply-to-day"><Upload size={15} /> Aplicar ao dia</ConfirmButton>
              {applyToDay.isSuccess ? <p className="mt-2 text-xs text-[var(--z3-cyan-ink)]">Programação base atualizada.</p> : null}
            </Card>
          ) : null}
          <p className="text-xs text-[var(--z3-text-3)]"><Link href={`${base}/calendario`} className="underline">Voltar ao calendário</Link></p>
        </div>
      </div>
    </div>
  );
}
