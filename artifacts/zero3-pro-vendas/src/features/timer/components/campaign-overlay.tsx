import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type CampaignLogEvent, CAMPAIGN_KIND_LABELS, instagramEmbedUrl, tiktokPlayerUrl } from '@workspace/timer-engine';
import type { ActiveCampaign } from '../live/use-campaigns';

/**
 * Exibição de campanha na TV (carregado sob demanda: os players não entram no bundle principal
 * nem no do Coach). YouTube pela API oficial do IFrame; TikTok pelo Embed Player v1 oficial
 * (postMessage); Instagram pelo embed oficial do post (o Instagram não deixa iniciar sozinho).
 *
 * A página da TV não envia referrer (o token fica no endereço). Os players exigem saber o site
 * que os incorpora (o YouTube mostra o erro 153 sem isso), então cada iframe envia só a origem
 * ("strict-origin-when-cross-origin"): nunca o caminho, a consulta ou o fragmento.
 */

type YTPlayer = { playVideo(): void; mute(): void; unMute(): void; getPlayerState(): number; destroy(): void };
type YTNamespace = { Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer; PlayerState: { PLAYING: number; ENDED: number } };
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

const IFRAME_ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen';

function makeIframe(src: string, title: string): HTMLIFrameElement {
  const el = document.createElement('iframe');
  el.src = src;
  el.title = title;
  el.allow = IFRAME_ALLOW;
  el.referrerPolicy = 'strict-origin-when-cross-origin';
  el.setAttribute('frameborder', '0');
  el.style.width = '100%';
  el.style.height = '100%';
  el.style.border = '0';
  return el;
}

let apiPromise: Promise<YTNamespace> | null = null;
/** Carrega a API do IFrame uma única vez (https://www.youtube.com/iframe_api). */
export function loadYouTubeApi(timeoutMs = 10_000): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const timer = window.setTimeout(() => { apiPromise = null; reject(new Error('A API do YouTube não carregou (rede ou bloqueio).')); }, timeoutMs);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); window.clearTimeout(timer); resolve(window.YT!); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { window.clearTimeout(timer); apiPromise = null; reject(new Error('A API do YouTube não carregou (rede ou bloqueio).')); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

const YT_ERRORS: Record<number, string> = {
  2: 'ID de vídeo inválido',
  5: 'Erro do player HTML5',
  100: 'Vídeo indisponível (privado ou removido)',
  101: 'Vídeo indisponível (privado, removido ou sem permissão de incorporar)',
  150: 'Vídeo indisponível (privado, removido ou sem permissão de incorporar)',
  153: 'O YouTube recusou o player (configuração do site)',
};

interface PlayHandlers {
  onEvent: (event: CampaignLogEvent, detail?: string) => void;
  onDone: (event: CampaignLogEvent, detail?: string) => void;
  onPlaying?: (muted: boolean) => void;
  /** Duração definida no Gestor: o vídeo repete até o tempo acabar (o fim vem da fila). */
  loop?: boolean;
}

/**
 * Toca um vídeo com som; se o navegador bloquear o autoplay com som, tenta sem som e registra;
 * se nem assim tocar, encerra com "autoplay_blocked". Erros do YouTube encerram com "error".
 */
export function mountYouTube(host: HTMLElement, videoId: string, h: PlayHandlers): () => void {
  let player: YTPlayer | null = null;
  let disposed = false;
  const timers: number[] = [];
  const done = (e: CampaignLogEvent, d?: string) => { if (!disposed) { disposed = true; h.onDone(e, d); } };
  loadYouTubeApi()
    .then((YT) => {
      if (disposed) return;
      const params = new URLSearchParams({ enablejsapi: '1', autoplay: '1', controls: '0', rel: '0', playsinline: '1', modestbranding: '1', iv_load_policy: '3', fs: '0', disablekb: '1', origin: window.location.origin });
      if (h.loop) { params.set('loop', '1'); params.set('playlist', videoId); }
      const iframe = makeIframe(`https://www.youtube.com/embed/${videoId}?${params}`, 'Vídeo da campanha');
      host.appendChild(iframe);
      player = new YT.Player(iframe, {
        events: {
          onReady: () => {
            player?.unMute();
            player?.playVideo();
            timers.push(window.setTimeout(() => {
              if (disposed || !player) return;
              if (player.getPlayerState() === YT.PlayerState.PLAYING) { h.onPlaying?.(false); return; }
              // Autoplay com som bloqueado: tenta sem som (permitido pelos navegadores).
              player.mute();
              player.playVideo();
              h.onEvent('autoplay_muted', 'Som bloqueado pelo navegador; vídeo sem som');
              timers.push(window.setTimeout(() => {
                if (disposed || !player) return;
                if (player.getPlayerState() === YT.PlayerState.PLAYING) h.onPlaying?.(true);
                else done('autoplay_blocked', 'O navegador não iniciou o vídeo');
              }, 3500));
            }, 2500));
          },
          onStateChange: (e: { data: number }) => { if (e.data === YT.PlayerState.ENDED && !h.loop) done('end', 'Vídeo terminou'); },
          onError: (e: { data: number }) => done('error', `${YT_ERRORS[e.data] ?? 'Erro do YouTube'} (código ${e.data})`),
        },
      });
    })
    .catch((err: Error) => done('error', err.message));
  return () => {
    disposed = true;
    timers.forEach((t) => window.clearTimeout(t));
    try { player?.destroy(); } catch { /* já destruído */ }
    host.innerHTML = '';
  };
}

const TIKTOK_ERRORS: Record<number, string> = {
  1001: 'Vídeo do TikTok não encontrado (removido, privado ou link errado)',
  2001: 'O TikTok não entregou o vídeo agora',
  3001: 'Falha ao reproduzir o vídeo do TikTok',
  3002: 'O navegador bloqueou o início automático',
};

/**
 * TikTok Embed Player v1 (https://developers.tiktok.com/doc/embed-player): toca sozinho, sem
 * controles; conversa por postMessage ("x-tiktok-player"). Som bloqueado → tenta sem som.
 */
export function mountTikTok(host: HTMLElement, videoId: string, h: PlayHandlers): () => void {
  let disposed = false;
  let playing = false;
  let mutedTried = false;
  const timers: number[] = [];
  const iframe = makeIframe(tiktokPlayerUrl(videoId, !!h.loop), 'Vídeo do TikTok da campanha');
  const send = (type: string, value?: unknown) => {
    try { iframe.contentWindow?.postMessage({ type, value, 'x-tiktok-player': true }, 'https://www.tiktok.com'); } catch { /* iframe fechado */ }
  };
  const done = (e: CampaignLogEvent, d?: string) => { if (!disposed) { disposed = true; cleanup(); h.onDone(e, d); } };
  const tryMuted = () => {
    if (disposed || playing || mutedTried) return;
    mutedTried = true;
    send('mute');
    send('play');
    h.onEvent('autoplay_muted', 'Som bloqueado pelo navegador; vídeo do TikTok sem som');
    timers.push(window.setTimeout(() => { if (!playing) done('autoplay_blocked', 'O navegador não iniciou o vídeo do TikTok'); }, 4000));
  };
  const onMessage = (ev: MessageEvent) => {
    if (ev.source !== iframe.contentWindow || !/^https:\/\/([a-z0-9-]+\.)*tiktok\.com$/i.test(ev.origin)) return;
    let data: unknown = ev.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
    const msg = data as { type?: string; value?: unknown; 'x-tiktok-player'?: boolean } | null;
    if (!msg || !msg['x-tiktok-player'] || typeof msg.type !== 'string') return;
    if (msg.type === 'onPlayerReady') {
      send('unMute');
      send('play');
      timers.push(window.setTimeout(tryMuted, 3500));
    } else if (msg.type === 'onStateChange') {
      if (msg.value === 1 && !playing) { playing = true; h.onPlaying?.(mutedTried); }
      // Pausado pelo navegador ao ligar o som (sem interação na TV): segue sem som.
      if (msg.value === 2 && !mutedTried) { playing = false; tryMuted(); }
      if (msg.value === 0 && !h.loop) done('end', 'Vídeo terminou');
    } else if (msg.type === 'onPlayerError') {
      // "onError" (obsoleto) chega antes com o código genérico do navegador; o motivo real vem aqui.
      const code = Number((msg.value as { errorCode?: number } | null)?.errorCode ?? msg.value);
      if (code === 3002) return tryMuted();
      done('error', `${TIKTOK_ERRORS[code] ?? 'Erro do player do TikTok'} (código ${code})`);
    }
  };
  function cleanup() {
    window.removeEventListener('message', onMessage);
    timers.forEach((t) => window.clearTimeout(t));
  }
  window.addEventListener('message', onMessage);
  host.appendChild(iframe);
  timers.push(window.setTimeout(() => { if (!playing && !mutedTried) done('error', 'O player do TikTok não respondeu (rede ou bloqueio)'); }, 15_000));
  return () => {
    disposed = true;
    cleanup();
    host.innerHTML = '';
  };
}

/** Teste de vídeo e som da TV: resultado legível + evento para o registro. */
export async function testVideoAndSound(host: HTMLElement, videoId: string | null, soundOk: boolean): Promise<string> {
  const sound = soundOk ? 'Som: liberado' : 'Som: bloqueado (toque em "Ativar som")';
  if (!videoId) {
    try {
      await loadYouTubeApi();
      return `${sound} · YouTube: API carregou (cadastre uma campanha de vídeo para testar a reprodução)`;
    } catch (e) {
      return `${sound} · YouTube: ${(e as Error).message}`;
    }
  }
  return new Promise<string>((resolve) => {
    let muted = false;
    const stop = mountYouTube(host, videoId, {
      onEvent: (ev) => { if (ev === 'autoplay_muted') muted = true; },
      onPlaying: (m) => { stop(); resolve(`${sound} · Vídeo: reproduziu ${m || muted ? 'sem som (autoplay com som bloqueado)' : 'com som'}`); },
      onDone: (ev, d) => { stop(); resolve(`${sound} · Vídeo: ${ev === 'autoplay_blocked' ? 'autoplay bloqueado' : d ?? ev}`); },
    });
    window.setTimeout(() => { stop(); resolve(`${sound} · Vídeo: sem resposta em 15 s`); }, 15_000);
  });
}

/** Moldura vertical (9:16) para TikTok e Reels numa TV 16:9, com o título ao lado. */
function VerticalFrame({ title, platform, children }: { title: string; platform: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center gap-[4vw] bg-[radial-gradient(circle_at_20%_30%,rgba(4,190,223,0.22),transparent_55%),radial-gradient(circle_at_80%_70%,rgba(132,85,234,0.28),transparent_55%)] px-[4vw]">
      <div className="hidden max-w-[32vw] text-white min-[900px]:block">
        <p className="text-[min(2vh,1.4vw)] font-bold uppercase tracking-[0.18em] text-[var(--z3-cyan,#04bedf)]">{platform}</p>
        <p className="mt-2 text-[min(5.4vh,3.6vw)] font-extrabold leading-tight">{title}</p>
      </div>
      <div className="relative h-[94%] aspect-[9/16] overflow-hidden rounded-[2vh] bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.08)]">{children}</div>
    </div>
  );
}

export default function CampaignOverlay({ active, onEvent, onDone, timerStrip }: { active: ActiveCampaign; onEvent: (e: CampaignLogEvent, d?: string) => void; onDone: (e: CampaignLogEvent, d?: string) => void; timerStrip: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const c = active.campaign;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;
  const loop = c.durationSec !== null;

  useEffect(() => {
    if (!host.current) return;
    const handlers: PlayHandlers = {
      loop,
      onEvent: (e, d) => eventRef.current(e, d),
      onDone: (e, d) => {
        if (e === 'end') return doneRef.current(e, d);
        // Erro/bloqueio: mostra o título por 5 s em vez de tela preta, depois volta à aula.
        setFallback(e === 'autoplay_blocked' ? 'O navegador da TV bloqueou o vídeo. Toque em "Ativar som" na TV.' : d ?? 'Vídeo indisponível');
        window.setTimeout(() => doneRef.current(e, d), 5000);
      },
    };
    if (c.kind === 'youtube' && c.youtubeId) return mountYouTube(host.current, c.youtubeId, handlers);
    if (c.kind === 'tiktok' && c.videoId) return mountTikTok(host.current, c.videoId, handlers);
    if (c.kind === 'instagram' && c.videoId) {
      // Sem API de reprodução: o post fica na tela pelo tempo escolhido (o fim vem da fila).
      const el = makeIframe(instagramEmbedUrl(c.videoId), 'Post do Instagram da campanha');
      el.setAttribute('scrolling', 'no');
      el.style.background = '#fff';
      host.current.appendChild(el);
      const target = host.current;
      return () => { target.innerHTML = ''; };
    }
    return undefined;
  }, [c.id, c.kind, c.youtubeId, c.videoId, loop]);

  const vertical = c.kind === 'tiktok' || c.kind === 'instagram';
  const media = <div ref={host} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full" data-testid="campaign-video" />;
  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-black" data-testid="campaign-overlay" data-campaign-kind={c.kind}>
      {timerStrip}
      <div className="relative min-h-0 flex-1">
        {c.kind === 'image' && c.imageDataUrl ? (
          <img src={c.imageDataUrl} alt={c.title} className="absolute inset-0 h-full w-full object-contain" data-testid="campaign-image" />
        ) : null}
        {c.kind === 'youtube' ? media : null}
        {vertical ? <VerticalFrame title={c.title} platform={CAMPAIGN_KIND_LABELS[c.kind]}>{media}</VerticalFrame> : null}
        {fallback ? (
          <div className="absolute inset-0 grid place-items-center bg-[var(--z3-graphite)] p-[4vw] text-center text-white" data-testid="campaign-fallback">
            <div>
              <p className="text-[min(5vh,3.4vw)] font-extrabold">{c.title}</p>
              <p className="mt-3 text-[min(2.6vh,1.8vw)] text-white/70">{fallback}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
