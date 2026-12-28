import type { ScoreboardPeriodMode } from './sales-utils';

/**
 * Filtros do Scoreboard lembrados por conta (neste navegador): ao trocar de página e voltar,
 * o período escolhido continua. Volta ao mês atual 3 horas depois da última alteração.
 */
export const SCOREBOARD_FILTER_TTL_MS = 3 * 60 * 60 * 1000;

export interface ScoreboardFilterSnapshot {
  periodMode: ScoreboardPeriodMode;
  selectedMonth: string;
  selectedMonths: string[];
  selectedYear: string;
  selectedQuarter: string;
  filterProduct: string;
  weekdays: number[];
  dateFrom: string;
  dateTo: string;
}

const key = (userId: string) => `zero3:scoreboard-filters:${userId}`;

export function loadScoreboardFilters(userId: string | null | undefined, now = Date.now()): ScoreboardFilterSnapshot | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; filters?: ScoreboardFilterSnapshot };
    if (!parsed.filters || typeof parsed.savedAt !== 'number' || now - parsed.savedAt > SCOREBOARD_FILTER_TTL_MS) {
      localStorage.removeItem(key(userId));
      return null;
    }
    return parsed.filters;
  } catch {
    return null;
  }
}

export function saveScoreboardFilters(userId: string | null | undefined, filters: ScoreboardFilterSnapshot, now = Date.now()): void {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId), JSON.stringify({ savedAt: now, filters }));
  } catch {
    // armazenamento bloqueado: segue sem lembrar
  }
}
