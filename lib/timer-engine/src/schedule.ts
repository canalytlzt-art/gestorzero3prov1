/**
 * Datas civis e horários em America/Sao_Paulo.
 * Datas de negócio são strings YYYY-MM-DD (nunca Date com fuso implícito).
 */
export const TIMEZONE = "America/Sao_Paulo";

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export interface ZonedParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  weekday: number; // 0=domingo
  minutes: number; // minutos desde 00:00
}

export function zonedParts(ms: number): ZonedParts {
  const parts = Object.fromEntries(partsFormatter.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  return { date, time: `${String(hour).padStart(2, "0")}:${parts.minute}`, weekday: weekdayOf(date), minutes: hour * 60 + minute };
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Segunda-feira da semana (semana iniciando na segunda). */
export function weekStart(date: string): string {
  const wd = weekdayOf(date);
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function monthGrid(year: number, month1: number): string[] {
  const first = `${year}-${String(month1).padStart(2, "0")}-01`;
  const start = weekStart(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export const WEEKDAY_LABELS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
export const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

/**
 * Programação visível publicamente: publicada e com divulgação já liberada.
 * publishAt é ISO UTC (ou null = imediata).
 */
export function isProgramVisible(program: { status: string; publishAt: string | null }, nowMs: number): boolean {
  if (program.status !== "published") return false;
  if (!program.publishAt) return true;
  const at = Date.parse(program.publishAt);
  return Number.isFinite(at) && at <= nowMs;
}

export interface ClassLike {
  id: string;
  date: string;
  startTime: string;
  durationMin: number;
  status: string;
}

/**
 * Escolhe a aula pertinente para a tela de espera da TV:
 * a aula em andamento (pelo horário) ou a próxima do dia. Nunca troca uma sessão ativa:
 * quem decide isso é a sala (sessão carregada tem prioridade sobre esta sugestão).
 */
export function pickRelevantClass<T extends ClassLike>(classes: T[], nowMs: number): { current: T | null; next: T | null } {
  const now = zonedParts(nowMs);
  const today = classes
    .filter((c) => c.date === now.date && c.status !== "cancelled")
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  let current: T | null = null;
  let next: T | null = null;
  for (const c of today) {
    const start = timeToMinutes(c.startTime);
    const end = start + c.durationMin;
    if (now.minutes >= start - 10 && now.minutes < end) current ??= c;
    else if (start > now.minutes && !next) next = c;
  }
  if (current && next === current) next = null;
  return { current, next };
}
