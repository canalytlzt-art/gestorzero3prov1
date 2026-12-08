import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Campaign, applyClock, campaignAllowedNow, campaignInputSchema, campaignQueue, campaignStatus, campaignWindow, compileTimeline, extractYoutubeId, initialClock, isFreeMoment, playKey, plannedEndMs, position, programContentSchema } from "./index";

const camp = (id: string, over: Partial<Campaign> = {}): Campaign => ({
  id, title: id, kind: "image", imageDataUrl: "data:image/png;base64,AAAA", imageWidth: 1920, imageHeight: 1080, youtubeId: null,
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
