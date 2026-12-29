import { type Campaign, type CampaignLogEvent, campaignInputSchema, extractTiktokId, playKey } from "@workspace/timer-engine";
import type { z } from "zod";
import type { WorkerEnv } from "../types";

/**
 * Campanhas de imagem/vídeo na TV (D1). Vídeo do TikTok ou do Instagram fica gravado com
 * kind = 'youtube' (restrição antiga da tabela) e a plataforma em video_platform (migration 0022).
 */
type Row = {
  id: string; title: string; kind: "image" | "youtube"; video_platform: "tiktok" | "instagram" | null; video_id: string | null; video_url: string | null; image_data: string | null; image_width: number | null; image_height: number | null;
  youtube_id: string | null; rooms_json: string; show_date: string; start_time: string; end_time: string; duration_sec: number | null;
  during_workout: number; cancelled_at: string | null; created_by_name: string | null; created_at: string; updated_at: string; revision: number;
};
const map = (r: Row, withImage = true): Campaign => ({
  id: r.id, title: r.title, kind: r.video_platform ?? r.kind, videoId: r.video_platform ? r.video_id : null, videoUrl: r.video_url, imageDataUrl: withImage ? r.image_data : null, imageWidth: r.image_width, imageHeight: r.image_height,
  youtubeId: r.youtube_id, rooms: JSON.parse(r.rooms_json || "[]"), date: r.show_date, startTime: r.start_time, endTime: r.end_time,
  durationSec: r.duration_sec, duringWorkout: r.during_workout === 1, cancelledAt: r.cancelled_at, createdByName: r.created_by_name,
  createdAt: r.created_at, updatedAt: r.updated_at, revision: r.revision,
});
const nowIso = () => new Date().toISOString();

/** Verifica a assinatura binária da imagem (não confia só no tipo declarado). */
export function imageMagicOk(dataUrl: string): boolean {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return false;
  let head: string;
  try {
    head = atob(dataUrl.slice(comma + 1, comma + 1 + 24));
  } catch {
    return false;
  }
  const b = (i: number) => head.charCodeAt(i);
  if (dataUrl.startsWith("data:image/png;")) return b(0) === 0x89 && head.slice(1, 4) === "PNG";
  if (dataUrl.startsWith("data:image/jpeg;")) return b(0) === 0xff && b(1) === 0xd8;
  if (dataUrl.startsWith("data:image/webp;")) return head.slice(0, 4) === "RIFF" && head.slice(8, 12) === "WEBP";
  return false;
}

export async function listCampaigns(env: WorkerEnv, from: string, to: string, withImage = false): Promise<Campaign[]> {
  const { results = [] } = await env.DB.prepare(
    `SELECT ${withImage ? "*" : "id, title, kind, video_platform, video_id, video_url, NULL AS image_data, image_width, image_height, youtube_id, rooms_json, show_date, start_time, end_time, duration_sec, during_workout, cancelled_at, created_by_name, created_at, updated_at, revision"} FROM timer_tv_campaigns WHERE show_date BETWEEN ? AND ? ORDER BY show_date, start_time, created_at`,
  ).bind(from, to).all<Row>();
  return results.map((r) => map(r, withImage));
}

export async function getCampaign(env: WorkerEnv, id: string): Promise<Campaign | null> {
  const row = await env.DB.prepare("SELECT * FROM timer_tv_campaigns WHERE id = ?").bind(id).first<Row>();
  return row ? map(row) : null;
}

type Input = z.infer<typeof campaignInputSchema>;

/** Colunas de vídeo por link: kind gravado, plataforma, ID e link (só o que vale para o tipo). */
function videoColumns(input: Input): [Row["kind"], Row["video_platform"], string | null, string | null] {
  if (input.kind === "tiktok" || input.kind === "instagram") return ["youtube", input.kind, input.videoId, input.videoUrl];
  return [input.kind, null, null, input.kind === "youtube" ? input.videoUrl : null];
}

export async function createCampaign(env: WorkerEnv, input: Input, actor: { id: string; name: string | null }): Promise<Campaign> {
  const id = crypto.randomUUID();
  const ts = nowIso();
  const [kind, platform, videoId, videoUrl] = videoColumns(input);
  await env.DB.prepare(
    `INSERT INTO timer_tv_campaigns (id, title, kind, video_platform, video_id, video_url, image_data, image_width, image_height, youtube_id, rooms_json, show_date, start_time, end_time, duration_sec, during_workout, created_by, created_by_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, input.title, kind, platform, videoId, videoUrl, input.kind === "image" ? input.imageDataUrl : null, input.imageWidth, input.imageHeight, input.kind === "youtube" ? input.youtubeId : null,
    JSON.stringify(input.rooms), input.date, input.startTime, input.endTime, input.durationSec, input.duringWorkout ? 1 : 0, actor.id, actor.name, ts, ts).run();
  return (await getCampaign(env, id))!;
}

/** Edição com revisão (sem sobrescrita silenciosa). Retorna null em conflito. */
export async function updateCampaign(env: WorkerEnv, id: string, expectedRevision: number, input: Input): Promise<Campaign | null> {
  const [kind, platform, videoId, videoUrl] = videoColumns(input);
  const res = await env.DB.prepare(
    `UPDATE timer_tv_campaigns SET title = ?, kind = ?, video_platform = ?, video_id = ?, video_url = ?, image_data = ?, image_width = ?, image_height = ?, youtube_id = ?, rooms_json = ?, show_date = ?, start_time = ?, end_time = ?, duration_sec = ?, during_workout = ?, updated_at = ?, revision = revision + 1
     WHERE id = ? AND revision = ? AND cancelled_at IS NULL`,
  ).bind(input.title, kind, platform, videoId, videoUrl, input.kind === "image" ? input.imageDataUrl : null, input.imageWidth, input.imageHeight, input.kind === "youtube" ? input.youtubeId : null,
    JSON.stringify(input.rooms), input.date, input.startTime, input.endTime, input.durationSec, input.duringWorkout ? 1 : 0, nowIso(), id, expectedRevision).run();
  return res.meta?.changes ? getCampaign(env, id) : null;
}

export async function cancelCampaign(env: WorkerEnv, id: string): Promise<Campaign | null> {
  const ts = nowIso();
  await env.DB.prepare("UPDATE timer_tv_campaigns SET cancelled_at = COALESCE(cancelled_at, ?), updated_at = ?, revision = revision + 1 WHERE id = ?").bind(ts, ts, id).run();
  return getCampaign(env, id);
}

export async function logCampaign(env: WorkerEnv, entry: { campaignId: string; roomId: string; deviceId: string | null; event: CampaignLogEvent; detail?: string | null }): Promise<void> {
  await env.DB.prepare("INSERT INTO timer_tv_campaign_log (id, campaign_id, room_id, device_id, play_key, event, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), entry.campaignId, entry.roomId, entry.deviceId, playKey(entry.campaignId, entry.roomId), entry.event, entry.detail?.slice(0, 300) ?? null, nowIso()).run();
}

/** Exibições já iniciadas na sala (não repetir após reconexão). */
export async function playedKeys(env: WorkerEnv, roomId: string, campaignIds: string[]): Promise<string[]> {
  if (!campaignIds.length) return [];
  const { results = [] } = await env.DB.prepare(
    `SELECT DISTINCT play_key FROM timer_tv_campaign_log WHERE room_id = ? AND event = 'start' AND campaign_id IN (${campaignIds.map(() => "?").join(",")})`,
  ).bind(roomId, ...campaignIds).all<{ play_key: string }>();
  return results.map((r) => r.play_key);
}

export async function campaignLog(env: WorkerEnv, campaignId: string) {
  const { results = [] } = await env.DB.prepare("SELECT room_id, device_id, event, detail, created_at FROM timer_tv_campaign_log WHERE campaign_id = ? ORDER BY created_at DESC LIMIT 200")
    .bind(campaignId).all<{ room_id: string; device_id: string | null; event: string; detail: string | null; created_at: string }>();
  return results.map((r) => ({ roomId: r.room_id, deviceId: r.device_id, event: r.event, detail: r.detail, createdAt: r.created_at }));
}

/**
 * Link curto do TikTok (vm./vt.tiktok.com, tiktok.com/t/…) → ID do vídeo, seguindo os
 * redirecionamentos só dentro de tiktok.com (nunca busca outro endereço) e sem ler o corpo.
 */
export async function resolveTiktokShortLink(link: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  let current = link.trim();
  if (!/^https?:\/\//i.test(current)) current = `https://${current}`;
  for (let hop = 0; hop < 5; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      return null;
    }
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !/(^|\.)tiktok\.com$/i.test(u.hostname)) return null;
    const id = extractTiktokId(u.toString());
    if (id) return id;
    let res: Response;
    try {
      res = await fetcher(u.toString(), { method: "GET", redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; Zero3Timer/1.0)" }, signal: AbortSignal.timeout(6000) });
    } catch {
      return null;
    }
    try { await res.body?.cancel(); } catch { /* sem corpo */ }
    const loc = res.headers.get("location");
    if (!loc) return null;
    current = new URL(loc, u).toString();
  }
  return null;
}
