import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { Monitor, PenSquare, Star, Zap } from 'lucide-react';
import { estimateProgramSec, publicProgramContent } from '@workspace/timer-engine';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { timerKeys, useCan, useTimer } from '../context';
import type { ClassItem, Member, Program } from '../backend/types';
import { BlockView } from './block-view';
import { TvStage } from './tv-stage';
import { ConfirmButton, ErrorNote, StatusChip, formatDuration } from './ui';
import { ProgramKindBadge } from '../pages/program-editor';

/** Treino efetivo de uma aula: o vinculado/ativado ou, sem vínculo, o principal do dia. */
export const classUsesProgram = (c: ClassItem, p: Program) => c.programId === p.id || (!c.programId && p.kind === 'main');

/**
 * Ficha da programação (estilo tablet). Abrir a ficha NUNCA ativa nada:
 * ativação só acontece pelo botão "Ativar", com escopo escolhido.
 */
export function ProgramSheet({ program, classes, members, onClose }: { program: Program | null; classes: ClassItem[]; members: Member[]; onClose: () => void }) {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const canEdit = useCan('program.edit');
  const canAssign = useCan('class.assign');
  const canControl = useCan('session.control');
  const [tv, setTv] = useState(false);
  const [target, setTarget] = useState<string>('');
  const [scope, setScope] = useState<'class' | 'room'>('class');
  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const makeMain = useMutation({ mutationFn: () => backend.makeMainProgram(program!.id), onSuccess: invalidate });
  const activate = useMutation({
    mutationFn: async (force: boolean) => {
      const c = classes.find((x) => (x.id ?? `${x.slotId}`) === target);
      if (!c) throw new Error('Escolha a aula.');
      const cls = c.id ? c : await backend.ensureClass(c.slotId!, c.date);
      return backend.activateProgram(cls.id!, program!.id, scope, force);
    },
    onSuccess: invalidate,
  });
  if (!program) return null;
  const coach = (id: string | null) => members.find((m) => m.id === id)?.displayName ?? 'Sem coach';
  const linked = classes.filter((c) => classUsesProgram(c, program));
  const targetClass = classes.find((x) => (x.id ?? `${x.slotId}`) === target);
  const needsForce = targetClass?.status === 'live';
  const canActivate = canAssign || (canControl && program.status === 'published');
  return (
    <Dialog open={!!program} onOpenChange={(o) => { if (!o) { setTv(false); activate.reset(); onClose(); } }}>
      <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto rounded-[28px] border-[var(--z3-border)] bg-[var(--z3-bg)] p-0" data-testid="program-sheet">
        <div className="rounded-t-[28px] bg-[var(--z3-graphite)] px-6 py-5 text-white">
          <DialogHeader>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--z3-cyan)]">Ficha do treino · {new Date(`${program.date}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'long' })}</p>
            <DialogTitle className="text-2xl font-extrabold tracking-tight text-white">{program.title}</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2 text-white/70">
              <ProgramKindBadge kind={program.kind} />
              <StatusChip status={program.status} />
              <span className="text-xs">{program.content.blocks.length} etapa(s) · ≈ {formatDuration(estimateProgramSec(program.content).knownSec)}</span>
              {program.content.sources.length ? <span className="text-xs">· origem: {program.content.sources.map((s) => s.name).join(', ')}</span> : null}
            </DialogDescription>
          </DialogHeader>
        </div>
        <div className="space-y-4 p-6">
          <div className="flex flex-wrap gap-2">
            {canEdit ? <Link href={`${base}/programa/${program.id}`} className="z3-btn z3-btn-dark" onClick={onClose} data-testid="sheet-edit"><PenSquare size={15} /> Editar</Link> : null}
            <button className="z3-btn z3-btn-ghost" aria-pressed={tv} onClick={() => setTv(!tv)} data-testid="sheet-tv-preview"><Monitor size={15} /> Prévia TV</button>
            {canEdit && program.kind === 'alternative' ? (
              <ConfirmButton confirmLabel="Tornar principal" onConfirm={() => makeMain.mutate()} testId="sheet-make-main"><Star size={15} /> Definir como principal</ConfirmButton>
            ) : null}
          </div>
          <ErrorNote error={makeMain.error ?? activate.error} />
          {tv ? (
            <div className="overflow-hidden rounded-[18px]" data-testid="sheet-tv">
              <TvStage roomName="Prévia" room={null} pos={null} nowMs={Date.now()} preview idle={{ title: program.title, subtitle: `Prévia · ${program.date}`, content: publicProgramContent(program.content) }} institutional="Prévia — sem notas privadas." />
            </div>
          ) : null}

          <section>
            <p className="text-sm font-bold text-[var(--z3-text-2)]">Etapas</p>
            <div className="mt-2 space-y-2">
              {program.content.blocks.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]">Sem etapas cadastradas.</p> : null}
              {program.content.blocks.map((b) => <BlockView key={b.id} block={b} compact privateNotes={canEdit} />)}
            </div>
          </section>

          <section>
            <p className="text-sm font-bold text-[var(--z3-text-2)]">Aulas que usam este treino ({linked.length})</p>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {linked.map((c) => (
                <li key={c.id ?? c.slotId} className="flex items-center justify-between rounded-xl border border-[var(--z3-border)] bg-[var(--z3-surface)] px-3 py-2 text-sm">
                  <span><b className="z3-digits text-lg">{c.startTime}</b> · {coach(c.coachId)}</span>
                  <span className="text-[11px] font-bold text-[var(--z3-text-3)]">{c.programId === program.id ? 'ativado' : 'padrão do dia'}</span>
                </li>
              ))}
              {linked.length === 0 ? <li className="text-sm text-[var(--z3-text-3)]">Nenhuma aula usa este treino.</li> : null}
            </ul>
          </section>

          {canActivate && classes.length ? (
            <section className="rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] p-4" data-testid="sheet-activate">
              <p className="font-bold">Vincular à aula / Ativar treino</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">Escolha a aula e o alcance. As demais aulas não mudam.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                <select className="z3-input" value={target} onChange={(e) => { setTarget(e.target.value); activate.reset(); }} aria-label="Aula" data-testid="sheet-class-select">
                  <option value="">Selecione a aula…</option>
                  {classes.filter((c) => c.status !== 'done' && c.status !== 'cancelled').map((c) => (
                    <option key={c.id ?? c.slotId} value={c.id ?? `${c.slotId}`}>{c.startTime} · {c.title} · {coach(c.coachId)}{c.status === 'live' ? ' (em andamento)' : ''}</option>
                  ))}
                </select>
                <div className="z3-segmented" role="radiogroup" aria-label="Alcance">
                  <button role="radio" aria-checked={scope === 'class'} onClick={() => setScope('class')}>Somente esta aula</button>
                  {canAssign ? <button role="radio" aria-checked={scope === 'room'} onClick={() => setScope('room')}>Toda a sala no dia</button> : null}
                </div>
              </div>
              <div className="mt-3">
                {needsForce && scope === 'class' ? (
                  <ConfirmButton className="z3-btn z3-btn-dark" confirmLabel="Trocar a sessão em andamento" onConfirm={() => activate.mutate(true)} testId="sheet-activate-force"><Zap size={15} /> Ativar na sessão atual</ConfirmButton>
                ) : (
                  <button className="z3-btn z3-btn-primary" disabled={!target || activate.isPending} onClick={() => activate.mutate(false)} data-testid="sheet-activate-button"><Zap size={15} /> Ativar treino</button>
                )}
                {activate.isSuccess ? <p className="mt-2 text-xs text-[var(--z3-cyan-ink)]" data-testid="sheet-activated">Treino ativado em {activate.data.length} aula(s).{needsForce ? ' Recarregue a sessão na Central de Comando.' : ''}</p> : null}
              </div>
            </section>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
