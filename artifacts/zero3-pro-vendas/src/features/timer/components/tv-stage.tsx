import { useEffect, useState, type ReactNode } from 'react';
import {
  type Block,
  type ClockPosition,
  type DisplaySettings,
  type ProgramContent,
  type RoomState,
  type TvLayout,
  blockDurationSec,
  categoryLabel,
  classProgress,
  displaySeconds,
  formatClock,
  transitionWarning,
  zonedParts,
} from '@workspace/timer-engine';
import { Music2 } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { movementLine, timerSummary } from './block-view';
import { CategoryTag, LiveBadge, ProgressTrack, StepTimeline, fmtMinSec, type TimelineStep } from './ds';
import type { Announcement } from '../backend/types';
import type { MusicSnapshot } from '../music/music-provider';

/** Escolhe o painel conforme o modo de troca. A troca de painel nunca altera o cronômetro. */
export function resolveLayout(display: DisplaySettings, pos: ClockPosition | null, nowMs: number): TvLayout {
  const byStage = (): TvLayout => {
    if (!pos) return 'wod_full';
    switch (pos.phase) {
      case 'preparing':
        return 'timer_max';
      case 'resting':
        return 'rest';
      case 'transition':
      case 'finished':
        return 'steps';
      case 'waiting':
        return 'wod_full';
      default:
        return display.layout === 'timer_max' ? 'timer_max' : 'wod_timer';
    }
  };
  const rotate = (): TvLayout => {
    const list = display.rotationLayouts.length ? display.rotationLayouts : ['wod_timer'];
    return list[Math.floor(nowMs / (display.rotationSec * 1000)) % list.length] as TvLayout;
  };
  switch (display.rotation) {
    case 'manual':
      return display.layout;
    case 'interval':
      return rotate();
    case 'stage':
      return byStage();
    case 'mixed':
      return pos?.phase === 'running' ? rotate() : byStage();
  }
}

// ----------------------------------------------------------------------------- peças

function Clock({ pos, scale }: { pos: ClockPosition; scale: 'hero' | 'xl' | 'md' }) {
  const text = formatClock(displaySeconds(pos) * 1000);
  const urgent = pos.segment?.direction === 'down' && pos.remainingMs !== null && pos.remainingMs <= 10_000 && pos.phase === 'running';
  const size = { hero: 'text-[min(42vh,26vw)]', xl: 'text-[min(30vh,17vw)]', md: 'text-[min(16vh,9vw)]' }[scale];
  return (
    <div className={`z3-digits font-bold leading-[0.85] tracking-[-0.02em] ${size}`} style={{ color: urgent ? 'var(--z3-phase-paused)' : pos.phase === 'paused' ? 'rgba(255,255,255,0.55)' : '#fff' }} data-testid="tv-clock" aria-hidden>
      {text}
    </div>
  );
}

function SegmentInfo({ pos }: { pos: ClockPosition }) {
  if (!pos.segment) return null;
  return (
    <p className="text-[min(3vh,1.9vw)] font-bold uppercase tracking-[0.12em] text-white/75">
      {pos.segment.kind === 'prep' ? 'Preparação' : pos.segment.label}
      {pos.segment.round ? <span className="ml-[0.8vw] text-[var(--z3-cyan)]">{pos.segment.round}/{pos.segment.totalRounds}</span> : null}
    </p>
  );
}

function movementScale(block: Block): string {
  const n = block.movements.length || block.description.split('\n').filter(Boolean).length;
  if (n <= 3) return 'text-[min(5.6vh,3.4vw)]';
  if (n <= 5) return 'text-[min(4.6vh,2.8vw)]';
  if (n <= 8) return 'text-[min(3.6vh,2.2vw)]';
  return 'text-[min(2.8vh,1.7vw)]';
}

/** Descrição COMPLETA: escala por linhas e caracteres; textos longos usam 2 colunas. Nunca invade a coluna do cronômetro. */
function fullDescriptionScale(text: string): string {
  const lines = text.split('\n').filter((l) => l.trim()).length;
  const chars = text.length;
  if (lines <= 6 && chars <= 240) return 'text-[min(4.2vh,2.6vw)]';
  if (lines <= 10 && chars <= 420) return 'text-[min(3.3vh,2.05vw)]';
  if (lines <= 16 && chars <= 700) return 'text-[min(2.7vh,1.65vw)]';
  return 'text-[min(2.2vh,1.35vw)] columns-2 gap-[2vw]';
}

function hasDetail(block: Block | null): boolean {
  return !!block && (block.movements.length > 0 || block.description.trim().length > 0);
}

/** Painel do WOD: categoria, formato, movimentos e versões RX/Scaled. */
function WodPanel({ block, active, variants = true }: { block: Block; active: boolean; variants?: boolean }) {
  return (
    <section className="flex h-full min-h-0 flex-col gap-[1.8vh] overflow-hidden rounded-[1vw] border border-white/10 bg-white/[0.03] p-[3vh_2vw]">
      <div className="flex flex-wrap items-center gap-[0.8vw]">
        <CategoryTag block={block} active={active} dark size="lg" />
        <span className="text-[min(2.4vh,1.5vw)] font-bold uppercase tracking-[0.1em] text-[var(--z3-cyan)]">{timerSummary(block)}</span>
      </div>
      {block.name ? <h2 className="font-[family-name:var(--z3-font-display)] text-[min(6.4vh,3.9vw)] font-extrabold leading-[1.02] tracking-[-0.03em]">{block.name}</h2> : null}
      {block.descriptionMode === 'full' && block.description.trim() ? (
        <div className="min-h-0 flex-1 overflow-hidden" data-testid="tv-description-full">
          {block.movements.length ? (
            <ul className="mb-[1.4vh] space-y-[0.6vh] text-[min(3vh,1.9vw)] font-semibold leading-tight">
              {block.movements.map((m) => <li key={m.id}>{[m.calories ? `${m.calories} cal` : m.distance || m.reps, m.name, m.load].filter(Boolean).join(' ')}</li>)}
            </ul>
          ) : null}
          <p className={`whitespace-pre-line font-semibold leading-snug ${fullDescriptionScale(block.description)}`}>{block.description}</p>
        </div>
      ) : block.movements.length ? (
        <ul className={`space-y-[1vh] font-semibold leading-tight ${movementScale(block)}`}>
          {block.movements.map((m) => {
            const qty = m.calories ? `${m.calories} cal` : m.distance || m.reps;
            return (
              <li key={m.id} className="flex items-baseline gap-[1vw]">
                {qty ? <span className="z3-digits min-w-[3ch] font-bold text-[var(--z3-cyan)]">{qty}</span> : null}
                <span>{m.name}</span>
                {m.load ? <span className="text-white/60">{m.load}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : block.description ? (
        <p className={`whitespace-pre-line font-semibold leading-snug ${movementScale(block)}`}>{block.description}</p>
      ) : null}
      {variants && (block.variants.rx || block.variants.scaled) ? (
        <div className="mt-auto grid grid-cols-2 gap-[1vw] text-[min(2.6vh,1.6vw)]">
          {block.variants.rx ? <div className="rounded-[0.7vw] border border-white/10 p-[1.2vh_1vw]"><b className="mr-[0.5vw] text-[var(--z3-cyan)]">RX</b>{block.variants.rx}</div> : null}
          {block.variants.scaled ? <div className="rounded-[0.7vw] border border-[var(--z3-purple)]/40 p-[1.2vh_1vw]"><b className="mr-[0.5vw] text-[#c4adf8]">SCALED</b>{block.variants.scaled}</div> : null}
        </div>
      ) : null}
    </section>
  );
}

function InfoCards({ message, nextClass, announcements, music, showMusic }: { message: string | null; nextClass: string | null; announcements: Announcement[]; music: MusicSnapshot | null; showMusic: boolean }) {
  return (
    <div className="flex min-h-0 flex-col gap-[1.4vh] overflow-hidden">
      {message ? (
        <div className="rounded-[0.8vw] border-l-[0.35vw] border-[var(--z3-cyan)] bg-white/5 p-[1.6vh_1.2vw]">
          <p className="text-[min(1.7vh,1.05vw)] font-bold uppercase tracking-[0.14em] text-[var(--z3-cyan)]">Mensagem do coach</p>
          <p className="mt-[0.5vh] text-[min(3vh,1.9vw)] font-semibold leading-snug">{message}</p>
        </div>
      ) : null}
      {nextClass ? (
        <div className="rounded-[0.8vw] bg-white/5 p-[1.6vh_1.2vw]">
          <p className="text-[min(1.7vh,1.05vw)] font-bold uppercase tracking-[0.14em] text-white/55">Próxima aula</p>
          <p className="mt-[0.4vh] text-[min(3vh,1.9vw)] font-bold">{nextClass}</p>
        </div>
      ) : null}
      {announcements.slice(0, 2).map((a) => (
        <div key={a.id} className="rounded-[0.8vw] bg-white/5 p-[1.6vh_1.2vw] text-[min(2.4vh,1.5vw)] leading-snug text-white/85">{a.title ? <b className="block text-white">{a.title}</b> : null}{a.message}</div>
      ))}
      {showMusic && music ? (
        <div className="mt-auto rounded-[0.8vw] bg-white/5 p-[1.4vh_1.2vw]" data-testid="tv-music">
          <p className="flex items-center gap-[0.5vw] text-[min(1.7vh,1.05vw)] font-bold uppercase tracking-[0.14em] text-white/55"><Music2 size={14} /> {music.providerLabel}</p>
          {music.state === 'playing' || music.state === 'paused' ? (
            <>
              <p className="mt-[0.4vh] truncate text-[min(2.6vh,1.6vw)] font-bold">{music.track}</p>
              <p className="truncate text-[min(2vh,1.3vw)] text-white/65">{music.artist}</p>
              {music.demo ? <p className="mt-[0.4vh] text-[min(1.5vh,1vw)] font-bold text-amber-300">DADOS FICTÍCIOS · prévia</p> : null}
            </>
          ) : (
            <p className="mt-[0.4vh] text-[min(2vh,1.3vw)] text-white/55">{music.state === 'disconnected' ? 'Nenhum provedor conectado' : 'Sem reprodução'}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

// ----------------------------------------------------------------------------- palco

export interface TvStageProps {
  roomName: string;
  room: RoomState | null;
  pos: ClockPosition | null;
  nowMs: number;
  /** Conteúdo exibido quando não há sessão (tela de espera). */
  idle?: { title: string; subtitle?: string; content: ProgramContent | null; coachName?: string | null } | null;
  nextClass?: string | null;
  announcements?: Announcement[];
  institutional?: string | null;
  music?: MusicSnapshot | null;
  flash?: { type: string; at: number } | null;
  overlay?: ReactNode;
  forceLayout?: TvLayout;
  preview?: boolean;
}

const FLASH_LABEL: Record<string, string> = {
  go: 'Vai!',
  finish: 'Tempo!',
  last10: 'Últimos 10 segundos',
  rest_start: 'Descanso',
  last_minute: 'Último minuto',
  block_end: 'Fim da etapa',
  audio_test: 'Teste de som',
  attention: 'Atenção',
};

/** Palco 16:9 da TV (Full HD/4K): grafite sólido, alto contraste, sem menus do Gestor. */
export function TvStage({ roomName, room, pos, nowMs, idle, nextClass = null, announcements = [], institutional, music = null, flash, overlay, forceLayout, preview }: TvStageProps) {
  const session = room?.session ?? null;
  const display = room?.display;
  const layout: TvLayout = forceLayout ?? (display ? resolveLayout(display, pos, nowMs) : 'wod_full');
  const local = zonedParts(nowMs);
  const content = session?.content ?? idle?.content ?? null;
  const blocks = content?.blocks ?? [];
  const currentIndex = pos?.segment?.blockIndex ?? -1;
  const currentBlock = currentIndex >= 0 ? blocks[currentIndex] ?? null : null;
  const focusBlock = display?.focusBlockId ? blocks.find((b) => b.id === display.focusBlockId) ?? null : null;
  const shownBlock = focusBlock ?? currentBlock ?? blocks.find((b) => b.category === 'wod') ?? blocks[0] ?? null;
  const contrast = display?.highContrast;
  const warning = session && pos ? transitionWarning(session.timeline, pos) : null;
  const nextBlock = warning?.nextBlockIndex !== null && warning?.nextBlockIndex !== undefined ? blocks[warning.nextBlockIndex] : currentIndex >= 0 ? blocks[currentIndex + 1] ?? null : null;
  const progress = session && pos ? classProgress(session.content, session.timeline, pos) : 0;
  const quickSingle = session?.kind === 'quick' && blocks.length === 1;

  const [flashVisible, setFlashVisible] = useState(false);
  useEffect(() => {
    if (!flash) return;
    setFlashVisible(true);
    const t = window.setTimeout(() => setFlashVisible(false), 1600);
    return () => window.clearTimeout(t);
  }, [flash]);

  const steps: TimelineStep[] = blocks.map((b, i) => ({
    id: b.id,
    block: b,
    label: b.name || categoryLabel(b),
    durationLabel: fmtMinSec(blockDurationSec(b, content?.defaultPrepSec ?? 10).sec),
    state: !pos || pos.phase === 'waiting' ? 'upcoming' : pos.phase === 'finished' || i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'upcoming',
  }));

  const header = (
    <header className="flex h-[11vh] shrink-0 items-center justify-between gap-[2vw] border-b border-white/10 px-[3vw]">
      <div className="flex min-w-0 items-center gap-[1.6vw]">
        <BrandLogo tone="dark" height="4.4vh" />
        <span className="h-[5vh] w-px bg-white/15" aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-[min(2.8vh,1.8vw)] font-bold">{session?.title ?? idle?.title ?? roomName}</p>
          <p className="truncate text-[min(2vh,1.25vw)] text-white/60">
            {roomName}
            {display?.showCoach !== false && (session?.coachName ?? idle?.coachName) ? ` · Coach ${session?.coachName ?? idle?.coachName}` : ''}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-[2vw]">
        {pos && session ? <LiveBadge phase={pos.phase} dark size="lg" /> : null}
        <div className="text-right">
          <p className="z3-digits text-[min(5.4vh,3.4vw)] font-bold leading-none" aria-label="Horário de Brasília">{local.time}</p>
          <p className="mt-[0.4vh] text-[min(1.7vh,1.05vw)] font-semibold uppercase tracking-[0.14em] text-white/55">{new Date(nowMs).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: 'long' })}</p>
        </div>
      </div>
    </header>
  );

  const footer = session && pos ? (
    <footer className="shrink-0 border-t border-white/10 px-[3vw] py-[2vh]">
      <div className="flex items-end gap-[2.4vw]">
        <div className="min-w-0 flex-1"><StepTimeline steps={steps} /></div>
        <div className="w-[24vw] shrink-0">
          <ProgressTrack value={progress} label="Progresso da aula" dark />
          <p className="mt-[0.8vh] truncate text-[min(2.2vh,1.4vw)] font-semibold text-white/75" data-testid="tv-next-step">
            {nextBlock ? <>Próxima etapa: <b className="text-white">{nextBlock.name || categoryLabel(nextBlock)}</b></> : 'Última etapa da aula'}
          </p>
        </div>
      </div>
    </footer>
  ) : null;

  let body: ReactNode;
  if (!session || !pos) {
    // Tela de espera: logo, aula do horário/próxima, programação publicada e avisos.
    body = (
      <div className="grid h-full grid-cols-[1.6fr_1fr] gap-[3vw] px-[3vw] py-[4vh]" data-testid="tv-idle">
        <div className="flex min-h-0 flex-col justify-center gap-[2.4vh]">
          <BrandLogo tone="dark" height="7vh" />
          <p className="text-[min(2.6vh,1.6vw)] font-bold uppercase tracking-[0.18em] text-[var(--z3-cyan)]">{idle?.subtitle ?? 'Aguardando próxima aula'}</p>
          <h1 className="font-[family-name:var(--z3-font-display)] text-[min(9vh,5.6vw)] font-extrabold leading-[0.95] tracking-[-0.04em]">{idle?.title ?? roomName}</h1>
          {blocks.length ? (
            <ol className="mt-[1vh] grid grid-cols-2 gap-[1vw]">
              {blocks.slice(0, 6).map((b, i) => (
                <li key={b.id} className="flex items-center gap-[1vw] rounded-[0.8vw] border border-white/10 p-[1.4vh_1vw]">
                  <span className="z3-digits text-[min(3.6vh,2.2vw)] font-bold text-white/40">{String(i + 1).padStart(2, '0')}</span>
                  <div className="min-w-0">
                    <CategoryTag block={b} dark />
                    <p className="mt-[0.4vh] truncate text-[min(2.6vh,1.6vw)] font-bold">{b.name || timerSummary(b)}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[min(3vh,1.9vw)] text-white/65" data-testid="tv-empty">{institutional ?? 'Nenhuma programação publicada para este horário.'}</p>
          )}
        </div>
        <InfoCards message={null} nextClass={nextClass} announcements={announcements} music={music} showMusic={!!display?.showMusic} />
      </div>
    );
  } else if (pos.phase === 'preparing') {
    // Tela de preparação.
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-[2vh]" data-testid="tv-prepare">
        <p className="text-[min(3.4vh,2.1vw)] font-extrabold uppercase tracking-[0.3em] text-[var(--z3-phase-prep)]">Preparar</p>
        <Clock pos={pos} scale="hero" />
        {currentBlock ? (
          <div className="flex items-center gap-[1vw]">
            <CategoryTag block={currentBlock} active dark size="lg" />
            <p className="text-[min(4vh,2.5vw)] font-bold">{currentBlock.name || timerSummary(currentBlock)}</p>
          </div>
        ) : null}
      </div>
    );
  } else if (pos.phase === 'finished') {
    // Tela de finalização.
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-[2.4vh] text-center" data-testid="tv-finished">
        <BrandLogo tone="dark" height="7vh" />
        <h1 className="font-[family-name:var(--z3-font-display)] text-[min(10vh,6vw)] font-extrabold tracking-[-0.04em]">Treino concluído</h1>
        <p className="text-[min(3vh,1.9vw)] text-white/70">Tempo esportivo <span className="z3-digits ml-[0.6vw] text-[min(5vh,3vw)] font-bold text-[var(--z3-cyan)]">{formatClock(pos.sportElapsedMs)}</span></p>
      </div>
    );
  } else if (quickSingle || layout === 'timer_max' || layout === 'rest' || !hasDetail(shownBlock)) {
    // Cronômetro em destaque central (cronômetro rápido, descanso, blocos sem descrição).
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-[2vh] px-[4vw]" data-testid="tv-center">
        <SegmentInfo pos={pos} />
        <Clock pos={pos} scale="hero" />
        <div className="w-[60vw]"><ProgressTrack value={pos.segmentProgress ?? 0} dark tone={pos.phase === 'resting' ? 'purple' : 'cyan'} thick /></div>
        {session.message ? <p className="mt-[1vh] text-[min(3vh,1.9vw)] font-semibold text-white/85">{session.message}</p> : null}
      </div>
    );
  } else if (layout === 'steps' || layout === 'announcements') {
    body = (
      <div className="grid h-full min-h-0 grid-cols-[1.3fr_1fr] gap-[2.4vw] px-[3vw] py-[3vh]">
        <ol className="flex min-h-0 flex-col gap-[1vh] overflow-hidden">
          {blocks.map((b, i) => {
            const active = i === currentIndex;
            return (
              <li key={b.id} className={`flex items-center gap-[1.2vw] rounded-[0.8vw] border p-[1.2vh_1.2vw] ${active ? 'border-[var(--z3-cyan)] bg-[var(--z3-cyan)]/10' : i < currentIndex ? 'border-transparent opacity-40' : 'border-white/10'}`}>
                <span className="z3-digits text-[min(3.6vh,2.2vw)] font-bold text-white/45">{String(i + 1).padStart(2, '0')}</span>
                <CategoryTag block={b} active={active} dark />
                <p className="min-w-0 flex-1 truncate text-[min(2.8vh,1.8vw)] font-bold">{b.name || timerSummary(b)}</p>
                <span className="z3-digits text-[min(2.8vh,1.8vw)] font-bold text-white/60">{steps[i]?.durationLabel}</span>
              </li>
            );
          })}
        </ol>
        <div className="flex min-h-0 flex-col gap-[2vh]">
          <div className="rounded-[1vw] border border-white/10 p-[2vh_1.6vw] text-center">
            <SegmentInfo pos={pos} />
            <Clock pos={pos} scale="md" />
            {pos.phase === 'transition' ? <p className="mt-[1vh] text-[min(2.4vh,1.5vw)] text-white/70">Aguardando o coach iniciar a próxima etapa</p> : null}
          </div>
          <InfoCards message={session.message} nextClass={nextClass} announcements={announcements} music={music} showMusic={!!display?.showMusic} />
        </div>
      </div>
    );
  } else {
    // WOD + cronômetro (padrão), WOD completo e RX × Scaled.
    const wide = layout === 'wod_full' || layout === 'rx_scaled';
    body = (
      <div className={`grid h-full min-h-0 gap-[2.4vw] px-[3vw] py-[3vh] ${wide ? 'grid-cols-[1.9fr_1fr]' : 'grid-cols-[1.15fr_1fr]'}`}>
        {layout === 'rx_scaled' && shownBlock ? (
          <div className="grid min-h-0 grid-cols-2 gap-[1.4vw]">
            {(['rx', 'scaled'] as const).map((v) => (
              <section key={v} className={`min-h-0 overflow-hidden rounded-[1vw] border p-[2.4vh_1.6vw] ${v === 'rx' ? 'border-[var(--z3-cyan)]/50' : 'border-[var(--z3-purple)]/50'}`}>
                <p className={`text-[min(3.4vh,2.1vw)] font-extrabold tracking-[0.12em] ${v === 'rx' ? 'text-[var(--z3-cyan)]' : 'text-[#c4adf8]'}`}>{v === 'rx' ? 'RX' : 'SCALED'}</p>
                <p className="mt-[1.2vh] whitespace-pre-line text-[min(3.6vh,2.3vw)] font-semibold leading-snug">{shownBlock.variants[v] || shownBlock.description}</p>
              </section>
            ))}
          </div>
        ) : shownBlock ? (
          <WodPanel block={shownBlock} active={shownBlock.id === currentBlock?.id} variants />
        ) : null}
        <div className="flex min-h-0 flex-col items-center justify-center gap-[1.6vh] text-center">
          <SegmentInfo pos={pos} />
          <Clock pos={pos} scale={wide ? 'md' : 'xl'} />
          <div className="w-full"><ProgressTrack value={pos.segmentProgress ?? 0} dark tone={pos.phase === 'resting' ? 'purple' : 'cyan'} /></div>
          {pos.segment?.capMs ? <p className="text-[min(2.4vh,1.5vw)] text-white/65">Time cap {formatClock(pos.segment.capMs)}</p> : null}
          {shownBlock && session.roundCounts[shownBlock.id] ? <p className="text-[min(3vh,1.9vw)] font-bold">Rounds <span className="z3-digits text-[var(--z3-cyan)]">{session.roundCounts[shownBlock.id]}</span></p> : null}
          {session.message ? <p className="mt-[0.6vh] w-full rounded-[0.8vw] border-l-[0.35vw] border-[var(--z3-cyan)] bg-white/5 px-[1.2vw] py-[1vh] text-left text-[min(2.8vh,1.8vw)] font-semibold">{session.message}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative flex aspect-video w-full flex-col overflow-hidden text-white ${contrast ? 'bg-black' : 'bg-[var(--z3-graphite)]'} ${preview ? 'rounded-[16px]' : ''}`}
      data-z3-theme={contrast ? 'contrast' : 'dark'}
      data-testid="tv-stage"
      data-layout={layout}
    >
      {header}
      <div className="relative min-h-0 flex-1">
        {body}
        {warning?.show && nextBlock ? (
          <div className="absolute inset-x-[3vw] bottom-[2vh] flex items-center justify-between gap-[2vw] rounded-[0.8vw] border border-[var(--z3-purple)]/60 bg-[var(--z3-graphite-2)] px-[2vw] py-[1.4vh]" role="status" data-testid="tv-transition-warning">
            <p className="text-[min(2.8vh,1.8vw)] font-bold">
              Próxima etapa: <span className="text-[var(--z3-cyan)]">{nextBlock.name || categoryLabel(nextBlock)}</span>
            </p>
            <p className="z3-digits text-[min(4vh,2.5vw)] font-bold">
              {pos?.phase === 'transition' ? <span className="text-[min(2.4vh,1.5vw)] font-semibold text-white/70">Aguardando confirmação do coach</span> : formatClock(Math.ceil((warning.remainingMs ?? 0) / 1000) * 1000)}
            </p>
          </div>
        ) : null}
      </div>
      {footer}
      {pos && session ? <span className="sr-only" aria-live="polite">{`${pos.phase}${pos.segment ? `, ${pos.segment.label}` : ''}`}</span> : null}
      {flashVisible && flash ? (
        <div className="pointer-events-none absolute inset-x-0 top-[11vh] flex justify-center" aria-hidden>
          <span className="rounded-b-[0.8vw] bg-[var(--z3-cyan)] px-[2.4vw] py-[0.8vh] text-[min(3vh,1.9vw)] font-extrabold uppercase tracking-[0.12em] text-[var(--z3-graphite)]">{FLASH_LABEL[flash.type] ?? 'Atenção'}</span>
        </div>
      ) : null}
      {overlay}
    </div>
  );
}
