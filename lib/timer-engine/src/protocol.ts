import { z } from "zod";
import { commandEnvelopeSchema, type CommandResult, type RoomState } from "./room";

/** Mensagens cliente → servidor (WebSocket ou fallback HTTP). */
export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), clientId: z.string().min(4).max(64), audioCapable: z.boolean().default(false) }),
  z.object({ type: z.literal("ping"), t0: z.number() }),
  z.object({ type: z.literal("command"), envelope: commandEnvelopeSchema }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

/** Mensagens servidor → cliente. O estado é sempre enviado completo (nunca deltas). */
export type ServerMessage =
  | { type: "state"; room: RoomState; serverNow: number }
  | { type: "pong"; t0: number; serverNow: number }
  | { type: "ack"; commandId: string; result: CommandResult; version: number }
  | { type: "presence"; controllers: number; displays: number }
  | { type: "error"; code: string; message: string };

/** Mensagem curta de heartbeat respondida automaticamente pelo runtime (sem acordar o DO). */
export const HEARTBEAT_REQUEST = "z3:hb";
export const HEARTBEAT_RESPONSE = "z3:hb:ok";

export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const value = JSON.parse(raw) as ServerMessage;
    return value && typeof value === "object" && "type" in value ? value : null;
  } catch {
    return null;
  }
}

/**
 * Estimador de diferença de relógio (estilo NTP).
 * offset = serverNow - (t0 + t1)/2, usando a amostra de menor RTT entre as recentes.
 * Tempo do servidor estimado = relógio local + offset.
 */
export class ClockOffsetEstimator {
  private samples: Array<{ rtt: number; offset: number }> = [];
  constructor(private readonly maxSamples = 8) {}

  addSample(t0: number, serverNow: number, t1: number): void {
    const rtt = Math.max(0, t1 - t0);
    const offset = serverNow - (t0 + t1) / 2;
    this.samples.push({ rtt, offset });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  /** Recebe o serverNow de uma mensagem de estado sem RTT conhecido (amostra fraca). */
  addWeak(serverNow: number, localNow: number): void {
    if (this.samples.length === 0) this.samples.push({ rtt: 10_000, offset: serverNow - localNow });
  }

  get ready(): boolean {
    return this.samples.length > 0;
  }

  get offset(): number {
    if (this.samples.length === 0) return 0;
    let best = this.samples[0];
    for (const sample of this.samples) if (sample.rtt < best.rtt) best = sample;
    return best.offset;
  }

  get bestRtt(): number | null {
    if (this.samples.length === 0) return null;
    return Math.min(...this.samples.map((sample) => sample.rtt));
  }

  /** Descarta amostras (ex.: após suspensão do dispositivo ou mudança do relógio do sistema). */
  reset(): void {
    this.samples = [];
  }
}

/** Política de reconexão com backoff exponencial e jitter. */
export function reconnectDelayMs(attempt: number, random = Math.random): number {
  const base = Math.min(15_000, 500 * 2 ** Math.min(attempt, 5));
  return Math.round(base / 2 + random() * (base / 2));
}
