import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CAMPAIGN_DURATION_PRESETS, detectVideoLink, extractInstagramCode, extractTiktokId, formatCampaignDuration, isTiktokShortLink, instagramEmbedUrl, tiktokPlayerUrl } from "./index";
import { type Campaign, applyClock, campaignAllowedNow, campaignInputSchema, campaignQueue, campaignStatus, campaignWindow, compileTimeline, extractYoutubeId, initialClock, isFreeMoment, playKey, plannedEndMs, position, programContentSchema } from "./index";

const camp = (id: string, over: Partial<Campaign> = {}): Campaign => ({
  id, title: id, kind: "image", imageDataUrl: "data:image/png;base64,AAAA", imageWidth: 1920, imageHeight: 1080, youtubeId: null, videoId: null, videoUrl: null,
  rooms: [], date: "2026-12-09", startTime: "10:00", endTime: "10:30", durationSec: 15, duringWorkout: false,
  cancelledAt: null, createdByName: null, createdAt: `2026-12-01T00:00:0${id.length}Z`, updatedAt: "", revision: 1, ...over,
});
const at = (hhmm: string) => Date.parse(`2026-12-09T${hhmm}:00-03:00`);

describe("V1.6 — campanhas na TV", () => {
  it("extrai o ID do YouTube de vários formatos e recusa links inválidos", () => {
    for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "https://youtu.be/dQw4w9WgXcQ?si=x", "youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ", "https://m.youtube.com/live/dQw4w9WgXcQ", "dQw4w9WgXcQ"]) {
      assert.equal(extractYoutubeId(url), "dQw4w9WgXcQ", url);
    }
    assert.equal(extractYoutubeId("https://vimeo.com/123"), null);
    assert.equal(extractYoutubeId("https://youtube.com/watch?v=curto"), null);
  });

  it("janela em horário de Brasília (UTC−3) e status", () => {
    const c = camp("a");
    assert.equal(new Date(campaignWindow(c).startMs).toISOString(), "2026-12-09T13:00:00.000Z");
    assert.equal(campaignStatus(c, at("09:59")), "agendada");
    assert.equal(campaignStatus(c, at("10:10")), "em_exibicao");
    assert.equal(campaignStatus(c, at("10:30")), "encerrada");
    assert.equal(campaignStatus({ ...c, cancelledAt: "x" }, at("10:10")), "cancelada");
  });

  it("fila determinística: sobrepostas em ordem de início/criação; sala; cancelada sai; exibida não repete", () => {
    const list = [camp("bb", { startTime: "10:05" }), camp("a"), camp("c", { rooms: ["sala2"] }), camp("d", { cancelledAt: "2026-12-09T13:01:00Z" })];
    assert.deepEqual(campaignQueue(list, "bela", at("10:06"), new Set()).map((c) => c.id), ["a", "bb"]);
    assert.deepEqual(campaignQueue(list, "sala2", at("10:06"), new Set()).map((c) => c.id), ["a", "c", "bb"]);
    assert.deepEqual(campaignQueue(list, "bela", at("10:06"), new Set([playKey("a", "bela")])).map((c) => c.id), ["bb"]);
    assert.deepEqual(campaignQueue(list, "bela", at("10:31"), new Set()), []);
  });

  it("imagem de 15 s; vídeo até o fim mas cortado pela janela", () => {
    assert.equal(plannedEndMs(camp("a"), at("10:00")) - at("10:00"), 15_000);
    const video = camp("v", { kind: "youtube", youtubeId: "dQw4w9WgXcQ", durationSec: null, imageDataUrl: null });
    assert.equal(plannedEndMs(video, at("10:29")), at("10:30"));
  });

  it("padrão só em espera/etapa livre; durante AMRAP apenas com a opção explícita", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "w", category: "wod", timer: { format: "amrap", durationSec: 600 } }] });
    const segs = compileTimeline(content);
    const clock = applyClock(segs, initialClock(), { action: "start" }, at("10:00")).state;
    const pos = position(segs, clock, at("10:02"));
    assert.equal(isFreeMoment(null), true);
    assert.equal(isFreeMoment(pos), false);
    assert.equal(campaignAllowedNow({ duringWorkout: false }, pos), false);
    assert.equal(campaignAllowedNow({ duringWorkout: true }, pos), true);
  });

  it("validação: imagem exige arquivo e duração; janela final depois da inicial", () => {
    assert.equal(campaignInputSchema.safeParse({ title: "x", kind: "image", date: "2026-12-09", startTime: "10:00", endTime: "09:00" }).success, false);
    assert.equal(campaignInputSchema.safeParse({ title: "x", kind: "youtube", youtubeId: "dQw4w9WgXcQ", date: "2026-12-09", startTime: "10:00", endTime: "10:30" }).success, true);
    assert.equal(campaignInputSchema.safeParse({ title: "x", kind: "image", imageDataUrl: "data:image/gif;base64,AA", durationSec: 15, date: "2026-12-09", startTime: "10:00", endTime: "10:30" }).success, false);
  });
});

describe("Campanhas com vídeo do TikTok e do Instagram (28/12/2026)", () => {
  const base = { title: "Promo", rooms: [], date: "2026-12-09", startTime: "10:00", endTime: "11:00", duringWorkout: false };

  it("reconhece links do TikTok (vídeo, player, embed, móvel) e o link curto a resolver", () => {
    for (const url of [
      "https://www.tiktok.com/@zero3pro/video/7301234567890123456?is_from_webapp=1",
      "tiktok.com/@zero3.pro/video/7301234567890123456",
      "https://m.tiktok.com/v/7301234567890123456.html",
      "https://www.tiktok.com/player/v1/7301234567890123456",
      "https://www.tiktok.com/embed/v2/7301234567890123456",
    ]) assert.equal(extractTiktokId(url), "7301234567890123456", url);
    assert.equal(extractTiktokId("https://www.tiktok.com/@zero3pro"), null);
    assert.equal(extractTiktokId("https://evil.com/video/7301234567890123456"), null);
    for (const url of ["https://vm.tiktok.com/ZMabc123/", "vt.tiktok.com/ZSxyz789", "https://www.tiktok.com/t/ZT8abcd/"]) assert.ok(isTiktokShortLink(url), url);
    assert.equal(isTiktokShortLink("https://www.tiktok.com/@a/video/7301234567890123456"), false);
  });

  it("reconhece Reels e posts do Instagram, inclusive com perfil no caminho", () => {
    for (const url of ["https://www.instagram.com/reel/C9xYz_AbCdE/?igsh=abc", "instagram.com/reels/C9xYz_AbCdE", "https://www.instagram.com/p/C9xYz_AbCdE/", "https://www.instagram.com/zero3pro/reel/C9xYz_AbCdE/"]) {
      assert.equal(extractInstagramCode(url), "C9xYz_AbCdE", url);
    }
    assert.equal(extractInstagramCode("https://www.instagram.com/zero3pro/"), null);
  });

  it("detecta a plataforma do link colado", () => {
    assert.deepEqual(detectVideoLink("https://youtu.be/dQw4w9WgXcQ"), { kind: "youtube", id: "dQw4w9WgXcQ" });
    assert.deepEqual(detectVideoLink("https://www.tiktok.com/@z/video/7301234567890123456"), { kind: "tiktok", id: "7301234567890123456" });
    assert.deepEqual(detectVideoLink("https://vm.tiktok.com/ZMabc123/"), { kind: "tiktok", id: null, short: true });
    assert.deepEqual(detectVideoLink("https://www.instagram.com/reel/C9xYz_AbCdE/"), { kind: "instagram", id: "C9xYz_AbCdE" });
    assert.equal(detectVideoLink("https://vimeo.com/123456"), null);
    assert.equal(detectVideoLink("qualquer coisa"), null);
  });

  it("player do TikTok toca sozinho sem controles; Instagram usa o embed oficial", () => {
    const u = tiktokPlayerUrl("7301234567890123456", true);
    assert.match(u, /^https:\/\/www\.tiktok\.com\/player\/v1\/7301234567890123456\?/);
    for (const p of ["autoplay=1", "loop=1", "controls=0", "rel=0", "description=0", "music_info=0"]) assert.ok(u.includes(p), p);
    assert.ok(tiktokPlayerUrl("7301234567890123456", false).includes("loop=0"));
    assert.equal(instagramEmbedUrl("C9xYz_AbCdE"), "https://www.instagram.com/reel/C9xYz_AbCdE/embed/");
  });

  it("valida TikTok e Instagram no cadastro; Instagram exige tempo na tela", () => {
    assert.ok(campaignInputSchema.safeParse({ ...base, kind: "tiktok", videoId: "7301234567890123456", durationSec: null }).success);
    assert.ok(!campaignInputSchema.safeParse({ ...base, kind: "tiktok", videoId: "abc" }).success);
    assert.ok(campaignInputSchema.safeParse({ ...base, kind: "instagram", videoId: "C9xYz_AbCdE", durationSec: 20 }).success);
    const noTime = campaignInputSchema.safeParse({ ...base, kind: "instagram", videoId: "C9xYz_AbCdE", durationSec: null });
    assert.ok(!noTime.success);
    assert.match(noTime.error!.issues[0]!.message, /tempo/);
  });

  it("tempo na tela: 5, 10, 15, 20 s ou personalizado de 3 s a 6 h", () => {
    assert.deepEqual([...CAMPAIGN_DURATION_PRESETS], [5, 10, 15, 20]);
    const img = { ...base, kind: "image", imageDataUrl: "data:image/png;base64,AAAA" };
    for (const sec of [3, 5, 60, 3600, 6 * 3600]) assert.ok(campaignInputSchema.safeParse({ ...img, durationSec: sec }).success, String(sec));
    assert.ok(!campaignInputSchema.safeParse({ ...img, durationSec: 2 }).success);
    assert.ok(!campaignInputSchema.safeParse({ ...img, durationSec: 6 * 3600 + 1 }).success);
    assert.equal(formatCampaignDuration(15), "15 s");
    assert.equal(formatCampaignDuration(90), "1 min 30 s");
    assert.equal(formatCampaignDuration(3600), "1 h");
    assert.equal(formatCampaignDuration(5400), "1 h 30 min");
    assert.equal(formatCampaignDuration(null), "até o fim do vídeo");
  });

  it("fim planejado: Instagram e vídeo com tempo definido saem no tempo; sempre limitado pela janela", () => {
    const start = at("10:10");
    assert.equal(plannedEndMs(camp("ig", { kind: "instagram", videoId: "C9xYz_AbCdE", durationSec: 20, endTime: "11:00" }), start), start + 20_000);
    assert.equal(plannedEndMs(camp("tt", { kind: "tiktok", videoId: "7301234567890123456", durationSec: null, endTime: "11:00" }), start), at("11:00"));
    assert.equal(plannedEndMs(camp("tt2", { kind: "tiktok", videoId: "7301234567890123456", durationSec: 3600, endTime: "10:30" }), start), at("10:30"));
  });
});
