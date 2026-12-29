import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearch } from 'wouter';
import {
  BellRing, Check, ChevronLeft, ChevronRight, Clock3, Flag, ListChecks, Megaphone, Minus, Monitor, NotebookPen, Pause, PenSquare, Play, Plus, RotateCcw, SkipForward, Square, Timer, Tv, Undo2, Volume2, VolumeX, X,
} from 'lucide-react';
import {
  TV_LAYOUTS,
  TV_LAYOUT_LABELS,
  TV_COLOR_FLOWS,
  TV_COLOR_FLOW_LABELS,
  allowedActions,
  categoryLabel,
  classProgress,
  currentLoadIndex,
  displaySeconds,
  formatClock,
  normalizeNotices,
  pickRelevantClass,
  position,
  roundNav,
  suggestClassSwitch,
  transitionWarning,
  zonedParts,
  type Block,
  type ClockPosition,
  type RoundNav,
  type Segment,
} from '@workspace/timer-engine';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BrandLogo } from '@/components/brand-logo';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useFrame, useRoom, type UseRoomResult } from '../live/use-room';
import { useCoachRoom } from '../live/use-coach-room';
import { TvStage } from '../components/tv-stage';
import { CategoryTag, LiveBadge, ProgressTrack, SegmentedControl } from '../components/ds';
import { ConfirmButton, ConnectionPill, EmptyState, ErrorNote, StatusChip } from '../components/ui';
import { timerSummary } from '../components/block-view';
import { StaffInfoView } from '../components/staff-info';
import { EditStepsPanel } from '../components/edit-steps';
import { QuickTimerPanel } from '../components/quick-timer-panel';
import { TimeEditor } from '../components/time-editor';
import { AttendanceCard } from '../components/attendance-card';
import { ClassLinkPanel } from '../components/class-link-panel';
import { ProgramKindBadge } from './program-editor';
import type { ClassItem, NoteKind } from '../backend/types';

const BIG = 'z3-btn !min-h-[64px] !rounded-[20px] text-base';

type PrimaryCmd = { type: 'clock'; action: 'start' | 'pause' | 'resume' };
/** V1.6: o botão principal diz o RESULTADO (Iniciar preparação, Iniciar workout, Pausar, Retomar). */
export function primaryAction(timeline: Segment[], pos: ClockPosition, actions: string[]): { cmd: PrimaryCmd; label: string; testId: string; dark?: boolean } | null {
  const startLabel = (segment: Segment | null | undefined) => (!segment || segment.format === 'none' ? 'Iniciar aula' : segment.kind === 'prep' ? 'Iniciar preparação' : 'Iniciar workout');
  if (actions.includes('start')) return { cmd: { type: 'clock', action: 'start' }, label: startLabel(timeline[0]), testId: 'button-start' };
  if (actions.includes('pause')) return { cmd: { type: 'clock', action: 'pause' }, label: 'Pausar', testId: 'button-pause', dark: true };
  if (actions.includes('resume')) return pos.armed
    ? { cmd: { type: 'clock', action: 'resume' }, label: startLabel(pos.segment), testId: 'button-start-phase' }
    : { cmd: { type: 'clock', action: 'resume' }, label: 'Retomar', testId: 'button-resume' };
  return null;
}
const GENERAL_REF_MS = 60 * 60_000;
type Tab = 'aulas' | 'rapido' | 'obs';
const keyOf = (c: Pick<ClassItem, 'id' | 'slotId' | 'date'>) => c.id ?? `${c.slotId}:${c.date}`;
const isLiveStatus = (s?: string) => s === 'running' || s === 'paused';

/**
 * Painel do Coach: Aulas do dia (controle remoto da TV da sala), Cronômetro Rápido e Observações de aula.
 * Selecionar uma aula NUNCA coloca nada no ar: só "Carregar" e "Iniciar" mudam a TV, e só nesta sala.
 */
export function CommandCenterPage() {
  const { backend } = useTimer();
  const me = useTimerMe();
  const search = new URLSearchParams(useSearch());
  const wantedClass = search.get('aula');
  const { roomId, rooms, choose } = useCoachRoom(search.get('sala'));
  const live = useRoom(roomId);
  const { room, status, presence, clock, pending, lastResult, send } = live;
  const [tab, setTab] = useState<Tab>('aulas');
  const session = room?.session ?? null;
  useFrame(!!session && (isLiveStatus(session.clock.status) || session.startedAt !== null));
  const now = clock.now();
  const today = zonedParts(now).date;
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, today, today), queryFn: () => backend.listClasses(today, today) });
  const roomClasses = useMemo(() => (classes.data ?? []).filter((c) => c.roomId === roomId).sort((a, b) => a.startTime.localeCompare(b.startTime)), [classes.data, roomId]);

  // Pré-seleção: aula pedida na URL, a que está no ar, a atual ou a próxima (sem carregar nada).
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  useEffect(() => setSelectedKey(null), [roomId]);
  useEffect(() => {
    if (selectedKey || !roomClasses.length) return;
    const byId = (id: string | null | undefined) => roomClasses.find((c) => c.id && c.id === id);
    const relevant = pickRelevantClass(roomClasses.map((c) => ({ ...c, id: keyOf(c) })), now);
    const pick = byId(wantedClass) ?? byId(session?.classInstanceId) ?? (relevant.current ?? relevant.next ? roomClasses.find((c) => keyOf(c) === (relevant.current ?? relevant.next)!.id) : roomClasses[0]);
    if (pick) setSelectedKey(keyOf(pick));
  }, [roomClasses, selectedKey, wantedClass, session?.classInstanceId, now]);
  // Mantém a seleção quando um horário da grade vira aula registrada (ganha id).
  const selected = roomClasses.find((c) => keyOf(c) === selectedKey || `${c.slotId}:${c.date}` === selectedKey) ?? null;

  if (!roomId && me.isSuccess) return <EmptyState title="Nenhuma sala configurada">Peça a um administrador para cadastrar a sala em “Salas e TVs”.</EmptyState>;

  return (
    <div className="mx-auto max-w-[760px] pb-24" data-testid="command-center">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {rooms.length > 1 ? (
          <label className="z3-chip !py-0 pr-0"><Monitor size={13} />
            <select className="bg-transparent py-1 pr-2 font-bold outline-none" value={roomId ?? ''} onChange={(e) => choose(e.target.value)} aria-label="Sala" data-testid="select-room">
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
        ) : <span className="z3-chip"><Monitor size={13} /> {room?.roomName ?? '…'}</span>}
        <ConnectionPill status={status} extra={clock.rtt !== null ? `${Math.round(clock.rtt)} ms` : undefined} />
        <span className={`z3-chip ${presence?.displays ? '!bg-[var(--z3-cyan-soft)] !text-[var(--z3-cyan-ink)]' : ''}`} data-testid="tv-status"><Tv size={13} /> {presence?.displays ? `TV conectada (${presence.displays})` : 'TV não conectada'}</span>
        <button className="z3-chip" onClick={() => void send({ type: 'audio.set', patch: { muted: !room?.audio.muted } }, { label: room?.audio.muted ? 'Ativar som' : 'Silenciar' })} aria-pressed={room?.audio.muted} data-testid="toggle-mute">
          {room?.audio.muted ? <VolumeX size={13} /> : <Volume2 size={13} />} {room?.audio.muted ? 'Som desativado' : 'Som na TV'}
        </button>
      </div>

      {pending.length ? <p className="mb-2 text-xs font-semibold text-[var(--z3-text-3)]" role="status">Enviando: {pending.map((p) => p.label).join(', ')}…</p> : null}
      {lastResult && Date.now() - lastResult.at < 5000 ? (
        <p className={`mb-2 flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold ${lastResult.ok ? 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]' : 'bg-red-50 text-red-800'}`} role="status" data-testid="command-feedback">
          {lastResult.ok ? <Check size={15} /> : <X size={15} />} {lastResult.label}: {lastResult.ok ? (lastResult.code === 'duplicate' ? 'já aplicado' : 'confirmado') : lastResult.message}
          {lastResult.warning === 'clamped_to_elapsed' ? ' (a etapa terminou agora: redução maior que o tempo restante)' : ''}
        </p>
      ) : null}

      <div className="mb-3">
        <SegmentedControl value={tab} onChange={(v) => setTab(v as Tab)} label="Painel do coach" options={[{ value: 'aulas', label: 'Aulas e treinos' }, { value: 'rapido', label: 'Cronômetro Rápido' }, { value: 'obs', label: 'Observações e check-in' }]} />
      </div>

      {tab === 'aulas' ? (
        <div className="space-y-3">
          {room?.suspended ? <SuspendedCard live={live} /> : null}
          {session ? <LivePanel live={live} now={now} roomClasses={roomClasses} /> : null}
          {/* Painel principal (29/12/2026): treinos do Calendário → horário da aula → TV. */}
          <ClassLinkPanel roomId={roomId} today={today} />
          <TvRemote live={live} now={now} today={today} roomClasses={roomClasses} selected={selected} onSelect={(c) => setSelectedKey(keyOf(c))} loading={classes.isLoading} />
          <NoticeCard send={send} />
        </div>
      ) : null}
      {tab === 'rapido' ? (
        <div className="z3-surface p-4">
          <QuickTimerPanel room={room} send={send} roomReady={!!roomId} onStarted={() => setTab('aulas')} />
        </div>
      ) : null}
      {tab === 'obs' ? <NotesPanel roomClasses={roomClasses} selected={selected} onSelect={(c) => setSelectedKey(keyOf(c))} /> : null}
      <ErrorNote error={classes.error} />
    </div>
  );
}

// ---------------------------------------------------------------- aula guardada pelo Cronômetro Rápido

function SuspendedCard({ live }: { live: UseRoomResult }) {
  const { room, send } = live;
  const stash = room?.suspended;
  if (!stash) return null;
  const busy = isLiveStatus(room?.session?.clock.status);
  return (
    <div className="rounded-2xl border-2 border-[var(--z3-select)] bg-[var(--z3-select-soft)] p-3" data-testid="suspended-card">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--z3-select-ink)]">Aula guardada</p>
      <p className="mt-1 text-sm"><b>{stash.title}</b> foi pausada no ponto exato para o Cronômetro Rápido.</p>
      {busy ? <p className="mt-1 text-xs text-[var(--z3-text-3)]">Encerre o cronômetro rápido para escolher o que fazer.</p> : (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button className="z3-btn z3-btn-primary !min-h-[52px]" onClick={() => void send({ type: 'session.resumeSuspended' }, { label: 'Retomar aula' })} data-testid="button-resume-suspended"><Undo2 size={16} /> Retomar a aula daqui</button>
          <ConfirmButton className="z3-btn z3-btn-ghost !min-h-[52px]" confirmLabel="Descartar e ir para a Tela Livre" onConfirm={async () => { const r = await send({ type: 'session.discardSuspended' }, { label: 'Descartar aula guardada' }); if (r.ok && room?.session && !isLiveStatus(room.session.clock.status)) void send({ type: 'session.close' }, { label: 'Tela Livre' }); }} testId="button-discard-suspended">Tela Livre</ConfirmButton>
        </div>
      )}
      <p className="mt-2 text-[11px] text-[var(--z3-text-3)]">O próximo horário nunca é iniciado automaticamente.</p>
    </div>
  );
}

// ---------------------------------------------------------------- sessão no ar

function LivePanel({ live, now, roomClasses }: { live: UseRoomResult; now: number; roomClasses: ClassItem[] }) {
  const { backend } = useTimer();
  const me = useTimerMe();
  const qc = useQueryClient();
  const { room, presence, send } = live;
  const session = room!.session!;
  const [message, setMessage] = useState(session.message ?? '');
  const [editDesc, setEditDesc] = useState<string | null>(null);
  const [showAdjust, setShowAdjust] = useState(false);
  const [showTv, setShowTv] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => setMessage(session.message ?? ''), [session.message]);
  const pos = position(session.timeline, session.clock, now);
  const actions = allowedActions(session.clock);
  const isMine = session.controllerUserId === '' || session.controllerName === me.data?.name || me.data?.role === 'admin' || me.data?.role === 'head_coach';
  const currentBlock = pos.segment ? session.content.blocks[pos.segment.blockIndex] ?? null : null;
  const blockIndex = pos.segment?.blockIndex ?? 0;
  const warning = transitionWarning(session.timeline, pos);
  const nextBlock = session.content.blocks[warning.nextBlockIndex ?? blockIndex + 1] ?? null;
  const detail = useQuery({ queryKey: timerKeys.class(backend.kind, session.classInstanceId ?? 'none'), queryFn: () => backend.getClass(session.classInstanceId!), enabled: !!session.classInstanceId });
  const fullContent = detail.data?.content ?? null; // inclui anexos (a sessão ao vivo é leve e não os carrega)
  const fullBlock = currentBlock ? fullContent?.blocks.find((b) => b.id === currentBlock.id) ?? currentBlock : null;
  const cls = roomClasses.find((c) => c.id === session.classInstanceId) ?? null;
  const generalMs = session.startedAt ? Math.max(0, now - session.startedAt) : 0;
  const isClass = session.kind === 'class';
  const finishedOrIdle = !isLiveStatus(session.clock.status);
  const primary = primaryAction(session.timeline, pos, actions);
  const inPrep = pos.segment?.kind === 'prep' && actions.includes('skipPrep');
  const timedStep = !!pos.segment && pos.segment.format !== 'none';
  const rounds = roundNav(session.timeline, pos);
  const firstOfPhase = pos.segment ? (pos.segment.kind === 'prep' ? pos.segment.index : session.timeline.find((x) => x.blockIndex === pos.segment!.blockIndex && x.kind !== 'prep')?.index ?? pos.segment.index) : 0;
  const forTimeRunning = !!pos.segment && pos.segment.kind === 'work' && pos.segment.direction === 'up' && pos.segment.format !== 'none' && pos.phase === 'running' && !pos.awaitingNext;
  const phaseProgress = !pos.armed && (pos.elapsedMs > 0 || pos.segmentIndex > firstOfPhase);

  // Atalhos de teclado apenas para ações não destrutivas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (primary) void send(primary.cmd, { label: primary.label });
      }
      if (e.key === 'ArrowRight' && actions.includes('stepNext')) void send({ type: 'clock', action: 'stepNext', expectSegment: pos.segmentIndex }, { label: 'Avançar etapa' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, pos.segmentIndex, send, primary]);

  return (
    <div className="space-y-3">
      <div className="z3-dark-surface overflow-hidden" data-testid="command-header">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <BrandLogo tone="dark" height={18} />
          <LiveBadge phase={pos.phase} dark />
        </div>
        <div className="px-4 pt-3">
          <p className="truncate text-base font-bold">{session.kind === 'quick' ? `Cronômetro rápido · ${session.title}` : session.title}</p>
          <p className="truncate text-xs text-white/60">{session.coachName ? `Coach ${session.coachName}` : 'Cronômetro rápido'} · controle: {session.controllerName ?? '—'} · {presence?.displays ? 'TV conectada' : 'TV desconectada'}</p>
        </div>
        <div className="px-4 pb-4 pt-3 text-center">
          <div className="flex items-center justify-center gap-2">
            {currentBlock ? <CategoryTag block={currentBlock} active dark /> : null}
            <span className="text-sm font-semibold text-white/80" data-testid="step-name">{currentBlock ? (currentBlock.name || categoryLabel(currentBlock)) : '—'}</span>
          </div>
          <p className="mt-0.5 text-xs text-white/60" data-testid="step-type">
            {currentBlock ? timerSummary(currentBlock) : ''}{pos.segment?.kind === 'prep' ? ' · largada' : pos.segment?.label && pos.segment.label !== currentBlock?.name ? ` · ${pos.segment.label}` : ''}{pos.segment?.round ? ` · ${pos.segment.round}/${pos.segment.totalRounds}` : ''}
          </p>
          <p className="z3-digits mt-1 text-[clamp(4.8rem,26vw,9rem)] font-bold leading-[0.9]" style={{ color: pos.phase === 'paused' && !pos.armed ? 'rgba(255,255,255,.55)' : '#fff' }} data-testid="command-clock" aria-live="off">{formatClock(displaySeconds(pos) * 1000)}</p>
          {pos.phase === 'transition' ? <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--z3-cyan)]">Tempo da etapa encerrado · quadro mantido na TV</p> : null}
          {pos.armed ? <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--z3-cyan)]" data-testid="phase-armed">{pos.segment?.kind === 'prep' ? 'Preparação congelada' : 'Workout congelado'} · aguardando “Iniciar”</p> : null}
          <div className="mt-3 grid grid-cols-2 gap-2 text-left">
            <div className="rounded-lg bg-white/5 px-3 py-2" data-testid="general-clock">
              <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.1em] text-white/55"><Clock3 size={12} /> Relógio geral</p>
              <p className="z3-digits text-2xl font-bold">{formatClock(generalMs)} <span className="text-sm text-white/45">/ 60:00</span></p>
            </div>
            <div className="rounded-lg bg-white/5 px-3 py-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-white/55">Etapa {blockIndex + 1} de {session.content.blocks.length}</p>
              <p className="z3-digits text-2xl font-bold">{formatClock(pos.sportElapsedMs)} <span className="text-sm text-white/45">esportivo</span></p>
            </div>
          </div>
          <div className="mt-3 space-y-2 text-left">
            <ProgressTrack value={pos.segmentProgress ?? 0} label="Etapa" dark />
            <ProgressTrack value={Math.min(1, generalMs / GENERAL_REF_MS)} label="Referência de 60 min" dark tone="purple" />
            {isClass ? <ProgressTrack value={classProgress(session.content, session.timeline, pos)} label="Progresso do treino" dark /> : null}
          </div>
          <p className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-left text-xs text-white/70">
            <span>Próxima etapa</span>
            {nextBlock ? <span className="flex min-w-0 items-center gap-2"><CategoryTag block={nextBlock} dark /><b className="truncate text-white">{nextBlock.name || categoryLabel(nextBlock)}</b></span> : <b className="text-white">Fim do treino</b>}
          </p>
        </div>
      </div>

      {warning.show ? (
        <div className="rounded-2xl border-2 border-[var(--z3-select)] bg-[var(--z3-select-soft)] p-3" role="alert" data-testid="transition-warning">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--z3-select-ink)]">Mudança de etapa</p>
          <p className="mt-1 flex items-baseline justify-between gap-2">
            <span className="truncate text-base font-bold">{nextBlock ? (nextBlock.name || categoryLabel(nextBlock)) : 'Próxima etapa'}</span>
            {pos.phase === 'transition' ? <span className="shrink-0 rounded-md bg-[var(--z3-select)] px-2 py-0.5 text-xs font-bold uppercase tracking-[0.1em] text-white">Aguardando você</span> : <span className="z3-digits text-3xl font-bold tabular-nums">{formatClock(Math.ceil((warning.remainingMs ?? 0) / 1000) * 1000)}</span>}
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <button className="z3-btn z3-btn-primary !min-h-[52px] !rounded-2xl" onClick={() => void send({ type: 'clock', action: 'next', expectSegment: pos.segmentIndex }, { label: 'Confirmar transição' })} data-testid="button-confirm-transition">Confirmar</button>
            <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" onClick={() => void send({ type: 'clock.adjust', deltaMs: 60_000 }, { label: 'Adiar +1 min' })} data-testid="button-postpone">Adiar +1 min</button>
            <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" disabled={pos.phase === 'transition'} onClick={() => void send({ type: 'clock', action: 'hold' }, { label: 'Segurar etapa' })} data-testid="button-hold">Segurar</button>
          </div>
          <p className="mt-2 text-[11px] text-[var(--z3-text-3)]">{pos.segment?.transition === 'auto' && pos.phase !== 'transition' ? 'Transição automática: sem intervenção, a próxima etapa começa ao fim da contagem.' : 'A próxima etapa só começa quando você confirmar.'}</p>
        </div>
      ) : null}

      {rounds && currentBlock ? (
        <RoundControls
          block={currentBlock}
          nav={rounds}
          loadIndex={currentLoadIndex(currentBlock, pos, true)}
          onPrev={() => void send({ type: 'clock', action: 'prev', expectSegment: pos.segmentIndex }, { label: rounds.unit === 'intervalo' ? 'Intervalo anterior' : 'Round anterior' })}
          onNext={() => void send({ type: 'clock', action: 'next', expectSegment: pos.segmentIndex }, { label: rounds.unit === 'intervalo' ? 'Próximo intervalo' : 'Próximo round' })}
        />
      ) : null}

      {/* V1.6: ação principal com rótulo do resultado, fixa ao alcance do polegar no celular. */}
      <div className="sticky bottom-0 z-20 -mx-1 space-y-2 rounded-t-2xl bg-background/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur md:static md:bg-transparent md:p-0 md:backdrop-blur-none" data-testid="step-controls">
        {primary ? (
          <button className={`${BIG} ${primary.dark ? 'z3-btn-dark' : 'z3-btn-primary'} w-full`} onClick={() => void send(primary.cmd, { label: primary.label })} data-testid={primary.testId}>
            {primary.dark ? <Pause size={22} /> : <Play size={22} />} {primary.label}
          </button>
        ) : null}
        <div className="grid grid-cols-3 gap-2">
          {inPrep ? (
            <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" onClick={() => void send({ type: 'clock', action: 'skipPrep' }, { label: 'Pular preparação' })} data-testid="button-skip-prep"><SkipForward size={16} /> Pular preparação</button>
          ) : null}
          {forTimeRunning ? (
            <button className="z3-btn z3-btn-dark !min-h-[52px] !rounded-2xl" onClick={() => void send(pos.durationMs !== null ? { type: 'clock.setTime', valueMs: 0 } : { type: 'clock', action: 'next', expectSegment: pos.segmentIndex }, { label: 'Concluir For Time' })} data-testid="button-finish-fortime"><Flag size={16} /> Concluir For Time</button>
          ) : null}
          {actions.includes('setTime') && pos.durationMs !== null ? (
            <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" aria-pressed={showAdjust} onClick={() => setShowAdjust(!showAdjust)} data-testid="button-edit-time"><Timer size={16} /> Editar tempo</button>
          ) : null}
          {actions.includes('resetPhase') && timedStep ? (
            phaseProgress ? (
              <ConfirmButton className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" confirmLabel={inPrep ? 'Reiniciar preparação' : 'Reiniciar workout'} onConfirm={() => void send({ type: 'clock', action: 'resetPhase' }, { label: 'Reiniciar' })} testId="button-reset-phase"><RotateCcw size={16} /> Reiniciar</ConfirmButton>
            ) : (
              <button className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" onClick={() => void send({ type: 'clock', action: 'resetPhase' }, { label: 'Reiniciar' })} data-testid="button-reset-phase"><RotateCcw size={16} /> Reiniciar</button>
            )
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {actions.includes('stepPrev') ? (
            <button className={`${BIG} z3-btn-ghost`} disabled={blockIndex === 0} onClick={() => void send({ type: 'clock', action: 'stepPrev', expectSegment: pos.segmentIndex }, { label: 'Voltar etapa' })} data-testid="button-prev"><ChevronLeft size={20} /> Voltar etapa</button>
          ) : null}
          {actions.includes('stepNext') ? (
            <button className={`${BIG} ${pos.phase === 'transition' ? 'z3-btn-primary' : 'z3-btn-ghost'}`} onClick={() => void send({ type: 'clock', action: 'stepNext', expectSegment: pos.segmentIndex }, { label: 'Avançar etapa' })} data-testid="button-next">Avançar etapa <ChevronRight size={20} /></button>
          ) : null}
        </div>
      </div>
      {actions.includes('stepNext') ? <p className="text-[11px] text-[var(--z3-text-3)]">Selecionar uma etapa deixa a preparação congelada; só “Iniciar” dispara o tempo. Voltar a uma etapa já feita retoma pausado de onde parou.</p> : null}

      {showAdjust && actions.includes('setTime') && pos.durationMs !== null && pos.segment ? (
        <TimeEditor
          segments={session.timeline}
          clock={session.clock}
          pos={pos}
          onCancel={() => setShowAdjust(false)}
          onConfirm={(edit) => { void send({ type: 'clock.setTime', ...edit }, { label: 'Editar tempo' }); setShowAdjust(false); }}
        />
      ) : null}

      {currentBlock && ['amrap', 'rounds_for_time', 'for_time'].includes(currentBlock.timer.format) ? (
        <div className="z3-surface flex items-center justify-between gap-3 p-3">
          <span className="text-sm font-semibold">Rounds marcados (manual)</span>
          <span className="flex items-center gap-2">
            <button className="z3-btn z3-btn-ghost !min-h-11 !px-3" onClick={() => void send({ type: 'session.rounds', blockId: currentBlock.id, delta: -1 }, { label: 'Round −1' })} aria-label="Diminuir round"><Minus size={16} /></button>
            <span className="z3-digits w-10 text-center text-3xl font-extrabold">{session.roundCounts[currentBlock.id] ?? 0}</span>
            <button className="z3-btn z3-btn-dark !min-h-11 !px-3" onClick={() => void send({ type: 'session.rounds', blockId: currentBlock.id, delta: 1 }, { label: 'Round +1' })} aria-label="Aumentar round"><Plus size={16} /></button>
          </span>
        </div>
      ) : null}

      {fullBlock ? (
        <div className="space-y-2" data-testid="coach-step-context">
          {fullBlock.descriptionMode === 'full' && fullBlock.description ? (
            <div className="z3-surface p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--z3-text-3)]">Descrição completa da etapa</p>
              <p className="mt-1 whitespace-pre-line text-sm">{fullBlock.description}</p>
            </div>
          ) : null}
          <StaffInfoView info={fullBlock.staffInfo} title={`Ao profissional · ${fullBlock.name || 'etapa atual'}`} />
          <StaffInfoView info={fullContent?.staffInfo} compact title="Ao profissional · geral do treino" />
          {fullBlock.coachNotes ? <p className="rounded-xl border border-dashed border-[var(--z3-purple)] bg-[var(--z3-purple-soft)] p-2 text-xs"><b>Nota privada:</b> {fullBlock.coachNotes}</p> : null}
        </div>
      ) : null}

      <div className="z3-surface space-y-3 p-4">
        {isClass && cls && fullContent ? (
          <button className="z3-btn z3-btn-ghost w-full" onClick={() => setEditing(true)} data-testid="button-edit-steps"><PenSquare size={15} /> Editar etapas (outros horários)</button>
        ) : null}
        <label className="block text-sm font-semibold">Mensagem na TV
          <span className="mt-1 flex gap-2">
            <input className="z3-input" maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ex.: Scaled: troque C2B por ring row" data-testid="input-tv-message" />
            <button className="z3-btn z3-btn-dark" onClick={() => void send({ type: 'session.message', text: message || null }, { label: 'Mensagem' })}>Enviar</button>
          </span>
        </label>
        {currentBlock ? (
          editDesc === null ? (
            <button className="z3-btn z3-btn-ghost w-full" onClick={() => setEditDesc(currentBlock.description)} data-testid="button-edit-description">Alterar descrição da etapa atual (só nesta sessão)</button>
          ) : (
            <div className="space-y-2">
              <textarea className="z3-input min-h-[90px]" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
              <p className="text-xs text-[var(--z3-text-3)]">Muda somente esta execução (a TV atualiza na hora, sem reiniciar o cronômetro). O treino salvo não é alterado.</p>
              <div className="flex gap-2">
                <button className="z3-btn z3-btn-primary" onClick={() => { void send({ type: 'session.updateBlock', blockId: currentBlock.id, patch: { description: editDesc } }, { label: 'Descrição' }); setEditDesc(null); }}>Aplicar</button>
                <button className="z3-btn z3-btn-ghost" onClick={() => setEditDesc(null)}>Cancelar</button>
              </div>
            </div>
          )
        ) : null}
        <label className="block text-sm font-semibold">Cor da TV
          <select className="z3-input mt-1" value={room?.display.colorFlow ?? 'roxo'} onChange={(e) => void send({ type: 'display.set', patch: { colorFlow: e.target.value as (typeof TV_COLOR_FLOWS)[number] } }, { label: 'Cor da TV' })} data-testid="select-tv-color">
            {TV_COLOR_FLOWS.map((c) => <option key={c} value={c}>{TV_COLOR_FLOW_LABELS[c]}</option>)}
          </select>
          <span className="mt-1 block text-xs font-normal text-[var(--z3-text-3)]">O fundo muda de cor com o tempo da etapa. Vale para todas as TVs desta sala.</span>
        </label>
        <label className="block text-sm font-semibold">Painel da TV
          <select className="z3-input mt-1" value={room?.display.rotation === 'manual' ? room.display.layout : 'auto'} onChange={(e) => void send(e.target.value === 'auto' ? { type: 'display.set', patch: { rotation: 'stage' } } : { type: 'display.set', patch: { rotation: 'manual', layout: e.target.value as (typeof TV_LAYOUTS)[number] } }, { label: 'Painel da TV' })} data-testid="select-tv-layout">
            <option value="auto">Automático por etapa</option>
            {TV_LAYOUTS.map((l) => <option key={l} value={l}>{TV_LAYOUT_LABELS[l]}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="z3-btn z3-btn-ghost" onClick={() => void send({ type: 'oneShot', kind: 'attention' }, { label: 'Alerta na TV' })}><BellRing size={15} /> Alerta</button>
          <button className="z3-btn z3-btn-ghost" onClick={() => setShowTv((v) => !v)} data-testid="toggle-tv-preview"><Tv size={15} /> {showTv ? 'Ocultar' : 'Prévia da TV'}</button>
        </div>
      </div>

      {showTv ? (
        <div className="overflow-hidden rounded-[16px]">
          <TvStage roomName={room?.roomName ?? ''} room={room} pos={pos} nowMs={now} preview />
        </div>
      ) : null}

      <div className="z3-surface flex flex-wrap gap-2 p-3">
        {actions.includes('finish') ? <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Encerrar aula" onConfirm={() => void send({ type: 'clock', action: 'finish' }, { label: 'Encerrar aula' })} testId="button-finish"><Flag size={15} /> Encerrar aula</ConfirmButton> : null}
        <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Reiniciar a aula inteira do zero" onConfirm={() => void send({ type: 'clock', action: 'reset' }, { label: 'Reiniciar aula' })} testId="button-reset"><RotateCcw size={15} /> Reiniciar aula inteira</ConfirmButton>
        {actions.includes('cancel') ? <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Cancelar sessão" onConfirm={() => void send({ type: 'clock', action: 'cancel' }, { label: 'Cancelar' })}><Square size={15} /> Cancelar</ConfirmButton> : null}
        {finishedOrIdle ? <button className="z3-btn z3-btn-ghost" onClick={() => void send({ type: 'session.close' }, { label: 'Tela Livre' })} data-testid="button-close-session"><Monitor size={15} /> Tela Livre</button> : null}
        {!isMine ? <button className="z3-btn z3-btn-dark" onClick={() => void send({ type: 'session.takeover' }, { label: 'Assumir controle' })}>Assumir controle</button> : null}
      </div>

      <details className="z3-surface p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Etapas desta sessão</summary>
        <ol className="mt-2 space-y-1">
          {session.content.blocks.map((b, i) => (
            <li key={b.id} className={`flex items-center justify-between rounded-lg px-2 py-1 ${currentBlock?.id === b.id ? 'bg-[var(--z3-cyan-soft)] font-bold' : ''}`}>
              <span>{i + 1}. {categoryLabel(b)} · {b.name || timerSummary(b)}{session.clock.stepMemory?.[i] && i !== blockIndex ? ' · ponto guardado' : ''}</span>
              <button className="text-xs underline" onClick={() => void send({ type: 'display.set', patch: { focusBlockId: room?.display.focusBlockId === b.id ? null : b.id } }, { label: 'Destacar na TV' })}>{room?.display.focusBlockId === b.id ? 'remover destaque' : 'mostrar na TV'}</button>
            </li>
          ))}
        </ol>
      </details>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar etapas</DialogTitle>
            <DialogDescription>A aula no ar não é alterada nem reiniciada (ajuste-a pelos controles ao vivo). Salve para outros horários desta data.</DialogDescription>
          </DialogHeader>
          {cls && fullContent ? <EditStepsPanel cls={cls} content={fullContent} onDone={() => { setEditing(false); void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }); }} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------- controle remoto da TV desta sala

function TvRemote({ live, now, today, roomClasses, selected, onSelect, loading }: {
  live: UseRoomResult; now: number; today: string; roomClasses: ClassItem[]; selected: ClassItem | null; onSelect: (c: ClassItem) => void; loading: boolean;
}) {
  const { backend } = useTimer();
  const me = useTimerMe();
  const qc = useQueryClient();
  const canAssign = useCan('class.assign');
  const canControl = useCan('session.control');
  const { room, send } = live;
  const session = room?.session ?? null;
  const onAir = session && isLiveStatus(session.clock.status);
  const programs = useQuery({ queryKey: timerKeys.programs(backend.kind, today, today), queryFn: () => backend.listPrograms(today, today) });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const manualLink = settings.data?.workout_link === 'manual';
  const [editing, setEditing] = useState<{ cls: ClassItem; content: import('@workspace/timer-engine').ProgramContent } | null>(null);
  const ensure = async (c: ClassItem) => (c.id ? c : backend.ensureClass(c.slotId!, c.date));
  // Abre o editor já preenchido com as etapas efetivas do horário (materializa a aula se ainda for só da grade).
  const openEditor = useMutation({
    mutationFn: async (c: ClassItem) => {
      const real = await ensure(c);
      const d = await backend.getClass(real.id!);
      if (!d.content) throw new Error('Este horário ainda não tem treino publicado para editar.');
      return { cls: { ...c, ...real }, content: d.content };
    },
    onSuccess: (v) => setEditing(v),
  });
  const load = useMutation({
    mutationFn: async ({ c, force }: { c: ClassItem; force: boolean }) => {
      const real = await ensure(c);
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      const result = await send({ type: 'session.loadClass', classInstanceId: real.id!, force }, { label: `Carregar ${c.startTime}` });
      if (!result.ok) throw new Error(result.message ?? 'Não foi possível carregar.');
      return result;
    },
  });
  // Trocar o horário da TV (29/12/2026): sempre pergunta "tem certeza" quando outra aula está na TV e
  // oferece finalizar a anterior (fica registrada como encerrada) antes de carregar a nova.
  const [pending, setPending] = useState<{ c: ClassItem; at: 'top' | 'selected' } | null>(null);
  const requestLoad = (c: ClassItem, at: 'top' | 'selected' = 'top') => {
    const other = session && !(c.id && session.classInstanceId === c.id);
    if (other) setPending({ c, at });
    else load.mutate({ c, force: false });
  };
  const switchClass = useMutation({
    mutationFn: async ({ c, finishPrevious }: { c: ClassItem; finishPrevious: boolean }) => {
      if (finishPrevious && session && isLiveStatus(session.clock.status)) {
        const done = await send({ type: 'clock', action: 'finish' }, { label: 'Finalizar aula anterior' });
        if (!done.ok) throw new Error(done.message ?? 'Não foi possível finalizar a aula anterior.');
      }
      return load.mutateAsync({ c, force: true });
    },
    onSuccess: () => setPending(null),
  });
  const activate = useMutation({
    mutationFn: async ({ c, programId }: { c: ClassItem; programId: string | null }) => {
      const real = await ensure(c);
      return backend.activateProgram(real.id!, programId, 'class', false);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }),
  });
  const coach = (id: string | null) => members.data?.find((m) => m.id === id)?.displayName ?? 'Sem coach';
  const dayPrograms = [...(programs.data ?? [])].filter((p) => p.status === 'published' || canAssign).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'main' ? -1 : 1));
  const currentTime = zonedParts(now).time;
  const afterSession = session?.classInstanceId ? roomClasses.find((c) => c.id === session.classInstanceId)?.startTime ?? currentTime : currentTime;
  const nextClass = roomClasses.find((c) => c.startTime > afterSession && c.status === 'scheduled') ?? null;
  const own = (c: ClassItem) => !!me.data?.memberId && c.coachId === me.data.memberId;
  const canActivateOn = (c: ClassItem) => canAssign || (own(c) && canControl);
  const selectedIsOnAir = !!selected?.id && session?.classInstanceId === selected.id;
  // Sugestão de troca de aula pelo horário de Brasília (nunca troca sozinha: o coach confirma).
  const [dismissed, setDismissed] = useState<string | null>(null);
  const loadedKey = session?.classInstanceId ? (() => { const c = roomClasses.find((x) => x.id === session.classInstanceId); return c ? keyOf(c) : null; })() : null;
  const suggestion = canControl && !loading ? suggestClassSwitch(roomClasses.map((c) => ({ ...c, key: keyOf(c) })), currentTime.slice(0, 5), loadedKey) : null;
  const showSuggestion = suggestion && dismissed !== suggestion.cls.key && !(session && session.clock.status === 'running' && suggestion.reason === 'upcoming' && !loadedKey);

  // A confirmação aparece junto do botão que o coach tocou.
  const switchBox = (at: 'top' | 'selected') => (pending && pending.at === at && session ? (() => {
        const prev = session.classInstanceId ? roomClasses.find((x) => x.id === session.classInstanceId) : null;
        const prevLabel = prev ? `a aula das ${prev.startTime}` : session.kind === 'quick' ? 'o cronômetro rápido' : `“${session.title}”`;
        const state = onAir ? (session.clock.status === 'paused' ? 'pausada' : 'em andamento') : session.clock.status === 'finished' ? 'concluída' : 'carregada, ainda não iniciada';
        const noWorkout = !pending.c.programId && !pending.c.hasOverride && (manualLink || !(programs.data ?? []).some((p) => p.kind === 'main' && p.status === 'published'));
        return (
          <div className="rounded-2xl border border-[#f2c94c] bg-[#fff8e1] p-3 text-sm text-[#5c4400]" role="alertdialog" aria-label="Confirmar troca de horário" data-testid="switch-confirm">
            <p className="font-extrabold">Tem certeza de mudar o horário da TV?</p>
            <p className="mt-1 text-xs">A TV está com {prevLabel} ({state}). Ao confirmar, {onAir ? <><b>{prevLabel} é finalizada</b> e </> : null}a aula das <b>{pending.c.startTime}</b> fica pronta na TV. O cronômetro só começa em “Iniciar”.</p>
            {noWorkout ? <p className="mt-1 text-xs font-bold" data-testid="switch-no-workout">Atenção: a aula das {pending.c.startTime} ainda não tem treino vinculado. Vincule o treino antes de carregar.</p> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="z3-btn z3-btn-dark !min-h-9" disabled={switchClass.isPending || noWorkout} onClick={() => switchClass.mutate({ c: pending.c, finishPrevious: true })} data-testid="switch-confirm-yes">{onAir ? `Sim, finalizar ${prev?.startTime ?? 'a anterior'} e carregar ${pending.c.startTime}` : `Sim, carregar ${pending.c.startTime}`}</button>
              <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setPending(null)} data-testid="switch-confirm-cancel">Cancelar</button>
            </div>
            <ErrorNote error={switchClass.error} />
          </div>
        );
      })() : null);

  return (
    <div className="z3-surface space-y-3 p-4" data-testid="tv-remote">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="z3-eyebrow">controle da TV · {room?.roomName ?? 'sala'}</p>
        <span className="z3-chip" data-testid="on-air">{session ? (onAir ? `No ar: ${session.title}` : session.clock.status === 'finished' ? `Último quadro: ${session.title}` : `Carregada: ${session.title}`) : 'Tela Livre'}</span>
      </div>
      {showSuggestion && suggestion ? (
        <div className="rounded-2xl border border-[#f2c94c] bg-[#fff8e1] p-3 text-sm text-[#5c4400]" role="status" data-testid="class-switch-suggestion">
          <p className="flex items-center gap-2 font-extrabold"><BellRing size={15} /> Atenção: aula diferente</p>
          <p className="mt-1 text-xs">
            {suggestion.reason === 'current' ? 'Pelo horário de Brasília, agora é a aula das ' : 'Pelo horário de Brasília, a próxima aula começa às '}
            <b>{suggestion.cls.startTime}</b> ({suggestion.cls.title} · {coach(suggestion.cls.coachId)}).
            {' '}{session ? <>A TV está com <b>{session.title}</b>.</> : 'A TV está em Tela Livre.'} A troca é manual.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={`z3-btn ${onAir ? 'z3-btn-dark' : 'z3-btn-primary'} !min-h-9`} disabled={load.isPending} onClick={() => requestLoad(suggestion.cls)} data-testid="button-switch-class">{onAir ? <>Trocar para {suggestion.cls.startTime}</> : <><Play size={14} /> Carregar {suggestion.cls.startTime}</>}</button>
            <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setDismissed(suggestion.cls.key)} data-testid="button-dismiss-switch">Agora não</button>
          </div>
          {!selected ? <ErrorNote error={load.error} /> : null}
        </div>
      ) : null}
      {switchBox('top')}
      {session && !onAir ? (
        <div className="flex flex-wrap gap-2">
          {nextClass ? <button className="z3-btn z3-btn-primary" disabled={load.isPending} onClick={() => requestLoad(nextClass)} data-testid="button-load-next">Carregar próximo horário ({nextClass.startTime})</button> : null}
          <button className="z3-btn z3-btn-ghost" onClick={() => void send({ type: 'session.close' }, { label: 'Tela Livre' })} data-testid="button-free-screen"><Monitor size={15} /> Voltar à Tela Livre</button>
        </div>
      ) : null}
      {loading ? <div className="skeleton h-16 rounded-xl" /> : null}
      {!loading && roomClasses.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]">Nenhum horário hoje nesta sala.</p> : null}
      <ul className="space-y-1.5" data-testid="day-times">
        {roomClasses.map((c) => {
          const isSel = selected && keyOf(selected) === keyOf(c);
          const onAirHere = !!c.id && session?.classInstanceId === c.id;
          return (
            <li key={keyOf(c)}>
              <button className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left ${isSel ? 'z3-row-selected border-[var(--z3-select)]' : 'border-[var(--z3-border)]'}`} aria-pressed={!!isSel} onClick={() => onSelect(c)} data-testid={`time-${c.startTime}`}>
                <span className="z3-digits text-2xl font-extrabold">{c.startTime}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{c.label || c.title} · {coach(c.coachId)}</span>
                  <span className="block truncate text-xs text-[var(--z3-text-3)]">
                    {c.programId ? `treino: ${programs.data?.find((p) => p.id === c.programId)?.title ?? 'vinculado'}` : manualLink ? 'sem treino vinculado' : 'treino padrão do dia'}
                    {c.hasOverride ? ` · etapas adaptadas${c.overrideByName ? ` por ${c.overrideByName}` : ''}` : ''}
                  </span>
                </span>
                {onAirHere ? <span className="z3-chip !bg-[var(--z3-cyan)] !text-[var(--z3-graphite)]">no ar</span> : <StatusChip status={c.status} />}
              </button>
            </li>
          );
        })}
      </ul>

      {selected ? (
        <div className="space-y-2 rounded-2xl bg-[var(--z3-surface-2)] p-3" data-testid="selected-class">
          <p className="text-sm font-bold">{selected.startTime} · {selected.label || selected.title}</p>
          {selected.hasOverride && selected.overrideByName ? <p className="text-xs" data-testid="altered-by">Alterado pelo profissional {selected.overrideByName}</p> : null}
          <ul className="space-y-1">
            {dayPrograms.map((p) => {
              const active = selected.programId ? selected.programId === p.id : !manualLink && p.kind === 'main';
              const linkId = manualLink || p.kind !== 'main' ? p.id : null;
              return (
                <li key={p.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-sm ${active ? 'border-[var(--z3-select)] bg-[var(--z3-select-soft)]' : 'border-[var(--z3-border)]'}`}>
                  <span className="flex items-center gap-2"><ProgramKindBadge kind={p.kind} /> <b>{p.title}</b></span>
                  {active ? <span className="text-xs font-bold text-[var(--z3-select-ink)]">nesta aula</span> : canActivateOn(selected) && selected.status === 'scheduled' ? (
                    <button className="z3-btn z3-btn-ghost !min-h-8" disabled={activate.isPending} onClick={() => activate.mutate({ c: selected, programId: linkId })} data-testid={`activate-${p.id}`}>{manualLink ? 'Vincular nesta aula' : p.kind === 'main' ? 'Voltar ao padrão' : 'Ativar só nesta aula'}</button>
                  ) : null}
                </li>
              );
            })}
            {dayPrograms.length === 0 ? <li className="text-xs text-[var(--z3-text-3)]">Nenhum treino publicado hoje.</li> : null}
            {manualLink && selected.programId && canActivateOn(selected) && selected.status === 'scheduled' ? (
              <li><button className="z3-btn z3-btn-ghost !min-h-8 text-xs" disabled={activate.isPending} onClick={() => activate.mutate({ c: selected, programId: null })} data-testid="button-unlink-selected">Desvincular treino (TV: “Aguardando o treino”)</button></li>
            ) : null}
          </ul>
          <p className="text-[11px] text-[var(--z3-text-3)]">Ativar um opcional muda só este horário; o treino padrão e os outros horários continuam iguais.</p>
          <div className="flex flex-wrap gap-2">
            {selectedIsOnAir ? null : (
              <button className={`z3-btn ${onAir ? 'z3-btn-dark' : 'z3-btn-primary'}`} disabled={load.isPending || selected.status === 'cancelled'} onClick={() => requestLoad(selected, 'selected')} data-testid="button-load-selected"><Play size={15} /> Carregar {selected.startTime} na TV</button>
            )}
            {!selectedIsOnAir && selected.status === 'scheduled' ? <button className="z3-btn z3-btn-ghost" disabled={openEditor.isPending} onClick={() => openEditor.mutate(selected)} data-testid="button-edit-steps-selected"><PenSquare size={15} /> Editar etapas</button> : null}
          </div>
          {switchBox('selected')}
          <p className="text-[11px] text-[var(--z3-text-3)]">Carregar deixa a aula pronta na TV; o cronômetro só começa em “Iniciar”.</p>
          <ErrorNote error={load.error ?? activate.error ?? openEditor.error} />
        </div>
      ) : null}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar etapas · {editing?.cls.startTime}</DialogTitle>
            <DialogDescription>Abre com as etapas atuais deste horário. Nada vai para a TV ao salvar.</DialogDescription>
          </DialogHeader>
          {editing ? <EditStepsPanel cls={editing.cls} content={editing.content} onDone={() => { setEditing(null); void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }); }} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------- avisos na TV

function NoticeCard({ send }: { send: UseRoomResult['send'] }) {
  const { backend } = useTimer();
  const settings = useQuery({ queryKey: ['timer', backend.kind, 'settings'], queryFn: () => backend.getSettings() });
  const notices = normalizeNotices(settings.data?.announcements).filter((n) => n.active);
  const [noticeId, setNoticeId] = useState('');
  const [quick, setQuick] = useState({ title: '', message: '' });
  return (
    <div className="z3-surface space-y-2 p-4" data-testid="notice-card">
      <p className="flex items-center gap-2 font-bold"><Megaphone size={16} /> Aviso na TV desta sala</p>
      <p className="text-xs text-[var(--z3-text-3)]">Aparece por alguns segundos sem reiniciar nem trocar o cronômetro. Avisos institucionais continuam com as regras deles.</p>
      {notices.length ? (
        <div className="flex gap-2">
          <select className="z3-input" value={noticeId} onChange={(e) => setNoticeId(e.target.value)} aria-label="Aviso cadastrado" data-testid="select-notice">
            <option value="">Aviso cadastrado…</option>
            {notices.map((n) => <option key={n.id} value={n.id}>{n.title || n.message.slice(0, 40)}</option>)}
          </select>
          <button className="z3-btn z3-btn-dark" disabled={!noticeId} onClick={() => void send({ type: 'oneShot', kind: 'notice', noticeId }, { label: 'Exibir aviso na TV' })} data-testid="button-show-notice">Exibir na TV</button>
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
        <input className="z3-input" maxLength={80} placeholder="Título (opcional)" value={quick.title} onChange={(e) => setQuick({ ...quick, title: e.target.value })} aria-label="Título do aviso rápido" />
        <input className="z3-input" maxLength={280} placeholder="Aviso rápido" value={quick.message} onChange={(e) => setQuick({ ...quick, message: e.target.value })} aria-label="Texto do aviso rápido" data-testid="input-quick-notice" />
        <button className="z3-btn z3-btn-primary" disabled={!quick.title.trim() && !quick.message.trim()} onClick={async () => { const r = await send({ type: 'oneShot', kind: 'notice', title: quick.title.trim() || undefined, message: quick.message.trim() || undefined }, { label: 'Exibir aviso rápido' }); if (r.ok) setQuick({ title: '', message: '' }); }} data-testid="button-show-quick-notice">Exibir na TV</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- observações de aula + auditoria

function NotesPanel({ roomClasses, selected, onSelect }: { roomClasses: ClassItem[]; selected: ClassItem | null; onSelect: (c: ClassItem) => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const canAssign = useCan('class.assign');
  const canControl = useCan('session.control');
  const [kind, setKind] = useState<NoteKind>('tecnica');
  const [filter, setFilter] = useState<'all' | NoteKind>('all');
  const draftKey = (k: NoteKind) => `z3.v16.note.${selected?.id ?? 'none'}.${k}`;
  const [text, setTextRaw] = useState('');
  // Rascunho por aula e tipo (recuperado se a página recarregar antes de registrar).
  useEffect(() => { setTextRaw(localStorage.getItem(draftKey(kind)) ?? ''); }, [selected?.id, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const setText = (v: string) => { setTextRaw(v); if (v) localStorage.setItem(draftKey(kind), v); else localStorage.removeItem(draftKey(kind)); };
  const ensure = useMutation({ mutationFn: (c: ClassItem) => (c.id ? Promise.resolve(c) : backend.ensureClass(c.slotId!, c.date)), onSuccess: (c) => { onSelect(c); void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }); } });
  const classId = selected?.id ?? null;
  const notes = useQuery({ queryKey: ['timer', backend.kind, 'notes', classId], queryFn: () => backend.listClassNotes(classId!), enabled: !!classId });
  const audit = useQuery({ queryKey: ['timer', backend.kind, 'audit', classId], queryFn: () => backend.listAudit({ classId: classId! }), enabled: !!classId && (canControl || canAssign) });
  const add = useMutation({
    mutationFn: async () => {
      const real = selected!.id ? selected! : await backend.ensureClass(selected!.slotId!, selected!.date);
      return backend.addClassNote(real.id!, text.trim(), kind);
    },
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'notes'] });
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
    },
  });
  const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="space-y-3" data-testid="notes-panel">
      <div className="z3-surface p-3">
        <label className="block text-sm font-semibold">Aula
          <select className="z3-input mt-1" value={selected ? keyOf(selected) : ''} onChange={(e) => { const c = roomClasses.find((x) => keyOf(x) === e.target.value); if (c) onSelect(c); }} data-testid="select-notes-class">
            {roomClasses.map((c) => <option key={keyOf(c)} value={keyOf(c)}>{c.startTime} · {c.title}</option>)}
          </select>
        </label>
      </div>
      {selected ? (
        <div className="z3-surface space-y-3 p-4">
          <p className="flex items-center gap-2 font-bold"><NotebookPen size={16} /> Observações · {selected.startTime}</p>
          <p className="text-xs text-[var(--z3-text-3)]">Registro da equipe, com autor e horário. Nunca aparece na TV. Cada horário tem a sua ficha (06h e 07h são independentes).</p>
          {!classId ? <button className="z3-btn z3-btn-ghost" onClick={() => ensure.mutate(selected)} data-testid="button-open-class-sheet">Abrir ficha deste horário</button> : null}
          {classId ? (
            <div className="z3-segmented" role="radiogroup" aria-label="Filtrar observações">
              {(['all', 'tecnica', 'operacional'] as const).map((f) => <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? 'Todas' : f === 'tecnica' ? 'Técnicas' : 'Operacionais'}</button>)}
            </div>
          ) : null}
          <ul className="space-y-2">
            {(notes.data ?? []).filter((n) => filter === 'all' || (n.kind ?? 'operacional') === filter).map((n) => (
              <li key={n.id} className="rounded-xl border border-[var(--z3-border)] p-2.5" data-testid="class-note">
                <p className="text-xs font-bold text-[var(--z3-text-3)]"><span className={`mr-1 rounded px-1.5 py-0.5 ${(n.kind ?? 'operacional') === 'tecnica' ? 'bg-[var(--z3-select-soft)] text-[var(--z3-select-ink)]' : 'bg-[var(--z3-surface-2)]'}`}>{(n.kind ?? 'operacional') === 'tecnica' ? 'Técnica' : 'Operacional'}</span>{n.authorName ?? 'Profissional'} · {fmt(n.createdAt)}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm">{n.text}</p>
              </li>
            ))}
            {classId && notes.data?.length === 0 ? <li className="text-sm text-[var(--z3-text-3)]">Nenhuma observação ainda.</li> : null}
          </ul>
          <div className="z3-segmented" role="radiogroup" aria-label="Tipo da observação">
            <button role="radio" aria-checked={kind === 'tecnica'} onClick={() => setKind('tecnica')} data-testid="note-kind-tecnica">Técnica</button>
            <button role="radio" aria-checked={kind === 'operacional'} onClick={() => setKind('operacional')} data-testid="note-kind-operacional">Operacional</button>
          </div>
          <textarea className="z3-input min-h-[80px]" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: aluno novo com restrição no ombro; adaptar para ring row." data-testid="input-class-note" />
          <button className="z3-btn z3-btn-primary" disabled={!text.trim() || add.isPending} onClick={() => add.mutate()} data-testid="button-add-note"><Plus size={15} /> Registrar observação</button>
          <ErrorNote error={notes.error ?? add.error ?? ensure.error} />
        </div>
      ) : null}
      {selected && classId ? <AttendanceCard key={classId} cls={selected} /> : null}
      {classId && (canControl || canAssign) ? (
        <div className="z3-surface p-4" data-testid="audit-panel">
          <p className="flex items-center gap-2 font-bold"><ListChecks size={16} /> Registro de auditoria</p>
          <p className="text-xs text-[var(--z3-text-3)]">Gerado automaticamente pelo sistema (separado das observações).</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {(audit.data ?? []).map((a) => (
              <li key={a.id} className="rounded-lg bg-[var(--z3-surface-2)] px-2.5 py-1.5" data-testid="audit-entry">
                <span className="text-xs font-bold text-[var(--z3-text-3)]">{fmt(a.createdAt)} · {a.actorName ?? a.actorId}</span>
                <span className="block">{a.summary}</span>
              </li>
            ))}
            {audit.data?.length === 0 ? <li className="text-xs text-[var(--z3-text-3)]">Sem registros para esta aula.</li> : null}
          </ul>
          <ErrorNote error={audit.error} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * EMOM: o round passa sozinho a cada intervalo (o coach normalmente só dá o início). Se precisar,
 * o coach adianta ou volta um round sem sair da etapa; a TV acompanha os cartões de carga.
 */
function RoundControls({ block, nav, loadIndex, onPrev, onNext }: { block: Block; nav: RoundNav; loadIndex: number | null; onPrev: () => void; onNext: () => void }) {
  const loads = block.loadSequence;
  const interval = nav.unit === 'intervalo';
  return (
    <section className="rounded-2xl border border-[var(--z3-border)] p-3" data-testid="round-controls">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm font-bold">Round <span className="z3-digits tabular-nums">{String(nav.round).padStart(2, '0')}</span> de <span className="z3-digits tabular-nums">{String(nav.total).padStart(2, '0')}</span>{nav.part ? <> · intervalo {nav.part}</> : null}</p>
        <p className="text-[11px] text-[var(--z3-text-3)]">Passa sozinho a cada intervalo</p>
      </div>
      {loads.length ? (
        <ol className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-8" data-testid="round-loads">
          {loads.map((l, i) => {
            const state = loadIndex === null ? 'next' : i < loadIndex ? 'done' : i === loadIndex ? 'current' : 'next';
            return (
              <li key={i} className={`rounded-lg border px-1.5 py-1 text-center ${state === 'current' ? 'border-[var(--z3-cyan-strong)] bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink-strong)]' : state === 'done' ? 'border-[var(--z3-border)] bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]' : 'border-[var(--z3-border)]'}`} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
                <span className="flex items-center justify-center gap-0.5 text-[10px] font-bold uppercase">R{i + 1}{state === 'done' ? <Check size={10} strokeWidth={3} aria-label="concluído" /> : null}</span>
                <span className="block text-sm font-extrabold tabular-nums">{String(l.percent).replace('.', ',')}%</span>
                {l.reps ? <span className="block text-[10px]">{l.reps} {l.reps === '1' ? 'rep' : 'reps'}</span> : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className="z3-btn z3-btn-ghost !min-h-[48px] !rounded-2xl !px-2 !text-sm whitespace-nowrap" disabled={!nav.prev} onClick={onPrev} data-testid="button-round-prev"><ChevronLeft size={18} /> {interval ? 'Intervalo anterior' : 'Round anterior'}</button>
        <button type="button" className="z3-btn z3-btn-ghost !min-h-[48px] !rounded-2xl !px-2 !text-sm whitespace-nowrap" disabled={!nav.next} onClick={onNext} data-testid="button-round-next">{interval ? 'Próximo intervalo' : 'Próximo round'} <ChevronRight size={18} /></button>
      </div>
      {!nav.next ? <p className="mt-1.5 text-[11px] text-[var(--z3-text-3)]">{interval ? 'Último intervalo' : 'Último round'}: ao terminar, segue a regra da etapa (ou use “Avançar etapa”).</p> : null}
    </section>
  );
}
