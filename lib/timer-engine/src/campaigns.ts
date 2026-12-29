import { z } from "zod";
import type { ClockPosition } from "./clock";
import { DATE_RE, TIME_RE } from "./schedule";

/**
 * Campanhas na TV (imagem ou vídeo do YouTube, TikTok ou Reels do Instagram) com janela em horário de Brasília.
 * Função pura do relógio + registro de exibições: todas as TVs da sala calculam a mesma fila,
 * e uma exibição já iniciada não se repete após reconexão.
 */

export const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
/** ID numérico do post do TikTok (aparece em tiktok.com/@perfil/video/<id>). */
export const TIKTOK_ID_RE = /^\d{8,25}$/;
/** Código do post/Reel do Instagram (instagram.com/reel/<código>). */
export const INSTAGRAM_CODE_RE = /^[A-Za-z0-9_-]{5,40}$/;
export const CAMPAIGN_KINDS = ["image", "youtube", "tiktok", "instagram"] as const;
export type CampaignKind = (typeof CAMPAIGN_KINDS)[number];
export const CAMPAIGN_KIND_LABELS: Record<CampaignKind, string> = { image: "Imagem", youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" };
/** Durações rápidas do formulário (segundos); "personalizado" vai de 3 s a 6 h. */
export const CAMPAIGN_DURATION_PRESETS = [5, 10, 15, 20] as const;
export const MAX_CAMPAIGN_DURATION_SEC = 6 * 60 * 60;
export const MAX_CAMPAIGN_IMAGE_CHARS = 1_400_000; // ~1 MB em base64
export const CAMPAIGN_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const campaignInputSchema = z
  .object({
    title: z.string().trim().min(1, "Informe o título.").max(80),
    kind: z.enum(CAMPAIGN_KINDS),
    imageDataUrl: z.string().max(MAX_CAMPAIGN_IMAGE_CHARS).nullable().default(null),
    imageWidth: z.number().int().min(1).max(8192).nullable().default(null),
    imageHeight: z.number().int().min(1).max(8192).nullable().default(null),
    youtubeId: z.string().regex(YOUTUBE_ID_RE).nullable().default(null),
    /** TikTok: ID numérico do post. Instagram: código do Reel/post. */
    videoId: z.string().max(64).nullable().default(null),
    /** Link original colado (referência no Gestor; a TV usa só o ID). */
    videoUrl: z.string().max(300).nullable().default(null),
    /** Salas/TVs de destino; vazio = todas. */
    rooms: z.array(z.string().min(1).max(64)).max(20).default([]),
    date: z.string().regex(DATE_RE),
    startTime: z.string().regex(TIME_RE),
    endTime: z.string().regex(TIME_RE),
    /**
     * Segundos na tela (5, 10, 15, 20 ou personalizado até 6 h; sempre limitado pela janela).
     * null = até o fim do vídeo (YouTube e TikTok). Vídeo mais curto que a duração repete.
     */
    durationSec: z.number().int().min(3, "Mínimo de 3 segundos.").max(MAX_CAMPAIGN_DURATION_SEC, "Máximo de 6 horas.").nullable().default(null),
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
    if (c.kind === "tiktok" && !(c.videoId && TIKTOK_ID_RE.test(c.videoId))) ctx.addIssue({ code: "custom", path: ["videoId"], message: "Link do TikTok inválido (use o link do vídeo)." });
    if (c.kind === "instagram") {
      if (!(c.videoId && INSTAGRAM_CODE_RE.test(c.videoId))) ctx.addIssue({ code: "custom", path: ["videoId"], message: "Link do Instagram inválido (use o link do Reel ou do post)." });
      if (!c.durationSec) ctx.addIssue({ code: "custom", path: ["durationSec"], message: "Escolha por quanto tempo o Reel fica na tela." });
    }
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

/** Partes de um link por expressão regular (o motor roda sem DOM). */
function linkParts(input: string): { host: string; path: string; query: string } | null {
  const m = input.trim().match(/^(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})(\/[^?#\s]*)?(\?[^#\s]*)?/i);
  if (!m) return null;
  return { host: m[1].toLowerCase().replace(/^(?:www|m|mobile)\./, ""), path: m[2] ?? "", query: m[3] ?? "" };
}

/** ID do TikTok em links completos (perfil/video/ID, player, embed, v/ID.html). Link curto → null (o servidor resolve). */
export function extractTiktokId(input: string): string | null {
  const text = input.trim();
  if (TIKTOK_ID_RE.test(text)) return text;
  const p = linkParts(text);
  if (!p || !/(^|\.)tiktok\.com$/.test(p.host)) return null;
  const id = p.path.match(/\/video\/(\d+)/)?.[1] ?? p.path.match(/^\/(?:player\/v1|embed(?:\/v2)?|v)\/(\d+)/)?.[1] ?? p.query.match(/[?&](?:item_id|share_item_id)=(\d+)/)?.[1] ?? null;
  return id && TIKTOK_ID_RE.test(id) ? id : null;
}

/** Link curto do TikTok (vm./vt.tiktok.com/…, tiktok.com/t/…): precisa seguir o redirecionamento no servidor. */
export function isTiktokShortLink(input: string): boolean {
  const p = linkParts(input);
  if (!p) return false;
  return p.host === "vm.tiktok.com" || p.host === "vt.tiktok.com" || (p.host === "tiktok.com" && /^\/t\/[A-Za-z0-9]+/.test(p.path));
}

/** Código do Reel/post do Instagram (reel, reels, p, tv). */
export function extractInstagramCode(input: string): string | null {
  const p = linkParts(input);
  if (!p || !/(^|\.)instagram\.com$/.test(p.host)) return null;
  const code = p.path.match(/^\/(?:[A-Za-z0-9._]+\/)?(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/)?.[1] ?? null;
  return code && INSTAGRAM_CODE_RE.test(code) ? code : null;
}

export type DetectedVideo =
  | { kind: "youtube" | "tiktok" | "instagram"; id: string; short?: false }
  | { kind: "tiktok"; id: null; short: true };

/** Reconhece o link colado: YouTube, TikTok (inclusive link curto, a resolver) ou Instagram. */
export function detectVideoLink(input: string): DetectedVideo | null {
  const yt = extractYoutubeId(input);
  if (yt && !TIKTOK_ID_RE.test(input.trim())) return { kind: "youtube", id: yt };
  const tt = extractTiktokId(input);
  if (tt && !/^\d+$/.test(input.trim())) return { kind: "tiktok", id: tt };
  if (isTiktokShortLink(input)) return { kind: "tiktok", id: null, short: true };
  const ig = extractInstagramCode(input);
  if (ig) return { kind: "instagram", id: ig };
  return null;
}

/** Endereço do player oficial do TikTok na TV: toca sozinho, sem controles nem recomendações. */
export function tiktokPlayerUrl(id: string, loop: boolean): string {
  const flags = { autoplay: 1, loop: loop ? 1 : 0, controls: 0, progress_bar: 0, play_button: 0, volume_control: 0, fullscreen_button: 0, timestamp: 0, music_info: 0, description: 0, rel: 0, native_context_menu: 0, closed_caption: 0 };
  return `https://www.tiktok.com/player/v1/${id}?${Object.entries(flags).map(([k, v]) => `${k}=${v}`).join("&")}`;
}

/** Endereço do embed oficial do Instagram (o Instagram não permite iniciar o vídeo sozinho fora do app). */
export function instagramEmbedUrl(code: string): string {
  return `https://www.instagram.com/reel/${code}/embed/`;
}

/** "15 s", "1 min 30 s", "2 h" — texto curto da duração no Gestor. */
export function formatCampaignDuration(sec: number | null): string {
  if (sec === null) return "até o fim do vídeo";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : "", s || (!h && !m) ? `${s} s` : ""].filter(Boolean).join(" ");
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

/** Fim planejado da exibição iniciada em `startedMs` (vídeo "até o fim": janela; o fim real vem do player). */
export function plannedEndMs(c: Campaign, startedMs: number): number {
  const w = campaignWindow(c);
  if (c.kind === "image" || c.kind === "instagram" || c.durationSec) return Math.min(w.endMs, startedMs + (c.durationSec ?? 15) * 1000);
  return w.endMs;
}

export const CAMPAIGN_LOG_EVENTS = ["start", "end", "cut_by_window", "cancelled", "error", "autoplay_muted", "autoplay_blocked", "test"] as const;
export type CampaignLogEvent = (typeof CAMPAIGN_LOG_EVENTS)[number];
