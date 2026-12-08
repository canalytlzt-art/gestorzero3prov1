import { addDays, isValidDate, timeToMinutes, weekdayOf, zonedParts, TIME_RE } from "./schedule";

/**
 * Grade recorrente de aulas (Gestão de Professores → Gerenciar grade).
 * A grade oficial é a mesma do calendário (timer_class_slots): esta função apenas
 * planeja e valida uma criação em lote antes de confirmar.
 */
export interface GradeConfig {
  memberId: string | null;
  title: string;
  roomId: string;
  startDate: string;
  /** null = repete sem data final (a prévia conta as próximas 12 semanas). */
  endDate: string | null;
  weekdays: number[];
  times: string[];
  durationMin: number;
  capacity?: number | null;
}

export interface SlotLike {
  id: string;
  roomId: string;
  weekday: number;
  startTime: string;
  durationMin: number;
  title: string;
  defaultCoachId: string | null;
  active: boolean;
  startDate?: string | null;
  endDate?: string | null;
}

export interface AbsenceLike {
  memberId: string;
  startDate: string;
  endDate: string;
  substituteMemberId?: string | null;
}

export interface GradePlan {
  errors: string[];
  /** Datas do período que caem nos dias da semana escolhidos. */
  days: string[];
  /** Total de aulas previstas (dias × horários, descontando duplicadas). */
  classCount: number;
  /** Horários recorrentes (dia da semana × hora) que serão criados. */
  newSlots: Array<{ weekday: number; startTime: string }>;
  /** Já cadastrados com a mesma sala/dia/horário no período (não serão duplicados). */
  duplicates: Array<{ weekday: number; startTime: string; slotId: string }>;
  /** Sobreposição de horário na mesma sala, ou coach em duas aulas ao mesmo tempo. */
  conflicts: Array<{ weekday: number; startTime: string; slotId: string; reason: "sala" | "coach" }>;
  /** Dias em que o professor está de férias/afastado (aulas suspensas ou com substituto). */
  suspendedDays: string[];
  /** Feriados configurados dentro do período. */
  holidayDays: string[];
}

export const MAX_GRADE_DAYS = 400;
/** Horizonte da prévia de uma repetição sem data final. */
export const OPEN_GRADE_PREVIEW_DAYS = 7 * 12;

const periodsOverlap = (aStart: string | null | undefined, aEnd: string | null | undefined, bStart: string, bEnd: string) =>
  (aStart ?? "0000-00-00") <= bEnd && (aEnd ?? "9999-12-31") >= bStart;

const timesOverlap = (aStart: string, aDur: number, bStart: string, bDur: number) => {
  const a = timeToMinutes(aStart);
  const b = timeToMinutes(bStart);
  return a < b + bDur && b < a + aDur;
};

export function slotActiveOn(slot: Pick<SlotLike, "active" | "weekday" | "startDate" | "endDate">, date: string): boolean {
  if (!slot.active || slot.weekday !== weekdayOf(date)) return false;
  if (slot.startDate && date < slot.startDate) return false;
  if (slot.endDate && date > slot.endDate) return false;
  return true;
}

export function planGrade(
  config: GradeConfig,
  context: { slots: SlotLike[]; absences?: AbsenceLike[]; holidays?: string[] },
): GradePlan {
  const errors: string[] = [];
  const times = [...new Set(config.times)].sort();
  const weekdays = [...new Set(config.weekdays)].sort();
  if (!isValidDate(config.startDate) || (config.endDate !== null && !isValidDate(config.endDate))) errors.push("Período inválido.");
  else if (config.endDate !== null && config.endDate < config.startDate) errors.push("A data final é anterior à inicial.");
  if (!weekdays.length) errors.push("Selecione ao menos um dia da semana.");
  if (!times.length) errors.push("Selecione ao menos um horário.");
  if (times.some((t) => !TIME_RE.test(t))) errors.push("Há horário em formato inválido (use HH:MM).");
  if (!config.title.trim()) errors.push("Informe a modalidade/nome da aula.");
  if (!config.roomId) errors.push("Selecione a sala.");
  if (!Number.isInteger(config.durationMin) || config.durationMin < 5 || config.durationMin > 240) errors.push("Duração deve estar entre 5 e 240 minutos.");
  const empty: GradePlan = { errors, days: [], classCount: 0, newSlots: [], duplicates: [], conflicts: [], suspendedDays: [], holidayDays: [] };
  if (errors.length) return empty;

  const until = config.endDate ?? addDays(config.startDate, OPEN_GRADE_PREVIEW_DAYS - 1);
  const periodEnd = config.endDate ?? "9999-12-31";
  const days: string[] = [];
  for (let d = config.startDate; d <= until; d = addDays(d, 1)) {
    if (days.length > MAX_GRADE_DAYS * 7) break;
    if (weekdays.includes(weekdayOf(d))) days.push(d);
  }
  if (days.length > MAX_GRADE_DAYS) return { ...empty, errors: [`Período muito longo (máx. ${MAX_GRADE_DAYS} dias com aula).`] };

  const newSlots: GradePlan["newSlots"] = [];
  const duplicates: GradePlan["duplicates"] = [];
  const conflicts: GradePlan["conflicts"] = [];
  for (const weekday of weekdays) {
    for (const startTime of times) {
      const overlapping = context.slots.filter((s) => s.active && s.weekday === weekday && periodsOverlap(s.startDate, s.endDate, config.startDate, periodEnd));
      const duplicate = overlapping.find((s) => s.roomId === config.roomId && s.startTime === startTime);
      if (duplicate) {
        duplicates.push({ weekday, startTime, slotId: duplicate.id });
        continue;
      }
      for (const s of overlapping) {
        if (!timesOverlap(s.startTime, s.durationMin, startTime, config.durationMin)) continue;
        if (s.roomId === config.roomId) conflicts.push({ weekday, startTime, slotId: s.id, reason: "sala" });
        else if (config.memberId && s.defaultCoachId === config.memberId) conflicts.push({ weekday, startTime, slotId: s.id, reason: "coach" });
      }
      newSlots.push({ weekday, startTime });
    }
  }
  const perWeekday = new Map<number, number>();
  for (const slot of newSlots) perWeekday.set(slot.weekday, (perWeekday.get(slot.weekday) ?? 0) + 1);
  const classCount = days.reduce((sum, d) => sum + (perWeekday.get(weekdayOf(d)) ?? 0), 0);
  const absences = (context.absences ?? []).filter((a) => a.memberId === config.memberId);
  const suspendedDays = config.memberId ? days.filter((d) => absences.some((a) => d >= a.startDate && d <= a.endDate)) : [];
  const holidayDays = days.filter((d) => (context.holidays ?? []).includes(d));
  return { errors: [], days, classCount, newSlots, duplicates, conflicts, suspendedDays, holidayDays };
}

/** Coach efetivo de uma aula em uma data (férias com substituto / suspensão). */
export function coachOnDate(
  coachId: string | null,
  date: string,
  absences: AbsenceLike[],
): { coachId: string | null; substituted: boolean; suspended: boolean } {
  if (!coachId) return { coachId, substituted: false, suspended: false };
  const absence = absences.find((a) => a.memberId === coachId && date >= a.startDate && date <= a.endDate);
  if (!absence) return { coachId, substituted: false, suspended: false };
  if (absence.substituteMemberId) return { coachId: absence.substituteMemberId, substituted: true, suspended: false };
  return { coachId, substituted: false, suspended: true };
}

// ---------------------------------------------------------------- conflitos e totais do mês (V1.5)

export interface ScheduledLike {
  key: string;
  date: string;
  startTime: string;
  durationMin: number;
  roomId: string;
  coachId: string | null;
  status: string;
}

export interface ClassConflict {
  date: string;
  reason: "sala" | "professor";
  keys: [string, string];
}

/** Sobreposições no mesmo dia: duas aulas na mesma sala, ou o mesmo professor em duas aulas. */
export function findClassConflicts(classes: ScheduledLike[]): ClassConflict[] {
  const out: ClassConflict[] = [];
  const active = classes.filter((c) => c.status !== "cancelled");
  const byDate = new Map<string, ScheduledLike[]>();
  for (const c of active) byDate.set(c.date, [...(byDate.get(c.date) ?? []), c]);
  for (const [date, list] of byDate) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!timesOverlap(a.startTime, a.durationMin, b.startTime, b.durationMin)) continue;
        if (a.roomId === b.roomId) out.push({ date, reason: "sala", keys: [a.key, b.key] });
        if (a.coachId && a.coachId === b.coachId) out.push({ date, reason: "professor", keys: [a.key, b.key] });
      }
    }
  }
  return out;
}

export interface MonthTotals<T> {
  done: T[];
  remaining: T[];
  live: T[];
}

/**
 * Totais do mês (America/Sao_Paulo): canceladas ficam de fora; remarcadas contam só na nova data
 * (a original vem oculta/cancelada). Realizada = encerrada no Timer ou com horário já terminado;
 * em andamento = sessão ao vivo ou dentro do horário agora; restante = ainda por começar.
 */
export function monthTotals<T extends Omit<ScheduledLike, "key" | "roomId" | "coachId">>(classes: T[], month: string, nowMs: number): MonthTotals<T> {
  const now = zonedParts(nowMs);
  const totals: MonthTotals<T> = { done: [], remaining: [], live: [] };
  for (const c of classes) {
    if (!c.date.startsWith(month) || c.status === "cancelled") continue;
    if (c.status === "done") { totals.done.push(c); continue; }
    if (c.status === "live") { totals.live.push(c); continue; }
    const start = timeToMinutes(c.startTime);
    const end = start + c.durationMin;
    if (c.date < now.date || (c.date === now.date && now.minutes >= end)) totals.done.push(c);
    else if (c.date === now.date && now.minutes >= start) totals.live.push(c);
    else totals.remaining.push(c);
  }
  const order = (a: T, b: T) => (a.date + a.startTime).localeCompare(b.date + b.startTime);
  totals.done.sort(order);
  totals.remaining.sort(order);
  totals.live.sort(order);
  return totals;
}
