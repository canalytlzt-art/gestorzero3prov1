import { addDays, isValidDate, TIME_RE } from "./schedule";
import type { SlotLike } from "./grade";

/**
 * Recorrência em grupo (Gestão de professores, 29/12/2026): os horários criados juntos no
 * "Gerenciar grade" têm o mesmo `seriesId`. Editar a recorrência muda o grupo inteiro de uma vez
 * (professor, aula, duração, vagas, data final, horários adicionados ou retirados), sempre a partir
 * de uma data: aulas anteriores, realizadas e o histórico ficam como estão.
 */
export interface SeriesSlot extends SlotLike {
  capacity?: number | null;
  seriesId?: string | null;
}

/** Chave do grupo: o `seriesId` ou, para horários antigos sem série, o próprio id. */
export const seriesKeyOf = (s: Pick<SeriesSlot, "id" | "seriesId">) => s.seriesId ?? s.id;

/** Horário com aula a partir de `from` (ativo e sem ter terminado antes). */
export const slotRunsFrom = (s: SeriesSlot, from: string) => s.active && (!s.endDate || s.endDate >= from);

export interface SeriesUpdate {
  /** A partir de quando vale (aulas antes disso não mudam). */
  from: string;
  coachId?: string | null;
  title?: string;
  durationMin?: number;
  capacity?: number | null;
  /** Nova data final do grupo (null = sem fim). Ausente = mantém a de cada horário. */
  endDate?: string | null;
  /** Estado desejado do grupo: dia da semana × horário. Vazio = encerra a recorrência. */
  slots: Array<{ weekday: number; startTime: string }>;
}

export interface SeriesPlan {
  errors: string[];
  /** Registros completos para gravar (atualizados no lugar ou encerrados). */
  updates: SeriesSlot[];
  /** Horários novos (inclui a continuação de um horário dividido na data). */
  inserts: SeriesSlot[];
  summary: { kept: number; changed: number; added: number; removed: number };
}

const keyOf = (weekday: number, time: string) => `${weekday}|${time}`;
const overlaps = (a: SeriesSlot, b: { startDate?: string | null; endDate?: string | null }) =>
  (a.startDate ?? "0000-00-00") <= (b.endDate ?? "9999-12-31") && (b.startDate ?? "0000-00-00") <= (a.endDate ?? "9999-12-31");

/** Planeja a edição de uma recorrência em grupo (função pura; quem grava é o Worker ou a demo). */
export function planSeriesUpdate(all: SeriesSlot[], seriesKey: string, input: SeriesUpdate, today: string, newId: () => string): SeriesPlan {
  const errors: string[] = [];
  const empty: SeriesPlan = { errors, updates: [], inserts: [], summary: { kept: 0, changed: 0, added: 0, removed: 0 } };
  if (!isValidDate(input.from)) errors.push("Data de início inválida.");
  const from = input.from < today ? today : input.from;
  const current = all.filter((s) => seriesKeyOf(s) === seriesKey && slotRunsFrom(s, from));
  if (!current.length) errors.push("Recorrência não encontrada ou já encerrada.");
  if (input.endDate && (!isValidDate(input.endDate) || input.endDate < from)) errors.push("A data final precisa ser igual ou depois do início da alteração.");
  if (input.title !== undefined && !input.title.trim()) errors.push("Informe a modalidade da aula.");
  if (input.durationMin !== undefined && !(input.durationMin >= 5 && input.durationMin <= 240)) errors.push("Duração entre 5 e 240 minutos.");
  const wanted = new Map<string, { weekday: number; startTime: string }>();
  for (const s of input.slots) {
    if (!(s.weekday >= 0 && s.weekday <= 6) || !TIME_RE.test(s.startTime)) errors.push(`Horário inválido: ${s.startTime}.`);
    else wanted.set(keyOf(s.weekday, s.startTime), s);
  }
  if (errors.length) return empty;

  const base = current[0];
  const fields = {
    title: input.title?.trim() ?? undefined,
    durationMin: input.durationMin,
    capacity: input.capacity,
    defaultCoachId: input.coachId,
  };
  const apply = (s: SeriesSlot): SeriesSlot => ({
    ...s,
    ...(fields.title !== undefined ? { title: fields.title } : {}),
    ...(fields.durationMin !== undefined ? { durationMin: fields.durationMin } : {}),
    ...(fields.capacity !== undefined ? { capacity: fields.capacity } : {}),
    ...(fields.defaultCoachId !== undefined ? { defaultCoachId: fields.defaultCoachId } : {}),
    ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
    seriesId: seriesKey,
  });
  const sameContent = (a: SeriesSlot, b: SeriesSlot) =>
    a.title === b.title && a.durationMin === b.durationMin && (a.capacity ?? null) === (b.capacity ?? null) && a.defaultCoachId === b.defaultCoachId;

  const updates: SeriesSlot[] = [];
  const inserts: SeriesSlot[] = [];
  const summary = { kept: 0, changed: 0, added: 0, removed: 0 };
  const existing = new Set<string>();
  for (const s of current) {
    const key = keyOf(s.weekday, s.startTime);
    existing.add(key);
    const startsBefore = !!s.startDate ? s.startDate < from : true;
    if (!wanted.has(key)) {
      updates.push(startsBefore ? { ...s, endDate: addDays(from, -1), seriesId: seriesKey } : { ...s, active: false, seriesId: seriesKey });
      summary.removed += 1;
      continue;
    }
    const next = apply(s);
    if (sameContent(next, s) && (next.endDate ?? null) === (s.endDate ?? null)) {
      if (s.seriesId !== seriesKey) updates.push(next);
      summary.kept += 1;
      continue;
    }
    summary.changed += 1;
    if (!sameContent(next, s) && startsBefore) {
      // Divide na data: o trecho anterior termina na véspera (histórico intacto); a continuação já vem alterada.
      updates.push({ ...s, endDate: addDays(from, -1), seriesId: seriesKey });
      inserts.push({ ...next, id: newId(), startDate: from });
    } else {
      updates.push(next);
    }
  }
  const template = apply(base);
  const startDate = base.startDate && base.startDate > from ? base.startDate : from;
  for (const [key, w] of wanted) {
    if (existing.has(key)) continue;
    inserts.push({ ...template, id: newId(), weekday: w.weekday, startTime: w.startTime, startDate, endDate: input.endDate !== undefined ? input.endDate : base.endDate ?? null, active: true });
    summary.added += 1;
  }
  // Sala ocupada por outro horário (fora do grupo) no mesmo dia/hora e período.
  const others = all.filter((s) => seriesKeyOf(s) !== seriesKey && s.active);
  for (const s of inserts) {
    const clash = others.find((o) => o.roomId === s.roomId && o.weekday === s.weekday && o.startTime === s.startTime && overlaps(o, s) && slotRunsFrom(o, from));
    if (clash) errors.push(`Sala já ocupada: ${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][s.weekday]} ${s.startTime} (${clash.title}).`);
  }
  if (errors.length) return { ...empty, errors };
  return { errors, updates, inserts, summary };
}
