import { useEffect, useRef, useState } from 'react';
import { type ClockPosition, type Notice, type RoomState, dueNotice, effectivePresentation, noticeAllowance, normalizeNotices } from '@workspace/timer-engine';
import { BrandLogo } from '@/components/brand-logo';

/**
 * Exibição de avisos institucionais na TV.
 * - Nunca altera o cronômetro (apenas sobrepõe); retorna ao layout ao terminar.
 * - Adiado em preparação, largada, últimos segundos e transição crítica.
 * - Em atividade, só faixa inferior ou painel lateral (cronômetro sempre visível).
 * - Um aviso por vez; exibições passadas não são recuperadas após reconexão.
 */
export interface ActiveNotice {
  notice: Notice;
  presentation: Notice['presentation'];
  key: string;
  until: number;
}

export function useNoticeDisplay(notices: Notice[], roomId: string | null, pos: ClockPosition | null, warningShown: boolean, oneShot: RoomState['oneShot'] | null, nowMs: number): ActiveNotice | null {
  const shown = useRef(new Set<string>());
  const [active, setActive] = useState<ActiveNotice | null>(null);
  const allowance = noticeAllowance(pos, warningShown);

  useEffect(() => {
    // Termina a exibição corrente.
    if (active && nowMs >= active.until) {
      setActive(null);
      return;
    }
    // "Exibir na TV" pelo coach (aviso cadastrado ou aviso rápido digitado) — só nesta sala, sem mexer no cronômetro.
    // Tem prioridade sobre um aviso automático que já esteja na tela.
    if (oneShot?.kind === 'notice' && (oneShot.noticeId || oneShot.title || oneShot.message) && nowMs - oneShot.at < 15_000 && !shown.current.has(`test:${oneShot.id}`)) {
      const n = oneShot.noticeId
        ? notices.find((x) => x.id === oneShot.noticeId)
        : normalizeNotices([{ id: `quick-${oneShot.id}`, title: oneShot.title ?? '', message: oneShot.message ?? '', mode: 'frequency', perHour: 1, durationSec: 12, presentation: 'band', animation: 'fade', priority: 3 }])[0];
      const presentation = n ? effectivePresentation(n, allowance === 'blocked' ? 'compact' : allowance) : null;
      if (n && presentation) {
        shown.current.add(`test:${oneShot.id}`);
        setActive({ notice: n, presentation, key: `test:${oneShot.id}`, until: nowMs + n.durationSec * 1000 });
        return;
      }
    }
    if (active) {
      // Se o cronômetro entrou em momento crítico, recolhe imediatamente.
      if (allowance === 'blocked') setActive(null);
      return;
    }
    if (allowance === 'blocked') return; // adiado para um momento apropriado
    const due = dueNotice(notices, nowMs, roomId, shown.current);
    if (!due) return;
    const presentation = effectivePresentation(due.notice, allowance);
    if (!presentation) return;
    shown.current.add(due.slot.key);
    if (shown.current.size > 300) shown.current = new Set([...shown.current].slice(-150));
    setActive({ notice: due.notice, presentation, key: due.slot.key, until: nowMs + due.notice.durationSec * 1000 });
  }, [nowMs, notices, roomId, allowance, oneShot, active]);

  return active;
}

/**
 * Onde a faixa/painel lateral do aviso fica no palco da TV (fullscreen e modal sempre cobrem o palco):
 * - stage: palco inteiro (prévias e telas sem coluna de tempo).
 * - column: só a coluna da esquerda (etapa/programação). A coluna da direita — painel de tempo,
 *   Horário de Brasília, Próxima aula e avisos — nunca é coberta. Em retrato: faixa embaixo do painel.
 * - flow: dentro do fluxo, abaixo do cronômetro máximo (empurra, não cobre).
 * - cell: ocupa só a célula onde é desenhado (célula da etapa no layout de duas colunas). Em retrato
 *   a célula fica abaixo do painel de tempo, então o aviso nunca o alcança, qualquer que seja a altura do painel.
 */
export type NoticeDock = 'stage' | 'column' | 'flow' | 'cell';

export function NoticeOverlay({ active, preview = false, dock = 'stage' }: { active: ActiveNotice | null; preview?: boolean; dock?: NoticeDock }) {
  if (!active) return null;
  const { notice, presentation } = active;
  const anim = `z3-notice-${notice.animation}`;
  const body = (
    <>
      <p className="text-[min(1.8vh,1.1vw)] font-extrabold uppercase tracking-[0.18em] text-[var(--z3-cyan)]">Aviso Zero3 PRO</p>
      {notice.title ? <p className="mt-[0.6vh] font-[family-name:var(--z3-font-display)] font-extrabold leading-tight tracking-[-0.02em]">{notice.title}</p> : null}
      {notice.message ? <p className="mt-[0.6vh] whitespace-pre-line font-semibold leading-snug text-white/85">{notice.message}</p> : null}
    </>
  );
  const common = `pointer-events-none z-30 text-white ${anim}`;
  const testId = { 'data-testid': 'tv-notice', 'data-presentation': presentation, 'data-dock': dock } as const;
  if (presentation === 'fullscreen') {
    return (
      <div className={`${common} absolute inset-0 flex flex-col items-center justify-center gap-[3vh] bg-[var(--z3-graphite)] px-[8vw] text-center`} {...testId}>
        <BrandLogo tone="dark" height={preview ? '5vh' : '7vh'} />
        <div className="text-[min(6vh,3.8vw)] [&>p:first-child]:text-[min(2.2vh,1.4vw)]">{body}</div>
      </div>
    );
  }
  if (presentation === 'modal') {
    return (
      <div className={`${common} absolute inset-0 grid place-items-center bg-black/55`} {...testId}>
        <div className="w-[56vw] rounded-[1.2vw] border border-[var(--z3-purple)]/60 bg-[var(--z3-graphite-2)] p-[4vh_3vw] text-[min(4.4vh,2.8vw)] shadow-2xl">{body}</div>
      </div>
    );
  }
  const bandBox = 'flex items-center gap-[2vw] rounded-[1vw] border border-[var(--z3-cyan)]/40 bg-[var(--z3-graphite-2)] px-[2vw] py-[1.8vh] text-[min(3vh,1.9vw)]';
  const band = (position: string) => (
    <div className={`${common} ${position} ${bandBox}`} {...testId}>
      <span className="h-[5vh] w-[0.35vw] shrink-0 rounded-full bg-[var(--z3-cyan)]" aria-hidden />
      <div className="min-w-0">{body}</div>
    </div>
  );
  if (dock === 'flow') return band('relative w-full shrink-0');
  if (dock === 'cell') {
    if (presentation === 'side') {
      return (
        <div className={`${common} absolute inset-0 flex flex-col justify-center overflow-hidden rounded-[1vw] border-l-[0.4vw] border-[var(--z3-purple)] bg-[var(--z3-graphite-2)] p-[3vh_2vw] text-[min(4vh,2.5vw)] tv-portrait:text-[min(3vh,3.4vw)]`} {...testId}>
          {body}
        </div>
      );
    }
    return band('absolute inset-x-0 bottom-0 max-h-full overflow-hidden tv-portrait:text-[min(3vh,3.4vw)]');
  }
  if (dock === 'column') {
    // Coluna esquerda do palco = 3vw de margem até 3vw + 34vw (painel) + 2,4vw (vão) da direita.
    if (presentation === 'side') {
      return (
        <div className={`${common} absolute bottom-[3vh] left-[3vw] right-[39.4vw] top-[3vh] flex flex-col justify-center overflow-hidden rounded-[1vw] border-l-[0.4vw] border-[var(--z3-purple)] bg-[var(--z3-graphite-2)] p-[3vh_2vw] text-[min(4vh,2.5vw)] tv-portrait:right-[3vw] tv-portrait:top-auto tv-portrait:max-h-[40%] tv-portrait:text-[min(3vh,3.4vw)]`} {...testId}>
          {body}
        </div>
      );
    }
    return band('absolute bottom-[3vh] left-[3vw] right-[39.4vw] max-h-[60%] overflow-hidden tv-portrait:right-[3vw] tv-portrait:text-[min(3vh,3.4vw)]');
  }
  if (presentation === 'side') {
    return (
      <div className={`${common} absolute bottom-[17vh] right-[2vw] top-[13vh] flex w-[28vw] flex-col justify-center rounded-[1vw] border-l-[0.4vw] border-[var(--z3-purple)] bg-[var(--z3-graphite-2)]/95 p-[3vh_1.6vw] text-[min(3.4vh,2.1vw)]`} {...testId}>
        {body}
      </div>
    );
  }
  return band('absolute inset-x-[2vw] bottom-[16vh]');
}
