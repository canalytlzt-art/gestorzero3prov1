import { type BriefingClassInput, buildBriefingData, renderBriefingPdf } from "@workspace/timer-engine/briefing";
import type { WorkerEnv } from "../types";
import { dayOverview, effectiveClassContent, getClass, listClassNotes, listPrograms } from "./store";

/**
 * V1.6 — Briefing diário (somente Gestor). Todas as salas da data, com o treino efetivo de cada
 * aula (rascunhos incluídos, sinalizados), presença por ocorrência e observações da equipe.
 */
export async function buildBriefingPdf(env: WorkerEnv, date: string, generatedBy: string, nowMs = Date.now()): Promise<{ bytes: Uint8Array; classes: number; sheets: number }> {
  const [overview, programs] = await Promise.all([dayOverview(env, date, nowMs), listPrograms(env, date, date)]);
  const classes: BriefingClassInput[] = [];
  for (const c of overview.classes) {
    const full = c.id ? await getClass(env, c.id) : null;
    const cls = full ?? { ...c, override: null };
    const eff = await effectiveClassContent(env, cls, { canSeeDrafts: true, publicOnly: false, nowMs });
    const notes = c.id ? await listClassNotes(env, c.id) : [];
    classes.push({
      id: c.id ?? null,
      startTime: c.startTime,
      durationMin: c.durationMin,
      title: c.title,
      roomName: c.roomName,
      coachName: c.coachName,
      substituted: c.substituted,
      status: c.status,
      capacity: c.capacity ?? null,
      enrolledCount: c.enrolledCount ?? null,
      presentCount: c.presentCount ?? null,
      checkinCount: c.checkinCount ?? null,
      overrideByName: c.overrideByName ?? null,
      overrideAt: c.overrideAt ?? null,
      programId: eff.program?.id ?? null,
      programTitle: eff.program?.title ?? null,
      programKind: eff.program?.kind ?? null,
      programStatus: eff.program?.status ?? null,
      explicitLink: !!c.programId,
      override: eff.source === "override" ? eff.content : null,
      content: eff.content,
      notes: notes.map((n) => ({ kind: n.kind, authorName: n.authorName, createdAt: n.createdAt, text: n.text })),
    });
  }
  const data = buildBriefingData({ date, generatedAtMs: nowMs, generatedBy, alternatives: programs.filter((p) => p.kind === "alternative" && p.status !== "archived").length, classes });
  return { bytes: renderBriefingPdf(data), classes: data.classes.length, sheets: data.sheets.length };
}
