import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClockOffsetEstimator,
  type CommandResult,
  type RoomCommandInput,
  type RoomState,
  acceptRoomState,
  roomCommandSchema,
} from '@workspace/timer-engine';
import { useTimer } from '../context';
import type { ConnectionStatus, RoomConnection } from '../backend/types';

/**
 * Relógio do servidor com âncora monotônica local:
 * serverNow ≈ âncora.server + (performance.now() − âncora.perf).
 * Mudanças no relógio do sistema não afetam a contagem; após suspensão/retorno
 * da aba é feita nova amostra (ping) para corrigir.
 */
export class ServerClock {
  private estimator = new ClockOffsetEstimator();
  private anchor = { perf: performance.now(), server: Date.now() };

  sample(t0: number, serverNow: number, t1: number): void {
    this.estimator.addSample(t0, serverNow, t1);
    this.reanchor();
  }
  weak(serverNow: number): void {
    if (!this.estimator.ready) {
      this.estimator.addWeak(serverNow, Date.now());
      this.reanchor();
    }
  }
  reset(): void {
    this.estimator.reset();
  }
  private reanchor(): void {
    this.anchor = { perf: performance.now(), server: Date.now() + this.estimator.offset };
  }
  now(): number {
    return this.anchor.server + (performance.now() - this.anchor.perf);
  }
  get rtt(): number | null {
    return this.estimator.bestRtt;
  }
}

export interface PendingCommand {
  commandId: string;
  label: string;
  sentAt: number;
}

export interface UseRoomResult {
  room: RoomState | null;
  status: ConnectionStatus;
  /** TV por link encerrada pelo servidor (desativada ou link novo). */
  revoked: boolean;
  presence: { controllers: number; displays: number } | null;
  clock: ServerClock;
  pending: PendingCommand[];
  lastResult: (CommandResult & { label: string; at: number }) | null;
  send: (command: RoomCommandInput, options?: { label?: string; withVersion?: boolean }) => Promise<CommandResult>;
}

const ACK_TIMEOUT_MS = 8000;

export function useRoom(roomId: string | null | undefined, options: { asDisplay?: boolean } = {}): UseRoomResult {
  const { backend } = useTimer();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [revoked, setRevoked] = useState(false);
  const [presence, setPresence] = useState<UseRoomResult['presence']>(null);
  const [pending, setPending] = useState<PendingCommand[]>([]);
  const [lastResult, setLastResult] = useState<UseRoomResult['lastResult']>(null);
  const clock = useMemo(() => new ServerClock(), []);
  const connectionRef = useRef<RoomConnection | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const waiters = useRef(new Map<string, { resolve: (r: CommandResult) => void; label: string; timer: number }>());

  useEffect(() => {
    if (!roomId) return;
    setRevoked(false);
    const connection = backend.connectRoom({ roomId, asDisplay: !!options.asDisplay }, {
      onStatus: setStatus,
      onRevoked: () => {
        roomRef.current = null;
        setRoom(null);
        setRevoked(true);
      },
      onMessage: (message) => {
        if (message.type === 'state') {
          clock.weak(message.serverNow);
          // Nunca regride: ignora estados mais antigos que o atual.
          if (acceptRoomState(roomRef.current, message.room)) {
            roomRef.current = message.room;
            setRoom(message.room);
          }
        } else if (message.type === 'pong') {
          clock.sample(message.t0, message.serverNow, Date.now());
        } else if (message.type === 'presence') {
          setPresence({ controllers: message.controllers, displays: message.displays });
        } else if (message.type === 'ack') {
          const waiter = waiters.current.get(message.commandId);
          if (waiter) {
            window.clearTimeout(waiter.timer);
            waiters.current.delete(message.commandId);
            setPending((list) => list.filter((p) => p.commandId !== message.commandId));
            setLastResult({ ...message.result, label: waiter.label, at: Date.now() });
            waiter.resolve(message.result);
          }
        }
      },
    });
    connectionRef.current = connection;
    // Amostras periódicas e espaçadas para o offset de relógio.
    const sampler = window.setInterval(() => connection.ping(), 30_000);
    const burst = [400, 1200, 2500].map((ms) => window.setTimeout(() => connection.ping(), ms));
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        clock.reset();
        connection.ping();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(sampler);
      burst.forEach((t) => window.clearTimeout(t));
      document.removeEventListener('visibilitychange', onVisible);
      connection.close();
      connectionRef.current = null;
      roomRef.current = null;
    };
  }, [backend, roomId, options.asDisplay, clock]);

  const send = useCallback(
    (input: RoomCommandInput, opts: { label?: string; withVersion?: boolean } = {}) =>
      new Promise<CommandResult>((resolve) => {
        const parsed = roomCommandSchema.safeParse(input);
        if (!parsed.success) {
          resolve({ ok: false, code: 'invalid_value', message: 'Comando inválido.' });
          return;
        }
        const commandId = crypto.randomUUID();
        const label = opts.label ?? input.type;
        const envelope = {
          commandId,
          command: parsed.data,
          ...(opts.withVersion && roomRef.current ? { expectedVersion: roomRef.current.version } : {}),
        };
        const timer = window.setTimeout(() => {
          // Sem confirmação pelo WebSocket: tenta pelo fallback HTTP (idempotente pelo commandId).
          if (!roomId) return;
          backend
            .sendCommand(roomId, envelope)
            .then((response) => {
              // A resposta HTTP pode chegar depois de um broadcast mais novo: nunca regride.
              if (acceptRoomState(roomRef.current, response.room)) {
                roomRef.current = response.room;
                setRoom(response.room);
              }
              return response.result;
            })
            .catch((error: Error) => ({ ok: false, code: 'not_found' as const, message: error.message }))
            .then((result) => {
              const waiter = waiters.current.get(commandId);
              if (!waiter) return;
              waiters.current.delete(commandId);
              setPending((list) => list.filter((p) => p.commandId !== commandId));
              setLastResult({ ...result, label, at: Date.now() });
              resolve(result);
            });
        }, ACK_TIMEOUT_MS);
        waiters.current.set(commandId, { resolve, label, timer });
        setPending((list) => [...list, { commandId, label, sentAt: Date.now() }]);
        connectionRef.current?.send(envelope);
      }),
    [backend, roomId],
  );

  return { room, status, revoked, presence, clock, pending, lastResult, send };
}

/** Re-renderiza a cada quadro (ou intervalo) para desenhar o cronômetro a partir do estado. */
export function useFrame(active = true, intervalMs?: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    if (intervalMs) {
      const id = window.setInterval(() => setTick((t) => t + 1), intervalMs);
      return () => window.clearInterval(id);
    }
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      // ~15 fps bastam para um display de segundos (economiza CPU de TVs).
      if (t - last > 66) {
        last = t;
        setTick((x) => x + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, intervalMs]);
  return tick;
}
