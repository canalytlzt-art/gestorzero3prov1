/**
 * Destaque do maior e do menor valor em gráficos de colunas.
 * Só destaca quando há pelo menos dois valores diferentes; empates no topo ou na base destacam todos os empatados.
 */
export type ChartExtremes = { maxKeys: Set<string>; minKeys: Set<string>; max: number | null; min: number | null };

export function findChartExtremes<T>(rows: readonly T[], keyOf: (row: T) => string, valueOf: (row: T) => number | null | undefined): ChartExtremes {
  const valued = rows
    .map((row) => ({ key: keyOf(row), value: valueOf(row) }))
    .filter((item): item is { key: string; value: number } => item.value != null && Number.isFinite(item.value));
  if (valued.length < 2) return { maxKeys: new Set(), minKeys: new Set(), max: null, min: null };
  const max = Math.max(...valued.map((item) => item.value));
  const min = Math.min(...valued.map((item) => item.value));
  if (max === min) return { maxKeys: new Set(), minKeys: new Set(), max, min };
  return {
    maxKeys: new Set(valued.filter((item) => item.value === max).map((item) => item.key)),
    minKeys: new Set(valued.filter((item) => item.value === min).map((item) => item.key)),
    max,
    min,
  };
}

export const HIGHLIGHT_COLORS = {
  best: '#04bedf',
  worst: '#8455ea',
} as const;

export function extremeTone(extremes: ChartExtremes, key: string): 'best' | 'worst' | null {
  if (extremes.maxKeys.has(key)) return 'best';
  if (extremes.minKeys.has(key)) return 'worst';
  return null;
}

/** Valor em reais compacto para rótulos de coluna (centavos inteiros na entrada). */
export function compactCents(cents: number) {
  const reais = cents / 100;
  const abs = Math.abs(reais);
  const sign = reais < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return `${sign}R$ ${abs.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}
