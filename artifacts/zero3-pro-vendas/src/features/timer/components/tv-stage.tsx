import { useEffect, useState, type ReactNode } from 'react';
import {
  type Block,
  type ClockPosition,
  type DisplaySettings,
  type ProgramContent,
  type RoomState,
  type TvLayout,
  categoryLabel,
  displaySeconds,
  formatClock,
  zonedParts,
} from '@workspace/timer-engine';
import { Music2, Radio } from 'lucide-react';
import { PHASE_META, PhaseBadge } from './ui';
import { movementLine, timerSummary } from './block-view';
import type { Announcement } from '../backend/types';
import type { MusicSnapshot } from '../music/music-provider';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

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
    case 'mixed': {
      const stage = byStage();
      return pos?.phase === 'running' ? rotate() : stage;
    }
  }
}

function Clock({ pos, size }: { pos: ClockPosition; size: 'xl' | 'lg' | 'md' }) {
  const seconds = displaySeconds(pos);
  const text = formatClock(seconds * 1000);
  const urgent = pos.segment?.direction === 'down' && pos.remainingMs !== null && pos.remainingMs <= 10_000 && pos.phase === 'running';
  const cls = size === 'xl' ? 'text-[min(34vh,22vw)]' : size === 'lg' ? 'text-[min(24vh,15vw)]' : 'text-[min(14vh,9vw)]';
  return (
    <div className={`z3-digits font-extrabold ${cls} ${urgent ? 'text-[var(--z3-phase-paused)]' : ''}`} aria-hidden data-testid="tv-clock">
      {text}
    </div>
  );
}

function ProgressBar({ pos }: { pos: ClockPosition }) {
  const value = pos.segmentProgress ?? 0;
  return (
    <div className="h-[1.2vh] w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${value * 100}%`, background: PHASE_META[pos.phase].color }} />
    </div>
  );
}

function BlockPanel({ block, big = false, variants = true }: { block: Block; big?: boolean; variants?: boolean }) {
  return (
    <div className="flex h-full flex-col gap-[1.6vh] overflow-hidden">
      <div className="flex flex-wrap items-center gap-[1vw]">
        <span className="rounded-full bg-white/10 px-[1vw] py-[0.5vh] text-[min(2.2vh,1.4vw)] font-bold uppercase tracking-[0.14em] text-white/80">{categoryLabel(block)}</span>
        <span className="text-[min(2.4vh,1.5vw)] font-bold text-[var(--z3-cyan)]">{timerSummary(block)}</span>
      </div>
      {block.name ? <h2 className={`font-[family-name:var(--z3-font-display)] font-extrabold tracking-[-0.03em] ${big ? 'text-[min(7vh,4.4vw)]' : 'text-[min(5vh,3.2vw)]'}`}>{block.name}</h2> : null}
      {block.movements.length ? (
        <ul className={`space-y-[0.8vh] font-semibold ${big ? 'text-[min(5vh,3vw)]' : 'text-[min(3.8vh,2.4vw)]'}`}>
          {block.movements.map((m) => <li key={m.id} className="leading-tight">{movementLine(m)}</li>)}
        </ul>
      ) : block.description ? (
        <p className={`whitespace-pre-line font-semibold leading-snug ${big ? 'text-[min(4.6vh,2.8vw)]' : 'text-[min(3.4vh,2.1vw)]'}`}>{block.description}</p>
      ) : null}
      {variants && (block.variants.rx || block.variants.scaled) ? (
        <div className="mt-auto grid grid-cols-2 gap-[1vw] text-[min(2.6vh,1.6vw)]">
          {block.variants.rx ? <div className="rounded-[1.2vw] bg-white/8 p-[1vh_1vw]"><b className="text-[var(--z3-cyan)]">RX</b> · {block.variants.rx}</div> : null}
          {block.variants.scaled ? <div className="rounded-[1.2vw] bg-white/8 p-[1vh_1vw]"><b className="text-[var(--z3-purple-ink)]">SCALED</b> · {block.variants.scaled}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

function SidePanel({ announcements, nextClass, music, message, showMusic }: { announcements: Announcement[]; nextClass: string | null; music: MusicSnapshot | null; message: string | null; showMusic: boolean }) {
  return (
    <aside className="flex h-full flex-col gap-[1.6vh] overflow-hidden">
      {message ? (
        <div className="rounded-[1.4vw] border border-[var(--z3-cyan)]/50 bg-[var(--z3-cyan)]/10 p-[1.6vh_1.2vw]">
          <p className="text-[min(1.8vh,1.1vw)] font-bold uppercase tracking-[0.14em] text-[var(--z3-cyan)]">Mensagem do coach</p>
          <p className="mt-[0.6vh] text-[min(3vh,1.9vw)] font-semibold leading-snug">{message}</p>
        </div>
      ) : null}
      {nextClass ? (
        <div className="rounded-[1.4vw] bg-white/6 p-[1.6vh_1.2vw]">
          <p className="text-[min(1.8vh,1.1vw)] font-bold uppercase tracking-[0.14em] text-white/60">Próxima aula</p>
          <p className="mt-[0.4vh] text-[min(3vh,1.9vw)] font-bold">{nextClass}</p>
        </div>
      ) : null}
      {announcements.slice(0, 2).map((a) => (
        <div key={a.id} className="rounded-[1.4vw] bg-white/6 p-[1.6vh_1.2vw] text-[min(2.4vh,1.5vw)] leading-snug text-white/85">{a.text}</div>
      ))}
      {showMusic && music ? (
        <div className="mt-auto rounded-[1.4vw] bg-white/6 p-[1.6vh_1.2vw]" data-testid="tv-music">
          <p className="flex items-center gap-[0.5vw] text-[min(1.8vh,1.1vw)] font-bold uppercase tracking-[0.14em] text-white/60"><Music2 size={14} /> {music.providerLabel}</p>
          {music.state === 'playing' || music.state === 'paused' ? (
            <>
              <p className="mt-[0.4vh] truncate text-[min(2.8vh,1.7vw)] font-bold">{music.track}</p>
              <p className="truncate text-[min(2.2vh,1.4vw)] text-white/70">{music.artist}</p>
              {music.demo ? <p className="mt-[0.4vh] text-[min(1.6vh,1vw)] font-bold text-amber-300">DADOS FICTÍCIOS · prévia</p> : null}
            </>
          ) : (
            <p className="mt-[0.4vh] text-[min(2.2vh,1.4vw)] text-white/60">{music.state === 'disconnected' ? 'Nenhum provedor conectado' : 'Sem reprodução'}</p>
          )}
        </div>
      ) : null}
    </aside>
  );
}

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

/** Palco 16:9 da TV. Escala por vh/vw para Full HD e 4K; contraste alto, sem menus do Gestor. */
export function TvStage({ roomName, room, pos, nowMs, idle, nextClass = null, announcements = [], institutional, music = null, flash, overlay, forceLayout, preview }: TvStageProps) {
  const session = room?.session ?? null;
  const display = room?.display;
  const layout: TvLayout = forceLayout ?? (display ? resolveLayout(display, pos, nowMs) : 'wod_full');
  const local = zonedParts(nowMs);
  const blocks = session?.content.blocks ?? idle?.content?.blocks ?? [];
  const currentBlock = pos?.segment ? blocks[pos.segment.blockIndex] : null;
  const focusBlock = display?.focusBlockId ? blocks.find((b) => b.id === display.focusBlockId) ?? null : null;
  const shownBlock = focusBlock ?? currentBlock ?? blocks.find((b) => b.category === 'wod') ?? blocks[0] ?? null;
  const nextSegment = pos && session ? session.timeline[pos.segmentIndex + 1] ?? null : null;
  const contrast = display?.highContrast;
  const [flashVisible, setFlashVisible] = useState(false);
  useEffect(() => {
    if (!flash) return;
    setFlashVisible(true);
    const t = window.setTimeout(() => setFlashVisible(false), 1400);
    return () => window.clearTimeout(t);
  }, [flash]);

  const header = (
    <header className="flex items-center justify-between gap-[2vw] px-[3vw] pt-[2.4vh]">
      <div className="flex items-center gap-[1.4vw]">
        {/* Logo original (arquivo existente, sem alterações). Logo oficial nova: pendente. */}
        <img src={`${basePath}/logo.svg`} alt="Zero3 PRO" className="h-[6vh] w-auto rounded-[0.8vh]" data-logo-status="provisoria" />
        <div>
          <p className="text-[min(2.4vh,1.5vw)] font-bold">{session?.title ?? idle?.title ?? roomName}</p>
          <p className="text-[min(1.9vh,1.2vw)] text-white/60">
            {roomName}
            {display?.showCoach !== false && (session?.coachName ?? idle?.coachName) ? ` · Coach ${session?.coachName ?? idle?.coachName}` : ''}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className="z3-digits text-[min(5vh,3.2vw)] font-bold" aria-label="Horário de Brasília">{local.time}</p>
        <p className="text-[min(1.8vh,1.1vw)] uppercase tracking-[0.14em] text-white/60">{new Date(nowMs).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: 'long' })}</p>
      </div>
    </header>
  );

  let body: ReactNode;
  if (!session || !pos) {
    body = (
      <div className="grid h-full grid-cols-[1.6fr_1fr] gap-[2.4vw] px-[3vw] pb-[3vh] pt-[2vh]">
        <div className="flex flex-col justify-center gap-[2vh]">
          <p className="text-[min(2.4vh,1.5vw)] font-bold uppercase tracking-[0.2em] text-[var(--z3-cyan)]">{idle?.subtitle ?? 'Aguardando próxima aula'}</p>
          <h1 className="font-[family-name:var(--z3-font-display)] text-[min(9vh,5.6vw)] font-extrabold leading-[0.95] tracking-[-0.04em]">{idle?.title ?? 'Zero3 PRO'}</h1>
          {idle?.content?.blocks.length ? (
            <div className="mt-[1vh] grid grid-cols-2 gap-[1.2vw]">
              {idle.content.blocks.slice(0, 4).map((b) => (
                <div key={b.id} className="rounded-[1.2vw] bg-white/6 p-[1.4vh_1vw]">
                  <p className="text-[min(1.8vh,1.1vw)] font-bold uppercase tracking-[0.14em] text-white/60">{categoryLabel(b)}</p>
                  <p className="text-[min(2.8vh,1.8vw)] font-bold">{b.name || timerSummary(b)}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[min(3vh,1.9vw)] text-white/70" data-testid="tv-empty">{institutional ?? 'Nenhuma programação publicada para este horário.'}</p>
          )}
        </div>
        <SidePanel announcements={announcements} nextClass={nextClass} music={music} message={null} showMusic={!!display?.showMusic} />
      </div>
    );
  } else if (layout === 'timer_max' || layout === 'rest') {
    const rest = layout === 'rest' || pos.phase === 'resting';
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-[2vh] px-[3vw] pb-[4vh]">
        <PhaseBadge phase={pos.phase} size="xl" />
        <p className="text-[min(4vh,2.6vw)] font-bold text-white/80">{pos.segment?.label}{pos.segment?.round ? ` · ${pos.segment.round}/${pos.segment.totalRounds}` : ''}</p>
        <Clock pos={pos} size="xl" />
        <div className="w-[70vw]"><ProgressBar pos={pos} /></div>
        {rest && nextSegment ? <p className="text-[min(3.4vh,2.2vw)] font-semibold text-white/80">A seguir: <b>{nextSegment.label}</b></p> : null}
      </div>
    );
  } else if (layout === 'wod_full' || layout === 'rx_scaled') {
    body = (
      <div className="grid h-full grid-cols-[2fr_1fr] gap-[2.4vw] px-[3vw] pb-[3vh] pt-[2vh]">
        {layout === 'rx_scaled' && shownBlock ? (
          <div className="grid grid-cols-2 gap-[1.6vw]">
            {(['rx', 'scaled'] as const).map((v) => (
              <div key={v} className="rounded-[1.6vw] bg-white/6 p-[2vh_1.6vw]">
                <p className={`text-[min(3.4vh,2.2vw)] font-extrabold ${v === 'rx' ? 'text-[var(--z3-cyan)]' : 'text-[var(--z3-purple-ink)]'}`}>{v === 'rx' ? 'RX' : 'SCALED'}</p>
                <p className="mt-[1vh] whitespace-pre-line text-[min(3.6vh,2.3vw)] font-semibold leading-snug">{shownBlock.variants[v] || shownBlock.description}</p>
              </div>
            ))}
          </div>
        ) : shownBlock ? <BlockPanel block={shownBlock} big /> : null}
        <div className="flex flex-col gap-[2vh]">
          <div className="rounded-[1.6vw] bg-white/6 p-[2vh_1.4vw] text-center">
            <PhaseBadge phase={pos.phase} size="lg" />
            <Clock pos={pos} size="md" />
          </div>
          <SidePanel announcements={announcements} nextClass={nextClass} music={music} message={session.message} showMusic={!!display?.showMusic} />
        </div>
      </div>
    );
  } else if (layout === 'steps' || layout === 'announcements') {
    body = (
      <div className="grid h-full grid-cols-[1.4fr_1fr] gap-[2.4vw] px-[3vw] pb-[3vh] pt-[2vh]">
        <ol className="flex flex-col gap-[1.2vh] overflow-hidden">
          {blocks.map((b, i) => {
            const active = currentBlock?.id === b.id;
            const done = pos.segment ? i < pos.segment.blockIndex : false;
            return (
              <li key={b.id} className={`flex items-center gap-[1.2vw] rounded-[1.2vw] p-[1.2vh_1.2vw] ${active ? 'bg-[var(--z3-cyan)] text-[var(--z3-graphite)]' : done ? 'bg-white/4 text-white/45' : 'bg-white/8'}`}>
                <span className="z3-digits text-[min(4vh,2.6vw)] font-extrabold">{String(i + 1).padStart(2, '0')}</span>
                <div className="min-w-0">
                  <p className="text-[min(1.8vh,1.1vw)] font-bold uppercase tracking-[0.12em] opacity-75">{categoryLabel(b)}</p>
                  <p className="truncate text-[min(3vh,1.9vw)] font-bold">{b.name || timerSummary(b)}</p>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-col gap-[2vh]">
          <div className="rounded-[1.6vw] bg-white/6 p-[2vh_1.4vw] text-center">
            <PhaseBadge phase={pos.phase} size="lg" />
            <Clock pos={pos} size="md" />
            {pos.phase === 'transition' ? <p className="text-[min(2.6vh,1.6vw)] text-white/75">Aguardando o coach iniciar o próximo bloco</p> : null}
          </div>
          <SidePanel announcements={announcements} nextClass={nextClass} music={music} message={session.message} showMusic={!!display?.showMusic} />
        </div>
      </div>
    );
  } else {
    // wod_timer
    body = (
      <div className="grid h-full grid-cols-[1.15fr_1fr] gap-[2.4vw] px-[3vw] pb-[3vh] pt-[2vh]">
        <div className="rounded-[1.6vw] bg-white/5 p-[2.4vh_1.8vw]">{shownBlock ? <BlockPanel block={shownBlock} /> : null}</div>
        <div className="flex flex-col items-center justify-center gap-[1.6vh] text-center">
          <PhaseBadge phase={pos.phase} size="xl" />
          <p className="text-[min(3.2vh,2vw)] font-bold text-white/80">{pos.segment?.label}{pos.segment?.round ? ` · ${pos.segment.round}/${pos.segment.totalRounds}` : ''}</p>
          <Clock pos={pos} size="lg" />
          <div className="w-full"><ProgressBar pos={pos} /></div>
          {pos.segment?.capMs ? <p className="text-[min(2.6vh,1.6vw)] text-white/70">Time cap: {formatClock(pos.segment.capMs)}</p> : null}
          {session.roundCounts[shownBlock?.id ?? ''] ? <p className="text-[min(3vh,1.9vw)] font-bold">Rounds marcados: {session.roundCounts[shownBlock?.id ?? '']}</p> : null}
          {nextSegment ? <p className="text-[min(2.6vh,1.6vw)] text-white/70">A seguir: {nextSegment.label}</p> : null}
          {session.message ? <p className="mt-[1vh] rounded-[1vw] bg-[var(--z3-cyan)]/15 px-[1.4vw] py-[1vh] text-[min(3vh,1.9vw)] font-semibold">{session.message}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative flex aspect-video w-full flex-col overflow-hidden text-white ${contrast ? 'bg-black' : 'bg-[radial-gradient(120%_120%_at_0%_0%,#1f2430_0%,#15171d_45%,#0b0c10_100%)]'} ${preview ? 'rounded-[18px]' : ''}`}
      data-z3-theme={contrast ? 'contrast' : 'dark'}
      data-testid="tv-stage"
      data-layout={layout}
    >
      {header}
      <div className="min-h-0 flex-1">{body}</div>
      {pos && session ? (
        <span className="sr-only" aria-live="polite">{`${PHASE_META[pos.phase].label}${pos.segment ? `, ${pos.segment.label}` : ''}`}</span>
      ) : null}
      {flashVisible && flash ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-[var(--z3-cyan)]/20 motion-safe:animate-pulse" aria-hidden>
          <span className="rounded-full bg-[var(--z3-graphite)]/80 px-[3vw] py-[2vh] text-[min(10vh,6vw)] font-extrabold uppercase text-[var(--z3-cyan)]">
            {flash.type === 'go' ? 'GO!' : flash.type === 'finish' ? 'TEMPO!' : flash.type === 'last10' ? '10s' : flash.type === 'rest_start' ? 'Descanso' : flash.type === 'last_minute' ? 'Último minuto' : flash.type === 'audio_test' ? 'Teste de som' : 'Atenção'}
          </span>
        </div>
      ) : null}
      {overlay}
      {room && !session && !idle ? <div className="absolute bottom-[2vh] left-[3vw] flex items-center gap-2 text-white/50"><Radio size={14} /> Sala pronta</div> : null}
    </div>
  );
}
