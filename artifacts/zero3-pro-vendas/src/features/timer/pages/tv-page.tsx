import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearch } from 'wouter';
import { Maximize2, Volume2, WifiOff } from 'lucide-react';
import { normalizeNotices, position, transitionWarning, zonedParts } from '@workspace/timer-engine';
import { NoticeOverlay, useNoticeDisplay } from '../components/notice-overlay';
import { useTimer } from '../context';
import { useFrame, useRoom } from '../live/use-room';
import { useCuePlayer, useWakeLock } from '../audio/use-cue-player';
import { TvStage } from '../components/tv-stage';
import { BrandLogo } from '@/components/brand-logo';
import { demoMusicProvider, noMusicProvider, useMusic } from '../music/music-provider';
import { TimerApiError } from '../backend/types';

function requestFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  try {
    if (el.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
    else el.webkitRequestFullscreen?.();
  } catch {
    // TVs sem suporte: segue em janela
  }
}

/** Tela de pareamento: a TV mostra um código; um administrador confirma em "Salas e dispositivos". */
function Pairing({ onPaired }: { onPaired: () => void }) {
  const { backend } = useTimer();
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    backend.startPairing().then((c) => alive && setCode(c)).catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [backend]);
  useEffect(() => {
    if (!code) return;
    const id = window.setInterval(async () => {
      try {
        const status = await backend.pairingStatus();
        if (status.paired) onPaired();
      } catch (e) {
        if (e instanceof TimerApiError && e.status === 410) {
          setCode(null);
          backend.startPairing().then(setCode).catch(() => undefined);
        }
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [code, backend, onPaired]);
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[var(--z3-graphite)] p-8 text-white" data-z3-theme="dark" data-testid="tv-pairing">
      <div className="max-w-3xl text-center">
        <BrandLogo tone="dark" height="6vh" className="mx-auto" />
        <p className="z3-eyebrow mt-6 !text-[var(--z3-cyan)]">Timer · modo TV</p>
        <h1 className="mt-4 font-[family-name:var(--z3-font-display)] text-[min(6vh,4vw)] font-extrabold">Parear esta TV com uma sala</h1>
        <p className="mt-3 text-[min(2.6vh,1.8vw)] text-white/70">No Gestor, abra <b>Timer → Salas e dispositivos</b> e informe o código abaixo. O código expira em 10 minutos e não dá acesso administrativo.</p>
        <p className="z3-digits mt-8 text-[min(18vh,13vw)] font-extrabold tracking-[0.12em] text-[var(--z3-cyan)]" data-testid="pairing-code">{code?.code ?? '······'}</p>
        {error ? <p className="mt-4 text-red-300">{error}</p> : null}
      </div>
    </div>
  );
}

export function TvPage() {
  const { backend } = useTimer();
  const search = new URLSearchParams(useSearch());
  const roomParam = search.get('sala') ?? undefined;
  const [unlocked, setUnlocked] = useState(false);
  const [needsPairing, setNeedsPairing] = useState(false);
  const [dayKey, setDayKey] = useState(() => zonedParts(Date.now()).date);
  const today = useQuery({
    queryKey: ['timer', backend.kind, 'display-today', roomParam ?? '', dayKey],
    queryFn: () => backend.displayToday(roomParam),
    refetchInterval: 60_000,
    retry: (count, error) => !(error instanceof TimerApiError && (error.status === 401 || error.status === 403)) && count < 3,
  });
  useEffect(() => {
    if (today.error instanceof TimerApiError && (today.error.status === 401 || today.error.status === 403)) setNeedsPairing(true);
  }, [today.error]);
  const roomId = today.data?.room?.id ?? null;
  const { room, status, clock } = useRoom(roomId, { asDisplay: true });
  useFrame(true);
  const now = clock.now();
  // Atualiza a programação automaticamente na virada do dia (sem trocar uma sessão ativa).
  useEffect(() => {
    const d = zonedParts(now).date;
    if (d !== dayKey) setDayKey(d);
  }, [now, dayKey]);
  const isPrimaryAudio = !room?.audio.primaryDeviceId;
  const cues = useCuePlayer(room, clock, unlocked && isPrimaryAudio);
  const wake = useWakeLock(true);
  const music = useMusic(backend.kind === 'demo' ? demoMusicProvider : noMusicProvider, !!room?.display.showMusic);

  const idle = useMemo(() => {
    const data = today.data;
    if (!data) return null;
    const key = (c: (typeof data.classes)[number]) => c.id ?? `${c.slotId}:${c.date}`;
    const current = data.classes.find((c) => key(c) === data.currentKey) ?? null;
    const next = data.classes.find((c) => key(c) === data.nextKey) ?? null;
    // Fora do horário de uma aula a TV fica em Tela Livre: o treino do próximo horário NÃO é puxado para a tela.
    return {
      idle: current
        ? { title: `${current.startTime} · ${current.title}`, subtitle: 'Aula deste horário', content: current.content, coachName: current.coachName }
        : { title: 'Tela livre', subtitle: 'Sem aula neste horário', content: null },
      nextClass: next && next !== current ? `${next.startTime} · ${next.title}` : null,
    };
  }, [today.data]);

  const session = room?.session ?? null;
  const pos = session ? position(session.timeline, session.clock, now) : null;
  const notices = normalizeNotices(today.data?.announcements);
  const warningShown = session && pos ? transitionWarning(session.timeline, pos).show : false;
  const activeNotice = useNoticeDisplay(notices, roomId, pos, warningShown, room?.oneShot ?? null, now);
  if (needsPairing && backend.kind === 'http') return <Pairing onPaired={() => { setNeedsPairing(false); void today.refetch(); }} />;

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--z3-graphite)]" data-testid="tv-page">
      <div className="w-full max-w-[calc(100dvh*16/9)]">
        <TvStage
          roomName={today.data?.room?.name ?? room?.roomName ?? 'Sala'}
          room={room}
          pos={pos}
          nowMs={now}
          idle={session ? null : idle?.idle ?? { title: 'Sem aula no momento', subtitle: today.isLoading ? 'Carregando programação…' : 'Sem aula programada', content: null }}
          nextClass={idle?.nextClass ?? null}
          announcements={normalizeNotices(today.data?.announcements).filter((a) => a.active)}
          institutional={today.data?.institutional?.message ?? null}
          music={music}
          flash={cues.flash}
          overlay={
            <>
              <NoticeOverlay active={activeNotice} />
              {!unlocked ? (
                <button
                  className="absolute right-[3vw] top-[13vh] flex w-fit items-center gap-3 rounded-lg bg-[var(--z3-cyan)] px-[1.6vw] py-[1.2vh] text-[min(2.2vh,1.4vw)] font-extrabold text-[var(--z3-graphite)]"
                  onClick={async () => { const ok = await cues.unlock(); setUnlocked(ok || cues.audioState === 'unsupported'); requestFullscreen(); }}
                  data-testid="button-unlock-audio"
                  autoFocus
                >
                  <Volume2 size={22} /> Ativar som e tela cheia
                </button>
              ) : null}
              {status !== 'online' ? (
                <div className="absolute left-1/2 top-[12.5vh] flex -translate-x-1/2 items-center gap-2 rounded-lg bg-amber-400 px-4 py-1.5 text-[min(2vh,1.3vw)] font-bold text-black" role="status" data-testid="tv-offline">
                  <WifiOff size={16} /> {status === 'offline' ? 'Sem internet — contagem local continua' : 'Reconectando…'}
                </div>
              ) : null}
              {unlocked && !isPrimaryAudio ? <div className="absolute bottom-[2vh] right-[3vw] text-[min(1.6vh,1vw)] text-white/50">Áudio tocando em outro dispositivo</div> : null}
              <button className="absolute bottom-[2vh] right-[1vw] rounded-full p-2 text-white/30 hover:text-white" onClick={requestFullscreen} aria-label="Tela cheia"><Maximize2 size={16} /></button>
              <span className="sr-only">{wake === 'active' ? 'Tela mantida ligada' : wake === 'unsupported' ? 'Este navegador não mantém a tela ligada automaticamente' : ''}</span>
            </>
          }
        />
      </div>
    </div>
  );
}
