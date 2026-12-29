import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ConnectionStatus } from '../backend/types';
import { CONNECT_TIMEOUT_MS, DEAD_CONNECTION_MS, LINK_REVOKED_CLOSE, POLL_MS, WATCHDOG_TICK_MS, connectRoomSocket, type RoomSocketDeps, type SocketLike } from './room-socket';

/** Rede e relógio simulados: sockets controláveis, timers executados por `advance`. */
function harness(options: { pollStatus?: number; pollBody?: unknown } = {}) {
  let now = 1_000_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  const sockets: (SocketLike & { sent: string[]; closedWith?: number })[] = [];
  const polls: string[] = [];
  const deps: RoomSocketDeps = {
    createSocket: () => {
      const s = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, sent: [] as string[], closedWith: undefined as number | undefined,
        send(d: string) { this.sent.push(d); },
        close(code?: number) { this.closedWith = code ?? 1000; this.readyState = 3; } };
      sockets.push(s);
      return s;
    },
    fetchJson: async (url) => {
      polls.push(url);
      return { status: options.pollStatus ?? 200, body: options.pollBody ?? { type: 'state', room: null, serverNow: now } };
    },
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id) => { if (id !== undefined) timers.delete(id); },
    setInterval: (fn, ms) => { const id = nextId++; timers.set(id, { at: now + ms, fn, every: ms }); return id; },
    clearInterval: (id) => { if (id !== undefined) timers.delete(id); },
    now: () => now,
    online: () => true,
    newId: () => 'client',
    random: () => 0.5,
  };
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, t] = due;
      now = t.at;
      if (t.every) t.at += t.every;
      else timers.delete(id);
      t.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
    now = target;
  };
  const statuses: ConnectionStatus[] = [];
  const messages: unknown[] = [];
  let revoked = 0;
  const listener = { onStatus: (s: ConnectionStatus) => statuses.push(s), onMessage: (m: unknown) => messages.push(m), onRevoked: () => { revoked++; } };
  const openLast = () => { const s = sockets[sockets.length - 1]; s.readyState = 1; s.onopen?.({}); return s; };
  const failLast = () => { const s = sockets[sockets.length - 1]; s.readyState = 3; s.onclose?.({ code: 1006 }); };
  return { deps, advance, sockets, polls, statuses, messages, listener, openLast, failLast, get revoked() { return revoked; } };
}

test('conexão: abre, envia hello/ping, entrega estado e envia fila de comandos', () => {
  const h = harness();
  const conn = connectRoomSocket('wss://x/ws', h.listener, {}, h.deps);
  conn.send({ commandId: 'c1', command: { type: 'clock', action: 'start' } } as never);
  const s = h.openLast();
  assert.deepEqual(h.statuses, ['connecting', 'online']);
  assert.ok(s.sent[0].includes('"hello"') && s.sent[1].includes('"ping"') && s.sent[2].includes('"c1"'));
  s.onmessage?.({ data: JSON.stringify({ type: 'presence', controllers: 1, displays: 2 }) });
  assert.equal(h.messages.length, 1);
  conn.close();
  assert.equal(s.closedWith, 1000);
});

test('TV 24 h: conexão meio-aberta (sem nenhuma mensagem por 70 s) é descartada e refeita', async () => {
  const h = harness();
  connectRoomSocket('wss://x/ws', h.listener, {}, h.deps);
  const first = h.openLast();
  // Heartbeat respondido mantém viva.
  await h.advance(60_000);
  first.onmessage?.({ data: 'z3:hb:pong' });
  await h.advance(60_000);
  assert.equal(h.sockets.length, 1, 'com resposta do heartbeat, não reconecta');
  // Wi-Fi caiu sem "close": nada mais chega.
  await h.advance(DEAD_CONNECTION_MS + 20_000);
  assert.equal(first.closedWith, 4000, 'conexão morta é encerrada');
  assert.ok(h.statuses.includes('reconnecting'));
  // A nova tentativa simulada não abre sozinha: a cada 12 s presa em "conectando" ela é refeita.
  assert.ok(h.sockets.length >= 2, 'nova conexão aberta');
  h.openLast();
  assert.equal(h.statuses[h.statuses.length - 1], 'online');
});

test('TV: 2 falhas seguidas do WebSocket ligam o plano B por HTTP; WebSocket de volta desliga', async () => {
  const h = harness();
  connectRoomSocket('wss://x/ws', h.listener, { pollUrl: '/api/timer/display/state?room=r1' }, h.deps);
  h.failLast();
  await h.advance(1_000);
  assert.equal(h.polls.length, 0, 'uma falha ainda não usa HTTP');
  h.failLast();
  await h.advance(10);
  assert.equal(h.polls.length, 1, 'segunda falha busca o estado por HTTP na hora');
  await h.advance(POLL_MS * 2);
  assert.ok(h.polls.length >= 3, 'continua buscando a cada 4 s');
  assert.ok(h.messages.length >= 3, 'estados entregues à tela');
  await h.advance(20_000);
  h.openLast();
  const before = h.polls.length;
  await h.advance(POLL_MS * 3);
  assert.equal(h.polls.length, before, 'com WebSocket aberto o HTTP para');
});

test('TV: link desativado encerra pelo WebSocket (4410) e pelo HTTP (403 display_link_*), sem reconectar', async () => {
  const ws = harness();
  connectRoomSocket('wss://x/ws', ws.listener, {}, ws.deps);
  const s = ws.openLast();
  s.onclose?.({ code: LINK_REVOKED_CLOSE });
  await ws.advance(60_000);
  assert.equal(ws.revoked, 1);
  assert.equal(ws.sockets.length, 1, 'não tenta de novo');

  const http = harness({ pollStatus: 403, pollBody: { code: 'display_link_disabled' } });
  connectRoomSocket('wss://x/ws', http.listener, { pollUrl: '/state' }, http.deps);
  for (let i = 0; i < 3; i++) {
    http.failLast();
    await http.advance(20_000);
  }
  assert.equal(http.revoked, 1);
  const count = http.sockets.length;
  await http.advance(120_000);
  assert.equal(http.sockets.length, count, 'depois de revogado não abre mais conexões');
});

test('Coach (sem pollUrl): nunca faz polling, só reconecta', async () => {
  const h = harness();
  connectRoomSocket('wss://x/ws', h.listener, {}, h.deps);
  for (let i = 0; i < 5; i++) {
    h.failLast();
    await h.advance(20_000);
  }
  assert.equal(h.polls.length, 0);
  assert.ok(h.sockets.length >= 5);
});

test('TV: tentativa presa em "conectando" (sem erro nem close) é descartada em 12 s e refeita', async () => {
  const h = harness();
  connectRoomSocket('wss://x/ws', h.listener, {}, h.deps);
  assert.equal(h.sockets.length, 1);
  await h.advance(CONNECT_TIMEOUT_MS - 2_000);
  assert.equal(h.sockets.length, 1, 'antes do limite espera');
  await h.advance(WATCHDOG_TICK_MS + 2_000);
  assert.equal(h.sockets[0].closedWith, 4000, 'tentativa presa encerrada');
  await h.advance(2_000);
  assert.equal(h.sockets.length, 2, 'nova tentativa aberta');
  h.openLast();
  assert.equal(h.statuses[h.statuses.length - 1], 'online');
});

test('TV: com o plano B trazendo o estado, a tela fica "online" mesmo com o WebSocket falhando', async () => {
  const h = harness();
  connectRoomSocket('wss://x/ws', h.listener, { pollUrl: '/state' }, h.deps);
  h.failLast();
  await h.advance(1_000);
  h.failLast();
  await h.advance(10);
  assert.equal(h.statuses[h.statuses.length - 1], 'online', 'estado chegou por HTTP');
  const from = h.statuses.length;
  for (let i = 0; i < 4; i++) {
    h.failLast();
    await h.advance(POLL_MS);
  }
  assert.ok(!h.statuses.slice(from).includes('reconnecting'), 'sem "Reconectando" enquanto o HTTP responde');
});

test('TV: tela acordou sem conexão aberta → reconecta na hora, sem esperar o backoff', async () => {
  const h = harness();
  let wake: (() => void) | null = null;
  connectRoomSocket('wss://x/ws', h.listener, {}, { ...h.deps, onVisible: (cb) => { wake = cb; return () => undefined; } });
  h.openLast();
  for (let i = 0; i < 4; i++) {
    h.failLast();
    await h.advance(5_000);
  }
  h.failLast();
  const count = h.sockets.length;
  wake!();
  assert.equal(h.sockets.length, count + 1, 'abriu nova tentativa imediatamente');
});
