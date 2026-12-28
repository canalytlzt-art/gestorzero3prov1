import type { OccupancyRecord } from '@workspace/api-client-react';

/**
 * Plataformas de agregadores detalhadas no check-in (migration 0021).
 * O total de agregadores continua em `aggregatorPresences`; quando há detalhamento, ele é a soma das três.
 */
export const AGGREGATOR_PLATFORMS = [
  { key: 'totalPass', field: 'totalPassPresences', label: 'TotalPass' },
  { key: 'gympass', field: 'gympassPresences', label: 'Gympass' },
  { key: 'classPass', field: 'classPassPresences', label: 'ClassPass' },
] as const;

export type AggregatorPlatformKey = (typeof AGGREGATOR_PLATFORMS)[number]['key'];

type BreakdownRecord = Pick<OccupancyRecord, 'presences' | 'capacity' | 'aggregatorPresences'>
  & Partial<Pick<OccupancyRecord, 'totalPassPresences' | 'gympassPresences' | 'classPassPresences'>>;

export type AggregatorBreakdownTotals = {
  totalPass: number;
  gympass: number;
  classPass: number;
  /** Agregadores informados só pelo total (registros antigos ou ajuste mensal estimado). */
  unspecified: number;
  /** Aulas medidas com as três plataformas detalhadas. */
  detailedClassCount: number;
};

export function hasAggregatorBreakdown(record: BreakdownRecord) {
  return record.aggregatorPresences != null
    && record.totalPassPresences != null
    && record.gympassPresences != null
    && record.classPassPresences != null;
}

export function emptyAggregatorBreakdown(): AggregatorBreakdownTotals {
  return { totalPass: 0, gympass: 0, classPass: 0, unspecified: 0, detailedClassCount: 0 };
}

/** Soma o detalhamento das aulas medidas; agregadores sem detalhe vão para `unspecified`. */
export function sumAggregatorBreakdown(records: readonly BreakdownRecord[]): AggregatorBreakdownTotals {
  const totals = emptyAggregatorBreakdown();
  for (const record of records) {
    if (record.presences === null || record.capacity === null || record.aggregatorPresences == null) continue;
    if (hasAggregatorBreakdown(record)) {
      totals.totalPass += record.totalPassPresences ?? 0;
      totals.gympass += record.gympassPresences ?? 0;
      totals.classPass += record.classPassPresences ?? 0;
      totals.detailedClassCount += 1;
    } else {
      totals.unspecified += record.aggregatorPresences;
    }
  }
  return totals;
}

export type StudentOriginKey = 'house' | AggregatorPlatformKey | 'aggregatorUnspecified' | 'unknown';

export type StudentOriginRow = {
  key: StudentOriginKey;
  label: string;
  presences: number;
  /** Participação no total de presenças medidas (0–100). */
  share: number;
};

export type StudentOrigin = {
  rows: StudentOriginRow[];
  totalPresences: number;
  measuredClassCount: number;
  /** Aulas com o total de agregadores informado. */
  informedClassCount: number;
  detailedClassCount: number;
};

export const STUDENT_ORIGIN_LABELS: Record<StudentOriginKey, string> = {
  house: 'Alunos da casa',
  totalPass: 'TotalPass',
  gympass: 'Gympass',
  classPass: 'ClassPass',
  aggregatorUnspecified: 'Agregador sem detalhe',
  unknown: 'Sem informação de agregador',
};

/**
 * De onde vêm as presenças: casa (presenças − agregadores), cada plataforma, agregadores informados
 * só pelo total e aulas sem dado de agregador (origem desconhecida — nunca contada como casa).
 * São presenças em aulas (check-ins), não pessoas únicas.
 */
export function buildStudentOrigin(records: readonly BreakdownRecord[]): StudentOrigin {
  const measured = records.filter((record) => record.presences !== null && record.capacity !== null);
  const sums: Record<StudentOriginKey, number> = { house: 0, totalPass: 0, gympass: 0, classPass: 0, aggregatorUnspecified: 0, unknown: 0 };
  let informed = 0;
  for (const record of measured) {
    const presences = record.presences ?? 0;
    if (record.aggregatorPresences == null) {
      sums.unknown += presences;
      continue;
    }
    informed += 1;
    sums.house += Math.max(0, presences - record.aggregatorPresences);
  }
  const breakdown = sumAggregatorBreakdown(measured);
  sums.totalPass = breakdown.totalPass;
  sums.gympass = breakdown.gympass;
  sums.classPass = breakdown.classPass;
  sums.aggregatorUnspecified = breakdown.unspecified;
  const totalPresences = measured.reduce((sum, record) => sum + (record.presences ?? 0), 0);
  const order: StudentOriginKey[] = ['house', 'totalPass', 'gympass', 'classPass', 'aggregatorUnspecified', 'unknown'];
  return {
    rows: order
      .map((key) => ({
        key,
        label: STUDENT_ORIGIN_LABELS[key],
        presences: sums[key],
        share: totalPresences > 0 ? (sums[key] / totalPresences) * 100 : 0,
      }))
      .filter((row) => row.presences > 0 || ['house', 'totalPass', 'gympass', 'classPass'].includes(row.key)),
    totalPresences,
    measuredClassCount: measured.length,
    informedClassCount: informed,
    detailedClassCount: breakdown.detailedClassCount,
  };
}

/** Texto curto do detalhamento de uma aula, para listas e relatórios. */
export function describeAggregatorBreakdown(record: BreakdownRecord) {
  if (!hasAggregatorBreakdown(record)) return null;
  return AGGREGATOR_PLATFORMS
    .map((platform) => `${platform.label} ${(record[platform.field] ?? 0).toLocaleString('pt-BR')}`)
    .join(' · ');
}
