import type { ClockPosition } from '@workspace/timer-engine';
import { Mascote } from './index';

export function MascoteTimer({ pos }: { pos: ClockPosition }) {
  if (pos.phase === 'paused') return <Mascote estado="pausa" />;
  if (pos.phase === 'finished') return <Mascote estado="concluido" />;
  const seg = pos.segment;
  if (!seg || pos.armed || pos.awaitingNext) return null;
  if (pos.phase === 'preparing') {
    const segundo = Math.ceil((pos.remainingMs ?? 0) / 1000);
    if (segundo === 1 || segundo === 2 || segundo === 3)
      return <Mascote estado="contagem" segundo={segundo} />;
    return segundo > 3 ? <Mascote estado="aquecimento" /> : null;
  }
  if (pos.phase === 'resting') return <Mascote estado="descanso" />;
  if (pos.phase !== 'running' || seg.format === 'none') return null;
  if (seg.kind === 'rest') return <Mascote estado="descanso" />;
  if (seg.round && seg.round === seg.totalRounds && pos.elapsedMs < 900)
    return <Mascote estado="ultimo-round" />;
  return <Mascote estado="esforco" />;
}

/**
 * Regra de convivência do 03 na TV: só aparece com o cronômetro em curso e some quando houver
 * avatar, campanha, aviso institucional ou alerta de transição ("Próxima etapa") na tela.
 */
export function mascoteTvVisivel(o: {
  pos: ClockPosition | null;
  alerta: boolean;
  aviso: boolean;
  avatar: boolean;
  campanha: boolean;
}): o is typeof o & { pos: ClockPosition } {
  return !!o.pos && !o.alerta && !o.aviso && !o.avatar && !o.campanha;
}
