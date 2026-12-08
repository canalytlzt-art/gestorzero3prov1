/**
 * V1.6 — presença e ocupação por ocorrência de aula (regra única para Coach, Gestor e briefing PDF).
 * Presença NUNCA é presumida pela capacidade: null = "não informado", 0 = "zero presentes".
 */

export type AttendanceState = "not_informed" | "no_capacity" | "ok" | "over";

export interface AttendanceSummary {
  state: AttendanceState;
  present: number | null;
  capacity: number | null;
  /** Ocupação em % com 1 casa (null sem presença ou sem capacidade). */
  pct: number | null;
  over: boolean;
  /** Texto pronto: "15 presentes · 18 vagas · 83,3% de ocupação". */
  text: string;
}

const pctText = (pct: number) => `${pct.toFixed(1).replace(".", ",")}%`;

export function occupancyPct(present: number, capacity: number): number {
  return Math.round((present / capacity) * 1000) / 10;
}

export function attendanceSummary(present: number | null | undefined, capacity: number | null | undefined): AttendanceSummary {
  const p = present ?? null;
  const c = capacity && capacity > 0 ? capacity : null;
  if (p === null) {
    return { state: "not_informed", present: null, capacity: c, pct: null, over: false, text: c ? `Presença não informada · ${c} vagas` : "Presença não informada" };
  }
  const label = `${p} ${p === 1 ? "presente" : "presentes"}`;
  if (c === null) return { state: "no_capacity", present: p, capacity: null, pct: null, over: false, text: `${label} · capacidade não informada` };
  const pct = occupancyPct(p, c);
  const over = p > c;
  return { state: over ? "over" : "ok", present: p, capacity: c, pct, over, text: `${label} · ${c} vagas · ${pctText(pct)} de ocupação${over ? " (acima da capacidade)" : ""}` };
}

export interface ConsolidatedInput {
  present: number | null | undefined;
  capacity: number | null | undefined;
  status: string;
}

export interface ConsolidatedOccupancy {
  /** Σ presentes / Σ capacidade das aulas elegíveis. */
  pct: number | null;
  present: number;
  capacity: number;
  included: number;
  total: number;
  /** Fora do cálculo: canceladas, sem presença informada ou sem capacidade. */
  excluded: { cancelled: number; notInformed: number; noCapacity: number };
  text: string;
}

/** Ocupação consolidada: Σ presentes ÷ Σ capacidade, só aulas não canceladas com presença e capacidade. */
export function consolidatedOccupancy(items: ConsolidatedInput[]): ConsolidatedOccupancy {
  let present = 0;
  let capacity = 0;
  let included = 0;
  const excluded = { cancelled: 0, notInformed: 0, noCapacity: 0 };
  for (const it of items) {
    if (it.status === "cancelled") { excluded.cancelled++; continue; }
    if (it.present === null || it.present === undefined) { excluded.notInformed++; continue; }
    if (!it.capacity || it.capacity <= 0) { excluded.noCapacity++; continue; }
    present += it.present;
    capacity += it.capacity;
    included++;
  }
  const pct = capacity > 0 ? occupancyPct(present, capacity) : null;
  const text = pct === null
    ? `Ocupação consolidada indisponível (nenhuma aula com presença e capacidade informadas de ${items.length})`
    : `${present} presentes · ${capacity} vagas · ${pctText(pct)} — ${included} de ${items.length} aula(s) incluída(s)`;
  return { pct, present, capacity, included, total: items.length, excluded, text };
}
