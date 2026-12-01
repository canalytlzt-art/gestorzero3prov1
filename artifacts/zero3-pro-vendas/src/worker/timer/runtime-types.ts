/**
 * Tipos mínimos do runtime de Durable Objects/WebSocket usados pelo Timer.
 * O projeto não depende de @cloudflare/workers-types; declaramos só o necessário.
 */
export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

export interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export interface HibernatableWebSocket extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

type WebSocketPairCtor = new () => { 0: WebSocket; 1: WebSocket };
type AutoResponseCtor = new (request: string, response: string) => unknown;

export function createWebSocketPair(): [WebSocket, WebSocket] {
  const Ctor = (globalThis as unknown as { WebSocketPair?: WebSocketPairCtor }).WebSocketPair;
  if (!Ctor) throw Object.assign(new Error("WebSocket indisponível neste runtime."), { status: 501 });
  const pair = new Ctor();
  return [pair[0], pair[1]];
}

export function autoResponsePair(request: string, response: string): unknown | null {
  const Ctor = (globalThis as unknown as { WebSocketRequestResponsePair?: AutoResponseCtor }).WebSocketRequestResponsePair;
  return Ctor ? new Ctor(request, response) : null;
}

/** Response 101 com WebSocket (campo específico do runtime Workers). */
export function upgradeResponse(client: WebSocket): Response {
  return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
}
