import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearch } from 'wouter';
import {
  BellRing, Check, ChevronLeft, ChevronRight, Flag, Minus, Monitor, Pause, Play, Plus, RotateCcw, Square, Timer, Tv, Volume2, VolumeX, X,
} from 'lucide-react';
import {
  TV_LAYOUTS,
  TV_LAYOUT_LABELS,
  allowedActions,
  categoryLabel,
  classProgress,
  transitionWarning,
  displaySeconds,
  formatClock,
  position,
  zonedParts,
} from '@workspace/timer-engine';
import { timerKeys, useTimer, useTimerMe } from '../context';
import { useFrame, useRoom } from '../live/use-room';
import { TvStage } from '../components/tv-stage';
import { CategoryTag, LiveBadge, ProgressTrack } from '../components/ds';
import { BrandLogo } from '@/components/brand-logo';
import { ConfirmButton, ConnectionPill, EmptyState, ErrorNote, PHASE_META, PhaseBadge, StatusChip } from '../components/ui';
import { timerSummary } from '../components/block-view';

const BIG = 'z3-btn !min-h-[64px] !rounded-[20px] text-base';

export function CommandCenterPage() {
  const { backend, base } = useTimer();
  const me = useTimerMe();
  const search = new URLSearchParams(useSearch());
  const wantedClass = search.get('aula');
  const roomId = me.data?.rooms[0]?.id ?? null;
  const { room, status, presence, clock, pending, lastResult, send } = useRoom(roomId);
  const [showTv, setShowTv] = useState(false);
  const [message, setMessage] = useState('');
  const [editDesc, setEditDesc] = useState<string | null>(null);
  useFrame(!!room?.session && (room.session.clock.status === 'running'));
  const now = clock.now();
  const today = zonedParts(now).date;
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, today, today), queryFn: () => backend.listClasses(today, today), enabled: !room?.session || !!wantedClass });
  const session = room?.session ?? null;
  const pos = session ? position(session.timeline, session.clock, now) : null;
  const actions = session ? allowedActions(session.clock) : [];
  const isMine = !!session && (session.controllerUserId === '' || session.controllerName === me.data?.name || me.data?.role === 'admin' || me.data?.role === 'head_coach');
  const currentBlock = pos?.segment ? session?.content.blocks[pos.segment.blockIndex] ?? null : null;
  const nextSegment = pos && session ? session.timeline[pos.segmentIndex + 1] ?? null : null;
  const warning = session && pos ? transitionWarning(session.timeline, pos) : null;
  const nextBlockIndex = pos?.segment ? pos.segment.blockIndex + 1 : 0;
  const nextBlock = session ? session.content.blocks[warning?.nextBlockIndex ?? nextBlockIndex] ?? null : null;

  useEffect(() => {
    setMessage(session?.message ?? '');
  }, [session?.message]);

  // Atalhos de teclado apenas para ações não destrutivas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!session || (e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (actions.includes('start')) void send({ type: 'clock', action: 'start' }, { label: 'Iniciar' });
        else if (actions.includes('pause')) void send({ type: 'clock', action: 'pause' }, { label: 'Pausar' });
        else if (actions.includes('resume')) void send({ type: 'clock', action: 'resume' }, { label: 'Continuar' });
      }
      if (e.key === 'ArrowRight' && actions.includes('next') && pos) void send({ type: 'clock', action: 'next', expectSegment: pos.segmentIndex }, { label: 'Avançar etapa' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, actions, pos, send]);

  const loadable = useMemo(() => {
    const list = classes.data ?? [];
    return [...list].sort((a, b) => Number(b.coachId === me.data?.memberId) - Number(a.coachId === me.data?.memberId) || a.startTime.localeCompare(b.startTime));
  }, [classes.data, me.data?.memberId]);

  const loadClass = async (classId: string | null, slotId: string | null, force = false) => {
    const id = classId ?? (await backend.ensureClass(slotId!, today)).id!;
    const result = await send({ type: 'session.loadClass', classInstanceId: id, force }, { label: 'Carregar aula' });
    return result;
  };

  if (!roomId && me.isSuccess) return <EmptyState title="Nenhuma sala configurada">Peça a um administrador para cadastrar a sala em “Salas e dispositivos”.</EmptyState>;

  return (
    <div className="mx-auto max-w-[680px] pb-24" data-testid="command-center">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="z3-chip"><Monitor size={13} /> {room?.roomName ?? '…'}</span>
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

      {!session ? (
        <div className="space-y-3">
          <div className="z3-surface p-4">
            <p className="z3-eyebrow">aulas de hoje</p>
            {classes.isLoading ? <div className="skeleton mt-2 h-16 rounded-xl" /> : null}
            {loadable.length === 0 && !classes.isLoading ? <p className="mt-2 text-sm text-[var(--z3-text-3)]">Nenhuma aula hoje.</p> : null}
            <div className="mt-2 space-y-2">
              {loadable.map((c) => (
                <div key={c.id ?? c.slotId} className={`flex items-center gap-3 rounded-2xl border p-3 ${wantedClass && c.id === wantedClass ? 'border-[var(--z3-cyan)] bg-[var(--z3-cyan-soft)]' : 'border-[var(--z3-border)]'}`}>
                  <span className="z3-digits text-3xl font-extrabold">{c.startTime}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-bold">{c.title}</span><StatusChip status={c.status} /></span>
                  <button className={`${BIG} z3-btn-primary !min-h-[52px]`} onClick={() => void loadClass(c.id, c.slotId)} data-testid={`button-load-${c.startTime}`}>Carregar</button>
                </div>
              ))}
            </div>
          </div>
          <Link href={`${base}/rapido`} className={`${BIG} z3-btn-dark w-full`} data-testid="link-quick-timer"><Timer size={18} /> Cronômetro rápido</Link>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="z3-dark-surface overflow-hidden" data-testid="command-header">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <BrandLogo tone="dark" height={18} />
              {pos ? <LiveBadge phase={pos.phase} dark /> : null}
            </div>
            <div className="px-4 pt-3">
              <p className="truncate text-base font-bold">{session.title}</p>
              <p className="truncate text-xs text-white/60">{session.coachName ? `Coach ${session.coachName}` : 'Cronômetro rápido'} · controle: {session.controllerName ?? '—'} · {presence?.displays ? 'TV conectada' : 'TV desconectada'}</p>
            </div>
            {pos ? (
              <div className="px-4 pb-4 pt-3 text-center">
                <div className="flex items-center justify-center gap-2">
                  {currentBlock ? <CategoryTag block={currentBlock} active dark /> : null}
                  <span className="text-sm font-semibold text-white/80">{pos.segment?.kind === 'prep' ? 'Preparação' : pos.segment?.label}{pos.segment?.round ? ` · ${pos.segment.round}/${pos.segment.totalRounds}` : ''}</span>
                </div>
                <p className="z3-digits mt-1 text-[clamp(4.8rem,26vw,9rem)] font-bold leading-[0.9]" style={{ color: pos.phase === 'paused' ? 'rgba(255,255,255,.55)' : '#fff' }} data-testid="command-clock" aria-live="off">{formatClock(displaySeconds(pos) * 1000)}</p>
                <p className="text-xs text-white/60">Tempo esportivo {formatClock(pos.sportElapsedMs)}</p>
                <div className="mt-3 space-y-2 text-left">
                  <ProgressTrack value={pos.segmentProgress ?? 0} label="Etapa" dark />
                  <ProgressTrack value={session ? classProgress(session.content, session.timeline, pos) : 0} label="Progresso da aula" dark tone="purple" />
                </div>
                <p className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-left text-xs text-white/70">
                  <span>Próxima categoria</span>
                  {nextBlock ? <span className="flex min-w-0 items-center gap-2"><CategoryTag block={nextBlock} dark /><b className="truncate text-white">{nextBlock.name || categoryLabel(nextBlock)}</b></span> : <b className="text-white">Fim da aula</b>}
                </p>
              </div>
            ) : null}
          </div>

          {warning?.show && pos ? (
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

          <div className="grid grid-cols-2 gap-2">
            {actions.includes('start') ? <button className={`${BIG} z3-btn-primary col-span-2`} onClick={() => void send({ type: 'clock', action: 'start' }, { label: 'Iniciar' })} data-testid="button-start"><Play size={22} /> Iniciar</button> : null}
            {actions.includes('pause') ? <button className={`${BIG} z3-btn-dark col-span-2`} onClick={() => void send({ type: 'clock', action: 'pause' }, { label: 'Pausar' })} data-testid="button-pause"><Pause size={22} /> Pausar</button> : null}
            {actions.includes('resume') ? <button className={`${BIG} z3-btn-primary col-span-2`} onClick={() => void send({ type: 'clock', action: 'resume' }, { label: 'Continuar' })} data-testid="button-resume"><Play size={22} /> Continuar</button> : null}
            {actions.includes('prev') && pos ? (
              <ConfirmButton className={`${BIG} z3-btn-ghost`} confirmLabel="Voltar etapa" onConfirm={() => void send({ type: 'clock', action: 'prev', expectSegment: pos.segmentIndex }, { label: 'Retornar etapa' })} testId="button-prev"><ChevronLeft size={20} /> Etapa</ConfirmButton>
            ) : null}
            {actions.includes('next') && pos ? (
              <button className={`${BIG} ${pos.phase === 'transition' ? 'z3-btn-primary' : 'z3-btn-ghost'}`} onClick={() => void send({ type: 'clock', action: 'next', expectSegment: pos.segmentIndex }, { label: 'Avançar etapa' })} data-testid="button-next">Etapa <ChevronRight size={20} /></button>
            ) : null}
          </div>

          {actions.includes('adjust') && pos?.durationMs !== null ? (
            <div className="grid grid-cols-4 gap-2" aria-label="Ajuste de tempo">
              {[[-60_000, '−1:00'], [-10_000, '−0:10'], [10_000, '+0:10'], [60_000, '+1:00']].map(([delta, label]) => (
                <button key={label} className="z3-btn z3-btn-ghost !min-h-[52px] !rounded-2xl" onClick={() => void send({ type: 'clock.adjust', deltaMs: delta as number }, { label: `Ajuste ${label}` })} data-testid={`button-adjust-${delta}`}>
                  {(delta as number) < 0 ? <Minus size={14} /> : <Plus size={14} />}{String(label).replace(/[−+]/, '')}
                </button>
              ))}
            </div>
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

          <div className="z3-surface space-y-3 p-4">
            <label className="block text-sm font-semibold">Mensagem na TV
              <span className="mt-1 flex gap-2">
                <input className="z3-input" maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ex.: Scaled: troque C2B por ring row" data-testid="input-tv-message" />
                <button className="z3-btn z3-btn-dark" onClick={() => void send({ type: 'session.message', text: message || null }, { label: 'Mensagem' })}>Enviar</button>
              </span>
            </label>
            {currentBlock ? (
              editDesc === null ? (
                <button className="z3-btn z3-btn-ghost w-full" onClick={() => setEditDesc(currentBlock.description)} data-testid="button-edit-description">Alterar descrição do bloco atual</button>
              ) : (
                <div className="space-y-2">
                  <textarea className="z3-input min-h-[90px]" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                  <p className="text-xs text-[var(--z3-text-3)]">Efeito: muda somente a execução desta aula (TV atualiza na hora). A programação salva não é alterada.</p>
                  <div className="flex gap-2">
                    <button className="z3-btn z3-btn-primary" onClick={() => { void send({ type: 'session.updateBlock', blockId: currentBlock.id, patch: { description: editDesc } }, { label: 'Descrição' }); setEditDesc(null); }}>Aplicar</button>
                    <button className="z3-btn z3-btn-ghost" onClick={() => setEditDesc(null)}>Cancelar</button>
                  </div>
                </div>
              )
            ) : null}
            <label className="block text-sm font-semibold">Painel da TV
              <select className="z3-input mt-1" value={room?.display.rotation === 'manual' ? room.display.layout : 'auto'} onChange={(e) => void send(e.target.value === 'auto' ? { type: 'display.set', patch: { rotation: 'stage' } } : { type: 'display.set', patch: { rotation: 'manual', layout: e.target.value as (typeof TV_LAYOUTS)[number] } }, { label: 'Painel da TV' })} data-testid="select-tv-layout">
                <option value="auto">Automático por etapa</option>
                {TV_LAYOUTS.map((l) => <option key={l} value={l}>{TV_LAYOUT_LABELS[l]}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button className="z3-btn z3-btn-ghost" onClick={() => void send({ type: 'oneShot', kind: 'attention' }, { label: 'Alerta na TV' })}><BellRing size={15} /> Alerta</button>
              <button className="z3-btn z3-btn-ghost" onClick={() => setShowTv((v) => !v)} data-testid="toggle-tv-preview"><Tv size={15} /> {showTv ? 'Ocultar' : 'Prévia da TV'}</button>
              <Link href={`${base}/rapido`} className="z3-btn z3-btn-ghost"><Timer size={15} /> Cronômetro rápido</Link>
            </div>
          </div>

          {showTv ? (
            <div className="overflow-hidden rounded-[16px]">
              <TvStage roomName={room?.roomName ?? ''} room={room} pos={pos} nowMs={now} preview />
            </div>
          ) : null}

          <div className="z3-surface flex flex-wrap gap-2 p-3">
            {actions.includes('finish') ? <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Finalizar aula" onConfirm={() => void send({ type: 'clock', action: 'finish' }, { label: 'Finalizar' })} testId="button-finish"><Flag size={15} /> Finalizar</ConfirmButton> : null}
            <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Reiniciar do zero" onConfirm={() => void send({ type: 'clock', action: 'reset' }, { label: 'Reiniciar' })} testId="button-reset"><RotateCcw size={15} /> Reiniciar</ConfirmButton>
            {actions.includes('cancel') ? <ConfirmButton className="z3-btn z3-btn-ghost" confirmLabel="Cancelar sessão" onConfirm={() => void send({ type: 'clock', action: 'cancel' }, { label: 'Cancelar' })}><Square size={15} /> Cancelar</ConfirmButton> : null}
            {!actions.includes('pause') && !actions.includes('resume') ? <button className="z3-btn z3-btn-ghost" onClick={() => void send({ type: 'session.close' }, { label: 'Fechar sessão' })} data-testid="button-close-session">Fechar sessão</button> : null}
            {!isMine ? <button className="z3-btn z3-btn-dark" onClick={() => void send({ type: 'session.takeover' }, { label: 'Assumir controle' })}>Assumir controle</button> : null}
          </div>

          {wantedClass && session.classInstanceId !== wantedClass ? (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Há outra sessão na sala. Para carregar a aula selecionada, finalize a atual ou substitua.
              <div className="mt-2"><ConfirmButton className="z3-btn z3-btn-dark" confirmLabel="Substituir sessão" onConfirm={() => void loadClass(wantedClass, null, true)}>Substituir pela aula selecionada</ConfirmButton></div>
            </div>
          ) : null}

          <details className="z3-surface p-3 text-sm">
            <summary className="cursor-pointer font-semibold">Etapas da aula</summary>
            <ol className="mt-2 space-y-1">
              {session.content.blocks.map((b, i) => (
                <li key={b.id} className={`flex items-center justify-between rounded-lg px-2 py-1 ${currentBlock?.id === b.id ? 'bg-[var(--z3-cyan-soft)] font-bold' : ''}`}>
                  <span>{i + 1}. {categoryLabel(b)} · {b.name || timerSummary(b)}</span>
                  <button className="text-xs underline" onClick={() => void send({ type: 'display.set', patch: { focusBlockId: room?.display.focusBlockId === b.id ? null : b.id } }, { label: 'Destacar na TV' })}>{room?.display.focusBlockId === b.id ? 'remover destaque' : 'mostrar na TV'}</button>
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
      <ErrorNote error={classes.error} />
    </div>
  );
}
