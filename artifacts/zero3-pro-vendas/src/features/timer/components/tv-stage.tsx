import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  currentLoadIndex,
  displaySeconds,
  formatClock,
  loadStepSummary,
  paginateDescription,
  stepColorProgress,
  stepRemainingMs,
  stepTitle,
  transitionWarning,
  tvBackgroundMix,
  tvPanel,
  type TvPanel,
  zonedParts,
} from '@workspace/timer-engine';
import { Check, Music2 } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { movementLine, timerSummary } from './block-view';
import { CategoryTag, LiveBadge, ProgressTrack, fmtMinSec, type TimelineStep } from './ds';
import type { Announcement } from '../backend/types';
import type { MusicSnapshot } from '../music/music-provider';
import { NoticeOverlay, type ActiveNotice } from './notice-overlay';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * TV V7 — fundo que muda de cor com o tempo da etapa (azul → roxo, ou o inverso) e o grafismo 03
 * tom sobre tom no fundo geral, centralizado e em tamanho médio (29/12/2026). O painel do cronômetro é
 * levemente translúcido, então o 03 aparece por trás dele; os cartões continuam opacos.
 * As camadas trocam de opacidade devagar (sem piscar); com movimento reduzido, sem transição.
 */
function TvBackdrop({ mix, graphic }: { mix: { blue: number; purple: number } | null; graphic: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden data-testid="tv-backdrop" data-mix={mix ? mix.purple.toFixed(2) : 'neutral'}>
      <div className="absolute inset-0 bg-[linear-gradient(135deg,#1b1e27_0%,#15171d_70%)]" />
      <div className="z3-tv-layer absolute inset-0 bg-[radial-gradient(120%_90%_at_10%_0%,#0d4a63_0%,#123049_45%,#171f33_100%)]" style={{ opacity: mix ? mix.blue : 0 }} />
      <div className="z3-tv-layer absolute inset-0 bg-[radial-gradient(120%_90%_at_90%_100%,#5a34b8_0%,#3b2a85_45%,#252456_100%)]" style={{ opacity: mix ? mix.purple : 0 }} />
      {graphic ? <img src={`${basePath}/brand/zero3-03-grafismo.svg`} alt="" draggable={false} className="absolute left-1/2 top-1/2 w-[77%] max-h-[82%] -translate-x-1/2 -translate-y-1/2 select-none object-contain opacity-[0.08] tv-portrait:w-[78%] tv-portrait:max-h-[40%]" data-testid="tv-graphic-03" /> : null}
    </div>
  );
}

/** Grade de cargas por % (V7): round atual em azul; concluídos ficam cinza com check; próximos em branco. */
function LoadGrid({ steps, current, portrait = false }: { steps: Block['loadSequence']; current: number | null; portrait?: boolean }) {
  const n = steps.length;
  const cols = n <= 4 ? n : n <= 8 ? 4 : 5;
  // Em retrato só cabe uma linha: mostra a fileira da rodada atual (ex.: rodadas 5–8 na rodada 5).
  const first = portrait ? Math.floor((current ?? 0) / cols) * cols : 0;
  const visible = portrait ? steps.slice(first, first + cols) : steps;
  const rows = portrait ? 1 : Math.ceil(n / cols);
  // Em retrato (TV vertical/celular) a altura não limita: linhas de altura fixa, medidas pela largura.
  const big = portrait ? 'text-[min(6vw,3vh)]' : rows <= 2 ? 'text-[min(6.6vh,3.7vw)]' : rows === 3 ? 'text-[min(4.6vh,2.6vw)]' : 'text-[min(3.4vh,2vw)]';
  const small = portrait ? 'text-[min(2.3vw,1.2vh)]' : rows <= 2 ? 'text-[min(2.4vh,1.4vw)]' : 'text-[min(1.9vh,1.1vw)]';
  return (
    <div className={portrait ? 'shrink-0' : 'min-h-0 flex-1'} data-testid="tv-load-grid">
      <p className={`mb-[1vh] font-bold uppercase tracking-[0.12em] text-white/70 ${portrait ? 'text-[min(2.4vw,1.3vh)]' : 'text-[min(2.2vh,1.35vw)]'}`}>Sequência de cargas</p>
      <div className={`grid ${portrait ? 'gap-[1.4vw]' : 'h-[calc(100%-4vh)] gap-[0.7vw]'}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: portrait ? 'min(17vw, 9vh)' : `repeat(${rows}, minmax(0, 1fr))` }}>
        {visible.map((st, k) => {
          const i = first + k;
          const now = i === current;
          const done = current !== null && i < current;
          return (
            <div key={i} className={`flex min-h-0 flex-col justify-between rounded-[0.8vw] border p-[1vh_0.9vw] ${now ? 'border-[var(--z3-cyan)] bg-[#0e3341] shadow-[inset_0_0_0_0.12vw_var(--z3-cyan),inset_0_0_2.4vw_rgba(4,190,223,0.18)]' : done ? 'border-white/[0.06] bg-[#191b22]' : 'border-white/10 bg-[#1b1e27]'}`} data-testid="tv-load-card" data-state={now ? 'current' : done ? 'done' : 'next'}>
              <p className={`${small} flex items-center justify-between gap-[0.4vw] font-bold uppercase tracking-[0.06em] ${now ? 'text-[var(--z3-cyan)]' : done ? 'text-white/45' : 'text-white/75'}`}>
                <span>Round {pad2(i + 1)}</span>
                {done ? <Check className="h-[1.15em] w-[1.15em] shrink-0 text-white/45" strokeWidth={3} aria-label="concluído" data-testid="tv-load-done" /> : null}
              </p>
              <p className={`${big} text-center font-extrabold tabular-nums leading-none tracking-[-0.03em] ${now ? 'text-[var(--z3-cyan)]' : done ? 'text-[#8d929c]' : 'text-white'}`}>{String(st.percent).replace('.', ',')}%</p>
              <p className={`${small} text-center ${now ? 'text-[var(--z3-cyan)]' : done ? 'text-white/40' : 'text-white/85'}`}>{st.reps ? `${st.reps} ${st.reps === '1' ? 'rep' : 'reps'}` : '\u00a0'}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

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
          <p className="mt-[0.4vh] text-[min(3vh,1.9vw)] font-bold tv-portrait:text-[min(2.6vh,3.8vw)]">{nextClass}</p>
        </div>
      ) : null}
      {announcements.slice(0, 2).map((a) => (
        <div key={a.id} className="rounded-[0.8vw] bg-white/5 p-[1.6vh_1.2vw] text-[min(2.4vh,1.5vw)] leading-snug text-white/85 tv-portrait:text-[min(2.2vh,3.2vw)]">{a.title ? <b className="block text-white">{a.title}</b> : null}{a.message}</div>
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

// ----------------------------------------------------------------------------- V1.5: duas colunas

/** Texto completo da etapa para a TV: movimentos (quando houver) seguidos da descrição. */
function stepText(block: Block): string {
  const moves = block.movements.map((m) => [m.calories ? `${m.calories} cal` : m.distance || m.reps, m.name, m.load].filter(Boolean).join(' '));
  return [moves.join('\n'), block.description.trim()].filter(Boolean).join('\n\n');
}

const DESC_LINES = 9;
const DESC_CHARS = 46;
const DESC_PAGE_MS = 8000;

/**
 * Coluna da etapa sem nada cortado no meio de uma linha e sem nunca esconder a descrição (movimentos,
 * cargas, RX/Scaled). Quando o conteúdo não cabe (TV em retrato com cabeçalho, faixa de botões e aviso
 * de conexão, ou textos longos), o palco cede espaço nesta ordem, medindo no navegador (quebra real das
 * linhas e rodapé "Parte x de y"). Em retrato:
 *  1. título limitado a 2 e depois 1 linha inteira, com reticências (o título completo segue na
 *     sequência de etapas do rodapé);
 *  2. menos linhas por página na descrição, até 2 (pagina por linhas inteiras, "Parte x de y" roda a cada 8 s);
 *  3. RX/Scaled passam a entrar nas páginas da descrição;
 *  4. 1 linha por página;
 *  5. modo compacto: sem a linha "Etapa N/M · tipo" (o painel de tempo e o rodapé já mostram) e com
 *     espaçamentos menores.
 * Em paisagem a ordem troca 1 e 2: a descrição pagina mais antes de tocar no título, que costuma caber
 * inteiro (só uma página longa que quebra em mais linhas visuais aciona o ajuste).
 * A descrição nunca vai a 0 linhas. Recomeça do zero quando o texto, o tamanho ou a orientação mudam.
 */
type StepFitLevel = { titleLines: 1 | 2 | null; descLines: number; mergeVariants: boolean; compact: boolean };
const descSteps = (titleLines: 1 | 2 | null) => Array.from({ length: DESC_LINES - 1 }, (_, i): StepFitLevel => ({ titleLines, descLines: DESC_LINES - i, mergeVariants: false, compact: false }));
const STEP_FIT_TAIL: StepFitLevel[] = [
  { titleLines: 1, descLines: 2, mergeVariants: true, compact: false },
  { titleLines: 1, descLines: 1, mergeVariants: true, compact: false },
  { titleLines: 1, descLines: 1, mergeVariants: true, compact: true },
];
const STEP_FIT_PORTRAIT: StepFitLevel[] = [
  { titleLines: null, descLines: DESC_LINES, mergeVariants: false, compact: false },
  { titleLines: 2, descLines: DESC_LINES, mergeVariants: false, compact: false },
  ...descSteps(1),
  ...STEP_FIT_TAIL,
];
const STEP_FIT_LANDSCAPE: StepFitLevel[] = [
  ...descSteps(null),
  { titleLines: 2, descLines: 2, mergeVariants: false, compact: false },
  { titleLines: 1, descLines: 2, mergeVariants: false, compact: false },
  ...STEP_FIT_TAIL,
];
function useStepFit(key: string, portrait: boolean) {
  const levels = portrait ? STEP_FIT_PORTRAIT : STEP_FIT_LANDSCAPE;
  const sectionRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [level, setLevel] = useState(0);
  const [size, setSize] = useState('');
  const last = useRef('');
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSize(`${el.clientWidth}x${el.clientHeight}`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    const k = `${key}|${size}|${portrait ? 'p' : 'l'}`;
    if (k !== last.current) {
      last.current = k;
      if (level !== 0) {
        setLevel(0);
        return;
      }
    }
    const sec = sectionRef.current;
    const box = boxRef.current;
    const over = (el: HTMLElement | null) => !!el && el.scrollHeight > el.clientHeight + 1;
    if ((over(sec) || over(box)) && level < levels.length - 1) setLevel(level + 1);
  });
  return { sectionRef, boxRef, ...levels[Math.min(level, levels.length - 1)] };
}

/** Coluna esquerda: série (etapa N/M), tipo, título completo e descrição (quebra linha; longa pagina a cada 8 s). */
function StepInfo({ block, index, total, active, nowMs, portrait, loadIndex = null }: { block: Block; index: number; total: number; active: boolean; nowMs: number; portrait: boolean; loadIndex?: number | null }) {
  const base = stepText(block);
  const title = block.name.trim() || categoryLabel(block);
  const hasVariants = !!(block.variants.rx || block.variants.scaled);
  const fit = useStepFit(`${title}|${base}|${block.variants.rx}|${block.variants.scaled}`, portrait);
  const variantsText = [block.variants.rx ? `RX: ${block.variants.rx}` : '', block.variants.scaled ? `SCALED: ${block.variants.scaled}` : ''].filter(Boolean).join('\n');
  const text = fit.mergeVariants && variantsText ? [base, variantsText].filter(Boolean).join('\n\n') : base;
  const pages = paginateDescription(text, fit.descLines, DESC_CHARS);
  const page = pages.length > 1 ? Math.floor(nowMs / DESC_PAGE_MS) % pages.length : 0;
  const clamp = fit.titleLines ? { display: '-webkit-box', WebkitBoxOrient: 'vertical' as const, WebkitLineClamp: fit.titleLines, overflow: 'hidden' } : undefined;
  if (block.loadSequence.length) {
    // V7: título, resumo em ciano, até 2 linhas de descrição e a grade de cargas por rodada.
    return (
      <section className="flex h-full min-h-0 min-w-0 flex-col gap-[1.4vh] overflow-hidden tv-portrait:gap-[0.8vh]" data-testid="tv-step-info" data-load-grid="1">
        <div className="flex shrink-0 flex-wrap items-center gap-[0.8vw]">
          <CategoryTag block={block} active={active} dark size="lg" />
          <span className="text-[min(2.6vh,1.6vw)] font-bold uppercase tracking-[0.12em] text-white/60 tv-portrait:text-[min(2.2vh,3.4vw)]" data-testid="tv-step-series">Etapa {index + 1}/{total}</span>
        </div>
        <h2 className="shrink-0 truncate font-[family-name:var(--z3-font-display)] text-[min(6.4vh,3.8vw)] font-extrabold uppercase leading-[1.02] tracking-[-0.02em] tv-portrait:text-[min(4.4vh,7vw)]" title={title} data-testid="tv-step-title">{title}</h2>
        <p className="shrink-0 text-[min(3vh,1.9vw)] font-bold text-[var(--z3-cyan)] tv-portrait:text-[min(2.4vh,3.8vw)]" data-testid="tv-load-summary">{loadStepSummary(block) ?? timerSummary(block)}</p>
        {base ? <p className="shrink-0 whitespace-pre-line break-words text-[min(2.6vh,1.6vw)] font-semibold leading-snug text-white/85 tv-portrait:hidden [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden" data-testid="tv-description-text">{base}</p> : null}
        <LoadGrid steps={block.loadSequence} current={loadIndex} portrait={portrait} />
      </section>
    );
  }
  return (
    <section ref={fit.sectionRef} className={`flex h-full min-h-0 min-w-0 flex-col overflow-hidden ${fit.compact ? 'gap-[0.6vh]' : 'gap-[1.6vh]'}`} data-testid="tv-step-info" data-desc-lines={pages.length ? fit.descLines : 0} data-title-lines={fit.titleLines ?? ''} data-compact={fit.compact ? '1' : undefined}>
      {fit.compact ? null : (
        <div className="flex shrink-0 flex-wrap items-center gap-[0.8vw]">
          <span className="z3-digits text-[min(2.6vh,1.6vw)] font-bold uppercase tracking-[0.12em] text-white/60 tv-portrait:text-[min(2.2vh,3.4vw)]" data-testid="tv-step-series">Etapa {index + 1}/{total}</span>
          <CategoryTag block={block} active={active} dark size="lg" />
          <span className="text-[min(2.4vh,1.5vw)] font-bold uppercase tracking-[0.1em] text-[var(--z3-cyan)] tv-portrait:text-[min(2.2vh,3.4vw)]">{timerSummary(block)}</span>
        </div>
      )}
      <h2 className="shrink-0 break-words font-[family-name:var(--z3-font-display)] text-[min(6vh,3.6vw)] font-extrabold leading-[1.04] tracking-[-0.03em] tv-portrait:text-[min(4.4vh,6.6vw)]" style={clamp} title={title} data-testid="tv-step-title">{title}</h2>
      <div ref={fit.boxRef} className="min-h-0 flex-1 overflow-hidden" data-testid="tv-description">
        {pages.length ? (
          <>
            <p className="whitespace-pre-line break-words text-[min(3.6vh,2.2vw)] font-semibold leading-snug tv-portrait:text-[min(2.8vh,4.2vw)]" data-testid="tv-description-text">{pages[page]}</p>
            {pages.length > 1 ? <p className={`${fit.compact ? 'mt-[0.3vh]' : 'mt-[1vh]'} text-[min(1.8vh,1.1vw)] font-bold uppercase tracking-[0.14em] text-white/50`} data-testid="tv-description-page">Parte {page + 1} de {pages.length}</p> : null}
          </>
        ) : null}
      </div>
      {!fit.mergeVariants && hasVariants ? (
        <div className="grid shrink-0 grid-cols-2 gap-[1vw] text-[min(2.4vh,1.5vw)] tv-portrait:text-[min(2vh,3vw)]" data-testid="tv-variants">
          {block.variants.rx ? <div className="rounded-[0.7vw] border border-white/10 p-[1vh_1vw]"><b className="mr-[0.5vw] text-[var(--z3-cyan)]">RX</b>{block.variants.rx}</div> : null}
          {block.variants.scaled ? <div className="rounded-[0.7vw] border border-[var(--z3-purple)]/40 p-[1vh_1vw]"><b className="mr-[0.5vw] text-[#c4adf8]">SCALED</b>{block.variants.scaled}</div> : null}
        </div>
      ) : null}
    </section>
  );
}

const PANEL_TONE: Record<TvPanel['mode'], string> = {
  clock: 'text-white',
  prep: 'text-[var(--z3-phase-prep)]',
  paused: 'text-[var(--z3-phase-paused)]',
  transition: 'text-white/70',
  emom: 'text-[var(--z3-cyan)]',
  tabata: 'text-[var(--z3-cyan)]',
  for_time: 'text-[var(--z3-cyan)]',
  amrap: 'text-[var(--z3-cyan)]',
  rest: 'text-[#c4adf8]',
  timer: 'text-[var(--z3-cyan)]',
};

const RING_STROKE: Partial<Record<TvPanel['mode'], string>> = {
  prep: 'var(--z3-phase-prep)',
  paused: 'var(--z3-phase-paused)',
  transition: 'rgba(255,255,255,0.18)',
};

/**
 * V7 — cronômetro circular: o anel mostra o tempo que falta no round/intervalo (cheio no início,
 * vazio no fim); números em Montserrat ExtraBold tabulares; "Etapa mm:ss" = o que falta da etapa.
 */
function RingClock({ panel, pos, stepLeftMs, hero, tight = false }: { panel: TvPanel; pos: ClockPosition; stepLeftMs: number | null; hero: boolean; tight?: boolean }) {
  const seg = pos.segment;
  const urgent = panel.direction === 'down' && pos.phase === 'running' && pos.remainingMs !== null && pos.remainingMs <= 10_000;
  const rest = (panel.mode === 'tabata' && panel.heading === 'Descanso') || panel.mode === 'rest' || pos.phase === 'resting';
  const remaining = pos.segmentProgress === null ? null : Math.max(0, Math.min(1, 1 - pos.segmentProgress));
  const C = 2 * Math.PI * 46;
  const stroke = RING_STROKE[panel.mode] ?? (rest ? '#c4adf8' : '#8455ea');
  const rounds = seg?.round && seg.totalRounds && seg.totalRounds > 1 ? `Round ${pad2(seg.round)} / ${pad2(seg.totalRounds)}` : null;
  const heading = rounds && panel.mode !== 'paused' && panel.mode !== 'prep' && panel.mode !== 'transition' ? `${rounds} · ${panel.heading}` : panel.heading;
  const caption = rounds && panel.mode !== 'paused' && panel.mode !== 'transition' && panel.mode !== 'prep' ? (rest ? 'Descanso' : 'Tempo do round') : panel.detail;
  const showStep = stepLeftMs !== null && seg && pos.remainingMs !== null && (!!rounds || Math.abs(stepLeftMs - pos.remainingMs) > 999) && panel.mode !== 'transition';
  // Minutos com dois dígitos (00:48), como no padrão da TV; horas ficam como estão.
  const value = /^\d:\d\d$/.test(panel.value) ? `0${panel.value}` : panel.value;
  const chars = Math.max(5, value.length);
  return (
    <div className={`flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-[1.6vh] ${hero ? '[--ring:min(60vh,40vw)]' : '[--ring:min(48vh,27vw)]'} ${tight ? 'tv-portrait:[--ring:min(17vh,40vw)]' : 'tv-portrait:[--ring:min(24vh,50vw)]'}`} data-testid="tv-ring-clock">
      <p className={`shrink-0 text-[min(3.2vh,2vw)] font-extrabold uppercase tracking-[0.1em] tv-portrait:text-[min(2.4vh,3.6vw)] ${panel.mode === 'prep' ? 'text-[var(--z3-phase-prep)]' : panel.mode === 'paused' ? 'text-[var(--z3-phase-paused)]' : panel.mode === 'transition' ? 'text-white/70' : 'text-[#a98bf5]'}`} data-testid="tv-panel-heading">{heading}</p>
      <div className="relative shrink-0" style={{ width: 'var(--ring)', height: 'var(--ring)' }}>
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="3" />
          {remaining !== null ? <circle className="z3-ring-arc" cx="50" cy="50" r="46" fill="none" stroke={urgent ? 'var(--z3-phase-paused)' : stroke} strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - remaining)} data-testid="tv-ring-arc" data-remaining={remaining.toFixed(3)} /> : null}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div
            className="font-[family-name:var(--z3-font-display)] font-extrabold leading-none tracking-[-0.045em] [font-variant-numeric:tabular-nums]"
            style={{ fontSize: `calc(var(--ring) * ${(0.255 * 5) / chars})`, color: urgent ? 'var(--z3-phase-paused)' : panel.mode === 'paused' ? 'rgba(255,255,255,0.55)' : '#fff' }}
            data-testid="tv-clock"
          >
            {value}
          </div>
          {caption ? <p className={`mt-[1.4vh] max-w-[80%] text-center text-[min(2.6vh,1.6vw)] font-bold uppercase tracking-[0.08em] text-white/80 ${tight ? 'tv-portrait:text-[min(1.4vh,2.3vw)]' : 'tv-portrait:text-[min(2vh,3vw)]'}`} data-testid="tv-panel-detail">{caption}</p> : null}
        </div>
      </div>
      {showStep ? <p className="shrink-0 text-[min(3.2vh,2vw)] font-extrabold uppercase tracking-[0.06em] tv-portrait:text-[min(2.4vh,3.6vw)]" data-testid="tv-step-left">Etapa <span className="ml-[0.6vw] [font-variant-numeric:tabular-nums]">{formatClock(stepLeftMs!).replace(/^(\d):/, '0$1:')}</span></p> : null}
    </div>
  );
}

/** Coluna direita: painel de tempo de largura fixa (nunca empurrado pela descrição). */
function TimePanel({ panel, pos, extra, className = '', stepLeftMs = null, hero = false, tight = false }: { panel: TvPanel; pos: ClockPosition | null; extra?: ReactNode; className?: string; stepLeftMs?: number | null; hero?: boolean; /** Retrato com cartões de carga: anel menor para os cartões caberem. */ tight?: boolean }) {
  const urgent = panel.direction === 'down' && pos?.phase === 'running' && pos.remainingMs !== null && pos.remainingMs <= 10_000;
  const rest = panel.mode === 'tabata' && panel.heading === 'Descanso';
  if (pos && panel.mode !== 'clock') {
    return (
      <aside className={`flex h-full min-h-0 w-full flex-col items-center justify-center gap-[1.2vh] overflow-hidden rounded-[1.2vw] border-[0.18vw] bg-[#1b1e27] p-[2.2vh_1.4vw] text-center ${panel.pulse ? 'z3-prep-pulse' : panel.mode === 'paused' ? 'border-[var(--z3-phase-paused)]' : 'border-white/10'} shadow-[inset_0_0.35vh_0_0_#8455ea] ${className}`} data-testid="tv-time-panel" data-mode={panel.mode}>
        <RingClock panel={panel} pos={pos} stepLeftMs={stepLeftMs} hero={hero} tight={tight} />
        {extra}
      </aside>
    );
  }
  return (
    <aside
      className={`flex h-full min-h-0 w-full flex-col items-center justify-center gap-[1.4vh] overflow-hidden rounded-[1.2vw] border-[0.3vw] p-[2.4vh_1.6vw] text-center ${panel.pulse ? 'z3-prep-pulse' : panel.mode === 'paused' ? 'border-[var(--z3-phase-paused)]' : 'border-white/10'} bg-white/[0.03] ${className}`}
      data-testid="tv-time-panel"
      data-mode={panel.mode}
    >
      <p className={`shrink-0 text-[min(3.4vh,2.1vw)] font-extrabold uppercase tracking-[0.16em] tv-portrait:text-[min(2.4vh,3.6vw)] ${rest ? 'text-[#c4adf8]' : PANEL_TONE[panel.mode]}`} data-testid="tv-panel-heading">{panel.heading}</p>
      <div
        className={`z3-digits font-bold leading-[0.85] tracking-[-0.02em] ${panel.mode === 'clock' ? 'text-[min(13vh,8.4vw)] tv-portrait:text-[min(7vh,15vw)]' : 'text-[min(22vh,13vw)] tv-portrait:text-[min(11vh,24vw)]'}`}
        style={{ color: urgent ? 'var(--z3-phase-paused)' : panel.mode === 'paused' ? 'rgba(255,255,255,0.55)' : '#fff' }}
        data-testid="tv-clock"
      >
        {panel.value}
      </div>
      {panel.detail ? <p className="text-[min(3vh,1.9vw)] font-bold text-white/80" data-testid="tv-panel-detail">{panel.detail}</p> : null}
      {pos && panel.mode !== 'clock' && pos.segmentProgress !== null ? (
        <div className="w-full"><ProgressTrack value={pos.segmentProgress} dark tone={pos.phase === 'resting' || rest ? 'purple' : 'cyan'} /></div>
      ) : null}
      {extra}
    </aside>
  );
}

/** Sequência de etapas abaixo das colunas: atual em roxo, títulos completos (quebram linha). */
/** Explosão curta na tela final: anel + 36 pontos nas cores da marca, em duas ondas (sem variáveis CSS na animação). */
const BURST = Array.from({ length: 36 }, (_, i) => ({
  angle: i * 10 + (i % 3) * 3,
  far: i % 3,
  color: ['#04BEDF', '#8455EA', '#FFFFFF', '#7FE3F2'][i % 4],
  size: 0.9 + (i % 4) * 0.35,
  delay: i % 2 ? 0.45 : 0,
}));
function FinishBurst() {
  return (
    <div className="z3-burst pointer-events-none absolute inset-0" aria-hidden data-testid="tv-finish-burst">
      <span className="z3-burst-ring" />
      <span className="z3-burst-ring z3-burst-ring-2" />
      {BURST.map((p, i) => (
        <span key={i} className="z3-burst-arm" style={{ transform: `rotate(${p.angle}deg)` }}>
          <span className={`z3-burst-dot z3-burst-d${p.far}`} style={{ background: p.color, width: `${p.size}vmin`, height: `${p.size}vmin`, animationDelay: `${p.delay}s` }} />
        </span>
      ))}
    </div>
  );
}

function StepSequence({ blocks, currentIndex, finished, durations }: { blocks: Block[]; currentIndex: number; finished: boolean; durations: string[] }) {
  if (!blocks.length) return null;
  // Com aula rodando, cada etapa mostra a situação embaixo do nome (Concluído / Agora / A seguir).
  const live = currentIndex >= 0 || finished;
  // Até 4 etapas: número + título em maiúsculas (como no padrão). Mais etapas: título normal, sem número,
  // para caber tudo numa linha sem cortar palavra no meio.
  const compact = live && blocks.length > 4;
  return (
    <ol className={`flex gap-[0.7vw] ${live ? 'flex-nowrap tv-portrait:flex-wrap' : 'flex-wrap'}`} data-testid="tv-sequence">
      {blocks.map((b, i) => {
        const state = finished || i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'upcoming';
        const note = !live ? null : state === 'done' ? 'Concluído' : state === 'current' ? 'Agora' : i === currentIndex + 1 ? 'A seguir' : null;
        const meta = [durations[i], note].filter(Boolean).join(' · ');
        return (
          <li
            key={b.id}
            className={`flex min-w-0 ${live ? 'max-w-[24vw] flex-1 basis-0 tv-portrait:flex-none tv-portrait:basis-auto' : 'max-w-[30vw]'} items-start gap-[0.6vw] rounded-[0.7vw] border px-[0.9vw] py-[0.8vh] text-[min(2.1vh,1.3vw)] font-bold leading-tight tv-portrait:max-w-full tv-portrait:text-[min(1.8vh,2.7vw)] ${state === 'current' ? 'border-[var(--z3-purple)] bg-[var(--z3-purple)] text-white' : state === 'done' ? 'border-white/[0.06] bg-[#191b22] text-white/45' : 'border-white/10 bg-[#1b1e27] text-white/85'}`}
            aria-current={state === 'current' ? 'step' : undefined}
            data-state={state}
          >
            {compact ? null : <span className="z3-digits shrink-0 opacity-70">{String(i + 1).padStart(2, '0')}</span>}
            {live ? (
              <span className="min-w-0">
                <span className={`block ${compact ? 'break-normal' : 'break-words uppercase tracking-[0.02em]'} [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden`} title={stepTitle(b)}>{stepTitle(b)}</span>
                {meta ? <span className="mt-[0.3vh] block text-[0.7em] tv-portrait:hidden font-semibold uppercase tracking-[0.08em] opacity-75 [font-variant-numeric:tabular-nums]" data-testid="tv-sequence-note">{meta}</span> : null}
              </span>
            ) : (
              <>
                <span className="min-w-0 break-words">{stepTitle(b)}</span>
                {durations[i] ? <span className="z3-digits shrink-0 opacity-70">{durations[i]}</span> : null}
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ----------------------------------------------------------------------------- palco

export interface TvStageProps {
  roomName: string;
  room: RoomState | null;
  pos: ClockPosition | null;
  nowMs: number;
  /** Conteúdo exibido quando não há sessão (tela de espera). */
  idle?: { title: string; subtitle?: string; content: ProgramContent | null; coachName?: string | null; /** Aula do horário sem treino vinculado. */ waiting?: boolean; /** Texto abaixo de "Aguardando o treino". */ waitingNote?: string } | null;
  /** Nome da turma na tela final ("Turma Winx"). Sem ele: "Treino concluído". */
  finishTitle?: string | null;
  nextClass?: string | null;
  announcements?: Announcement[];
  institutional?: string | null;
  music?: MusicSnapshot | null;
  flash?: { type: string; at: number } | null;
  overlay?: ReactNode;
  /**
   * Aviso institucional ativo. O palco decide onde ele fica: faixa/painel lateral só sobre a coluna
   * da esquerda (o painel de tempo e a coluna de avisos nunca são cobertos); tela cheia/modal cobrem tudo.
   */
  notice?: ActiveNotice | null;
  /**
   * Ações de preparação (ex.: "Ativar som e tela cheia" e "Testar vídeo e som"). Ficam numa faixa
   * própria logo abaixo do cabeçalho, para que título, sala e relógio usem a largura toda.
   */
  headerActions?: ReactNode;
  /** Aviso de conexão ("Sem internet"/"Reconectando…"): na faixa de ações quando ela existe; senão sobre o topo do conteúdo. */
  status?: ReactNode;
  /**
   * Mascote 03 (Corte ciano) no cabeçalho, no fluxo do layout ao lado do selo de fase: nunca cobre o
   * painel de tempo, a coluna de avisos/Próxima aula nem a faixa de ações da TV. Quem chama decide
   * quando escondê-lo (aviso, avatar, campanha ou alerta de transição na tela).
   */
  mascot?: ReactNode;
  /** TV em tela cheia (página da TV): em tela retrato o palco ocupa a tela toda e as colunas empilham. */
  fit?: boolean;
  forceLayout?: TvLayout;
  preview?: boolean;
  /** Altura do palco em retrato (padrão: tela inteira). O cronômetro do aluno usa h-full acima dos controles. */
  heightClass?: string;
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

/** Tela mais alta que larga (TV instalada em retrato). Só vale para a TV em tela cheia (`fit`). */
function useViewportPortrait(enabled: boolean): boolean {
  const read = () => enabled && typeof window !== 'undefined' && window.innerHeight > window.innerWidth * 1.05;
  const [portrait, setPortrait] = useState(read);
  useEffect(() => {
    if (!enabled) {
      setPortrait(false);
      return;
    }
    const update = () => setPortrait(window.innerHeight > window.innerWidth * 1.05);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [enabled]);
  return portrait;
}

/**
 * Faixa "Próxima etapa" (aviso antecipado de transição). Nas telas de duas colunas fica só sobre a
 * coluna da esquerda, como os avisos: o painel de tempo (progresso, rounds, mensagem) continua visível.
 */
function TransitionWarning({ nextBlock, pos, remainingMs, dock }: { nextBlock: Block; pos: ClockPosition | null; remainingMs: number | null; dock: 'column' | 'flow' }) {
  const place = dock === 'flow' ? 'relative w-full shrink-0' : 'absolute bottom-[2vh] left-[3vw] right-[39.4vw] tv-portrait:right-[3vw]';
  return (
    <div className={`${place} z-20 flex flex-wrap items-center justify-between gap-x-[2vw] gap-y-[0.6vh] rounded-[0.8vw] border border-[var(--z3-purple)]/60 bg-[var(--z3-graphite-2)] px-[2vw] py-[1.4vh]`} role="status" data-testid="tv-transition-warning" data-dock={dock}>
      <p className="min-w-0 text-[min(2.8vh,1.8vw)] font-bold">
        Próxima etapa: <span className="text-[var(--z3-cyan)]">{nextBlock.name || categoryLabel(nextBlock)}</span>
      </p>
      <p className="z3-digits text-[min(4vh,2.5vw)] font-bold">
        {pos?.phase === 'transition' ? <span className="text-[min(2.4vh,1.5vw)] font-semibold text-white/70">Aguardando confirmação do coach</span> : formatClock(Math.ceil((remainingMs ?? 0) / 1000) * 1000)}
      </p>
    </div>
  );
}

/** Palco 16:9 da TV (Full HD/4K): grafite sólido, alto contraste, sem menus do Gestor. */
export function TvStage({ roomName, room, pos, nowMs, idle, nextClass = null, announcements = [], institutional, music = null, flash, overlay, notice = null, headerActions, status, mascot, fit = false, forceLayout, preview, heightClass, finishTitle = null }: TvStageProps) {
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
  const colorMix = contrast ? null : tvBackgroundMix(display?.colorFlow ?? 'roxo', session ? stepColorProgress(session.timeline, pos) : null);
  const stepLeftMs = session ? stepRemainingMs(session.timeline, pos) : null;
  const portrait = useViewportPortrait(fit && !preview);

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

  const headerTitle = session?.title ?? idle?.title ?? roomName;
  const header = (
    <header className="flex h-[11vh] shrink-0 items-center justify-between gap-[2vw] border-b border-white/10 px-[3vw] tv-portrait:h-auto tv-portrait:flex-wrap tv-portrait:gap-y-[1vh] tv-portrait:py-[1.4vh]">
      <div className="flex min-w-0 flex-1 items-center gap-[1.6vw] tv-portrait:basis-full">
        <BrandLogo tone="dark" height="min(4.4vh, 2.6vw)" className="shrink-0" />
        <span className="h-[5vh] w-px shrink-0 bg-white/15 tv-portrait:h-[3vh]" aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-[min(2.8vh,1.8vw)] font-bold tv-portrait:text-[min(2.4vh,3.4vw)]" title={headerTitle} data-testid="tv-header-title">{headerTitle}</p>
          <p className="truncate text-[min(2vh,1.25vw)] text-white/60 tv-portrait:text-[min(1.8vh,2.6vw)]">
            {roomName}
            {display?.showCoach !== false && (session?.coachName ?? idle?.coachName) ? ` · Coach ${session?.coachName ?? idle?.coachName}` : ''}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-[2vw] tv-portrait:w-full tv-portrait:justify-end">
        {mascot ? <div className="pointer-events-none aspect-square h-[min(8.5vh,5.2vw)] shrink-0 empty:hidden tv-portrait:h-[min(5.2vh,9vw)] [&_.z3-mascote]:!w-full" data-testid="tv-mascote">{mascot}</div> : null}
        {pos && session ? <div className="tv-portrait:mr-auto"><LiveBadge phase={pos.phase} dark size="lg" /></div> : null}
        <div className="text-right">
          <p className="z3-digits text-[min(5.4vh,3.4vw)] font-bold leading-none tv-portrait:text-[min(4vh,6vw)]" aria-label="Horário de Brasília">{local.time}</p>
          <p className="mt-[0.4vh] whitespace-nowrap text-[min(1.7vh,1.05vw)] font-semibold uppercase tracking-[0.14em] text-white/55 tv-portrait:text-[min(1.5vh,2.2vw)]">{new Date(nowMs).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: 'long' })}</p>
        </div>
      </div>
    </header>
  );
  // Faixa de ações/conexão abaixo do cabeçalho (só enquanto houver o que mostrar).
  const actionStrip = headerActions ? (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-[1.2vw] gap-y-[0.8vh] border-b border-white/10 px-[3vw] py-[0.9vh]" data-testid="tv-header-actions">
      {status ? <div className="mr-auto">{status}</div> : null}
      {headerActions}
    </div>
  ) : null;

  const basePanel = tvPanel(session ? pos : null, nowMs);
  // EMOM de um intervalo só (o padrão novo do editor é uma sequência só com o bloco A) aparece como EMOM.
  const panel = basePanel.mode === 'emom' && basePanel.heading === 'Trabalho' && currentBlock && loadStepSummary(currentBlock) !== null ? { ...basePanel, heading: 'EMOM' } : basePanel;
  const durations = steps.map((s) => s.durationLabel ?? '');
  const finishedPhase = pos?.phase === 'finished';
  const hero = quickSingle || forceLayout === 'timer_max' || (display?.rotation === 'manual' && display.layout === 'timer_max');
  const showWarning = !!(warning?.show && nextBlock);
  // Avisos em faixa/painel lateral: onde ficam neste layout (fullscreen/modal cobrem o palco inteiro).
  // Igual ao app real (noticeAllowance bloqueia avisos enquanto "Próxima etapa" aparece): o palco nunca
  // mostra os dois juntos, mesmo quando quem chama (ex.: laboratório da prévia) força um aviso.
  const shownNotice = showWarning ? null : notice;
  const overStage = shownNotice && (shownNotice.presentation === 'fullscreen' || shownNotice.presentation === 'modal');
  // Duas colunas: o aviso é desenhado dentro da célula da etapa (ver body), nunca sobre o painel de tempo.
  const noticeDock = !session || !pos ? 'cell' : finishedPhase ? 'stage' : hero ? 'flow' : 'cell';

  const footer = session && pos && !finishedPhase ? (
    <footer className="shrink-0 border-t border-white/10 px-[3vw] py-[1.6vh]">
      <div className="flex items-end gap-[2vw] tv-portrait:flex-col tv-portrait:items-stretch tv-portrait:gap-[1.2vh]">
        <div className="min-w-0 flex-1"><StepSequence blocks={blocks} currentIndex={currentIndex} finished={false} durations={durations} /></div>
        <div className="w-[22vw] shrink-0 tv-portrait:w-full">
          <ProgressTrack value={progress} label="Progresso da aula" dark />
          <p className="mt-[0.8vh] text-[min(2.1vh,1.3vw)] font-semibold leading-tight text-white/75 tv-portrait:text-[min(2vh,2.8vw)]" data-testid="tv-next-step">
            {nextBlock ? <>Próxima: <b className="text-white">{stepTitle(nextBlock)}</b></> : 'Última etapa da aula'}
          </p>
        </div>
      </div>
    </footer>
  ) : null;

  // Duas colunas (V1.5): esquerda etapa/programação; direita painel de tempo fixo (34vw). Em retrato: empilha.
  const columns = 'grid h-full min-h-0 grid-cols-[minmax(0,1fr)_34vw] gap-[2.4vw] px-[3vw] py-[3vh] tv-portrait:grid-cols-1 tv-portrait:gap-[2vh]';
  let body: ReactNode;
  if (!session || !pos) {
    // Espera: programação publicada da aula (ou o estado "sem programação") + relógio de Brasília com segundos.
    body = (
      <div className={`${columns} tv-portrait:grid-rows-[auto_minmax(0,1fr)]`} data-testid="tv-idle">
        <div className="relative flex min-h-0 min-w-0 flex-col justify-center gap-[2vh] overflow-hidden tv-portrait:justify-start">
          <p className="text-[min(2.6vh,1.6vw)] font-bold uppercase tracking-[0.18em] text-[var(--z3-cyan)] tv-portrait:text-[min(2.2vh,3.2vw)]">{idle?.subtitle ?? 'Aguardando próxima aula'}</p>
          <h1 className="break-words font-[family-name:var(--z3-font-display)] text-[min(8vh,5vw)] font-extrabold leading-[0.98] tracking-[-0.04em] tv-portrait:text-[min(6vh,9vw)]">{idle?.title ?? roomName}</h1>
          {blocks.length ? (
            <StepSequence blocks={blocks} currentIndex={-1} finished={false} durations={durations} />
          ) : idle?.waiting ? (
            // Aula sem treino vinculado: só a marca Zero3 PRO Timer aguardando o treino (29/12/2026).
            <div className="space-y-[1vh]" data-testid="tv-empty" data-waiting="true">
              <p className="flex items-center gap-[0.8vw] font-[family-name:var(--z3-font-display)] text-[min(4.6vh,2.9vw)] font-extrabold tracking-[-0.02em] text-white/90 tv-portrait:text-[min(3.6vh,5.4vw)]">
                <span className="z3-tv-wait-dot inline-block size-[min(1.6vh,1vw)] shrink-0 rounded-full bg-[var(--z3-cyan)]" aria-hidden />
                Aguardando o treino
              </p>
              <p className="text-[min(2.6vh,1.6vw)] text-white/60 tv-portrait:text-[min(2.3vh,3.4vw)]">{idle.waitingNote ?? institutional ?? 'Zero3 PRO Timer · o coach vincula o treino deste horário pelo app.'}</p>
            </div>
          ) : (
            <p className="text-[min(3vh,1.9vw)] text-white/65 tv-portrait:text-[min(2.6vh,3.8vw)]" data-testid="tv-empty">{institutional ?? 'Nenhuma programação publicada para este horário.'}</p>
          )}
          {shownNotice && !overStage ? <NoticeOverlay active={shownNotice} dock="cell" preview={preview} /> : null}
        </div>
        <div className="flex min-h-0 flex-col gap-[1.6vh] tv-portrait:order-first tv-portrait:max-h-[44vh]">
          <div className="h-[34vh] shrink-0 tv-portrait:h-[20vh]"><TimePanel panel={panel} pos={null} /></div>
          <InfoCards message={null} nextClass={nextClass} announcements={announcements} music={music} showMusic={!!display?.showMusic} />
        </div>
      </div>
    );
  } else if (finishedPhase) {
    body = (
      <div className="relative flex h-full flex-col items-center justify-center gap-[2.4vh] overflow-hidden text-center" data-testid="tv-finished">
        {/* 29/12/2026: sem a marca; a turma (descrição do horário ou "Turma das 6") concluiu o treino, com explosão de efeitos. */}
        <FinishBurst key={session.id} />
        {finishTitle ? (
          <div className="z3-finish-pop relative">
            <h1 className="break-words font-[family-name:var(--z3-font-display)] text-[min(12vh,7vw)] font-extrabold leading-[0.95] tracking-[-0.04em] tv-portrait:text-[min(8vh,12vw)]" data-testid="tv-finish-team">{finishTitle}</h1>
            <p className="mt-[1.4vh] font-[family-name:var(--z3-font-display)] text-[min(6vh,3.8vw)] font-extrabold tracking-[-0.02em] text-[var(--z3-cyan)] tv-portrait:text-[min(4.6vh,7vw)]">concluiu o treino!</p>
          </div>
        ) : (
          <h1 className="z3-finish-pop relative font-[family-name:var(--z3-font-display)] text-[min(10vh,6vw)] font-extrabold tracking-[-0.04em] tv-portrait:text-[min(7vh,11vw)]" data-testid="tv-finish-team">Treino concluído</h1>
        )}
        <p className="text-[min(3vh,1.9vw)] text-white/70 tv-portrait:text-[min(2.6vh,3.8vw)]">Tempo esportivo <span className="z3-digits ml-[0.6vw] text-[min(5vh,3vw)] font-bold text-[var(--z3-cyan)] tv-portrait:text-[min(4.4vh,6.4vw)]">{formatClock(pos.sportElapsedMs)}</span></p>
        <p className="text-[min(2.4vh,1.5vw)] text-white/55 tv-portrait:text-[min(2.2vh,3.2vw)]">Horário de Brasília <span className="z3-digits ml-[0.4vw] font-bold text-white">{panel.value}</span></p>
      </div>
    );
  } else if (hero) {
    // Cronômetro rápido de uma etapa ou layout "cronômetro máximo": aviso e "próxima etapa" entram
    // no fluxo, abaixo do painel (encolhem o painel em vez de cobri-lo).
    body = (
      <div className="flex h-full flex-col items-stretch justify-center gap-[2vh] px-[6vw] py-[4vh]" data-testid="tv-center">
        <div className="min-h-0 w-full flex-1"><TimePanel panel={panel} pos={pos} stepLeftMs={stepLeftMs} hero extra={session.message ? <p className="mt-[1vh] text-[min(3vh,1.9vw)] font-semibold text-white/85">{session.message}</p> : null} /></div>
        {shownNotice && !overStage ? <NoticeOverlay active={shownNotice} dock="flow" /> : null}
        {showWarning && nextBlock ? <TransitionWarning nextBlock={nextBlock} pos={pos} remainingMs={warning?.remainingMs ?? null} dock="flow" /> : null}
      </div>
    );
  } else {
    // Padrão V1.5: esquerda série/tipo/título/descrição; direita painel de tempo fixo.
    const rounds = shownBlock ? session.roundCounts[shownBlock.id] : 0;
    body = (
      <div className={`${columns} tv-portrait:grid-rows-[auto_minmax(0,1fr)]`} data-testid="tv-two-columns">
        <div className="relative grid min-h-0 min-w-0">
        {layout === 'rx_scaled' && shownBlock ? (
          <div className="grid min-h-0 min-w-0 grid-cols-2 gap-[1.4vw]">
            {(['rx', 'scaled'] as const).map((v) => (
              <section key={v} className={`min-h-0 overflow-hidden rounded-[1vw] border p-[2.4vh_1.6vw] ${v === 'rx' ? 'border-[var(--z3-cyan)]/50' : 'border-[var(--z3-purple)]/50'}`}>
                <p className={`text-[min(3.4vh,2.1vw)] font-extrabold tracking-[0.12em] ${v === 'rx' ? 'text-[var(--z3-cyan)]' : 'text-[#c4adf8]'}`}>{v === 'rx' ? 'RX' : 'SCALED'}</p>
                <p className="mt-[1.2vh] whitespace-pre-line break-words text-[min(3.4vh,2.1vw)] font-semibold leading-snug">{shownBlock.variants[v] || shownBlock.description}</p>
              </section>
            ))}
          </div>
        ) : shownBlock ? (
          <StepInfo block={shownBlock} index={blocks.indexOf(shownBlock)} total={blocks.length} active={shownBlock.id === currentBlock?.id} nowMs={nowMs} portrait={portrait} loadIndex={currentLoadIndex(shownBlock, pos, shownBlock.id === currentBlock?.id)} />
        ) : <div />}
        {shownNotice && !overStage ? <NoticeOverlay active={shownNotice} dock="cell" preview={preview} /> : null}
        </div>
        <TimePanel
          panel={panel}
          pos={pos}
          stepLeftMs={stepLeftMs}
          tight={!!shownBlock?.loadSequence.length && layout !== 'rx_scaled'}
          className="tv-portrait:order-first tv-portrait:h-auto"
          extra={
            <>
              {rounds ? <p className="text-[min(3vh,1.9vw)] font-bold tv-portrait:text-[min(2.8vh,4vw)]">Rounds <span className="z3-digits text-[var(--z3-cyan)]">{rounds}</span></p> : null}
              {session.message ? <p className="mt-[0.4vh] w-full rounded-[0.8vw] border-l-[0.35vw] border-[var(--z3-cyan)] bg-white/5 px-[1.2vw] py-[1vh] text-left text-[min(2.6vh,1.6vw)] font-semibold">{session.message}</p> : null}
            </>
          }
        />
      </div>
    );
  }

  return (
    <div
      className={`relative isolate flex w-full flex-col overflow-hidden text-white ${portrait ? heightClass ?? 'z3-tv-fill-h' : 'aspect-video'} ${contrast ? 'bg-black' : 'bg-[var(--z3-graphite)]'} ${preview ? 'rounded-[16px]' : ''}`}
      data-z3-theme={contrast ? 'contrast' : 'dark'}
      data-testid="tv-stage"
      data-layout={layout}
      {...(portrait ? { 'data-tv-portrait': '' } : {})}
      data-color-flow={display?.colorFlow ?? 'roxo'}
    >
      {contrast ? null : <TvBackdrop mix={colorMix} graphic />}
      {header}
      {actionStrip}
      <div className="relative min-h-0 flex-1">
        {body}
        {shownNotice && !overStage && noticeDock !== 'flow' && noticeDock !== 'cell' ? <NoticeOverlay active={shownNotice} dock={noticeDock} preview={preview} /> : null}
        {status && !actionStrip ? <div className="pointer-events-none absolute left-1/2 top-[1.5vh] z-30 -translate-x-1/2">{status}</div> : null}
        {showWarning && nextBlock && !hero ? <TransitionWarning nextBlock={nextBlock} pos={pos} remainingMs={warning?.remainingMs ?? null} dock="column" /> : null}
      </div>
      {footer}
      {pos && session ? <span className="sr-only" aria-live="polite">{`${pos.phase}${pos.segment ? `, ${pos.segment.label}` : ''}`}</span> : null}
      {flashVisible && flash ? (
        <div className="pointer-events-none absolute inset-x-0 top-[11vh] z-30 flex justify-center" aria-hidden>
          <span className="rounded-b-[0.8vw] bg-[var(--z3-cyan)] px-[2.4vw] py-[0.8vh] text-[min(3vh,1.9vw)] font-extrabold uppercase tracking-[0.12em] text-[var(--z3-graphite)]">{FLASH_LABEL[flash.type] ?? 'Atenção'}</span>
        </div>
      ) : null}
      {overStage && shownNotice ? <NoticeOverlay active={shownNotice} preview={preview} /> : null}
      {overlay}
    </div>
  );
}

/** Moldura da TV em tela cheia: palco 16:9 centralizado no grafite (usada pela TV e pelo laboratório da prévia). */
export function TvViewport({ children }: { children: ReactNode }) {
  return (
    <div className="z3-tv-min-h flex items-center justify-center bg-[var(--z3-graphite)]" data-testid="tv-page">
      <div className="z3-tv-frame w-full">{children}</div>
    </div>
  );
}
