import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react';
import { createElement } from 'react';
import { zonedParts } from '@workspace/timer-engine';
import type { ConnectionStatus } from '../backend/types';

/**
 * Autorrecuperação da TV ligada 24 h (link fixo da sala). A decisão é uma função pura (testada em
 * `tv-self-heal.test.ts`); o hook só observa o estado e recarrega a página quando ela manda.
 *
 * - **offline:** sem conexão com a sala por mais de 5 min com a rede de pé → recarrega (limpa estados
 *   presos de navegadores de TV). Sem rede, não recarrega (a contagem local continua na tela).
 * - **build:** publicação nova no site → recarrega, mas só sem treino rodando.
 * - **nightly:** uma vez por noite (04:00–04:30 de Brasília), sem treino rodando e com mais de 6 h no ar
 *   → recarrega (memória de navegadores de TV antigos).
 * Nunca recarrega duas vezes em menos de 10 min (proteção contra laço).
 */
export const OFFLINE_RELOAD_MS = 5 * 60_000;
export const BUILD_CHECK_MS = 15 * 60_000;
export const NIGHTLY_MIN_UPTIME_MS = 6 * 3600_000;
export const MIN_RELOAD_GAP_MS = 10 * 60_000;

export type TvReloadReason = 'offline' | 'build' | 'nightly';

export interface TvHealState {
  now: number;
  startedAt: number;
  /** Desde quando a sala está sem conexão (null = conectada). */
  disconnectedSince: number | null;
  networkUp: boolean;
  /** Treino em andamento (preparação, rodando, pausado ou descanso). */
  sessionBusy: boolean;
  newBuild: boolean;
  /** Data (AAAA-MM-DD, Brasília) da última recarga noturna. */
  lastNightly: string | null;
  lastReloadAt: number | null;
}

export function decideTvReload(s: TvHealState): TvReloadReason | null {
  if (s.lastReloadAt !== null && s.now - s.lastReloadAt < MIN_RELOAD_GAP_MS) return null;
  if (s.disconnectedSince !== null && s.networkUp && s.now - s.disconnectedSince > OFFLINE_RELOAD_MS) return 'offline';
  if (s.sessionBusy) return null;
  if (s.newBuild) return 'build';
  const local = zonedParts(s.now);
  const minutes = Number(local.time.slice(0, 2)) * 60 + Number(local.time.slice(3, 5));
  if (minutes >= 240 && minutes < 270 && s.now - s.startedAt > NIGHTLY_MIN_UPTIME_MS && s.lastNightly !== local.date) return 'nightly';
  return null;
}

/** Script principal do app num HTML (`/assets/index-<hash>.js`). */
export function mainScriptOf(html: string): string | null {
  const m = /<script[^>]+type="module"[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"/.exec(html) ?? /<script[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"[^>]*type="module"/.exec(html);
  return m ? m[1] : null;
}

const KEY = 'z3-tv-heal';

function readStore(): { lastNightly: string | null; lastReloadAt: number | null } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { lastNightly?: string; lastReloadAt?: number };
    return { lastNightly: v.lastNightly ?? null, lastReloadAt: v.lastReloadAt ?? null };
  } catch {
    return { lastNightly: null, lastReloadAt: null };
  }
}

export function useTvSelfHeal(status: ConnectionStatus, sessionBusy: boolean, enabled = true): void {
  const startedAt = useRef(Date.now());
  const disconnectedSince = useRef<number | null>(null);
  const newBuild = useRef(false);
  const busy = useRef(sessionBusy);
  busy.current = sessionBusy;

  useEffect(() => {
    if (status === 'online') disconnectedSince.current = null;
    else if (disconnectedSince.current === null) disconnectedSince.current = Date.now();
  }, [status]);

  // Publicação nova: compara o script principal do index.html publicado com o desta página.
  useEffect(() => {
    if (!enabled || import.meta.env.DEV) return;
    const current = mainScriptOf(document.documentElement.outerHTML);
    if (!current) return;
    const check = async () => {
      try {
        const html = await (await fetch(`${import.meta.env.BASE_URL}?tv-build=${Date.now()}`, { cache: 'no-store', credentials: 'same-origin' })).text();
        const latest = mainScriptOf(html);
        if (latest && latest !== current) newBuild.current = true;
      } catch {
        // sem rede: confere no próximo ciclo
      }
    };
    const id = window.setInterval(() => void check(), BUILD_CHECK_MS);
    return () => window.clearInterval(id);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      const store = readStore();
      const now = Date.now();
      const reason = decideTvReload({
        now,
        startedAt: startedAt.current,
        disconnectedSince: disconnectedSince.current,
        networkUp: navigator.onLine,
        sessionBusy: busy.current,
        newBuild: newBuild.current,
        lastNightly: store.lastNightly,
        lastReloadAt: store.lastReloadAt,
      });
      if (!reason) return;
      try {
        localStorage.setItem(KEY, JSON.stringify({ lastNightly: reason === 'nightly' ? zonedParts(now).date : store.lastNightly, lastReloadAt: now }));
      } catch {
        // sem armazenamento: recarrega mesmo assim (a proteção de 10 min fica só na memória)
      }
      window.location.reload();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [enabled]);
}

/** Erro inesperado de tela na TV: mostra a marca e recarrega sozinha em 8 s (sem tela branca). */
export class TvErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private timer: number | undefined;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn(JSON.stringify({ event: 'tv.render_error', message: error.message, stack: info.componentStack?.slice(0, 300) }));
    this.timer = window.setTimeout(() => window.location.reload(), 8000);
  }
  componentWillUnmount() {
    window.clearTimeout(this.timer);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export const tvFallback = (logo: ReactNode) =>
  createElement('div', { className: 'z3-tv-min-h grid place-items-center gap-4 bg-[var(--z3-graphite)] text-white', 'data-testid': 'tv-recovering' },
    createElement('div', { className: 'grid place-items-center gap-[3vh]' }, logo,
      createElement('p', { className: 'text-[min(3vh,1.9vw)] font-semibold text-white/70' }, 'Reconectando a tela…')));
