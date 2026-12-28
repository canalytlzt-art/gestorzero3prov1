import assert from 'node:assert/strict';
import test from 'node:test';
import type { OccupancyRecord } from '@workspace/api-client-react';
import { buildOccupancyChartAnalytics } from './occupancy-chart-data';
import { compactCents, extremeTone, findChartExtremes } from './chart-highlights';
import { buildOperationInsights } from './operation-dashboard';

function record(
  id: string,
  kind: 'daily' | 'monthly',
  period: string,
  modalityId: string,
  modalityName: string,
  percentage: number,
  className: string | null = null,
  startTime: string | null = null,
): OccupancyRecord {
  const month = kind === 'daily' ? period.slice(0, 7) : period;
  return {
    id,
    kind,
    period,
    month,
    modalityId,
    modalityName,
    percentage,
    reportedPercentage: null,
    presences: null,
    capacity: null,
    startTime,
    endTime: null,
    className,
    notes: null,
    sourceFileHash: null,
    sourceSheet: null,
    sourceCell: null,
    sourceCells: null,
    version: 1,
    createdAt: '2026-10-01T12:00:00.000Z',
    updatedAt: '2026-10-01T12:00:00.000Z',
  };
}

test('daily view uses only daily values and averages independent class scopes', () => {
  const analytics = buildOccupancyChartAnalytics([
    record('m', 'monthly', '2026-10', 'pilates', 'Pilates', 90, 'Noite'),
    record('d1', 'daily', '2026-10-05', 'pilates', 'Pilates', 70, 'Manhã'),
    record('d2', 'daily', '2026-10-05', 'pilates', 'Pilates', 80, 'Noite'),
    record('yoga', 'daily', '2026-10-05', 'yoga', 'Yoga', 40),
  ], {
    viewMode: 'daily',
    fromDate: '2026-10-05',
    toDate: '2026-10-05',
    modalityId: 'pilates',
  });

  assert.equal(analytics.evolution.length, 1);
  assert.equal(analytics.evolution[0].percentage, 75);
  assert.equal(analytics.evolution[0].source, 'average');
  assert.equal(analytics.donut, null);
  assert.equal(analytics.comparison.find((item) => item.modalityId === 'yoga')?.percentage, 40);
});

test('monthly view prefers each class consolidated value and averages daily-only scopes', () => {
  const analytics = buildOccupancyChartAnalytics([
    record('daily-a1', 'daily', '2026-10-01', 'pilates', 'Pilates', 50, 'Manhã'),
    record('daily-a2', 'daily', '2026-10-02', 'pilates', 'Pilates', 70, 'Manhã'),
    record('monthly-a', 'monthly', '2026-10', 'pilates', 'Pilates', 80, 'Manhã'),
    record('daily-b', 'daily', '2026-10-01', 'pilates', 'Pilates', 60, 'Noite'),
  ], {
    viewMode: 'monthly',
    selectedMonths: ['2026-10'],
    modalityId: 'pilates',
  });

  assert.equal(analytics.supportRows.length, 2);
  assert.deepEqual(analytics.supportRows.map((row) => row.percentage), [80, 60]);
  assert.equal(analytics.evolution[0].percentage, 70);
  assert.equal(analytics.evolution[0].source, 'average');
  assert.equal(analytics.donut, null);
});

test('monthly analytics keeps real presences and capacity for the complete dashboard', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('oct-measured', 'monthly', '2026-10', 'pilates', 'Pilates', 50), presences: 12, capacity: 20 },
  ], {
    viewMode: 'monthly',
    selectedMonths: ['2026-10'],
    modalityId: 'pilates',
  });

  assert.deepEqual(
    {
      percentage: analytics.evolution[0]?.percentage,
      presences: analytics.evolution[0]?.presences,
      capacity: analytics.evolution[0]?.capacity,
      source: analytics.evolution[0]?.source,
    },
    { percentage: 60, presences: 12, capacity: 20, source: 'weighted' },
  );
});

test('partial-month interval ignores monthly records and uses only daily entries', () => {
  const analytics = buildOccupancyChartAnalytics([
    record('monthly', 'monthly', '2026-10', 'pilates', 'Pilates', 95),
    record('daily', 'daily', '2026-10-10', 'pilates', 'Pilates', 55),
  ], {
    viewMode: 'monthly',
    fromDate: '2026-10-10',
    toDate: '2026-10-20',
    modalityId: 'pilates',
  });

  assert.equal(analytics.evolution.length, 1);
  assert.equal(analytics.evolution[0].percentage, 55);
  assert.equal(analytics.evolution[0].source, 'reported');
});

test('multi-month indicators average available month results and never fill missing months with zero', () => {
  const analytics = buildOccupancyChartAnalytics([
    record('oct', 'monthly', '2026-10', 'pilates', 'Pilates', 60),
    record('dec', 'monthly', '2026-12', 'pilates', 'Pilates', 80),
  ], {
    viewMode: 'monthly',
    selectedMonths: ['2026-10', '2026-11', '2026-12'],
    modalityId: 'pilates',
  });

  assert.deepEqual(analytics.evolution.map((point) => point.percentage), [60, null, 80]);
  assert.equal(analytics.donut, null);
});

test('daily evolution leaves missing dates null instead of turning them into zero-percent bars', () => {
  const analytics = buildOccupancyChartAnalytics([
    record('d1', 'daily', '2026-10-01', 'pilates', 'Pilates', 50),
    record('d2', 'daily', '2026-10-03', 'pilates', 'Pilates', 70),
  ], {
    viewMode: 'daily',
    selectedMonths: ['2026-10'],
    modalityId: 'pilates',
  });

  assert.equal(analytics.evolution.length, 31);
  assert.equal(analytics.evolution[0].percentage, 50);
  assert.equal(analytics.evolution[1].percentage, null);
  assert.equal(analytics.evolution[2].percentage, 70);
  assert.equal(analytics.evolution.filter((point) => point.percentage !== null).length, 2);
  assert.equal(analytics.donut, null);
});

test('modality comparison keeps independent modalities separate and reports period coverage', () => {
  const analytics = buildOccupancyChartAnalytics([
    record('a1', 'monthly', '2026-09', 'pilates', 'Pilates', 40),
    record('a2', 'monthly', '2026-10', 'pilates', 'Pilates', 80),
    record('b1', 'monthly', '2026-10', 'yoga', 'Yoga', 25),
  ], { viewMode: 'monthly', selectedMonths: ['2026-09', '2026-10'] });

  assert.equal(analytics.comparison.find((item) => item.modalityId === 'pilates')?.percentage, 60);
  assert.equal(analytics.comparison.find((item) => item.modalityId === 'pilates')?.coveredPeriods, 2);
  assert.equal(analytics.comparison.find((item) => item.modalityId === 'yoga')?.percentage, 25);
  assert.equal(analytics.comparison.find((item) => item.modalityId === 'yoga')?.coveredPeriods, 1);
});

test('legacy donut is limited to one observation in one selected modality and period', () => {
  const single = record('single', 'daily', '2026-10-05', 'pilates', 'Pilates', 75);
  const filters = {
    viewMode: 'daily' as const,
    fromDate: '2026-10-05',
    toDate: '2026-10-05',
    modalityId: 'pilates',
  };

  const oneObservation = buildOccupancyChartAnalytics([single], filters);
  assert.equal(oneObservation.donut?.occupied, 75);
  assert.equal(oneObservation.donut?.source, 'reported');

  const sameModalityOtherClass = record('second-class', 'daily', '2026-10-05', 'pilates', 'Pilates', 45, 'Noite');
  assert.equal(buildOccupancyChartAnalytics([single, sameModalityOtherClass], filters).donut, null);

  const otherModality = record('yoga', 'daily', '2026-10-05', 'yoga', 'Yoga', 65);
  assert.equal(buildOccupancyChartAnalytics([single, otherModality], {
    ...filters,
    modalityId: undefined,
  }).donut, null);
});

test('measured classes use weighted totals across dates and keep legacy percentages separate', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('small', 'daily', '2026-10-01', 'crossfit', 'CrossFit', 50), presences: 1, capacity: 2 },
    { ...record('large', 'daily', '2026-10-02', 'crossfit', 'CrossFit', 90), presences: 9, capacity: 10 },
    record('legacy', 'daily', '2026-10-02', 'crossfit', 'CrossFit', 40, 'legado'),
  ], {
    viewMode: 'daily',
    selectedMonths: ['2026-10'],
    modalityId: 'crossfit',
  });

  assert.equal(analytics.supportRows.length, 3);
  assert.equal(analytics.comparison[0].percentage, (10 / 12) * 100);
  assert.equal(analytics.comparison[0].source, 'weighted');
  assert.equal(analytics.donut?.occupied, (10 / 12) * 100);
  assert.equal(analytics.supportRows.find((row) => row.source === 'reported')?.percentage, 40);
  assert.equal(analytics.supportRows.find((row) => row.source === 'weighted')?.presences, 1);
});

test('quarter-like selected month sets aggregate monthly measured records from total presence and capacity', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('jan', 'daily', '2026-01-10', 'crossfit', 'CrossFit', 50), presences: 1, capacity: 2 },
    { ...record('feb', 'daily', '2026-02-10', 'crossfit', 'CrossFit', 90), presences: 9, capacity: 10 },
  ], {
    viewMode: 'monthly',
    selectedMonths: ['2026-01', '2026-02', '2026-03'],
    modalityId: 'crossfit',
  });

  assert.deepEqual(analytics.evolution.map((point) => point.percentage), [50, 90, null]);
  assert.equal(analytics.donut?.occupied, (10 / 12) * 100);
  assert.equal(analytics.donut?.source, 'weighted');
});

test('monthly legacy percentages remain separate from weighted daily classes in the same scope', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('d1', 'daily', '2026-10-01', 'crossfit', 'CrossFit', 50, 'Manhã'), presences: 1, capacity: 2 },
    { ...record('d2', 'daily', '2026-10-02', 'crossfit', 'CrossFit', 90, 'Manhã'), presences: 9, capacity: 10 },
    record('legacy-month', 'monthly', '2026-10', 'crossfit', 'CrossFit', 75, 'Manhã'),
  ], {
    viewMode: 'monthly',
    selectedMonths: ['2026-10'],
    modalityId: 'crossfit',
  });

  assert.equal(analytics.supportRows.length, 2);
  assert.equal(analytics.supportRows.find((row) => row.source === 'reported')?.percentage, 75);
  assert.equal(analytics.evolution[0].percentage, (10 / 12) * 100);
  assert.equal(analytics.evolution[0].source, 'weighted');
});

test('hour and weekday groupings use weighted counts and retain rates above capacity', () => {
  const records = [
    { ...record('mon-06', 'daily', '2026-10-05', 'crossfit', 'CrossFit', 106, 'Manhã', '06:00'), presences: 19, capacity: 18 },
    { ...record('mon-07-small', 'daily', '2026-10-05', 'crossfit', 'CrossFit', 50, 'Manhã', '07:00'), presences: 1, capacity: 2 },
    { ...record('tue-07-large', 'daily', '2026-10-06', 'crossfit', 'CrossFit', 90, 'Manhã', '07:00'), presences: 9, capacity: 10 },
  ];
  const analytics = buildOccupancyChartAnalytics(records, {
    viewMode: 'daily',
    selectedMonths: ['2026-10'],
    modalityId: 'crossfit',
  });

  assert.deepEqual(analytics.byHour.map((item) => item.label), ['06:00', '07:00']);
  assert.equal(analytics.byHour[0].percentage, (19 / 18) * 100);
  assert.equal(analytics.byHour[1].percentage, (10 / 12) * 100);
  const sixAmRow = analytics.supportRows.find((row) => row.startTime === '06:00' && row.source === 'weighted');
  assert.equal(sixAmRow?.presences, 19);
  assert.equal(sixAmRow?.capacity, 18);
  assert.equal(sixAmRow?.recordCount, 1);
  assert.deepEqual(analytics.byWeekday.map((item) => item.label), ['Segunda', 'Terça']);
  assert.equal(analytics.byWeekday[0].percentage, (20 / 20) * 100);
  assert.equal(analytics.totals.classes, 3);
  assert.equal(analytics.totals.measuredClassCount, 3);
  assert.equal(analytics.totals.presences, 29);
  assert.equal(analytics.totals.capacity, 30);
  assert.equal(analytics.totals.percentage, (29 / 30) * 100);

  const overCapacity = buildOccupancyChartAnalytics(records, {
    viewMode: 'daily',
    selectedMonths: ['2026-10'],
    modalityId: 'crossfit',
    startTimes: ['06:00'],
    weekdays: [1],
  });
  assert.equal(overCapacity.donut?.occupied, (19 / 18) * 100);
  assert.equal(overCapacity.donut?.unoccupied, 0);
  assert.equal(overCapacity.donut?.presences, 19);
  assert.equal(overCapacity.donut?.capacity, 18);
  assert.deepEqual(overCapacity.byHour.map((item) => item.label), ['06:00']);
});

test('quarterly view replaces daily data only for the same class and month', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('jan-daily', 'daily', '2026-01-10', 'crossfit', 'CrossFit', 50, 'Manhã', '06:00'), presences: 1, capacity: 2 },
    { ...record('jan-monthly', 'monthly', '2026-01', 'crossfit', 'CrossFit', 80, 'Manhã'), presences: 8, capacity: 10 },
    { ...record('feb-daily', 'daily', '2026-02-10', 'crossfit', 'CrossFit', 90, 'Manhã', '06:00'), presences: 9, capacity: 10 },
    { ...record('mar-daily', 'daily', '2026-03-10', 'crossfit', 'CrossFit', 80, 'Manhã', '06:00'), presences: 4, capacity: 5 },
  ], {
    viewMode: 'quarterly',
    selectedMonths: ['2026-01', '2026-02', '2026-03'],
    modalityId: 'crossfit',
  });

  assert.deepEqual(analytics.evolution.map((point) => point.period), ['2026-Q1']);
  assert.equal(analytics.evolution[0].percentage, (21 / 25) * 100);
  assert.equal(analytics.totals.classes, 3);
  assert.equal(analytics.totals.measuredClassCount, 3);
  assert.equal(analytics.totals.presences, 21);
  assert.equal(analytics.totals.capacity, 25);
  assert.deepEqual(analytics.supportRows.map((row) => row.period), ['2026-Q1', '2026-Q1']);
});

test('all-modality indicators combine presence and capacity totals instead of averaging rates', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('small', 'daily', '2026-10-05', 'crossfit', 'CrossFit', 50), presences: 1, capacity: 2 },
    { ...record('large', 'daily', '2026-10-05', 'yoga', 'Yoga', 90), presences: 9, capacity: 10 },
  ], { viewMode: 'daily', selectedMonths: ['2026-10'] });

  assert.equal(analytics.totals.percentage, (10 / 12) * 100);
  assert.equal(analytics.donut?.occupied, (10 / 12) * 100);
  assert.equal(analytics.evolution.find((point) => point.period === '2026-10-05')?.percentage, (10 / 12) * 100);
  assert.equal(analytics.comparison.find((item) => item.modalityId === 'crossfit')?.percentage, 50);
  assert.equal(analytics.comparison.find((item) => item.modalityId === 'yoga')?.percentage, 90);
});

test('weekday groups remain calendar-date based across December and January and report real totals', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('dec-31', 'daily', '2026-12-31', 'crossfit', 'CrossFit', 50, 'Noite', '18:00'), presences: 5, capacity: 10 },
    { ...record('jan-01', 'daily', '2027-01-01', 'crossfit', 'CrossFit', 75, 'Noite', '18:00'), presences: 15, capacity: 20 },
    record('legacy-dec', 'monthly', '2026-12', 'crossfit', 'CrossFit', 60, 'Noite'),
  ], {
    viewMode: 'daily',
    selectedMonths: ['2026-12', '2027-01'],
  });

  assert.deepEqual(analytics.byWeekday.map(({ label, recordCount, presences, capacity, percentage }) => ({
    label, recordCount, presences, capacity, percentage,
  })), [
    { label: 'Quinta', recordCount: 1, presences: 5, capacity: 10, percentage: 50 },
    { label: 'Sexta', recordCount: 1, presences: 15, capacity: 20, percentage: 75 },
  ]);
});

test('aggregator metrics preserve unknown coverage and compare month-by-month without counting people', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('oct-a', 'daily', '2026-10-01', 'crossfit', 'CrossFit', 50), presences: 10, capacity: 20, aggregatorPresences: 4 },
    { ...record('oct-b', 'daily', '2026-10-02', 'crossfit', 'CrossFit', 40), presences: 8, capacity: 20, aggregatorPresences: null },
    { ...record('nov-a', 'daily', '2026-11-02', 'crossfit', 'CrossFit', 40), presences: 2, capacity: 5, aggregatorPresences: 1 },
  ], { viewMode: 'daily', selectedMonths: ['2026-10', '2026-11'] });

  assert.equal(analytics.totals.presences, 20);
  assert.equal(analytics.totals.aggregatorPresences, 5);
  assert.equal(analytics.totals.aggregatorInformedClassCount, 2);
  assert.equal(analytics.totals.aggregatorSharePercentage, null);
  assert.equal(analytics.totals.otherPresences, null);
  assert.deepEqual(analytics.aggregatorsByMonth.map((month) => ({
    month: month.month,
    totalPresences: month.totalPresences,
    aggregatorPresences: month.aggregatorPresences,
    sharePercentage: month.sharePercentage,
    coverage: `${month.aggregatorInformedClassCount}/${month.measuredClassCount}`,
  })), [
    { month: '2026-10', totalPresences: 18, aggregatorPresences: 4, sharePercentage: null, coverage: '1/2' },
    { month: '2026-11', totalPresences: 2, aggregatorPresences: 1, sharePercentage: 50, coverage: '1/1' },
  ]);
});

test('quarter aggregator share uses summed attendance, not the mean of monthly percentages', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('oct-quarter', 'daily', '2026-10-01', 'crossfit', 'CrossFit', 100), presences: 1100, capacity: 1200, aggregatorPresences: 1000 },
    { ...record('nov-quarter', 'daily', '2026-11-01', 'crossfit', 'CrossFit', 100), presences: 1000, capacity: 1200, aggregatorPresences: 230 },
  ], { viewMode: 'monthly', selectedMonths: ['2026-10', '2026-11', '2026-12'] });

  assert.deepEqual(analytics.aggregatorsByMonth.map(({ month, totalPresences, aggregatorPresences, sharePercentage }) => ({
    month, totalPresences, aggregatorPresences, sharePercentage,
  })), [
    { month: '2026-10', totalPresences: 1100, aggregatorPresences: 1000, sharePercentage: 1000 / 1100 * 100 },
    { month: '2026-11', totalPresences: 1000, aggregatorPresences: 230, sharePercentage: 23 },
  ]);
  assert.equal(analytics.totals.presences, 2100);
  assert.equal(analytics.totals.aggregatorPresences, 1230);
  assert.equal(analytics.totals.aggregatorSharePercentage, 1230 / 2100 * 100);
  assert.notEqual(analytics.totals.aggregatorSharePercentage, (1000 / 1100 * 100 + 23) / 2);
});

test('aggregator breakdown sums TotalPass, Gympass and ClassPass and keeps total-only records as unspecified', () => {
  const analytics = buildOccupancyChartAnalytics([
    {
      ...record('detailed', 'daily', '2026-12-01', 'crossfit', 'CrossFit', 50, null, '06:00'),
      presences: 10, capacity: 20, aggregatorPresences: 6, totalPassPresences: 3, gympassPresences: 2, classPassPresences: 1,
    },
    { ...record('total-only', 'daily', '2026-12-02', 'crossfit', 'CrossFit', 50, null, '06:00'), presences: 8, capacity: 16, aggregatorPresences: 4 },
    { ...record('unknown', 'daily', '2026-12-08', 'crossfit', 'CrossFit', 50, null, '07:00'), presences: 5, capacity: 10, aggregatorPresences: null },
  ], { viewMode: 'daily', selectedMonths: ['2026-12'] });

  assert.deepEqual(analytics.totals.aggregatorBreakdown, { totalPass: 3, gympass: 2, classPass: 1, unspecified: 4, detailedClassCount: 1 });
  assert.deepEqual(analytics.aggregatorsByMonth[0]?.breakdown, { totalPass: 3, gympass: 2, classPass: 1, unspecified: 4, detailedClassCount: 1 });
  assert.deepEqual(
    analytics.studentOrigin.rows.map(({ key, presences }) => ({ key, presences })),
    [
      { key: 'house', presences: 8 },
      { key: 'totalPass', presences: 3 },
      { key: 'gympass', presences: 2 },
      { key: 'classPass', presences: 1 },
      { key: 'aggregatorUnspecified', presences: 4 },
      { key: 'unknown', presences: 5 },
    ],
  );
  assert.equal(analytics.studentOrigin.totalPresences, 23);
  assert.equal(analytics.studentOrigin.rows.reduce((sum, row) => sum + row.presences, 0), 23);
  // Terças 01 e 08 são dois dias de aula distintos; quarta 02 é um.
  assert.deepEqual(analytics.byWeekday.map(({ label, dayCount, recordCount }) => ({ label, dayCount, recordCount })), [
    { label: 'Terça', dayCount: 2, recordCount: 2 },
    { label: 'Quarta', dayCount: 1, recordCount: 1 },
  ]);
  assert.deepEqual(analytics.byHour.map(({ label, dayCount }) => ({ label, dayCount })), [
    { label: '06:00', dayCount: 2 },
    { label: '07:00', dayCount: 1 },
  ]);
});

test('legacy records without breakdown keep the previous aggregator totals unchanged', () => {
  const analytics = buildOccupancyChartAnalytics([
    { ...record('legacy-a', 'daily', '2026-10-01', 'crossfit', 'CrossFit', 50), presences: 10, capacity: 20, aggregatorPresences: 4 },
  ], { viewMode: 'daily', selectedMonths: ['2026-10'] });
  assert.equal(analytics.totals.aggregatorPresences, 4);
  assert.equal(analytics.totals.aggregatorSharePercentage, 40);
  assert.deepEqual(analytics.totals.aggregatorBreakdown, { totalPass: 0, gympass: 0, classPass: 0, unspecified: 4, detailedClassCount: 0 });
});

test('chart extremes highlight the highest and lowest bars only when values differ', () => {
  const rows = [{ key: 'seg', value: 80 }, { key: 'ter', value: 95 }, { key: 'qua', value: 40 }, { key: 'qui', value: null }, { key: 'sex', value: 40 }];
  const extremes = findChartExtremes(rows, (row) => row.key, (row) => row.value);
  assert.deepEqual([...extremes.maxKeys], ['ter']);
  assert.deepEqual([...extremes.minKeys].sort(), ['qua', 'sex']);
  assert.equal(extremeTone(extremes, 'ter'), 'best');
  assert.equal(extremeTone(extremes, 'sex'), 'worst');
  assert.equal(extremeTone(extremes, 'seg'), null);
  assert.equal(findChartExtremes([{ key: 'a', value: 50 }, { key: 'b', value: 50 }], (row) => row.key, (row) => row.value).maxKeys.size, 0);
  assert.equal(findChartExtremes([{ key: 'a', value: 50 }], (row) => row.key, (row) => row.value).maxKeys.size, 0);
  assert.equal(compactCents(1_234_500), 'R$ 12,3 mil');
  assert.equal(compactCents(-50_000), '−R$ 500');
});

test('operation dashboard ranks days, explains origin and suggests rule-based actions', () => {
  const measured = (id: string, date: string, time: string, presences: number, capacity: number, extra: Partial<OccupancyRecord> = {}) => ({
    ...record(id, 'daily', date, 'crossfit', 'CrossFit', presences / capacity * 100, null, time),
    presences,
    capacity,
    ...extra,
  });
  const records = [
    // Terças cheias às 18:00 (95%), sábados vazios às 08:00 (30%).
    measured('t1', '2026-12-01', '18:00', 19, 20, { aggregatorPresences: 10, totalPassPresences: 6, gympassPresences: 3, classPassPresences: 1 }),
    measured('t2', '2026-12-08', '18:00', 19, 20, { aggregatorPresences: 9, totalPassPresences: 5, gympassPresences: 3, classPassPresences: 1 }),
    measured('s1', '2026-12-05', '08:00', 6, 20, { aggregatorPresences: 2 }),
    measured('s2', '2026-12-12', '08:00', 6, 20, { aggregatorPresences: null }),
    measured('q1', '2026-12-03', '12:00', 14, 20, { aggregatorPresences: 7, totalPassPresences: 2, gympassPresences: 4, classPassPresences: 1 }),
  ];
  const analytics = buildOccupancyChartAnalytics(records, { viewMode: 'daily', selectedMonths: ['2026-12'] });
  const scoreboard = {
    totals: { saleCount: 3, quantity: 3, salesCents: 100_000, refundCents: 10_000, netCents: 90_000 },
    products: [
      { productId: 'p1', productName: 'Plano Mensal', modalityId: 'm1', modalityName: 'CrossFit', saleCount: 2, quantity: 2, salesCents: 80_000, refundCents: 10_000, netCents: 70_000 },
      { productId: 'p2', productName: 'Avulsa', modalityId: null, modalityName: null, saleCount: 1, quantity: 1, salesCents: 20_000, refundCents: 0, netCents: 20_000 },
    ],
    months: [],
    days: [{ date: '2026-12-01', weekday: 2, saleCount: 3, quantity: 3, salesCents: 100_000, refundCents: 10_000, netCents: 90_000 }],
    weeks: [],
  };
  const insights = buildOperationInsights(analytics, scoreboard);

  assert.deepEqual(insights.bestDays.map((day) => day.date), ['2026-12-01', '2026-12-08', '2026-12-03']);
  assert.deepEqual(insights.worstDays.map((day) => day.date), ['2026-12-05', '2026-12-12', '2026-12-03']);
  assert.equal(insights.bestHour?.label, '18:00');
  assert.equal(insights.bestHour?.dayCount, 2);
  assert.equal(insights.worstHour?.label, '08:00');
  assert.equal(insights.worstWeekday?.label, 'Sábado');
  assert.equal(insights.origin.leadingPlatform?.label, 'TotalPass');
  // 28 agregadores em 58 presenças com origem informada (64 − 6 sem informação).
  assert.equal(insights.origin.aggregatorShare, 28 / 58 * 100);
  assert.equal(insights.revenue?.netCents, 90_000);
  assert.equal(insights.revenue?.refundShare, 10);
  assert.deepEqual(insights.revenue?.byProduct.map((row) => [row.name, row.netCents]), [['Plano Mensal', 70_000], ['Avulsa', 20_000]]);
  assert.deepEqual(insights.actions.map((action) => action.id).sort(), [
    'aggregator-heavy',
    'hour-empty',
    'hour-full',
    'product-concentration',
    'refunds',
    'weekday-empty',
    'weekday-full',
  ]);
});

test('operation dashboard stays calm without data and never invents a best day from one record', () => {
  const analytics = buildOccupancyChartAnalytics([], { viewMode: 'daily', selectedMonths: ['2026-12'] });
  const insights = buildOperationInsights(analytics, null);
  assert.deepEqual(insights.bestDays, []);
  assert.equal(insights.bestHour, null);
  assert.equal(insights.revenue, null);
  assert.deepEqual(insights.actions.map((action) => action.id), ['no-checkins']);
});
