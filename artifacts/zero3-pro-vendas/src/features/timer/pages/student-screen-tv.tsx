import { useEffect, useMemo, useRef, useState } from 'react';
import { STUDENT_SCREEN_POLL_MS, type StudentScreen, position, studentRoom, studentScreenSchema } from '@workspace/timer-engine';
import { BrandLogo as TvLogo } from '@/components/brand-logo';
import { TimerApiError, type TimerBackend } from '../backend/types';
import { TvStage, TvViewport } from '../components/tv-stage';
import { useCuePlayer, useWakeLock } from '../audio/use-cue-player';
import { ServerClock, useFrame } from '../live/use-room';

/** Relógio do celular do aluno visto pela TV (servidor como referência comum). */
class PhoneClock extends ServerClock {
  offset = 0;
  override now(): number {
    return Date.now() + this.offset;
  }
}

function readLink(): { id: string; token: string } | null {
  const id = new URLSearchParams(window.location.search).get('tela') ?? '';
  const fromHash = /(?:^|[#&])t=([A-Za-z0-9_-]{8,80})/.exec(window.location.hash)?.[1] ?? null;
  let token = fromHash;
  try {
    if (fromHash) sessionStorage.setItem(`z3-tela-${id}`, fromHash);
    else token = sessionStorage.getItem(`z3-tela-${id}`);
  } catch {
    // sem sessionStorage: o token fica só no endereço
  }
  // Tira a assinatura da barra de endereço (recarregar a aba continua funcionando pela sessionStorage).
  if (fromHash) {
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignora
    }
  }
  return id && token ? { id, token } : null;
}

/**
 * TV do aluno (link temporário de 3 h gerado em "Esperar a TV"): sem login e sem código.
 * Consulta o estado a cada 2 s; o tempo corre localmente com o mesmo motor da TV do box.
 */
export function StudentScreenTv({ backend }: { backend: TimerBackend }) {
  const link = useMemo(readLink, []);
  const clock = useMemo(() => new PhoneClock(), []);
  const [screen, setScreen] = useState<StudentScreen | null>(null);
  const [owner, setOwner] = useState('');
  const [ended, setEnded] = useState<string | null>(link ? null : 'Link de TV incompleto. Abra o link copiado no app do aluno.');
  const [offline, setOffline] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const version = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!link) return;
    let stop = false;
    let timer = 0;
    const poll = async () => {
      try {
        const res = await backend.viewStudentScreen(link.id, link.token, version.current);
        if (stop) return;
        setOffline(false);
        // Hora do celular = hora do servidor − diferença do celular; hora do servidor = agora + diferença da TV.
        clock.offset = res.serverNow - Date.now() - res.clientOffsetMs;
        if (!res.unchanged) {
          const parsed = studentScreenSchema.safeParse(res.state);
          if (parsed.success) {
            setScreen(parsed.data);
            setOwner(res.ownerName ?? '');
            version.current = res.version;
          }
        }
      } catch (e) {
        if (stop) return;
        if (e instanceof TimerApiError && (e.status === 410 || e.status === 404 || e.status === 400)) {
          setEnded(e.message);
          return;
        }
        setOffline(true);
      }
      timer = window.setTimeout(() => void poll(), STUDENT_SCREEN_POLL_MS);
    };
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [link, backend, clock]);

  const room = useMemo(() => (screen ? studentRoom(screen, owner, 0) : null), [screen, owner]);
  const running = room?.session?.clock.status === 'running';
  useFrame(!!room && !ended, running ? undefined : 500);
  const cues = useCuePlayer(room, clock, soundOn && !ended);
  useWakeLock(!!room && !ended);
  const now = clock.now();
  const pos = room?.session ? position(room.session.timeline, room.session.clock, now) : null;

  if (ended || !room) {
    return (
      <TvViewport>
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-[3vh] bg-[var(--z3-graphite)] p-[4vw] text-center text-white tv-portrait:aspect-auto" data-testid="student-tv-message">
          <TvLogo tone="dark" variant="primary" height="9vh" />
          <p className="text-[min(4vh,2.6vw)] font-extrabold">{ended ? 'Tela do aluno encerrada' : 'Conectando ao treino do aluno…'}</p>
          {ended ? <p className="max-w-[60vw] text-[min(2.6vh,1.7vw)] text-white/70">{ended} Peça um novo link no app (Timer → Esperar a TV).</p> : null}
        </div>
      </TvViewport>
    );
  }
  return (
    <TvViewport>
      <TvStage
        roomName={room.roomName}
        room={room}
        pos={pos}
        nowMs={now}
        fit
        flash={cues.flash}
        forceLayout={screen?.showWorkout === false ? 'timer_max' : undefined}
        status={offline ? <div className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-amber-400 px-4 py-1.5 text-[min(2vh,1.3vw)] font-bold text-black" role="status" data-testid="tv-offline">Sem internet — contagem local continua</div> : null}
        headerActions={!soundOn ? (
          <button
            type="button"
            className="whitespace-nowrap rounded-lg bg-[var(--z3-cyan)] px-[1.1vw] py-[0.8vh] text-[min(1.9vh,1.15vw)] font-extrabold text-[var(--z3-graphite)] tv-portrait:px-[2.4vw] tv-portrait:text-[min(1.8vh,2.8vw)]"
            onClick={async () => {
              await cues.unlock();
              setSoundOn(true);
              try {
                await document.documentElement.requestFullscreen?.();
              } catch {
                // navegador da TV sem tela cheia por script
              }
            }}
            data-testid="student-tv-unlock"
          >
            Ativar som e tela cheia
          </button>
        ) : null}
      />
    </TvViewport>
  );
}
