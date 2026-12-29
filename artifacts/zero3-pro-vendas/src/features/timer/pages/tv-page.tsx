import { type ReactNode, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { TvSetupControls } from '../components/tv-setup-controls';
import { BrandLogo } from '@/components/brand-logo';
import { demoMusicProvider, noMusicProvider, useMusic } from '../music/music-provider';
import { TimerApiError } from '../backend/types';
import { MascoteTimer, mascoteTvVisivel } from '@/features/mascote/timer';
import { startTimeOfTitle, teamName } from '../team-name';

/** "Reconectando…" só aparece com treino em andamento e depois de 10 s sem conexão (quedas curtas não piscam). */
const STATUS_GRACE_MS = 10_000;

// V1.6: player de campanhas (imagem/YouTube) carregado só quando há campanha na janela.
const CampaignOverlay = lazy(() => import('../components/campaign-overlay'));
// Avisos com avatares: só carregado quando há aviso na tela (flag ligada no servidor).
const AvatarOverlay = lazy(() => import('../components/avatar-overlay'));

function requestFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  try {
    if (el.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
    else el.webkitRequestFullscreen?.();
  } catch {
    // TVs sem suporte: segue em janela
  }
}

declare global {
  interface Window { __z3TvLinkToken?: string }
}
type LinkProblem = 'display_link_invalid' | 'display_link_disabled' | 'display_link_unavailable';
/** none = sem token nesta carga; exchanging = trocando o token pela sessão; retrying = sem rede, tenta de novo. */
type LinkPhase = 'none' | 'exchanging' | 'retrying' | 'ok' | LinkProblem;
/**
 * Token do link guardado neste navegador (por sala). A TV volta sozinha depois de recarregar, perder o
 * cookie ou ser reativada no Gestor, sem precisar colar o link de novo. O token só abre a tela pública
 * daquela sala; "Gerar novo link" o invalida na hora.
 */
const tokenKey = (roomId: string) => `z3.tv.token.${roomId}`;
function storedToken(roomId: string | undefined): string | null {
  if (!roomId) return null;
  try {
    return localStorage.getItem(tokenKey(roomId));
  } catch {
    return null;
  }
}
function storeToken(roomId: string, token: string | null) {
  try {
    if (token) localStorage.setItem(tokenKey(roomId), token);
    else localStorage.removeItem(tokenKey(roomId));
    localStorage.removeItem(`z3.tv.link.${roomId}`); // marcador antigo (antes de 28/12/2026)
  } catch {
    // sem armazenamento: a sessão continua no cookie
  }
}
const RETRY_MS = 10_000;
const DISABLED_CHECK_MS = 30_000;
const isLinkProblem = (code: string | undefined): code is LinkProblem => code === 'display_link_invalid' || code === 'display_link_disabled' || code === 'display_link_unavailable';

function TvMessage({ title, body, testId, code }: { title: string; body: ReactNode; testId: string; code?: string }) {
  return (
    <div className="z3-tv-min-h grid place-items-center bg-[var(--z3-graphite)] p-8 text-white" data-z3-theme="dark" data-testid={testId} data-code={code}>
      <div className="max-w-3xl text-center">
        <BrandLogo tone="dark" variant="primary" height="12vh" className="mx-auto" />
        <h1 className="mt-8 font-[family-name:var(--z3-font-display)] text-[min(7vh,5vw)] font-extrabold">{title}</h1>
        <div className="mt-4 text-[min(2.8vh,1.9vw)] leading-relaxed text-white/75">{body}</div>
      </div>
    </div>
  );
}

const WHERE_LINK = <>No Gestor: <b className="text-white">Timer → Salas e TVs → Tela da TV → Copiar link</b>. Cole o link no navegador desta TV.</>;

/** TV por link bloqueada: retira todo o conteúdo anterior da tela. */
function TvBlocked({ code }: { code: LinkProblem }) {
  if (code === 'display_link_disabled') {
    return <TvMessage testId="tv-link-blocked" code={code} title="Tela desativada" body={<p>A administração desativou esta tela. Ela volta sozinha quando a tela for ativada de novo no Gestor. O treino e o cronômetro da sala não foram alterados.</p>} />;
  }
  if (code === 'display_link_unavailable') {
    return <TvMessage testId="tv-link-blocked" code={code} title="Tela indisponível" body={<p>Os links de TV não estão configurados neste ambiente.</p>} />;
  }
  return <TvMessage testId="tv-link-blocked" code={code} title="Link trocado ou incompleto" body={<p>Este link não vale mais (foi gerado um link novo) ou chegou cortado. {WHERE_LINK}</p>} />;
}

/** Aberta sem link (ou o navegador perdeu a sessão e não tem o link guardado). Nunca há código. */
function TvNotConnected({ hasRoom }: { hasRoom: boolean }) {
  return (
    <TvMessage
      testId="tv-not-connected"
      title="Abra o link da sala nesta TV"
      body={<p>{hasRoom ? 'Esta TV ainda não abriu o link completo da sala.' : 'Este endereço não indica a sala.'} {WHERE_LINK} A tela abre na hora, sem login e sem código, e fica ligada até a administração desativar.</p>}
    />
  );
}

export function TvPage() {
  const { backend } = useTimer();
  const search = new URLSearchParams(useSearch());
  const roomParam = search.get('sala') ?? undefined;
  const [unlocked, setUnlocked] = useState(false);
  const [dayKey, setDayKey] = useState(() => zonedParts(Date.now()).date);
  // Tela da TV por link fixo: o token foi tirado da URL no index.html (antes de qualquer script).
  const [freshToken] = useState(() => {
    const t = window.__z3TvLinkToken;
    window.__z3TvLinkToken = undefined;
    return t ?? null;
  });
  const [linkPhase, setLinkPhase] = useState<LinkPhase>(() => (freshToken ? 'exchanging' : 'none'));
  const triedStored = useRef(false);
  const exchange = useCallback(async (token: string): Promise<boolean> => {
    if (token === 'invalid' || !roomParam) {
      setLinkPhase('display_link_invalid');
      return false;
    }
    try {
      await backend.exchangeDisplayLink(roomParam, token);
      storeToken(roomParam, token);
      setLinkPhase('ok');
      return true;
    } catch (e) {
      const code = e instanceof TimerApiError && isLinkProblem(e.code) ? e.code : null;
      if (code === 'display_link_invalid') storeToken(roomParam, null);
      // Sem rede ou servidor instável: não é problema do link; tenta de novo sozinha.
      setLinkPhase(code ?? 'retrying');
      return false;
    }
  }, [backend, roomParam]);
  useEffect(() => {
    if (freshToken) void exchange(freshToken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Sem rede na troca do token: tenta a cada 10 s. Tela desativada: confere a cada 30 s se foi reativada.
  useEffect(() => {
    if (linkPhase !== 'retrying' && linkPhase !== 'display_link_disabled') return;
    const token = freshToken ?? storedToken(roomParam);
    if (!token) return;
    const id = window.setTimeout(() => void exchange(token), linkPhase === 'retrying' ? RETRY_MS : DISABLED_CHECK_MS);
    return () => window.clearTimeout(id);
  }, [linkPhase, freshToken, roomParam, exchange]);
  const today = useQuery({
    queryKey: ['timer', backend.kind, 'display-today', roomParam ?? '', dayKey],
    queryFn: () => backend.displayToday(roomParam),
    enabled: linkPhase === 'none' || linkPhase === 'ok',
    refetchInterval: (q) => (q.state.error instanceof TimerApiError && q.state.error.code === 'display_link_disabled' ? DISABLED_CHECK_MS : 60_000),
    retry: (count, error) => !(error instanceof TimerApiError && (error.status === 401 || error.status === 403)) && count < 3,
  });
  const todayCode = today.error instanceof TimerApiError ? today.error.code : undefined;
  const noSession = today.error instanceof TimerApiError && (today.error.status === 401 || today.error.status === 403) && !isLinkProblem(todayCode);
  // Recarregou sem o link na URL e o cookie sumiu: usa o link guardado neste navegador (uma vez por carga).
  useEffect(() => {
    if (!noSession || triedStored.current) return;
    triedStored.current = true;
    const token = storedToken(roomParam);
    if (!token) return;
    setLinkPhase('exchanging');
    void exchange(token).then((ok) => { if (ok) void today.refetch(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noSession]);
  useEffect(() => {
    if (todayCode === 'display_link_invalid' && roomParam) storeToken(roomParam, null);
  }, [todayCode, roomParam]);
  const blocked: LinkProblem | null = isLinkProblem(linkPhase) ? linkPhase : isLinkProblem(todayCode) ? todayCode : null;
  const notConnected = !blocked && noSession && (linkPhase === 'none' || linkPhase === 'ok') && (triedStored.current || !storedToken(roomParam));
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
    // Sem treino para mostrar (aula sem vínculo ou fora de horário): "Aguardando o treino" (29/12/2026).
    return {
      idle: current
        ? { title: `${current.startTime} · ${current.label || current.title}`, subtitle: 'Aula deste horário', content: current.content, coachName: current.coachName, waiting: !current.content?.blocks.length }
        : { title: data.room?.name ?? 'Zero3 PRO Timer', subtitle: 'Sem aula neste horário', content: null, waiting: true, waitingNote: next ? `Próxima aula: ${next.startTime} · ${next.label || next.title}` : 'O treino aparece aqui quando o coach iniciar a aula.' },
      nextClass: next && next !== current ? `${next.startTime} · ${next.label || next.title}` : null,
    };
  }, [today.data]);

  const session = room?.session ?? null;
  const pos = session ? position(session.timeline, session.clock, now) : null;
  // Desde quando a sala está sem conexão (para o aviso só aparecer depois de 10 s, com treino rodando).
  const offlineSince = useRef<number | null>(null);
  if (status === 'online') offlineSince.current = null;
  else if (offlineSince.current === null) offlineSince.current = Date.now();
  const sessionRunning = !!session && !!pos && pos.phase !== 'waiting' && pos.phase !== 'finished' && pos.phase !== 'cancelled';
  const showStatus = sessionRunning && offlineSince.current !== null && Date.now() - offlineSince.current > STATUS_GRACE_MS;
  // Tela final: nome da turma (descrição do horário) ou "Turma das 6" pelo horário.
  const sessionClass = session?.classInstanceId ? today.data?.classes.find((c) => c.id === session.classInstanceId) ?? null : null;
  const finishTitle = session?.kind === 'class' ? teamName(sessionClass?.label, sessionClass?.startTime ?? startTimeOfTitle(session.title)) : null;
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
  if (linkPhase === 'retrying') {
    return <TvMessage testId="tv-link-retrying" title="Aguardando o treino" body={<p>A TV está se conectando ao servidor e tenta de novo sozinha a cada 10 segundos.</p>} />;
  }
  if (blocked) return <TvBlocked code={blocked} />;
  if (notConnected && backend.kind === 'http') return <TvNotConnected hasRoom={!!roomParam} />;
  // Conexão encerrada pelo servidor: retira o conteúdo enquanto confere o motivo.
  if (revoked) return <div className="z3-tv-min-h grid place-items-center bg-[var(--z3-graphite)] text-white" data-testid="tv-link-checking"><BrandLogo tone="dark" variant="primary" height="12vh" /></div>;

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
          finishTitle={finishTitle}
          status={
            showStatus ? (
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
          idle={session ? null : idle?.idle ?? { title: today.data?.room?.name ?? 'Zero3 PRO Timer', subtitle: today.isLoading ? 'Carregando programação…' : 'Sem aula no momento', content: null, waiting: true, waitingNote: 'O treino aparece aqui quando o coach iniciar a aula.' }}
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
