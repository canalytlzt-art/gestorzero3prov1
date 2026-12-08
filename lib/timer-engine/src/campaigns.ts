import { z } from "zod";
import type { ClockPosition } from "./clock";
import { DATE_RE, TIME_RE } from "./schedule";

/**
 * V1.6 — Campanhas na TV (imagem ou vídeo do YouTube) com janela em horário de Brasília.
 * Função pura do relógio + registro de exibições: todas as TVs da sala calculam a mesma fila,
 * e uma exibição já iniciada não se repete após reconexão.
 */

export const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
export const MAX_CAMPAIGN_IMAGE_CHARS = 1_400_000; // ~1 MB em base64
export const CAMPAIGN_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const campaignInputSchema = z
  .object({
    title: z.string().trim().min(1, "Informe o título.").max(80),
    kind: z.enum(["image", "youtube"]),
    imageDataUrl: z.string().max(MAX_CAMPAIGN_IMAGE_CHARS).nullable().default(null),
    imageWidth: z.number().int().min(1).max(8192).nullable().default(null),
    imageHeight: z.number().int().min(1).max(8192).nullable().default(null),
    youtubeId: z.string().regex(YOUTUBE_ID_RE).nullable().default(null),
    /** Salas/TVs de destino; vazio = todas. */
    rooms: z.array(z.string().min(1).max(64)).max(20).default([]),
    date: z.string().regex(DATE_RE),
    startTime: z.string().regex(TIME_RE),
    endTime: z.string().regex(TIME_RE),
    /** Imagem: segundos na tela. Vídeo: null = até o fim do vídeo (limitado pela janela). */
    durationSec: z.number().int().min(3).max(1800).nullable().default(null),
    /** Exibir no horário mesmo durante o treino (o cronômetro continua visível e contando). */
    duringWorkout: z.boolean().default(false),
  })
  .superRefine((c, ctx) => {
    if (c.endTime <= c.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "O horário final precisa ser depois do inicial." });
    if (c.kind === "image") {
      if (!c.imageDataUrl) ctx.addIssue({ code: "custom", path: ["imageDataUrl"], message: "Envie a imagem." });
      else if (!CAMPAIGN_IMAGE_TYPES.some((t) => c.imageDataUrl!.startsWith(`data:${t};base64,`))) ctx.addIssue({ code: "custom", path: ["imageDataUrl"], message: "Use JPG, PNG ou WebP." });
      if (!c.durationSec) ctx.addIssue({ code: "custom", path: ["durationSec"], message: "Informe por quantos segundos a imagem fica na tela." });
    }
    if (c.kind === "youtube" && !c.youtubeId) ctx.addIssue({ code: "custom", path: ["youtubeId"], message: "Link do YouTube inválido." });
  });
export type CampaignInput = z.input<typeof campaignInputSchema>;

export interface Campaign extends z.infer<typeof campaignInputSchema> {
  id: string;
  cancelledAt: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

/** Extrai o ID de 11 caracteres de links do YouTube (watch, youtu.be, embed, shorts, live) ou do próprio ID. */
export function extractYoutubeId(input: string): string | null {
  const text = input.trim();
  if (YOUTUBE_ID_RE.test(text)) return text;
  // Sem depender de URL (o motor roda sem DOM): host + caminho + query por expressão regular.
  const m = text.match(/^(?:https?:\/\/)?(?:www\.|m\.|music\.)?([a-z0-9.-]+)(\/[^?#]*)?(\?[^#]*)?/i);
  if (!m) return null;
  const host = m[1].toLowerCase();
  const path = m[2] ?? "";
  const query = m[3] ?? "";
  let id: string | null = null;
  if (host === "youtu.be") id = path.slice(1).split("/")[0] || null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = query.match(/[?&]v=([^&]+)/)?.[1] ?? path.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/)?.[1] ?? null;
  }
  return id && YOUTUBE_ID_RE.test(id) ? id : null;
}

/** Brasília não tem horário de verão desde 2019: UTC−3 fixo. */
export function brasiliaToUtcMs(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00-03:00`);
}

export function campaignWindow(c: Pick<Campaign, "date" | "startTime" | "endTime">): { startMs: number; endMs: number } {
  return { startMs: brasiliaToUtcMs(c.date, c.startTime), endMs: brasiliaToUtcMs(c.date, c.endTime) };
}

/** Chave da exibição: uma por campanha e sala (a janela é única no dia). */
export const playKey = (campaignId: string, roomId: string) => `${campaignId}@${roomId}`;

export type CampaignStatus = "cancelada" | "agendada" | "em_exibicao" | "encerrada";
export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = { cancelada: "Cancelada", agendada: "Agendada", em_exibicao: "Na janela", encerrada: "Encerrada" };

export function campaignStatus(c: Campaign, nowMs: number): CampaignStatus {
  if (c.cancelledAt) return "cancelada";
  const w = campaignWindow(c);
  if (nowMs < w.startMs) return "agendada";
  if (nowMs < w.endMs) return "em_exibicao";
  return "encerrada";
}

/**
 * Fila determinística da sala: campanhas não canceladas, na janela, para esta sala, ainda não
 * exibidas. Ordem: início da janela, criação, id. Campanhas sobrepostas tocam em sequência.
 */
export function campaignQueue(campaigns: Campaign[], roomId: string, nowMs: number, played: ReadonlySet<string>): Campaign[] {
  return campaigns
    .filter((c) => {
      if (c.cancelledAt) return false;
      if (c.rooms.length && !c.rooms.includes(roomId)) return false;
      const w = campaignWindow(c);
      return nowMs >= w.startMs && nowMs < w.endMs && !played.has(playKey(c.id, roomId));
    })
    .sort((a, b) => campaignWindow(a).startMs - campaignWindow(b).startMs || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/**
 * Momento livre para campanha: sem sessão, aguardando, finalizada, cancelada ou etapa livre
 * (sem cronômetro). Durante o treino só com "Exibir no horário mesmo durante treino".
 */
export function isFreeMoment(pos: ClockPosition | null): boolean {
  if (!pos || !pos.segment) return true;
  if (pos.phase === "waiting" || pos.phase === "finished" || pos.phase === "cancelled") return true;
  return pos.segment.format === "none" && pos.segment.kind !== "prep";
}

export function campaignAllowedNow(c: Pick<Campaign, "duringWorkout">, pos: ClockPosition | null): boolean {
  return c.duringWorkout || isFreeMoment(pos);
}

/** Fim planejado da exibição iniciada em `startedMs` (vídeo: janela; o fim real vem do player). */
export function plannedEndMs(c: Campaign, startedMs: number): number {
  const w = campaignWindow(c);
  if (c.kind === "image" || c.durationSec) return Math.min(w.endMs, startedMs + (c.durationSec ?? 15) * 1000);
  return w.endMs;
}

export const CAMPAIGN_LOG_EVENTS = ["start", "end", "cut_by_window", "cancelled", "error", "autoplay_muted", "autoplay_blocked", "test"] as const;
export type CampaignLogEvent = (typeof CAMPAIGN_LOG_EVENTS)[number];
