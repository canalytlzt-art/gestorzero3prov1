import type { ClockPosition } from '@workspace/timer-engine';
import { Mascote } from './index';

/** Pose do 03 pelo cronômetro; sem aula ou entre etapas fica em aquecimento (sempre visível). */
export function MascoteTimer({ pos }: { pos: ClockPosition | null }) {
  if (!pos) return <Mascote estado="aquecimento" />;
  if (pos.phase === 'paused') return <Mascote estado="pausa" />;
  if (pos.phase === 'finished') return <Mascote estado="concluido" />;
  const seg = pos.segment;
  if (!seg || pos.armed || pos.awaitingNext) return <Mascote estado="aquecimento" />;
  if (pos.phase === 'preparing') {
    const segundo = Math.ceil((pos.remainingMs ?? 0) / 1000);
    if (segundo === 1 || segundo === 2 || segundo === 3)
      return <Mascote estado="contagem" segundo={segundo} />;
    return <Mascote estado="aquecimento" />;
  }
  if (pos.phase === 'resting') return <Mascote estado="descanso" />;
  if (pos.phase !== 'running' || seg.format === 'none') return <Mascote estado="aquecimento" />;
  if (seg.kind === 'rest') return <Mascote estado="descanso" />;
  if (seg.round && seg.round === seg.totalRounds && pos.elapsedMs < 900)
    return <Mascote estado="ultimo-round" />;
  return <Mascote estado="esforco" />;
}

/**
 * Regra de convivência do 03 na TV: fica sempre no cabeçalho (também sem aula) e só some quando
 * houver avatar, campanha, aviso institucional ou alerta de transição ("Próxima etapa") na tela.
 */
export function mascoteTvVisivel(o: {
  pos: ClockPosition | null;
  alerta: boolean;
  aviso: boolean;
  avatar: boolean;
  campanha: boolean;
}): boolean {
  return !o.alerta && !o.aviso && !o.avatar && !o.campanha;
}
