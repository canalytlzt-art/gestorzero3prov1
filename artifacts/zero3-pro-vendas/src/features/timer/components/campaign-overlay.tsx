import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { CampaignLogEvent } from '@workspace/timer-engine';
import type { ActiveCampaign } from '../live/use-campaigns';

/**
 * V1.6 — Exibição de campanha na TV (carregado sob demanda: o player do YouTube não entra no
 * bundle principal nem no do Coach). Usa a API oficial do IFrame do YouTube.
 */

type YTPlayer = { playVideo(): void; mute(): void; unMute(): void; getPlayerState(): number; destroy(): void };
type YTNamespace = { Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer; PlayerState: { PLAYING: number; ENDED: number } };
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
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
};

interface PlayHandlers {
  onEvent: (event: CampaignLogEvent, detail?: string) => void;
  onDone: (event: CampaignLogEvent, detail?: string) => void;
}

/**
 * Toca um vídeo com som; se o navegador bloquear o autoplay com som, tenta sem som e registra;
 * se nem assim tocar, encerra com "autoplay_blocked". Erros do YouTube encerram com "error".
 */
export function mountYouTube(host: HTMLElement, videoId: string, h: PlayHandlers & { onPlaying?: (muted: boolean) => void }): () => void {
  let player: YTPlayer | null = null;
  let disposed = false;
  const timers: number[] = [];
  const done = (e: CampaignLogEvent, d?: string) => { if (!disposed) { disposed = true; h.onDone(e, d); } };
  loadYouTubeApi()
    .then((YT) => {
      if (disposed) return;
      const el = document.createElement('div');
      host.appendChild(el);
      player = new YT.Player(el, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, controls: 0, rel: 0, playsinline: 1, modestbranding: 1, iv_load_policy: 3, fs: 0, disablekb: 1 },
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
          onStateChange: (e: { data: number }) => { if (e.data === YT.PlayerState.ENDED) done('end', 'Vídeo terminou'); },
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

/** Teste de vídeo e som do pareamento: resultado legível + evento para o registro. */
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

export default function CampaignOverlay({ active, onEvent, onDone, timerStrip }: { active: ActiveCampaign; onEvent: (e: CampaignLogEvent, d?: string) => void; onDone: (e: CampaignLogEvent, d?: string) => void; timerStrip: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const c = active.campaign;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;

  useEffect(() => {
    if (c.kind !== 'youtube' || !c.youtubeId || !host.current) return;
    return mountYouTube(host.current, c.youtubeId, {
      onEvent: (e, d) => eventRef.current(e, d),
      onDone: (e, d) => {
        if (e === 'end') return doneRef.current(e, d);
        // Erro/bloqueio: mostra o título por 5 s em vez de tela preta, depois volta à aula.
        setFallback(e === 'autoplay_blocked' ? 'O navegador da TV bloqueou o vídeo. Toque em "Ativar som" na TV.' : d ?? 'Vídeo indisponível');
        window.setTimeout(() => doneRef.current(e, d), 5000);
      },
    });
  }, [c.id, c.kind, c.youtubeId]);

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-black" data-testid="campaign-overlay" data-campaign-kind={c.kind}>
      {timerStrip}
      <div className="relative min-h-0 flex-1">
        {c.kind === 'image' && c.imageDataUrl ? (
          <img src={c.imageDataUrl} alt={c.title} className="absolute inset-0 h-full w-full object-contain" data-testid="campaign-image" />
        ) : null}
        {c.kind === 'youtube' ? <div ref={host} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full" data-testid="campaign-video" /> : null}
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
