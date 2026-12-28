import { HEARTBEAT_REQUEST, parseServerMessage, reconnectDelayMs } from '@workspace/timer-engine';
import type { RoomConnection, RoomListener } from '../backend/types';

/**
 * Conexão ao vivo da sala (Coach, PC e TV), sem dependência direta do navegador para poder ser
 * testada com relógio e rede simulados (`room-socket.test.ts`).
 *
 * - Reconexão com backoff + jitter; fila de comandos enquanto offline.
 * - Heartbeat a cada 25 s (respondido pelo runtime, não acorda o Durable Object).
 * - **Vigia de conexão morta:** TV ligada 24 h perde o Wi-Fi sem receber "close" (conexão meio-aberta).
 *   Sem nenhuma mensagem do servidor por 70 s (o heartbeat garante tráfego), a conexão é descartada e refeita.
 * - **Plano B por HTTP (TV):** depois de 3 falhas seguidas do WebSocket (rede/proxy que bloqueia WS),
 *   busca o estado por HTTP a cada 4 s até o WebSocket voltar. Link desativado → `onRevoked`.
 */
export const HEARTBEAT_MS = 25_000;
export const DEAD_CONNECTION_MS = 70_000;
export const WATCHDOG_TICK_MS = 10_000;
export const POLL_AFTER_FAILURES = 3;
export const POLL_MS = 4_000;
/** Código de fechamento do servidor para TV por link desativada/trocada. */
export const LINK_REVOKED_CLOSE = 4410;

const OPEN = 1;
const CLOSED = 3;

export interface SocketLike {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface RoomSocketDeps {
  createSocket(url: string): SocketLike;
  fetchJson(url: string): Promise<{ status: number; body: unknown }>;
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number | undefined): void;
  setInterval(fn: () => void, ms: number): number;
  clearInterval(id: number | undefined): void;
  now(): number;
  online(): boolean;
  newId(): string;
  random?: () => number;
  /** Eventos de página (visibilidade/online). Ausente nos testes. */
  onVisible?(cb: () => void): () => void;
  onOnline?(cb: () => void): () => void;
}

export interface RoomSocketOptions {
  /** URL do estado por HTTP (plano B da TV). Sem ela, não há polling. */
  pollUrl?: string;
}

export function connectRoomSocket(url: string, listener: RoomListener, options: RoomSocketOptions, deps: RoomSocketDeps): RoomConnection {
  let ws: SocketLike | null = null;
  let attempt = 0;
  let closed = false;
  let heartbeat: number | undefined;
  let retry: number | undefined;
  let poll: number | undefined;
  let lastSeen = deps.now();
  const queue: string[] = [];

  const revoke = () => {
    if (closed) return;
    closed = true;
    stopPolling();
    deps.clearInterval(heartbeat);
    deps.clearTimeout(retry);
    listener.onRevoked?.();
  };

  const stopPolling = () => {
    deps.clearInterval(poll);
    poll = undefined;
  };

  const pollOnce = async () => {
    if (closed || !options.pollUrl || ws?.readyState === OPEN) return;
    try {
      const { status, body } = await deps.fetchJson(options.pollUrl);
      if (closed) return;
      const code = (body as { code?: unknown } | null)?.code;
      if (status === 403 && typeof code === 'string' && code.startsWith('display_link')) return revoke();
      if (status >= 200 && status < 300) {
        const message = parseServerMessage(JSON.stringify(body));
        if (message) {
          lastSeen = deps.now();
          listener.onMessage(message);
        }
      }
    } catch {
      // sem rede: tenta no próximo ciclo
    }
  };

  const startPolling = () => {
    if (poll !== undefined || !options.pollUrl || closed) return;
    poll = deps.setInterval(() => void pollOnce(), POLL_MS);
    void pollOnce();
  };

  /** Descarta a conexão atual sem esperar o "close" (que pode nunca chegar) e agenda nova tentativa. */
  const scheduleReconnect = () => {
    deps.clearInterval(heartbeat);
    if (closed) return;
    listener.onStatus(deps.online() ? 'reconnecting' : 'offline');
    if (attempt + 1 >= POLL_AFTER_FAILURES) startPolling();
    deps.clearTimeout(retry);
    retry = deps.setTimeout(open, reconnectDelayMs(attempt++, deps.random));
  };

  const open = () => {
    if (closed) return;
    listener.onStatus(attempt === 0 ? 'connecting' : 'reconnecting');
    let socket: SocketLike;
    try {
      socket = deps.createSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }
    ws = socket;
    socket.onopen = () => {
      if (ws !== socket) return;
      attempt = 0;
      lastSeen = deps.now();
      stopPolling();
      listener.onStatus('online');
      socket.send(JSON.stringify({ type: 'hello', clientId: deps.newId(), audioCapable: true }));
      socket.send(JSON.stringify({ type: 'ping', t0: deps.now() }));
      while (queue.length) socket.send(queue.shift()!);
      deps.clearInterval(heartbeat);
      heartbeat = deps.setInterval(() => socket.readyState === OPEN && socket.send(HEARTBEAT_REQUEST), HEARTBEAT_MS);
    };
    socket.onmessage = (event) => {
      if (ws !== socket) return;
      lastSeen = deps.now();
      if (typeof event.data !== 'string' || event.data.startsWith('z3:hb')) return;
      const message = parseServerMessage(event.data);
      if (message) listener.onMessage(message);
    };
    socket.onclose = (event) => {
      if (ws !== socket) return;
      ws = null;
      if (event.code === LINK_REVOKED_CLOSE) return revoke();
      scheduleReconnect();
    };
    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // já fechado
      }
    };
  };

  const watchdog = deps.setInterval(() => {
    if (closed || !ws || ws.readyState !== OPEN) return;
    if (deps.now() - lastSeen > DEAD_CONNECTION_MS) {
      const dead = ws;
      ws = null;
      dead.onopen = dead.onmessage = dead.onclose = dead.onerror = null;
      try {
        dead.close(4000, 'stale');
      } catch {
        // ignora
      }
      scheduleReconnect();
    }
  }, WATCHDOG_TICK_MS);

  const offVisible = deps.onVisible?.(() => {
    if (ws?.readyState === OPEN) ws.send(JSON.stringify({ type: 'ping', t0: deps.now() }));
  });
  const offOnline = deps.onOnline?.(() => {
    if (!ws || ws.readyState === CLOSED) {
      deps.clearTimeout(retry);
      attempt = 0;
      open();
    }
  });
  open();

  return {
    send(envelope) {
      const payload = JSON.stringify({ type: 'command', envelope });
      if (ws?.readyState === OPEN) ws.send(payload);
      else queue.push(payload);
    },
    ping() {
      if (ws?.readyState === OPEN) ws.send(JSON.stringify({ type: 'ping', t0: deps.now() }));
    },
    close() {
      closed = true;
      deps.clearInterval(heartbeat);
      deps.clearInterval(watchdog);
      deps.clearTimeout(retry);
      stopPolling();
      offVisible?.();
      offOnline?.();
      const current = ws;
      ws = null;
      current?.close(1000, 'bye');
    },
  };
}

/** Dependências reais do navegador. */
export function browserSocketDeps(): RoomSocketDeps {
  return {
    createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
    fetchJson: async (url) => {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
      const body = await response.json().catch(() => null);
      return { status: response.status, body };
    },
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id),
    now: () => Date.now(),
    online: () => navigator.onLine,
    newId: () => crypto.randomUUID(),
    onVisible: (cb) => {
      const handler = () => document.visibilityState === 'visible' && cb();
      document.addEventListener('visibilitychange', handler);
      return () => document.removeEventListener('visibilitychange', handler);
    },
    onOnline: (cb) => {
      window.addEventListener('online', cb);
      return () => window.removeEventListener('online', cb);
    },
  };
}
