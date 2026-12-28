import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearch } from 'wouter';
import { Maximize2, WifiOff } from 'lucide-react';
import { normalizeNotices, position, transitionWarning, tvPanel, zonedParts } from '@workspace/timer-engine';
import { useCampaigns } from '../live/use-campaigns';
import { useAvatarNotices } from '../live/use-avatar-notices';
import { useNoticeDisplay } from '../components/notice-overlay';
import { useTimer } from '../context';
import { useFrame, useRoom } from '../live/use-room';
import { useCuePlayer, useWakeLock } from '../audio/use-cue-player';
import { useTvSelfHeal } from '../live/tv-self-heal';
import { TvStage, TvViewport } from '../components/tv-stage';
import { TvSetupControls, VideoSoundTest } from '../components/tv-setup-controls';
import { BrandLogo } from '@/components/brand-logo';
import { demoMusicProvider, noMusicProvider, useMusic } from '../music/music-provider';
import { TimerApiError } from '../backend/types';
import { MascoteTimer, mascoteTvVisivel } from '@/features/mascote/timer';

// V1.6: player de campanhas (imagem/YouTube) carregado só quando há campanha na janela.
const CampaignOverlay = lazy(() => import('../components/campaign-overlay'));
// Avisos com avatares: só carregado quando há aviso na tela (flag ligada no servidor).
const AvatarOverlay = lazy(() => import('../components/avatar-overlay'));

async function beepUnlock(): Promise<boolean> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return false;
  const ctx = new Ctx();
  await ctx.resume().catch(() => undefined);
  const osc = ctx.createOscillator();
  osc.frequency.value = 880;
  osc.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.25);
  return ctx.state === 'running';
}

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
    <div className="z3-tv-min-h grid place-items-center bg-[var(--z3-graphite)] p-8 text-white" data-z3-theme="dark" data-testid="tv-pairing">
      <div className="max-w-3xl text-center">
        <BrandLogo tone="dark" variant="primary" height="12vh" className="mx-auto" />
        <p className="z3-eyebrow mt-6 !text-[var(--z3-cyan)]">Timer · modo TV</p>
        <h1 className="mt-4 font-[family-name:var(--z3-font-display)] text-[min(6vh,4vw)] font-extrabold">Parear esta TV com uma sala</h1>
        <p className="mt-3 text-[min(2.6vh,1.8vw)] text-white/70">No Gestor, abra <b>Timer → Salas e dispositivos</b> e informe o código abaixo. O código expira em 10 minutos e não dá acesso administrativo.</p>
        <p className="z3-digits mt-8 text-[min(18vh,13vw)] font-extrabold tracking-[0.12em] text-[var(--z3-cyan)]" data-testid="pairing-code">{code?.code ?? '······'}</p>
        {error ? <p className="mt-4 text-red-300">{error}</p> : null}
        <div className="mt-8"><VideoSoundTest videoId={null} unlockSound={beepUnlock} /></div>
      </div>
    </div>
  );
}

declare global {
  interface Window { __z3TvLinkToken?: string }
}
type LinkProblem = 'display_link_invalid' | 'display_link_disabled' | 'display_link_unavailable';
type LinkPhase = 'none' | 'exchanging' | 'ok' | LinkProblem;
const linkMarker = (roomId: string) => `z3.tv.link.${roomId}`;
const isLinkProblem = (code: string | undefined): code is LinkProblem => code === 'display_link_invalid' || code === 'display_link_disabled' || code === 'display_link_unavailable';

/** TV por link bloqueada: retira todo o conteúdo anterior da tela. */
function TvBlocked({ code }: { code: LinkProblem }) {
  const text = {
    display_link_disabled: { title: 'Tela desativada', body: 'A administração desativou a exibição desta sala. O treino e o cronômetro da sala não foram alterados.' },
    display_link_invalid: { title: 'Link inválido', body: 'Este link não vale mais ou está incompleto. Abra o link atual da sala (Administrativo → Salas → Tela da TV).' },
    display_link_unavailable: { title: 'Tela indisponível', body: 'Os links de TV não estão configurados neste ambiente.' },
  }[code];
  return (
    <div className="z3-tv-min-h grid place-items-center bg-[var(--z3-graphite)] p-8 text-white" data-z3-theme="dark" data-testid="tv-link-blocked" data-code={code}>
      <div className="max-w-3xl text-center">
        <BrandLogo tone="dark" variant="primary" height="12vh" className="mx-auto" />
        <h1 className="mt-8 font-[family-name:var(--z3-font-display)] text-[min(7vh,5vw)] font-extrabold">{text.title}</h1>
        <p className="mt-4 text-[min(2.8vh,1.9vw)] text-white/70">{text.body}</p>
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
  // Tela da TV por link fixo: o token foi tirado do fragmento no index.html (antes de qualquer script).
  const [linkPhase, setLinkPhase] = useState<LinkPhase>(() => (window.__z3TvLinkToken ? 'exchanging' : 'none'));
  useEffect(() => {
    const token = window.__z3TvLinkToken;
    if (!token) return;
    window.__z3TvLinkToken = undefined;
    if (token === 'invalid' || !roomParam) {
      setLinkPhase('display_link_invalid');
      return;
    }
    backend.exchangeDisplayLink(roomParam, token)
      .then(() => {
        try {
          localStorage.setItem(linkMarker(roomParam), '1');
        } catch {
          // sem armazenamento: a sessão continua no cookie
        }
        setLinkPhase('ok');
      })
      .catch((e: unknown) => setLinkPhase(e instanceof TimerApiError && isLinkProblem(e.code) ? e.code : 'display_link_invalid'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const today = useQuery({
    queryKey: ['timer', backend.kind, 'display-today', roomParam ?? '', dayKey],
    queryFn: () => backend.displayToday(roomParam),
    enabled: linkPhase !== 'exchanging' && !isLinkProblem(linkPhase),
    refetchInterval: 60_000,
    retry: (count, error) => !(error instanceof TimerApiError && (error.status === 401 || error.status === 403)) && count < 3,
  });
  const todayCode = today.error instanceof TimerApiError ? today.error.code : undefined;
  const usedLink = (() => {
    try {
      return !!roomParam && localStorage.getItem(linkMarker(roomParam)) === '1';
    } catch {
      return false;
    }
  })();
  // Erro de acesso: link bloqueado → tela de bloqueio; quem entrou por link nunca vê código de pareamento.
  const blocked: LinkProblem | null = isLinkProblem(linkPhase) ? linkPhase
    : isLinkProblem(todayCode) ? todayCode
    : today.error instanceof TimerApiError && (today.error.status === 401 || today.error.status === 403) && (usedLink || linkPhase === 'ok') ? 'display_link_invalid'
    : null;
  useEffect(() => {
    if (today.error instanceof TimerApiError && (today.error.status === 401 || today.error.status === 403) && !blocked) setNeedsPairing(true);
  }, [today.error, blocked]);
  const roomId = blocked ? null : today.data?.room?.id ?? null;
  const { room, status, revoked, clock } = useRoom(roomId, { asDisplay: true });
  // O servidor fechou a conexão da TV por link: confere o motivo já (sem esperar o próximo ciclo).
  useEffect(() => {
    if (revoked) void today.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revoked]);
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
  // TV 24 h: recarrega sozinha se ficar presa sem conexão, com publicação nova ou de madrugada (sem treino rodando).
  useTvSelfHeal(status, !!session && (session.clock.status === 'running' || session.clock.status === 'paused'), backend.kind === 'http' && !!roomId);
  const notices = normalizeNotices(today.data?.announcements);
  const warningShown = session && pos ? transitionWarning(session.timeline, pos).show : false;
  const activeNotice = useNoticeDisplay(notices, roomId, pos, warningShown, room?.oneShot ?? null, now);
  const campaigns = useCampaigns(roomParam, roomId, pos, now);
  const avatars = useAvatarNotices(roomParam, roomId, pos, now, !!campaigns.active);
  const mascote = { pos, alerta: !!warningShown, aviso: !!activeNotice, avatar: !!avatars.active, campanha: !!campaigns.active };
  const campaignTimer = session && pos && pos.phase !== 'waiting' && pos.phase !== 'finished' ? tvPanel(pos, now) : null;
  if (linkPhase === 'exchanging') {
    return <div className="z3-tv-min-h grid place-items-center bg-[var(--z3-graphite)] text-white" data-testid="tv-link-opening"><BrandLogo tone="dark" variant="primary" height="12vh" /></div>;
  }
  if (blocked) return <TvBlocked code={blocked} />;
  // Conexão encerrada pelo servidor: retira o conteúdo enquanto confere o motivo.
  if (revoked) return <div className="z3-tv-min-h grid place-items-center bg-[var(--z3-graphite)] text-white" data-testid="tv-link-checking"><BrandLogo tone="dark" variant="primary" height="12vh" /></div>;
  if (needsPairing && backend.kind === 'http') return <Pairing onPaired={() => { setNeedsPairing(false); void today.refetch(); }} />;

  return (
    <TvViewport>
        <TvStage
          fit
          notice={campaigns.active || avatars.active ? null : activeNotice}
          headerActions={
            !unlocked ? (
              <TvSetupControls
                onUnlock={async () => { const ok = await cues.unlock(); setUnlocked(ok || cues.audioState === 'unsupported'); requestFullscreen(); }}
                videoId={campaigns.videoId}
                unlockSound={async () => { const ok = await cues.unlock(); return ok; }}
                onTestResult={(text) => campaigns.log('__test__', 'test', text)}
              />
            ) : null
          }
          status={
            status !== 'online' ? (
              <div className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-amber-400 px-4 py-1.5 text-[min(2vh,1.3vw)] font-bold text-black tv-portrait:text-[min(1.8vh,2.8vw)]" role="status" data-testid="tv-offline">
                <WifiOff size={16} /> {status === 'offline' ? 'Sem internet — contagem local continua' : 'Reconectando…'}
              </div>
            ) : null
          }
          mascot={mascoteTvVisivel(mascote) ? <MascoteTimer pos={mascote.pos} /> : null}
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
              {avatars.active && !campaigns.active ? (
                <Suspense fallback={null}>
                  <AvatarOverlay
                    key={avatars.active.key}
                    notice={avatars.active.notice}
                    durationMs={avatars.active.untilMs - avatars.active.startedMs}
                    compact={!!pos && pos.phase !== 'waiting' && pos.phase !== 'finished' && pos.phase !== 'cancelled'}
                    onShown={(detail) => avatars.confirmShown(avatars.active!, detail)}
                    onAssetMissing={(detail) => avatars.reportFailure(avatars.active!, detail)}
                  />
                </Suspense>
              ) : null}
              {campaigns.active ? (
                <Suspense fallback={null}>
                  <CampaignOverlay
                    active={campaigns.active}
                    onEvent={(e, d) => campaigns.log(campaigns.active!.campaign.id, e, d)}
                    onDone={(e, d) => campaigns.finish(e, d)}
                    timerStrip={campaignTimer ? (
                      <div className="flex items-center justify-between bg-[var(--z3-graphite)] px-[3vw] py-[1vh] text-white" data-testid="campaign-timer-strip">
                        <span className="text-[min(2.4vh,1.6vw)] font-bold uppercase tracking-[0.12em] text-[var(--z3-cyan)]">{campaignTimer.heading}{campaignTimer.detail ? ` · ${campaignTimer.detail}` : ''}</span>
                        <span className="z3-digits text-[min(7vh,4.6vw)] font-extrabold tabular-nums">{campaignTimer.value}</span>
                      </div>
                    ) : null}
                  />
                </Suspense>
              ) : null}
              {unlocked && !isPrimaryAudio ? <div className="absolute bottom-[2vh] right-[3vw] text-[min(1.6vh,1vw)] text-white/50">Áudio tocando em outro dispositivo</div> : null}
              <button className="absolute bottom-[2vh] right-[1vw] rounded-full p-2 text-white/30 hover:text-white" onClick={requestFullscreen} aria-label="Tela cheia"><Maximize2 size={16} /></button>
              <span className="sr-only">{wake === 'active' ? 'Tela mantida ligada' : wake === 'unsupported' ? 'Este navegador não mantém a tela ligada automaticamente' : ''}</span>
            </>
          }
        />
    </TvViewport>
  );
}
