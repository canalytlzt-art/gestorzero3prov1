import type { SalesScoreboard } from '@workspace/api-client-react';
import type { OccupancyChartAnalytics, OccupancyChartGroup } from './occupancy-chart-data';
import { getWeekdayName } from './occupancy-calendar';
import type { StudentOriginRow } from './aggregator-breakdown';

/**
 * Leitura rápida da operação de um mês: dias/horários mais e menos cheios, origem das presenças,
 * valores arrecadados e ações sugeridas por regras simples e explicáveis (sem IA nem estimativas novas).
 * Usa somente o que o Scoreboard oficial e as análises de ocupação já calculam.
 */

export const DASHBOARD_THRESHOLDS = {
  /** Horário/dia com ocupação ≥ este valor é tratado como "quase lotado". */
  full: 90,
  /** Horário/dia abaixo deste valor é tratado como "vazio". */
  empty: 50,
  /** Mínimo de aulas para recomendar ação sobre um horário ou dia (evita reagir a 1 aula isolada). */
  minClasses: 2,
  /** Participação de agregadores que sugere conversão para plano da casa. */
  aggregatorHeavy: 40,
  /** Presenças sem dado de agregador acima disso pedem preenchimento. */
  unknownOrigin: 20,
  /** Estornos acima deste percentual do bruto pedem revisão. */
  refunds: 5,
  /** Um produto acima deste percentual do líquido indica concentração. */
  productConcentration: 50,
} as const;

export type DashboardDay = {
  date: string;
  weekday: string;
  percentage: number;
  presences: number | null;
  capacity: number | null;
  classes: number;
};

export type DashboardGroup = Pick<OccupancyChartGroup, 'key' | 'label' | 'percentage' | 'recordCount' | 'dayCount' | 'presences' | 'capacity'>;

export type DashboardAction = {
  id: string;
  tone: 'opportunity' | 'attention' | 'info';
  title: string;
  detail: string;
};

export type RevenueRow = { key: string; name: string; netCents: number; salesCents: number; refundCents: number; quantity: number; share: number };

export type OperationInsights = {
  occupancy: {
    percentage: number | null;
    classes: number;
    measuredClasses: number;
    presences: number | null;
    capacity: number | null;
  };
  bestDays: DashboardDay[];
  worstDays: DashboardDay[];
  bestWeekday: DashboardGroup | null;
  worstWeekday: DashboardGroup | null;
  bestHour: DashboardGroup | null;
  worstHour: DashboardGroup | null;
  origin: { rows: StudentOriginRow[]; totalPresences: number; aggregatorShare: number | null; leadingPlatform: StudentOriginRow | null };
  revenue: {
    salesCents: number;
    refundCents: number;
    netCents: number;
    saleCount: number;
    quantity: number;
    refundShare: number | null;
    byProduct: RevenueRow[];
    byModality: RevenueRow[];
    byDay: Array<{ date: string; netCents: number; salesCents: number; refundCents: number }>;
  } | null;
  actions: DashboardAction[];
};

function pct(value: number) {
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function pickGroup(groups: readonly OccupancyChartGroup[], direction: 'best' | 'worst'): DashboardGroup | null {
  const eligible = groups.filter((group) => group.recordCount > 0);
  if (eligible.length < 2) return null;
  const sorted = [...eligible].sort((a, b) => direction === 'best'
    ? b.percentage - a.percentage || b.recordCount - a.recordCount
    : a.percentage - b.percentage || b.recordCount - a.recordCount);
  const pick = sorted[0];
  if (!pick) return null;
  return { key: pick.key, label: pick.label, percentage: pick.percentage, recordCount: pick.recordCount, dayCount: pick.dayCount, presences: pick.presences, capacity: pick.capacity };
}

function groupRevenue(rows: Array<{ key: string; name: string; salesCents: number; refundCents: number; netCents: number; quantity: number }>, totalNet: number): RevenueRow[] {
  const map = new Map<string, Omit<RevenueRow, 'share'>>();
  for (const row of rows) {
    const current = map.get(row.key) ?? { key: row.key, name: row.name, netCents: 0, salesCents: 0, refundCents: 0, quantity: 0 };
    current.netCents += row.netCents;
    current.salesCents += row.salesCents;
    current.refundCents += row.refundCents;
    current.quantity += row.quantity;
    map.set(row.key, current);
  }
  return [...map.values()]
    .map((row) => ({ ...row, share: totalNet > 0 ? row.netCents / totalNet * 100 : 0 }))
    .sort((a, b) => b.netCents - a.netCents || a.name.localeCompare(b.name, 'pt-BR'));
}

export function buildOperationInsights(analytics: OccupancyChartAnalytics, scoreboard: SalesScoreboard | null | undefined): OperationInsights {
  const days: DashboardDay[] = analytics.evolution
    .filter((point) => point.percentage !== null && point.recordCount > 0)
    .map((point) => ({
      date: point.period,
      weekday: getWeekdayName(point.period, 'short') ?? '',
      percentage: point.percentage as number,
      presences: point.presences,
      capacity: point.capacity,
      classes: point.recordCount,
    }));
  const byBest = [...days].sort((a, b) => b.percentage - a.percentage || a.date.localeCompare(b.date));
  const byWorst = [...days].sort((a, b) => a.percentage - b.percentage || a.date.localeCompare(b.date));
  const bestDays = days.length >= 2 ? byBest.slice(0, 3) : [];
  const bestDates = new Set(bestDays.map((day) => day.date));
  // Com poucos dias, não repete na lista dos piores um dia que já está entre os melhores.
  const worstDays = days.length >= 2 ? byWorst.filter((day) => days.length > 3 || !bestDates.has(day.date)).slice(0, 3) : [];

  const bestWeekday = pickGroup(analytics.byWeekday, 'best');
  const worstWeekday = pickGroup(analytics.byWeekday, 'worst');
  const bestHour = pickGroup(analytics.byHour, 'best');
  const worstHour = pickGroup(analytics.byHour, 'worst');

  const originRows = analytics.studentOrigin.rows;
  const totalPresences = analytics.studentOrigin.totalPresences;
  const informedPresences = originRows.filter((row) => row.key !== 'unknown').reduce((sum, row) => sum + row.presences, 0);
  const aggregatorPresences = originRows
    .filter((row) => row.key === 'totalPass' || row.key === 'gympass' || row.key === 'classPass' || row.key === 'aggregatorUnspecified')
    .reduce((sum, row) => sum + row.presences, 0);
  // Participação só entre presenças com origem conhecida; desconhecidas não viram "casa".
  const aggregatorShare = informedPresences > 0 ? aggregatorPresences / informedPresences * 100 : null;
  const platformRows = originRows.filter((row) => row.key === 'totalPass' || row.key === 'gympass' || row.key === 'classPass');
  const leadingPlatform = [...platformRows].sort((a, b) => b.presences - a.presences)[0];
  const unknownRow = originRows.find((row) => row.key === 'unknown');

  const revenue = scoreboard ? {
    salesCents: scoreboard.totals.salesCents,
    refundCents: scoreboard.totals.refundCents,
    netCents: scoreboard.totals.netCents,
    saleCount: scoreboard.totals.saleCount,
    quantity: scoreboard.totals.quantity,
    refundShare: scoreboard.totals.salesCents > 0 ? scoreboard.totals.refundCents / scoreboard.totals.salesCents * 100 : null,
    byProduct: groupRevenue(scoreboard.products.map((product) => ({
      key: product.productId ?? `name:${product.productName.trim().toLocaleLowerCase('pt-BR')}`,
      name: product.productName,
      salesCents: product.salesCents,
      refundCents: product.refundCents,
      netCents: product.netCents,
      quantity: product.quantity,
    })), scoreboard.totals.netCents),
    byModality: groupRevenue(scoreboard.products.map((product) => ({
      key: product.modalityId ?? 'unclassified',
      name: product.modalityName ?? 'Sem classificação',
      salesCents: product.salesCents,
      refundCents: product.refundCents,
      netCents: product.netCents,
      quantity: product.quantity,
    })), scoreboard.totals.netCents),
    byDay: scoreboard.days.map((day) => ({ date: day.date, netCents: day.netCents, salesCents: day.salesCents, refundCents: day.refundCents })),
  } : null;

  const actions: DashboardAction[] = [];
  const t = DASHBOARD_THRESHOLDS;
  if (bestHour && bestHour.percentage >= t.full && bestHour.recordCount >= t.minClasses) {
    actions.push({ id: 'hour-full', tone: 'opportunity', title: `Horário das ${bestHour.label} quase lotado (${pct(bestHour.percentage)})`, detail: 'Avalie abrir uma turma extra ou ampliar vagas nesse horário antes de perder alunos por falta de lugar.' });
  }
  if (worstHour && worstHour.percentage < t.empty && worstHour.recordCount >= t.minClasses) {
    actions.push({ id: 'hour-empty', tone: 'attention', title: `Horário das ${worstHour.label} com ${pct(worstHour.percentage)} de ocupação`, detail: 'Teste aula experimental, convite “traga um amigo” ou campanha para esse horário; se continuar vazio, considere juntar turmas.' });
  }
  if (worstWeekday && worstWeekday.percentage < t.empty && worstWeekday.recordCount >= t.minClasses) {
    actions.push({ id: 'weekday-empty', tone: 'attention', title: `${worstWeekday.label} é o dia mais vazio (${pct(worstWeekday.percentage)})`, detail: 'Programe uma ação de engajamento nesse dia: desafio da semana, aula temática ou lembrete para quem faltou.' });
  }
  if (bestWeekday && bestWeekday.percentage >= t.full && bestWeekday.recordCount >= t.minClasses) {
    actions.push({ id: 'weekday-full', tone: 'opportunity', title: `${bestWeekday.label} está no limite (${pct(bestWeekday.percentage)})`, detail: 'Reforce a equipe nesse dia e direcione novos alunos para os dias com sobra de vagas.' });
  }
  if (aggregatorShare !== null && aggregatorShare >= t.aggregatorHeavy) {
    actions.push({ id: 'aggregator-heavy', tone: 'opportunity', title: `Agregadores são ${pct(aggregatorShare)} das presenças`, detail: `Ofereça plano da casa para quem treina com frequência pelos agregadores${leadingPlatform && leadingPlatform.presences > 0 ? ` (o ${leadingPlatform.label} lidera)` : ''}.` });
  }
  if (unknownRow && totalPresences > 0 && unknownRow.share >= t.unknownOrigin) {
    actions.push({ id: 'origin-unknown', tone: 'info', title: `${pct(unknownRow.share)} das presenças sem dado de agregador`, detail: 'Preencha TotalPass, Gympass e ClassPass no check-in para a leitura de origem ficar completa.' });
  }
  if (revenue && revenue.refundShare !== null && revenue.refundShare >= t.refunds) {
    actions.push({ id: 'refunds', tone: 'attention', title: `Estornos somam ${pct(revenue.refundShare)} do bruto`, detail: 'Revise os motivos dos estornos do mês e ajuste a comunicação de planos e cobranças.' });
  }
  const topProduct = revenue?.byProduct[0];
  if (revenue && topProduct && revenue.byProduct.length > 1 && topProduct.share >= t.productConcentration) {
    actions.push({ id: 'product-concentration', tone: 'info', title: `${topProduct.name} concentra ${pct(topProduct.share)} do líquido`, detail: 'Bom sinal do carro-chefe; diversifique a oferta para reduzir a dependência de um único plano.' });
  }
  if (revenue && revenue.saleCount === 0) {
    actions.push({ id: 'no-sales', tone: 'attention', title: 'Nenhuma venda registrada no mês', detail: 'Confira se os lançamentos do mês já foram feitos ou importados.' });
  }
  if (analytics.totals.measuredClassCount === 0) {
    actions.push({ id: 'no-checkins', tone: 'info', title: 'Sem check-ins com presenças e vagas no mês', detail: 'Registre presenças e vagas das aulas para liberar a leitura de ocupação.' });
  }
  if (!actions.length) {
    actions.push({ id: 'balanced', tone: 'info', title: 'Operação equilibrada no mês', detail: 'Nenhum ponto fora das faixas de atenção. Mantenha a rotina e acompanhe semanalmente.' });
  }

  return {
    occupancy: {
      percentage: analytics.totals.percentage,
      classes: analytics.totals.classes,
      measuredClasses: analytics.totals.measuredClassCount,
      presences: analytics.totals.presences,
      capacity: analytics.totals.capacity,
    },
    bestDays,
    worstDays,
    bestWeekday,
    worstWeekday,
    bestHour,
    worstHour,
    origin: { rows: originRows, totalPresences, aggregatorShare, leadingPlatform: leadingPlatform && leadingPlatform.presences > 0 ? leadingPlatform : null },
    revenue,
    actions,
  };
}
