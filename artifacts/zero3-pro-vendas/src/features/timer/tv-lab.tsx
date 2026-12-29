import { useMemo } from 'react';
import { useSearch } from 'wouter';
import {
  type Actor,
  type BlockInput,
  type Notice,
  type RoomCommandInput,
  type RoomState,
  applyRoomCommand,
  initialRoom,
  normalizeNotices,
  position,
  programContentSchema,
  roomCommandSchema,
  transitionWarning,
} from '@workspace/timer-engine';
import { TvStage, TvViewport } from './components/tv-stage';
import { TvSetupControls } from './components/tv-setup-controls';
import { MascoteTimer, mascoteTvVisivel } from '@/features/mascote/timer';
import { teamName } from './team-name';

/**
 * Laboratório da TV (somente na prévia local, VITE_ZERO3_DEMO=1; nunca entra no build de produção).
 * Monta estados determinísticos com o motor real (applyRoomCommand) para conferir o layout em
 * qualquer resolução: /demo/tv-lab?estado=andamento&aviso=side&longo=1&controles=1&offline=1
 * Estados: espera, sem-aula, preparacao, andamento, transicao, pausado, descanso, ultimo-round,
 * concluido, rapido (cronômetro rápido de uma etapa) e cargas (V7: EMOM 8×2 min com sequência de cargas;
 * rodada=<1..8>, fim=1 mostra a etapa concluída aguardando o coach). cor=roxo|azul|cinza escolhe a cor da TV.
 * mascote=0 esconde o 03 do cabeçalho; ajuste=<s> desloca o instante (ex.: -7.5).
 * Dados fictícios. O relógio é fixo (23/12/2026 09:30 em Brasília) para prints repetíveis.
 */
const BASE = Date.UTC(2026, 11, 23, 12, 30, 0);
const S = 1000;
const ACTOR: Actor = { role: 'admin', userId: 'lab', name: 'Coach Lab' };

const LONG_WOD = [
  'Em 12 minutos, o máximo de rounds e repetições de:',
  '10 burpees over the bar (passando por cima da barra a cada repetição, sem pular de lado)',
  '15 kettlebell swings americanos 24/16 kg, acima da cabeça com braços estendidos',
  '20 wall balls 9/6 kg no alvo de 3 m / 2,7 m',
  '200 m de corrida ao redor do quarteirão, saindo pela porta lateral e voltando pela garagem',
  'Mantenha o ritmo constante; anote os rounds no quadro ao final e avise o coach sobre qualquer dor.',
].join('\n');

function blocks(long: boolean): BlockInput[] {
  return [
    { id: 'aq', category: 'aquecimento', name: long ? 'Aquecimento dinâmico com mobilidade de quadril, ombros e ativação de core' : 'Aquecimento', description: long ? '3 voltas: 200 m de remo, 10 air squats, 10 PVC pass-through, 20 s de prancha, 10 inchworms com flexão e 10 good mornings com barra vazia' : '3 voltas: 200 m remo, 10 air squats, 10 PVC pass-through', timer: { format: 'countdown', durationSec: 300 }, transition: 'manual' },
    { id: 'wod', category: 'wod', name: long ? 'WOD — AMRAP 12 “Quarteirão” com burpees, swings, wall balls e corrida' : 'WOD — AMRAP 12', description: long ? LONG_WOD : 'Máximo de rounds em 12 min:\n10 burpees\n15 KB swings 24/16 kg\n20 wall balls 9/6 kg', variants: { rx: 'KB 24/16 kg · wall ball 9/6 kg', scaled: 'KB 16/12 kg · wall ball 6/4 kg', beginner: '' }, timer: { format: 'amrap', durationSec: 720 }, transition: 'manual' },
    { id: 'tab', category: 'condicionamento', name: long ? 'Tabata de finalização: hollow rock, air squat e mountain climber alternados' : 'Tabata finalizador', description: long ? '8 rounds de 20 s de trabalho e 10 s de descanso, alternando hollow rock, air squat e mountain climber; mantenha a lombar no chão no hollow rock.' : '8 × 20 s / 10 s — hollow rock', timer: { format: 'tabata', workSec: 20, restSec: 10, rounds: 8 }, transition: 'manual' },
  ];
}

function cmd(room: RoomState, command: RoomCommandInput, at: number, id: string): RoomState {
  const r = applyRoomCommand(room, { commandId: id, command: roomCommandSchema.parse(command) }, ACTOR, { now: BASE + at * S, newId: () => `lab-${id}`, resolveClass: () => null });
  if (!r.result.ok) throw new Error(`${id}: ${r.result.message}`);
  return r.room;
}

/** Leva a sala até o estado pedido e devolve o instante (s) em que a tela é desenhada. */
function scenario(estado: string, long: boolean, round = 5, ended = false): { room: RoomState; at: number } {
  let room = initialRoom('lab-room', 'Box Principal (demo)', BASE);
  if (estado === 'cargas') {
    // V7: técnica em EMOM 8×2 min com a sequência de cargas; etapa 2 de 3 (como no material da V7).
    const v7: BlockInput[] = [
      { id: 'at', category: 'ativacao', name: 'Ativação', timer: { format: 'countdown', durationSec: 310 } },
      { id: 'pp', category: 'tecnica', name: 'Push Press', description: 'Barra no rack frontal; dip curto e explosão.', timer: { format: 'emom', intervalSec: 120, intervals: 8, labels: [] }, transition: 'confirm', loadSequence: [50, 60, 70, 75, 80, 85, 90, 95].map((percent) => ({ percent, reps: '2' })) },
      { id: 'wd', category: 'wod', name: "AMRAP 10'", timer: { format: 'amrap', durationSec: 600 } },
    ];
    room = cmd(room, { type: 'session.loadQuick', title: '13:00 · CrossFit', blocks: v7, defaultPrepSec: 0 }, 0, 'load-v7');
    if (room.session) room = { ...room, session: { ...room.session, kind: 'class', coachName: 'Gabriel' } };
    room = cmd(room, { type: 'clock', action: 'start' }, 0, 'start-v7');
    room = cmd(room, { type: 'clock', action: 'stepNext' }, 1, 'to-pp');
    room = cmd(room, { type: 'clock', action: 'resume' }, 2, 'go-pp');
    return { room, at: ended ? 2 + 960 + 3 : 2 + (Math.min(8, Math.max(1, round)) - 1) * 120 + 1 };
  }
  if (estado === 'rapido') {
    // Cronômetro rápido de uma etapa: layout de cronômetro máximo.
    room = cmd(room, { type: 'session.loadQuick', title: 'Cronômetro rápido', blocks: [{ id: 'q', category: 'wod', name: 'EMOM 10', timer: { format: 'emom', intervalSec: 60, intervals: 10 } }], defaultPrepSec: 10 }, 0, 'load-q');
    room = cmd(room, { type: 'clock', action: 'start' }, 0, 'start-q');
    return { room, at: 10 + 125 };
  }
  room = cmd(room, { type: 'session.loadQuick', title: '09:30 · CrossFit', blocks: blocks(long), defaultPrepSec: 10 }, 0, 'load');
  if (room.session) room = { ...room, session: { ...room.session, kind: 'class', coachName: 'Gabriel' } };
  if (estado === 'aguardando') return { room, at: 0 };
  room = cmd(room, { type: 'clock', action: 'start' }, 0, 'start');
  if (estado === 'preparacao') return { room, at: 3 };
  // Vai até o WOD (etapa 2): troca manual congela a preparação; Iniciar dispara.
  room = cmd(room, { type: 'clock', action: 'stepNext' }, 1, 'to-wod');
  room = cmd(room, { type: 'clock', action: 'resume' }, 2, 'go-wod');
  if (estado === 'andamento') {
    room = cmd(room, { type: 'session.rounds', blockId: 'wod', delta: 3 }, 200, 'rounds');
    return { room, at: 12 + 263 };
  }
  if (estado === 'transicao') return { room, at: 12 + 715 }; // últimos segundos do WOD: faixa “Próxima etapa”
  if (estado === 'pausado') return { room: cmd(room, { type: 'clock', action: 'pause' }, 12 + 400, 'pause'), at: 12 + 430 };
  room = cmd(room, { type: 'clock', action: 'stepNext' }, 20, 'to-tab');
  room = cmd(room, { type: 'clock', action: 'resume' }, 21, 'go-tab');
  const work = 31; // fim da preparação do Tabata
  if (estado === 'descanso') return { room, at: work + 30 + 24 }; // round 2, descanso
  if (estado === 'ultimo-round') return { room, at: work + 7 * 30 + 8 }; // round 8/8, trabalho
  if (estado === 'concluido') return { room, at: work + 230 + 5 };
  return { room, at: 0 };
}

const NOTICES = (long: boolean): Notice[] => normalizeNotices([
  { id: 'n1', title: long ? 'Open Box de sábado com churrasco de confraternização' : 'Open Box de sábado', message: long ? 'Sábado tem Open Box às 09:00 — traga um amigo, garrafa de água e toalha. Depois do treino teremos churrasco no estacionamento. (aviso fictício)' : 'Sábado tem Open Box às 09:00 — traga um amigo! (aviso fictício)', mode: 'interval', intervalMin: 15, durationSec: 12, presentation: 'band' },
  { id: 'n2', title: 'Hidratação', message: 'Hidrate-se entre os blocos. (aviso fictício)', mode: 'interval', intervalMin: 20, durationSec: 12, presentation: 'side' },
]);

/** ?turma=Winx (descrição do horário) e ?hora=06:00 controlam o nome na tela final. */
export function TvLab() {
  const search = new URLSearchParams(useSearch());
  const estado = search.get('estado') ?? 'andamento';
  const long = search.get('longo') === '1';
  const aviso = search.get('aviso') ?? 'none';
  const controls = search.get('controles') !== '0';
  const offline = search.get('offline') === '1';
  const notices = useMemo(() => NOTICES(long), [long]);
  const idleState = estado === 'espera' || estado === 'sem-aula';
  const round = Number(search.get('rodada') ?? 5) || 5;
  const ended = search.get('fim') === '1';
  const cor = search.get('cor');
  const { room, at } = useMemo(() => {
    const base = idleState ? { room: initialRoom('lab-room', 'Box Principal (demo)', BASE), at: 0 } : scenario(estado, long, round, ended);
    if (cor === 'roxo' || cor === 'azul' || cor === 'cinza') return { ...base, room: cmd(base.room, { type: 'display.set', patch: { colorFlow: cor } }, 0, 'cor') };
    return base;
  }, [estado, long, idleState, round, ended, cor]);
  const ajuste = Number(search.get('ajuste') ?? 0) || 0;
  const now = BASE + (at + ajuste) * S;
  const session = room.session;
  const pos = session ? position(session.timeline, session.clock, now) : null;
  const idleContent = estado === 'espera' ? programContentSchema.parse({ defaultPrepSec: 10, blocks: blocks(long) }) : null;
  const noticeShown = aviso === 'none' ? null : { ...notices[0], presentation: aviso as Notice['presentation'] };
  const warningShown = session && pos ? transitionWarning(session.timeline, pos).show : false;
  const mascote = { pos, alerta: warningShown, aviso: !!noticeShown, avatar: false, campanha: false };
  const showMascote = search.get('mascote') !== '0' && mascoteTvVisivel(mascote);
  return (
    <TvViewport>
      <TvStage
        roomName="Box Principal (demo)"
        room={room}
        pos={pos}
        nowMs={now}
        idle={idleState ? (estado === 'espera' ? { title: '09:30 · CrossFit', subtitle: 'Aula deste horário', content: idleContent, coachName: 'Gabriel' } : { title: 'Box Principal (demo)', subtitle: 'Sem aula neste horário', content: null, waiting: true, waitingNote: 'Próxima aula: 18:00 · CrossFit' }) : null}
        finishTitle={teamName(search.get('turma'), search.get('hora') ?? '06:00')}
        nextClass="18:00 · CrossFit"
        announcements={notices}
        institutional="Zero3 PRO · treine com intenção."
        fit
        mascot={showMascote ? <MascoteTimer pos={mascote.pos} /> : null}
        notice={noticeShown ? { notice: noticeShown, presentation: noticeShown.presentation, key: 'lab', until: Infinity } : null}
        status={offline ? <div className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-amber-400 px-4 py-1.5 text-[min(2vh,1.3vw)] font-bold text-black" role="status" data-testid="tv-offline">Sem internet — contagem local continua</div> : null}
        headerActions={controls ? <TvSetupControls onUnlock={() => undefined} videoId={null} unlockSound={async () => false} /> : null}
      />
    </TvViewport>
  );
}
