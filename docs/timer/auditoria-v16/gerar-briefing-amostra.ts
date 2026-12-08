/** Gera um briefing de amostra com dados FICTÍCIOS (sem banco) — evidência da seção 5. */
import { writeFileSync } from "node:fs";
import { programContentSchema } from "../../../lib/timer-engine/src/index";
import { type BriefingClassInput, buildBriefingData, renderBriefingPdf } from "../../../lib/timer-engine/src/briefing-pdf";

const fran = programContentSchema.parse({ blocks: [
  { id: "a", category: "aquecimento", name: "Mobilidade de ombro", description: "3 rounds: 10 PVC pass-through, 10 scap pull-up", timer: { format: "countdown", durationSec: 480 } },
  { id: "w", category: "wod", name: "Fran", description: "21-15-9\nThruster 43/29 kg\nPull-up", timer: { format: "for_time", capSec: 600 }, variants: { rx: "43/29 kg", scaled: "30/20 kg, ring row", beginner: "" } },
] });
const lpo = programContentSchema.parse({ blocks: [{ id: "t", category: "tecnica", name: "Snatch", description: "EMOM 10 — 2 power snatch @ 70%", timer: { format: "emom", intervalSec: 60, intervals: 10 } }] });
const base = { durationMin: 60, title: "CrossFit", substituted: false, enrolledCount: null, checkinCount: null, overrideByName: null, overrideAt: null, override: null, notes: [] as BriefingClassInput["notes"] };
const classes: BriefingClassInput[] = [];
const rooms = ["Box Principal", "Sala 2", "Bela Vista"];
const coaches = ["Coach A", "Coach B", "Coach C", "Coach D"];
for (let h = 6; h <= 21; h++) {
  for (const room of rooms) {
    const t = `${String(h).padStart(2, "0")}:00`;
    const isLpo = room === "Sala 2";
    classes.push({
      ...base, id: `${room}-${h}`, startTime: t, roomName: room, coachName: coaches[(h + room.length) % 4], status: h < 11 ? "done" : h === 11 ? "live" : h === 15 ? "cancelled" : "scheduled",
      capacity: room === "Bela Vista" && h === 20 ? null : isLpo ? 12 : 18,
      presentCount: h === 7 && room === "Box Principal" ? 0 : h < 11 ? (h * 3 + room.length) % 19 : null,
      programId: isLpo ? "lpo" : "main", programTitle: isLpo ? "LPO Técnica" : "Treino Força e Ação", programKind: isLpo ? "alternative" : "main", programStatus: "published",
      explicitLink: isLpo || h % 2 === 0, content: isLpo ? lpo : fran,
      notes: h === 6 && room === "Box Principal" ? [
        { kind: "tecnica", authorName: "Coach A", createdAt: "2026-12-08T09:20:00Z", text: "Aluno novo com restrição no ombro: ring row no lugar de pull-up." },
        { kind: "operacional", authorName: "Coach A", createdAt: "2026-12-08T09:25:00Z", text: "Ar-condicionado desligado; avisar manutenção." },
      ] : [],
    });
  }
}
const data = buildBriefingData({ date: "2026-12-08", generatedAtMs: Date.parse("2026-12-08T14:00:00Z"), generatedBy: "Gestor (demo)", alternatives: 1, classes });
const bytes = renderBriefingPdf(data);
const out = process.argv[2] ?? "briefing-amostra.pdf";
writeFileSync(out, bytes);
console.log(JSON.stringify({ out, bytes: bytes.length, sheets: data.sheets.length, classes: data.classes.length }));
