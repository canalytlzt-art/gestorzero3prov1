import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AvatarNotice,
  applyClock,
  avatarNoticeInputSchema,
  avatarQueue,
  castErrors,
  compileTimeline,
  deliveryKey,
  displayStatus,
  duoPreset,
  initialClock,
  isCriticalCountdown,
  normalizeCast,
  occurrencesBetween,
  position,
  programContentSchema,
  resolveFrame,
  sanitizeNoticeText,
  windowOf,
} from "./index";

const at = (date: string, hhmm: string, ss = "00") => Date.parse(`${date}T${hhmm}:${ss}-03:00`);
const notice = (id: string, over: Partial<AvatarNotice> = {}): AvatarNotice => ({
  ...avatarNoticeInputSchema.parse({ title: id, text: `Texto ${id}`, startDate: "2026-12-09", time: "10:00" }),
  id, status: "scheduled", revision: 1, createdByName: null, createdAt: `2026-12-01T00:00:00Z`, updatedAt: "", ...over,
});
const base = { roomId: "sala-1", deviceId: "tv-1", target: "tv-1", pos: null, displayed: new Set<string>() };

describe("Avatares — catálogo e elenco", () => {
  it("aviso sem elenco vira Gabriel (sem migração destrutiva)", () => {
    const n = avatarNoticeInputSchema.parse({ title: "t", text: "x", startDate: "2026-12-09", time: "10:00" });
    assert.equal(n.castMode, "gabriel");
    assert.deepEqual(n.cast.map((c) => c.avatarId), ["gabriel-lorenzetti"]);
    assert.deepEqual(normalizeCast({}).cast.map((c) => c.avatarId), ["gabriel-lorenzetti"]);
  });

  it("dupla exige as duas pessoas, sem IDs repetidos nem slots colidindo", () => {
    const g = { avatarId: "gabriel-lorenzetti" as const, outfit: "tee" as const, pose: "stand" as const, gestureId: "wave" as const, slot: "left" as const };
    assert.deepEqual(castErrors("duo", duoPreset("side_by_side")), []);
    assert.ok(castErrors("duo", [g, { ...g }]).length > 0, "ID repetido");
    assert.ok(castErrors("duo", [g, { ...g, avatarId: "guilherme-caixalto" }]).some((e) => e.includes("mesma posição")));
    assert.ok(castErrors("guilherme", [g]).length > 0, "modo Guilherme não aceita Gabriel");
    for (const p of ["side_by_side", "stand_and_seated", "look_and_reply", "celebrate_together"] as const) assert.deepEqual(castErrors("duo", duoPreset(p)), [], p);
  });

  it("combinação indisponível cai para o neutro do MESMO avatar e figurino; nunca troca de pessoa", () => {
    const exact = resolveFrame("guilherme-caixalto", "tee", "stand", "point_side");
    assert.equal(exact.exact, true);
    assert.match(exact.frame!.file, /^guilherme-caixalto\/tee-stand-point-side/);
    const seatedTee = resolveFrame("guilherme-caixalto", "tee", "seated", "point_down_seat");
    assert.equal(seatedTee.exact, false);
    assert.match(seatedTee.frame!.file, /^guilherme-caixalto\/tee-stand-alert/);
    const hoodieWave = resolveFrame("gabriel-lorenzetti", "hoodie", "stand", "wave");
    assert.match(hoodieWave.frame!.file, /^gabriel-lorenzetti\/hoodie-seated-idle/);
    const nod = resolveFrame("guilherme-caixalto", "tee", "stand", "nod");
    assert.match(nod.frame!.file, /tee-stand-alert/);
  });

  it("texto é limitado a 85 caracteres e sanitizado (renderizado como texto)", () => {
    assert.equal(avatarNoticeInputSchema.safeParse({ title: "t", text: "x".repeat(86), startDate: "2026-12-09", time: "10:00" }).success, false);
    assert.equal(sanitizeNoticeText("  <b>Oi</b>‮\n  turma  "), "<b>Oi</b> turma");
  });
});

describe("Avatares — agenda, janela e fila", () => {
  it("recorrência semanal em horário de Brasília, com data final", () => {
    const n = notice("w", { repeat: "weekly", weekdays: [1, 3], endDate: "2026-12-16", time: "06:55" }); // seg e qua
    const occ = occurrencesBetween(n, at("2026-12-07", "00:00"), at("2026-12-20", "23:59"));
    assert.deepEqual(occ.map((o) => o.occurrenceKey), ["2026-12-09T06:55", "2026-12-14T06:55", "2026-12-16T06:55"], "começa em 09/12 (quarta)");
    assert.equal(occ[0].startMs, Date.parse("2026-12-09T09:55:00Z"), "06:55 BRT = 09:55 UTC");
    assert.deepEqual(occurrencesBetween({ ...n, status: "paused" }, at("2026-12-07", "00:00"), at("2026-12-20", "23:59")), []);
  });

  it("status do painel: programado → ativo → encerrado", () => {
    const n = notice("s");
    assert.equal(displayStatus(n, at("2026-12-09", "09:59")), "scheduled");
    assert.equal(displayStatus(n, at("2026-12-09", "10:05")), "active");
    assert.equal(displayStatus(n, at("2026-12-09", "10:11")), "ended");
    assert.equal(displayStatus({ ...n, status: "draft" }, at("2026-12-09", "10:05")), "draft");
  });

  it("fila: prioridade, horário e id; deduplica por aviso+ocorrência+destino; descarta expirados", () => {
    const list = [notice("b"), notice("a"), notice("alta", { priority: 3, time: "10:01" })];
    const now = at("2026-12-09", "10:02");
    const q = avatarQueue(list, [], { ...base, nowMs: now });
    assert.deepEqual(q.map((i) => i.notice.id), ["alta", "a", "b"]);
    const shown = new Set([deliveryKey("alta", "2026-12-09T10:01", "tv-1")]);
    assert.deepEqual(avatarQueue(list, [], { ...base, nowMs: now, displayed: shown }).map((i) => i.notice.id), ["a", "b"]);
    // reload/reconexão em outra TV da mesma sala: destino próprio, exibe lá também
    assert.equal(avatarQueue(list, [], { ...base, target: "tv-2", deviceId: "tv-2", nowMs: now, displayed: shown }).length, 3);
    assert.deepEqual(avatarQueue(list, [], { ...base, nowMs: at("2026-12-09", "10:12") }), [], "expirado");
  });

  it("destino: a sala (TVs abertas pelo link da sala); TV antiga gravada no aviso é ignorada", () => {
    const n = notice("d", { rooms: ["sala-1"], devices: ["tv-9"] });
    const now = at("2026-12-09", "10:00", "30");
    assert.equal(avatarQueue([n], [], { ...base, nowMs: now }).length, 1);
    assert.equal(avatarQueue([n], [], { ...base, deviceId: "link:abc", target: "link:abc", nowMs: now }).length, 1);
    assert.equal(avatarQueue([n], [], { ...base, roomId: "sala-2", deviceId: "link:abc", target: "link:abc", nowMs: now }).length, 0);
  });

  it("envio imediato: ocorrência própria (replay), vale para rascunho e respeita o destino conferido", () => {
    const n = notice("r", { status: "draft" });
    const now = at("2026-12-09", "15:00");
    const manual = { noticeId: "r", occurrenceKey: "now-1", startMs: now - 1000, expiresMs: now + 60_000, priority: 2, target: { rooms: ["sala-1"], devices: [] } };
    assert.equal(avatarQueue([n], [manual], { ...base, nowMs: now }).length, 1);
    assert.equal(avatarQueue([n], [manual], { ...base, roomId: "sala-2", nowMs: now }).length, 0);
    const replay = { ...manual, occurrenceKey: "now-2" };
    const shown = new Set([deliveryKey("r", "now-1", "tv-1")]);
    assert.deepEqual(avatarQueue([n], [manual, replay], { ...base, nowMs: now, displayed: shown }).map((i) => i.occurrence.occurrenceKey), ["now-2"]);
  });

  it("janela pela fase da aula e adiamento na contagem crítica (cronômetro não é tocado)", () => {
    const content = programContentSchema.parse({ defaultPrepSec: 0, blocks: [{ id: "w", category: "wod", timer: { format: "amrap", durationSec: 600 } }] });
    const segs = compileTimeline(content);
    const clock = applyClock(segs, initialClock(), { action: "start" }, at("2026-12-09", "10:00")).state;
    const during = position(segs, clock, at("2026-12-09", "10:02"));
    const last5s = position(segs, clock, at("2026-12-09", "10:09", "55"));
    assert.equal(windowOf(null), "free");
    assert.equal(windowOf(during), "during");
    assert.equal(isCriticalCountdown(during), false);
    assert.equal(isCriticalCountdown(last5s), true);
    const comum = notice("c", { windows: ["during"] });
    const alta = notice("h", { windows: ["during"], priority: 3 });
    const now = at("2026-12-09", "10:09", "55");
    assert.deepEqual(avatarQueue([comum, alta], [], { ...base, pos: last5s, nowMs: now }).map((i) => i.notice.id), ["h"]);
    assert.deepEqual(avatarQueue([notice("f")], [], { ...base, pos: during, nowMs: at("2026-12-09", "10:02") }), [], "Tela Livre não aparece durante a aula");
    assert.equal(clock.status, "running");
  });
});
