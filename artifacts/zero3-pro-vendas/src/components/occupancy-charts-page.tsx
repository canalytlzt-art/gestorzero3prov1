import { useMemo, useState } from 'react';
import { CalendarDays, ChartNoAxesCombined, ChevronDown, CircleAlert, Clock3, RefreshCw, SlidersHorizontal, WalletCards } from 'lucide-react';
import ActiveContractsDashboard from './active-contracts-dashboard';
import CompleteManagementDashboard from './complete-management-dashboard';
import OperationDashboard from './operation-dashboard';
import {
  getGetProductsQueryKey,
  getGetSalesGoalsQueryKey,
  getGetSalesScoreboardQueryKey,
  getGetOccupancyModalitiesQueryKey,
  getGetOccupancyRecordsQueryKey,
  useGetProducts,
  useGetSalesGoals,
  useGetSalesScoreboard,
  useGetOccupancyModalities,
  useGetOccupancyRecords,
} from '@workspace/api-client-react';
import type { GetOccupancyRecordsParams, GetSalesScoreboardParams, OccupancyModality } from '@workspace/api-client-react';
import { ChartContainer } from '@/components/ui/chart';
import { DownloadPdfButton, PdfPrintHeader, PdfPrintTable } from '@/components/dashboard-pdf-tools';
import { PurpleSelect } from '@/components/ui/purple-select';
import { buildFinancialChartAnalytics } from '@/lib/financial-chart-data';
import { buildOccupancyChartAnalytics, type OccupancyChartSupportRow } from '@/lib/occupancy-chart-data';
import { getWeekdayName, getWeekdayNameForIsoDay } from '@/lib/occupancy-calendar';
import { buildScoreboardQueryParams, formatCents, formatMonthKey, getSaoPauloMonthKey, getSalesGoalComparison, isCompleteCalendarMonthRange, monthKeysBetween, monthsForYearQuarter } from '@/lib/sales-utils';
import {
  changeOccupancyPeriod,
  clearOccupancyFilters,
  currentOccupancyMonth,
  occupancyFilterProblem,
  occupancyFilterSummary,
  occupancyAnalyticsMonths,
  occupancyQueryParams,
  updateOccupancyFilters,
  updateOccupancyQuarter,
  updateOccupancyYear,
  useOccupancyFilterState,
  type OccupancyChartViewMode,
  type OccupancyPeriodMode,
} from '@/lib/occupancy-filter-store';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compactCents, extremeTone, findChartExtremes, HIGHLIGHT_COLORS, type ChartExtremes } from '@/lib/chart-highlights';
import { ExtremesLegend, topLabel, twoLineTick } from './chart-bits';

type ViewMode = OccupancyChartViewMode;

const palette = {
  ink: '#31343c',
  muted: '#7b808b',
  purple: '#049ab5',
  palePurple: '#e3f7fb',
  border: '#e5e7ea',
  surface: '#fdfdfe',
};

const originColors = {
  // Validado (dataviz, todos os pares, daltonismo e visão normal): própria casa, TotalPass, Gympass, ClassPass.
  house: '#00849c',
  totalPass: '#04bedf',
  gympass: '#8455ea',
  classPass: '#f47230',
  aggregatorUnspecified: '#9aa3b2',
  unknown: '#dfe2e7',
} as const;

const fieldClass = 'mt-1.5 h-10 w-full rounded-xl border border-[#e3e5e8] bg-[#fdfdfe] px-3 text-sm font-medium text-[#3f444e] outline-none transition focus:border-[var(--z3-cyan-ink)] focus:ring-2 focus:ring-[var(--z3-cyan-ink)]/15';
const labelClass = 'block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]';

function formatPercent(value: number | null | undefined) {
  return value == null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function formatDay(value: string) {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function periodLabel(value: string, mode: ViewMode) {
  if (mode === 'monthly') return formatMonthKey(value);
  if (mode === 'quarterly') {
    const [year, quarter] = value.split('-Q');
    return `${quarter}º tri · ${year}`;
  }
  return formatDay(value);
}

function financialPeriodLabel(value: string, mode: FinancialTimelineMode) {
  if (mode === 'monthly') return formatMonthKey(value);
  const formatted = formatDay(value);
  return mode === 'weekly' ? `Sem. ${formatted.slice(0, 5)}` : formatted;
}

function formatCount(value: number | null) {
  return value == null ? '—' : value.toLocaleString('pt-BR');
}

function percentAxisMax(values: Array<number | null | undefined>) {
  const max = Math.max(100, ...values.filter((value): value is number => value != null));
  return Math.ceil(max / 10) * 10;
}

function percentAxisTicks(max: number) {
  return [...new Set([0, 25, 50, 75, 100, max])].filter((tick) => tick <= max);
}

/** Cor da coluna: maior em ciano, menor em roxo, demais no tom base mais suave. */
function extremeCell(extremes: ChartExtremes, key: string, base: string) {
  const tone = extremeTone(extremes, key);
  return <Cell key={key} fill={tone ? HIGHLIGHT_COLORS[tone] : base} fillOpacity={tone ? 1 : 0.6} />;
}

function extremeText<T>(rows: readonly T[], keys: Set<string>, keyOf: (row: T) => string, text: (row: T) => string) {
  const matches = rows.filter((row) => keys.has(keyOf(row)));
  return matches.length ? matches.map(text).join(', ') : undefined;
}

function daysLabel(dayCount: number) {
  return `${dayCount} ${dayCount === 1 ? 'dia' : 'dias'}`;
}

function sourceLabel(source: OccupancyChartSupportRow['source']) {
  if (source === 'weighted') return 'Presenças ÷ vagas';
  return source === 'reported' ? 'Percentual legado informado' : 'Média de percentuais legados';
}

function formatError(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return 'Não foi possível carregar os dados de ocupação. Tente atualizar novamente.';
}

function SectionHeading({ eyebrow, title, detail }: { eyebrow: string; title: string; detail: string }) {
  return (
    <div className="mb-5">
      <p className="text-[9px] font-bold uppercase tracking-[.15em] text-[var(--z3-cyan-ink)]">{eyebrow}</p>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-[family-name:var(--app-font-serif)] text-xl font-extrabold tracking-[-.045em] text-[#31343c]">{title}</h2>
        <p className="text-xs text-[#7b808b]">{detail}</p>
      </div>
    </div>
  );
}

function ChartEmpty({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#dadce1] bg-[#f9fcfc] px-5 text-center" data-testid="empty-occupancy-chart">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]"><ChartNoAxesCombined size={18} /></span>
      <p className="mt-3 text-sm font-bold text-[#454a55]">{title}</p>
      <p className="mt-1 max-w-xs text-xs leading-5 text-[#7b808b]">{detail}</p>
    </div>
  );
}

function CoverageNote({ covered, available }: { covered: number; available: number }) {
  if (available <= 0 || covered >= available) return null;
  return (
    <p className="mt-3 flex items-start gap-2 rounded-xl bg-[#eef0f4] px-3 py-2.5 text-xs leading-5 text-[#765c31]" data-testid="status-partial-coverage">
      <CircleAlert size={15} className="mt-0.5 shrink-0" />
      Cobertura parcial: há dados em {covered} de {available} períodos selecionados. Períodos sem registro permanecem sem valor.
    </p>
  );
}

type FinancialPeriodMode = 'current' | 'single' | 'multiple' | 'quarter' | 'year' | 'range' | 'all';
type FinancialTimelineMode = 'daily' | 'weekly' | 'monthly';
type ShareBy = 'modality' | 'product';

// Ordem fixa validada (dataviz): ciano e roxo da marca primeiro; pares vizinhos distinguíveis com daltonismo.
const financeColors = ['#049ab5', '#8455ea', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#ec4647'];

function FinancialCharts({ onOccupancy, onContracts, onComplete, onDashboard }: { onOccupancy: () => void; onContracts: () => void; onComplete: () => void; onDashboard: () => void }) {
  const currentMonth = getSaoPauloMonthKey();
  const [periodMode, setPeriodMode] = useState<FinancialPeriodMode>('current');
  const [singleMonth, setSingleMonth] = useState(currentMonth);
  const [months, setMonths] = useState<string[]>([currentMonth]);
  const [monthToAdd, setMonthToAdd] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentMonth.slice(0, 4));
  const [selectedQuarter, setSelectedQuarter] = useState(String(Math.ceil(Number(currentMonth.slice(5, 7)) / 3)));
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [productId, setProductId] = useState('');
  const [modalityId, setModalityId] = useState('');
  const [shareBy, setShareBy] = useState<ShareBy>('modality');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [timelineMode, setTimelineMode] = useState<FinancialTimelineMode>('monthly');

  const invalid = (periodMode === 'single' && !singleMonth)
    || (periodMode === 'multiple' && months.length === 0)
    || ((periodMode === 'quarter' || periodMode === 'year')
      && monthsForYearQuarter(selectedYear, periodMode === 'quarter' ? selectedQuarter : undefined).length === 0)
    || (periodMode === 'range' && (!fromDate || !toDate || fromDate > toDate));
  const params = useMemo<GetSalesScoreboardParams>(() => buildScoreboardQueryParams({
    periodMode,
    currentMonthKey: currentMonth,
    selectedMonth: singleMonth,
    selectedMonths: months,
    selectedYear,
    selectedQuarter,
    dateFrom: fromDate,
    dateTo: toDate,
    filterProduct: productId,
    weekdays,
    modalityId,
  }), [periodMode, currentMonth, singleMonth, months, selectedYear, selectedQuarter, fromDate, toDate, productId, weekdays, modalityId]);

  const scoreboard = useGetSalesScoreboard(params, {
    query: {
      queryKey: getGetSalesScoreboardQueryKey(params),
      enabled: !invalid,
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      staleTime: 20_000,
    },
  });
  const productsQuery = useGetProducts({
    query: { queryKey: getGetProductsQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true, staleTime: 20_000 },
  });
  const modalitiesQuery = useGetOccupancyModalities({
    query: { queryKey: getGetOccupancyModalitiesQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true, staleTime: 20_000 },
  });
  const goalsQuery = useGetSalesGoals({
    query: { queryKey: getGetSalesGoalsQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true, staleTime: 20_000 },
  });
  const products = productsQuery.data ?? [];
  const modalities = useMemo(() => [...(modalitiesQuery.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), [modalitiesQuery.data]);
  const report = scoreboard.data;
  const analytics = useMemo(() => report ? buildFinancialChartAnalytics(report) : null, [report]);
  const selectedProduct = products.find((item) => item.id === productId);
  const productModalityConflict = Boolean(productId && modalityId && selectedProduct && selectedProduct.modalityId !== modalityId);
  const shareData = shareBy === 'modality' ? analytics?.salesShareByModality ?? [] : analytics?.salesShareByProduct ?? [];
  const shareTotal = shareData.reduce((sum, item) => sum + item.salesCents, 0);
  const modalityExtremes = findChartExtremes(analytics?.byModality ?? [], (row) => row.name, (row) => row.salesCents);
  const productExtremes = findChartExtremes(analytics?.byProduct ?? [], (row) => row.name, (row) => row.salesCents);
  const allMonths = useMemo(() => {
    const rowMonths = report?.months.map((row) => row.month) ?? [];
    const scopeGoals = (goalsQuery.data ?? []).filter((goal) => productId ? goal.productId === productId : goal.productId === null);
    return [...new Set([...rowMonths, ...scopeGoals.map((goal) => goal.month)])].sort();
  }, [report?.months, goalsQuery.data, productId]);
  const goalMonths = useMemo(() => {
    if (periodMode === 'current') return [currentMonth];
    if (periodMode === 'single') return singleMonth ? [singleMonth] : [];
    if (periodMode === 'multiple') return [...new Set(months)].sort();
    if (periodMode === 'quarter') return monthsForYearQuarter(selectedYear, selectedQuarter);
    if (periodMode === 'year') return monthsForYearQuarter(selectedYear);
    if (periodMode === 'range') return invalid || !isCompleteCalendarMonthRange(fromDate, toDate) ? [] : monthKeysBetween(fromDate.slice(0, 7), toDate.slice(0, 7));
    return allMonths;
  }, [periodMode, currentMonth, singleMonth, months, selectedYear, selectedQuarter, invalid, fromDate, toDate, allMonths]);
  const goalMode = periodMode === 'range'
    ? invalid ? 'invalid' : isCompleteCalendarMonthRange(fromDate, toDate) ? 'complete' : 'partial-range'
    : goalMonths.length ? 'complete' : 'invalid';
  const comparison = !productModalityConflict && (productId ? Boolean(selectedProduct) : !modalityId)
    ? getSalesGoalComparison(
      BigInt(report?.totals.netCents ?? 0),
      goalMonths,
      invalid ? 'invalid' : weekdays.length ? 'partial-range' : goalMode,
      productId ? selectedProduct!.name : null,
      goalsQuery.data ?? [],
    )
    : null;
  const refreshing = scoreboard.isFetching || productsQuery.isFetching || modalitiesQuery.isFetching || goalsQuery.isFetching;
  const pdfExportDisabled = invalid || refreshing || scoreboard.isError || productsQuery.isError || modalitiesQuery.isError || goalsQuery.isError;
  const refresh = () => void Promise.all([scoreboard.refetch(), productsQuery.refetch(), modalitiesQuery.refetch(), goalsQuery.refetch()]);
  const addMonth = () => {
    if (monthKeysBetween(monthToAdd, monthToAdd).length) setMonths((current) => [...new Set([...current, monthToAdd])].sort());
  };
  const clearFilters = () => {
    setPeriodMode('all');
    setSingleMonth(currentMonth);
    setMonths([currentMonth]);
    setSelectedYear(currentMonth.slice(0, 4));
    setSelectedQuarter(String(Math.ceil(Number(currentMonth.slice(5, 7)) / 3)));
    setFromDate('');
    setToDate('');
    setProductId('');
    setModalityId('');
    setWeekdays([]);
  };
  const timelineRows = useMemo(() => {
    if (!analytics) return [];
    if (timelineMode === 'daily') return analytics.days.map((row) => ({ ...row, periodKey: row.date }));
    if (timelineMode === 'weekly') return analytics.weeks.map((row) => ({ ...row, periodKey: row.weekStart }));
    return analytics.months.map((row) => ({ ...row, periodKey: row.month }));
  }, [analytics, timelineMode]);
  const chartBox = 'rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5';
  const money = (value: number) => value < 0 ? `−${formatCents(Math.abs(value))}` : formatCents(value);
  const exportPeriod = periodMode === 'current' ? formatMonthKey(currentMonth)
    : periodMode === 'single' ? formatMonthKey(singleMonth)
      : periodMode === 'multiple' ? months.map(formatMonthKey).join(', ')
        : periodMode === 'quarter' ? `${selectedQuarter}º trimestre de ${selectedYear}`
          : periodMode === 'year' ? `Ano ${selectedYear}`
            : periodMode === 'range' ? `${fromDate || '—'} a ${toDate || '—'}`
              : 'Todo o histórico';
  const exportFilters = [
    `Produto: ${selectedProduct?.name ?? (productId ? 'Produto selecionado' : 'Todos')}`,
    `Modalidade: ${modalities.find((item) => item.id === modalityId)?.name ?? (modalityId ? 'Modalidade selecionada' : 'Todas')}`,
    `Dias: ${weekdays.length ? weekdays.map(getWeekdayNameForIsoDay).join(', ') : 'Todos'}`,
    `Participação: ${shareBy === 'modality' ? 'modalidade' : 'produto'}`,
  ].join(' · ');

  return (
    <section className="pdf-report-root space-y-5" aria-label="Gráficos financeiros" data-testid="page-financial-charts">
      <div data-pdf-hide-on-export className="flex flex-col justify-between gap-4 rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#848891]">zero3 pro <span className="mx-1 text-[#abafb8]">/</span> gráficos</p>
          <h1 className="mt-1 font-[family-name:var(--app-font-serif)] text-3xl font-extrabold leading-none tracking-[-.07em] text-[#31343c] sm:text-[2.6rem]">Faturamento<span className="ml-1 text-[var(--z3-purple)]">.</span></h1>
          <p className="mt-2 text-xs text-[#7b808b]">Leitura financeira baseada nas vendas e nos estornos registrados.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start rounded-full bg-[#f3f4f5] p-1 sm:self-auto" aria-label="Área de gráficos">
          <button type="button" onClick={onDashboard} className="rounded-full px-4 py-2 text-xs font-semibold text-[#6d7483] hover:bg-white" data-testid="switch-graficos-dashboard">Dashboard</button>
          <button type="button" onClick={onOccupancy} className="rounded-full px-4 py-2 text-xs font-semibold text-[#6d7483] hover:bg-white" data-testid="switch-graficos-ocupacao">Check-in</button>
          <span className="rounded-full bg-[var(--z3-cyan-soft)] px-4 py-2 text-xs font-bold text-[var(--z3-cyan-ink-strong)]" aria-current="page" data-testid="switch-graficos-faturamento">Faturamento</span>
          <button type="button" onClick={onContracts} className="rounded-full px-4 py-2 text-xs font-semibold text-[#6d7483] hover:bg-white" data-testid="switch-graficos-contratos">Contratos ativos</button>
          <button type="button" onClick={onComplete} className="rounded-full px-4 py-2 text-xs font-semibold text-[#6d7483] hover:bg-white" data-testid="switch-graficos-completa">Completa</button>
        </div>
      </div>

      <section className={chartBox} data-testid="panel-financial-filters" data-pdf-hide-on-export>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2"><SlidersHorizontal size={15} className="text-[var(--z3-cyan-ink)]" /><h2 className="text-sm font-extrabold text-[#3f444e]">Recorte do Scoreboard</h2></div>
          <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e3e5e8] px-3 text-xs font-bold text-[#595f6c] transition hover:bg-[#f3f8f9] disabled:opacity-60" data-testid="button-refresh-financial-charts">
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />{refreshing ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1.25fr_1fr_1fr]">
          <label className={labelClass}>Período
            <select value={periodMode} onChange={(event) => setPeriodMode(event.target.value as FinancialPeriodMode)} className={fieldClass} data-testid="select-financial-period">
              <option value="current">Mês atual</option><option value="single">Um mês</option><option value="multiple">Vários meses</option><option value="quarter">Trimestre</option><option value="year">Ano</option><option value="range">Intervalo de datas</option><option value="all">Todo o período</option>
            </select>
          </label>
          <div className="min-w-0">
            {periodMode === 'current' && <div className="pt-5 text-xs font-semibold capitalize text-[#595d67]" data-testid="text-financial-current-month">{formatMonthKey(currentMonth)}</div>}
            {periodMode === 'single' && <label className={labelClass}>Mês<input type="month" className={fieldClass} value={singleMonth} onChange={(event) => setSingleMonth(event.target.value)} data-testid="input-financial-month" /></label>}
            {periodMode === 'multiple' && <div><label className={labelClass}>Adicionar mês</label><div className="flex gap-2"><input type="month" className={fieldClass} value={monthToAdd} onChange={(event) => setMonthToAdd(event.target.value)} data-testid="input-financial-month-add" /><button type="button" onClick={addMonth} className="mt-1.5 h-10 shrink-0 rounded-xl bg-[var(--z3-cyan-soft)] px-3 text-xs font-bold text-[var(--z3-cyan-ink-strong)]" data-testid="button-financial-month-add">Adicionar</button></div><div className="mt-2 flex flex-wrap gap-1.5" data-testid="list-financial-months">{months.map((month) => <span key={month} className="rounded-full bg-[#edf5f6] px-2.5 py-1 text-[10px] font-bold capitalize text-[var(--z3-cyan-ink-strong)]" data-testid={`chip-financial-month-${month}`}>{formatMonthKey(month)} <button type="button" aria-label={`Remover ${formatMonthKey(month)}`} onClick={() => setMonths((items) => items.filter((item) => item !== month))} data-testid={`button-financial-month-remove-${month}`}>×</button></span>)}</div></div>}
            {(periodMode === 'quarter' || periodMode === 'year') && <div className={`grid gap-2 ${periodMode === 'quarter' ? 'grid-cols-2' : 'grid-cols-1'}`}><label className={labelClass}>Ano<input type="number" min="1000" max="9999" step="1" value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} className={fieldClass} data-testid="input-financial-year" /></label>{periodMode === 'quarter' && <label className={labelClass}>Trimestre<select value={selectedQuarter} onChange={(event) => setSelectedQuarter(event.target.value)} className={fieldClass} data-testid="select-financial-quarter"><option value="1">1º trimestre</option><option value="2">2º trimestre</option><option value="3">3º trimestre</option><option value="4">4º trimestre</option></select></label>}</div>}
            {periodMode === 'range' && <div className="grid grid-cols-2 gap-2"><label className={labelClass}>De<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className={fieldClass} data-testid="input-financial-from" /></label><label className={labelClass}>Até<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className={fieldClass} data-testid="input-financial-to" /></label></div>}
            {periodMode === 'all' && <div className="pt-5 text-xs text-[#686D79]" data-testid="text-financial-all-time">Todo o histórico registrado</div>}
          </div>
          <label className={labelClass}>Produto
            <PurpleSelect
              value={productId || '__all_products__'}
              onValueChange={(value) => setProductId(value === '__all_products__' ? '' : value)}
              className="mt-1.5 rounded-xl"
              testId="select-financial-product"
              options={[
                { value: '__all_products__', label: 'Todos os produtos' },
                ...products.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
          </label>
          <label className={labelClass}>Modalidade
            <PurpleSelect
              value={modalityId || '__all_modalities__'}
              onValueChange={(value) => setModalityId(value === '__all_modalities__' ? '' : value)}
              className="mt-1.5 rounded-xl"
              testId="select-financial-modality"
              options={[
                { value: '__all_modalities__', label: 'Todas as modalidades' },
                ...modalities.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
          </label>
        </div>
        <fieldset className="mt-4 border-t border-[#ecedef] pt-3">
          <legend className={labelClass}>Dia da semana da movimentação</legend>
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="filters-financial-weekdays">
            {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
              const selected = weekdays.includes(weekday);
              return <label key={weekday} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold ${selected ? 'border-[var(--z3-cyan-ink)] bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink-strong)]' : 'border-[#e3e5e8] bg-white text-[#6c717e]'}`}>
                <input type="checkbox" checked={selected} onChange={() => setWeekdays((current) => selected ? current.filter((item) => item !== weekday) : [...current, weekday].sort())} className="accent-[var(--z3-cyan-ink)]" data-testid={`filter-financial-weekday-${weekday}`} />
                {getWeekdayNameForIsoDay(weekday)}
              </label>;
            })}
          </div>
          {weekdays.length > 0 && <p className="mt-2 text-[10px] leading-4 text-[#7b808b]" role="status" data-testid="status-financial-weekday-filter">Vendas são consideradas pela data da venda; estornos, pela data efetiva do estorno. A comparação com metas mensais não se aplica a este recorte.</p>}
        </fieldset>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {invalid ? <p className="flex items-center gap-2 text-xs font-semibold text-[#a24f4d]" role="alert" data-testid="status-financial-invalid-filter"><CircleAlert size={14} />{periodMode === 'range' ? 'Informe um intervalo válido, com data inicial e final.' : periodMode === 'quarter' || periodMode === 'year' ? 'Informe um ano válido entre 1000 e 9999.' : 'Selecione ao menos um mês para consultar.'}</p> : productModalityConflict ? <p className="text-xs font-semibold text-[#765c31]" role="status" data-testid="status-financial-scope-conflict">O produto selecionado não está vinculado à modalidade escolhida. A combinação não tem vendas classificadas.</p> : <span className="text-[10px] text-[#7b808b]" data-testid="status-financial-filter-scope">Filtros aplicados diretamente ao Scoreboard oficial.</span>}
          <button type="button" onClick={clearFilters} className="rounded-lg px-3 py-2 text-xs font-semibold text-[#6d7483] hover:bg-[#f2f8f9]" data-testid="button-financial-clear-filters">Limpar filtros</button>
        </div>
      </section>

      {scoreboard.isLoading || productsQuery.isLoading || modalitiesQuery.isLoading || goalsQuery.isLoading ? <div className="grid gap-5 lg:grid-cols-2" aria-label="Carregando dados financeiros" data-testid="loading-financial-charts">{[0, 1, 2, 3].map((item) => <div key={item} className="h-[300px] animate-pulse rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-5"><div className="h-4 w-36 rounded bg-[var(--z3-cyan-soft)]" /><div className="mt-7 h-56 rounded-2xl bg-[#f3f4f5]" /></div>)}</div>
        : (scoreboard.isError || productsQuery.isError || modalitiesQuery.isError || goalsQuery.isError) ? <div className="rounded-[22px] border border-[#ecd5d4] bg-[#fff9f8] p-6" role="alert" data-testid="error-financial-charts"><p className="font-bold text-[#673d3c]">Não foi possível carregar os dados financeiros.</p><p className="mt-1 text-xs text-[#666C7C]">Confira a conexão com o Scoreboard e tente novamente.</p><button type="button" onClick={refresh} className="mt-4 rounded-full bg-[var(--z3-cyan-ink-strong)] px-4 py-2 text-xs font-bold text-white" data-testid="button-retry-financial-charts">Tentar novamente</button></div>
          : !invalid && analytics && <>
            {!analytics.reconcilesByProduct || !analytics.reconcilesByMonth ? <p className="flex items-start gap-2 rounded-xl border border-[#ecd7aa] bg-[#f1f3f7] px-4 py-3 text-xs leading-5 text-[#765c31]" role="status" data-testid="warning-financial-reconciliation" data-pdf-hide-on-export><CircleAlert size={15} className="mt-0.5 shrink-0" />Os agrupamentos por produto ou mês não reconciliam com os totais oficiais deste recorte. Os totais do Scoreboard permanecem como referência.</p> : null}
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Totais financeiros do período" data-testid="summary-financial-totals" data-pdf-hide-on-export data-pdf-kpis={JSON.stringify([{ label: 'Faturamento bruto', value: money(analytics.totals.salesCents) }, { label: 'Estornos', value: money(analytics.totals.refundCents) }, { label: 'Líquido após estornos', value: money(analytics.totals.netCents) }, { label: 'Unidades vendidas', value: analytics.totals.quantity.toLocaleString('pt-BR') }])}>
              {[['Vendas registradas', money(analytics.totals.salesCents), 'bruto'], ['Estornos', money(analytics.totals.refundCents), 'estornos'], ['Líquido após estornos', money(analytics.totals.netCents), 'líquido'], ['Unidades vendidas', analytics.totals.quantity.toLocaleString('pt-BR'), 'unidades']].map(([label, value, id]) => <article key={id} className="rounded-2xl border border-[#e5e7ea] bg-[#fdfdfe] px-4 py-4" data-testid={`metric-financial-${id}`}><p className="text-[10px] font-bold uppercase tracking-[.09em] text-[#7b808b]">{label}</p><p className="mt-2 text-xl font-extrabold tracking-[-.04em] tabular-nums text-[#31343c]" data-testid={`text-financial-${id}`}>{value}</p></article>)}
            </section>
            <section className="grid gap-5 xl:grid-cols-2 [&>*]:min-w-0">
              <article className={chartBox} data-testid="chart-financial-modality" data-pdf-panel="financial-modality">
                <PdfPrintHeader title="Faturamento por modalidade" period={exportPeriod} filters={exportFilters} />
                  <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="vendas brutas" title="Por modalidade" detail="R$ registrados no período" /><DownloadPdfButton scope="financial-modality" title="Faturamento por modalidade" period={exportPeriod} compact disabled={pdfExportDisabled || !analytics} /></div>
                {analytics.byModality.length ? <ChartContainer role="img" aria-label="Colunas de vendas brutas por modalidade, em reais" config={{ sales: { label: 'Vendas brutas', color: '#049ab5' } }} className="dashboard-pdf-chart h-[300px] w-full"><BarChart data={analytics.byModality} margin={{ top: 24, right: 12, bottom: 8, left: 8 }}><CartesianGrid vertical={false} stroke="#e8ecf1" /><XAxis dataKey="name" interval="preserveStartEnd" tick={{ fill: palette.ink, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis tickFormatter={(value) => money(Number(value))} tick={{ fill: palette.muted, fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => money(Number(value))} labelStyle={{ color: palette.ink }} /><Bar dataKey="salesCents" name="Vendas brutas" radius={[6, 6, 0, 0]} maxBarSize={42}>{analytics.byModality.map((row) => extremeCell(modalityExtremes, row.name, '#049ab5'))}<LabelList dataKey="salesCents" content={topLabel((index) => { const row = analytics.byModality[index]; return row ? `${compactCents(row.salesCents)} · ${analytics.totals.salesCents > 0 ? formatPercent(row.salesCents / analytics.totals.salesCents * 100) : '—'}` : null; }, { fontSize: 9 })} /></Bar></BarChart></ChartContainer> : <ChartEmpty title="Sem vendas neste recorte" detail="Não há vendas brutas registradas por modalidade." />}
                <ExtremesLegend extremes={modalityExtremes} unit="venda" best={extremeText(analytics.byModality, modalityExtremes.maxKeys, (row) => row.name, (row) => row.name)} worst={extremeText(analytics.byModality, modalityExtremes.minKeys, (row) => row.name, (row) => row.name)} />
                <PdfPrintTable headers={['Modalidade', 'Faturamento bruto', '% do bruto']} rows={analytics.byModality.map((row) => [row.name, money(row.salesCents), analytics.totals.salesCents > 0 ? formatPercent(row.salesCents / analytics.totals.salesCents * 100) : '—'])} summary={['Total', money(analytics.totals.salesCents), '100%']} />
              </article>
              <article className={chartBox} data-testid="chart-financial-product" data-pdf-panel="financial-product">
                <PdfPrintHeader title="Faturamento por produto" period={exportPeriod} filters={exportFilters} />
                <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="vendas brutas" title="Por produto" detail="R$ registrados no período" /><DownloadPdfButton scope="financial-product" title="Faturamento por produto" period={exportPeriod} compact disabled={pdfExportDisabled || !analytics} /></div>
                {analytics.byProduct.length ? <ChartContainer role="img" aria-label="Colunas de vendas brutas por produto, em reais" config={{ sales: { label: 'Vendas brutas', color: '#049ab5' } }} className="dashboard-pdf-chart h-[300px] w-full"><BarChart data={analytics.byProduct} margin={{ top: 22, right: 12, bottom: 70, left: 8 }}><CartesianGrid vertical={false} stroke="#e8ecf1" /><XAxis dataKey="name" interval="preserveStartEnd" angle={-32} textAnchor="end" height={78} tick={{ fill: palette.ink, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis tickFormatter={(value) => money(Number(value))} tick={{ fill: palette.muted, fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => money(Number(value))} labelStyle={{ color: palette.ink }} /><Bar dataKey="salesCents" name="Vendas brutas" radius={[6, 6, 0, 0]} maxBarSize={42}>{analytics.byProduct.map((row) => extremeCell(productExtremes, row.name, '#049ab5'))}<LabelList dataKey="salesCents" content={topLabel((index) => { const row = analytics.byProduct[index]; return row && (analytics.byProduct.length <= 8 || extremeTone(productExtremes, row.name)) ? compactCents(row.salesCents) : null; }, { fontSize: 9 })} /></Bar></BarChart></ChartContainer> : <ChartEmpty title="Sem vendas neste recorte" detail="Não há produtos com vendas registradas." />}
                <ExtremesLegend extremes={productExtremes} unit="venda" best={extremeText(analytics.byProduct, productExtremes.maxKeys, (row) => row.name, (row) => row.name)} worst={extremeText(analytics.byProduct, productExtremes.minKeys, (row) => row.name, (row) => row.name)} />
                <PdfPrintTable headers={['Produto', 'Faturamento bruto']} rows={analytics.byProduct.map((row) => [row.name, money(row.salesCents)])} summary={['Total', money(analytics.totals.salesCents)]} />
              </article>
            </section>
            <section className="grid gap-5 xl:grid-cols-[1.25fr_.75fr]">
              <article className={chartBox} data-testid="chart-financial-monthly">
                <div data-pdf-panel="financial-timeline">
                <PdfPrintHeader title="Vendas, estornos e líquido" period={exportPeriod} filters={`${exportFilters} · Granularidade: ${timelineMode === 'daily' ? 'diária' : timelineMode === 'weekly' ? 'semanal' : 'mensal'}`} />
                <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="movimento no tempo" title="Vendas, estornos e líquido" detail="Colunas agrupadas · R$" /><DownloadPdfButton scope="financial-timeline" title="Vendas, estornos e líquido" period={exportPeriod} compact disabled={pdfExportDisabled || !analytics} /></div>
                <div className="mb-3 flex flex-wrap gap-1 rounded-full bg-[#f1f2f4] p-1" role="group" aria-label="Granularidade da evolução financeira" data-testid="group-financial-timeline" data-pdf-hide-on-export>
                  {(['daily', 'weekly', 'monthly'] as const).map((mode) => <button key={mode} type="button" aria-pressed={timelineMode === mode} onClick={() => setTimelineMode(mode)} className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${timelineMode === mode ? 'bg-[var(--z3-cyan-ink-strong)] text-white' : 'text-[#686D79]'}`} data-testid={`button-financial-timeline-${mode}`}>{mode === 'daily' ? 'Diária' : mode === 'weekly' ? 'Semanal' : 'Mensal'}</button>)}
                </div>
                {timelineRows.length ? <ChartContainer role="img" aria-label={`Vendas, estornos e líquido por período ${timelineMode === 'daily' ? 'diário' : timelineMode === 'weekly' ? 'semanal' : 'mensal'}, em reais`} config={{ salesCents: { label: 'Vendas', color: '#049ab5' }, refundCents: { label: 'Estornos', color: '#ec4647' }, netCents: { label: 'Líquido', color: '#008a17' } }} className="dashboard-pdf-chart h-[310px] w-full"><BarChart data={timelineRows} margin={{ top: 18, right: 8, bottom: 4, left: 6 }}><CartesianGrid vertical={false} stroke="#e8ecf1" /><XAxis dataKey="periodKey" interval="preserveStartEnd" tickFormatter={(value) => financialPeriodLabel(String(value), timelineMode)} tick={{ fill: palette.muted, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis tickFormatter={(value) => money(Number(value))} tick={{ fill: palette.muted, fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip labelFormatter={(label) => financialPeriodLabel(String(label), timelineMode)} formatter={(value, name) => [money(Number(value)), String(name)]} /><Bar dataKey="salesCents" name="Vendas" fill="#049ab5" radius={[4, 4, 0, 0]} /><Bar dataKey="refundCents" name="Estornos" fill="#ec4647" radius={[4, 4, 0, 0]} /><Bar dataKey="netCents" name="Líquido" fill="#008a17" radius={[4, 4, 0, 0]}>{timelineRows.length <= 12 && <LabelList dataKey="netCents" content={topLabel((index) => { const row = timelineRows[index]; return row ? compactCents(row.netCents) : null; }, { fill: palette.ink, fontSize: 9 })} />}</Bar><Legend verticalAlign="top" height={24} iconType="square" wrapperStyle={{ fontSize: 10 }} /></BarChart></ChartContainer> : <ChartEmpty title={`Sem dados ${timelineMode === 'daily' ? 'diários' : timelineMode === 'weekly' ? 'semanais' : 'mensais'}`} detail="O Scoreboard não retornou movimentações nesta granularidade e neste recorte." />}
                <PdfPrintTable headers={['Período', 'Vendas', 'Estornos', 'Líquido', 'Unidades']} rows={timelineRows.map((row) => [financialPeriodLabel(row.periodKey, timelineMode), money(row.salesCents), money(row.refundCents), money(row.netCents), row.quantity.toLocaleString('pt-BR')])} summary={['Total', money(analytics.totals.salesCents), money(analytics.totals.refundCents), money(analytics.totals.netCents), analytics.totals.quantity.toLocaleString('pt-BR')]} />
                </div>
              </article>
              <article className={chartBox} data-testid="chart-financial-share" data-pdf-panel="financial-share">
                <PdfPrintHeader title="Participação no faturamento bruto" period={exportPeriod} filters={exportFilters} />
                <div className="flex flex-wrap items-start justify-between gap-2"><SectionHeading eyebrow="composição das vendas" title="Participação no bruto" detail="Somente vendas acima de zero" /><div className="flex flex-wrap items-center gap-2"><div className="flex rounded-full bg-[#f1f2f4] p-1" role="group" aria-label="Agrupar participação por" data-testid="group-financial-share-mode" data-pdf-hide-on-export><button type="button" aria-pressed={shareBy === 'modality'} onClick={() => setShareBy('modality')} className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${shareBy === 'modality' ? 'bg-[var(--z3-cyan-ink-strong)] text-white' : 'text-[#686D79]'}`} data-testid="button-share-by-modality">Modalidade</button><button type="button" aria-pressed={shareBy === 'product'} onClick={() => setShareBy('product')} className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${shareBy === 'product' ? 'bg-[var(--z3-cyan-ink-strong)] text-white' : 'text-[#686D79]'}`} data-testid="button-share-by-product">Produto</button></div><DownloadPdfButton scope="financial-share" title="Participação no faturamento" period={exportPeriod} compact disabled={pdfExportDisabled || !analytics} /></div></div>
                {shareData.length ? <><div className="dashboard-pdf-chart h-[220px] w-full"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={shareData} dataKey="salesCents" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2} stroke="none">{shareData.map((slice, index) => <Cell key={slice.key} fill={financeColors[index % financeColors.length]} />)}</Pie><Tooltip formatter={(value) => money(Number(value))} labelStyle={{ color: palette.ink }} /></PieChart></ResponsiveContainer></div><div className="flex flex-wrap gap-x-4 gap-y-2" data-testid="legend-financial-share">{shareData.map((slice, index) => <span key={slice.key} className="inline-flex items-center gap-1.5 text-[10px] text-[#595f6c]" data-testid={`legend-financial-share-${slice.key}`}><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: financeColors[index % financeColors.length] }} />{slice.name}<b>{shareTotal ? ((slice.salesCents / shareTotal) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '0'}%</b></span>)}</div></> : <ChartEmpty title="Sem vendas positivas" detail="A participação considera apenas valores de vendas brutas maiores que zero." />}
                <PdfPrintTable headers={['Grupo', 'Faturamento bruto', 'Participação']} rows={shareData.map((row) => [row.name, money(row.salesCents), shareTotal ? `${(row.salesCents / shareTotal * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '0%'])} summary={['Total', money(shareTotal), '100%']} />
              </article>
            </section>
            <article className={chartBox} data-testid="chart-financial-quantity" data-pdf-panel="financial-quantity">
              <PdfPrintHeader title="Unidades vendidas por produto" period={exportPeriod} filters={exportFilters} />
              <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="volume vendido" title="Unidades por produto" detail="Soma das quantidades registradas, não contagem de vendas" /><DownloadPdfButton scope="financial-quantity" title="Unidades por produto" period={exportPeriod} compact disabled={pdfExportDisabled || !analytics} /></div>
              {analytics.byProduct.length ? <ChartContainer role="img" aria-label="Quantidade total de unidades vendidas por produto" config={{ quantity: { label: 'Unidades', color: '#8455ea' } }} className="dashboard-pdf-chart h-[300px] w-full"><BarChart data={analytics.byProduct} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 8 }}><CartesianGrid horizontal={false} stroke="#e8ecf1" /><XAxis type="number" tickFormatter={(value) => Number(value).toLocaleString('pt-BR')} tick={{ fill: palette.muted, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis type="category" dataKey="name" width={150} tick={{ fill: palette.ink, fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => [`${Number(value).toLocaleString('pt-BR')} unidades`, 'Quantidade']} labelStyle={{ color: palette.ink }} /><Bar dataKey="quantity" name="Unidades" fill="#8455ea" radius={[0, 6, 6, 0]} maxBarSize={22}><LabelList dataKey="quantity" position="right" fontSize={10} fontWeight={700} fill="#31343c" formatter={(value: unknown) => Number(value).toLocaleString('pt-BR')} /></Bar></BarChart></ChartContainer> : <ChartEmpty title="Sem unidades neste recorte" detail="Não há quantidades registradas por produto." />}
              <PdfPrintTable headers={['Produto', 'Unidades vendidas']} rows={analytics.byProduct.map((row) => [row.name, row.quantity.toLocaleString('pt-BR')])} summary={['Total', analytics.totals.quantity.toLocaleString('pt-BR')]} />
            </article>
            {productModalityConflict ? <p className="rounded-xl bg-[#f2f8f9] px-4 py-3 text-xs text-[#686D79]" data-testid="status-financial-goal-unavailable">Meta não comparada: o produto não pertence à modalidade selecionada.</p> : modalityId && !productId ? <p className="rounded-xl bg-[#f2f8f9] px-4 py-3 text-xs text-[#686D79]" data-testid="status-financial-goal-unavailable">Meta não exibida: o recorte por modalidade não corresponde a uma meta mensal geral ou por produto.</p> : productId && !selectedProduct ? <p className="rounded-xl bg-[#f2f8f9] px-4 py-3 text-xs text-[#686D79]" data-testid="status-financial-goal-unavailable">Meta não exibida: o produto selecionado não está disponível para comparação.</p> : comparison?.status === 'partial-range' ? <p className="rounded-xl bg-[#f2f8f9] px-4 py-3 text-xs text-[#686D79]" data-testid="status-financial-goal-partial-range">Meta mensal não aplicada: o recorte contém parte de meses ou filtra dias da semana.</p> : comparison?.status === 'partial' ? <p className="rounded-xl bg-[#eef0f4] px-4 py-3 text-xs text-[#765c31]" data-testid="status-financial-goal-partial">Cobertura parcial da meta: configurada para {comparison.configuredGoalCount} de {comparison.monthCount} meses. O combinado não é apresentado.</p> : comparison?.status === 'complete' ? <section className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] border border-[#d7cbf0] bg-[#f2eefa] px-5 py-4" data-testid="panel-financial-goal-comparison"><div><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#512E9E]">meta mensal · cobertura completa</p><p className="mt-1 text-lg font-extrabold text-[#331d63]" data-testid="text-financial-goal-target">{formatCents(comparison.targetCents)} <span className="text-xs font-medium text-[#676D7D]">de meta</span></p></div><div className="text-right"><p className="text-xs font-semibold text-[#515663]" data-testid="text-financial-goal-achievement">{(Number(comparison.achievementTenthsPercent) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% atingido</p><p className="mt-1 text-[10px] text-[#676D7D]" data-testid="text-financial-goal-actual">Realizado líquido: {money(analytics.totals.netCents)}</p><p className="mt-1 text-[10px] font-semibold text-[#515663]" data-testid="text-financial-goal-difference">{BigInt(analytics.totals.netCents) >= comparison.targetCents ? `Excedente: ${formatCents(BigInt(analytics.totals.netCents) - comparison.targetCents)}` : `Falta: ${formatCents(comparison.targetCents - BigInt(analytics.totals.netCents))}`}</p></div></section> : null}
          </>}
    </section>
  );
}

export default function OccupancyChartsPage() {
  // Dashboard é a entrada da área de gráficos: leitura rápida do mês.
  const [activeTab, setActiveTab] = useState<'dashboard' | 'occupancy' | 'financial' | 'contracts' | 'complete'>('dashboard');
  const filters = useOccupancyFilterState();
  const [monthToAdd, setMonthToAdd] = useState(currentOccupancyMonth());
  const viewMode = filters.viewMode;
  const setViewMode = (next: ViewMode) => updateOccupancyFilters({ viewMode: next });

  const filterProblem = occupancyFilterProblem(filters);
  const filterInvalid = Boolean(filterProblem);

  const params = useMemo<GetOccupancyRecordsParams>(() => occupancyQueryParams(filters), [filters]);

  const modalitiesQuery = useGetOccupancyModalities({
    query: {
      queryKey: getGetOccupancyModalitiesQueryKey(),
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      staleTime: 20_000,
    },
  });
  const filterOptionsQuery = useGetOccupancyRecords({ kind: 'all' }, {
    query: {
      queryKey: getGetOccupancyRecordsQueryKey({ kind: 'all' }),
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      staleTime: 20_000,
    },
  });
  const recordsQuery = useGetOccupancyRecords(params, {
    query: {
      queryKey: getGetOccupancyRecordsQueryKey(params),
      enabled: !filterInvalid,
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      staleTime: 20_000,
    },
  });
  const modalities = useMemo(
    () => [...(modalitiesQuery.data ?? [])].sort((a: OccupancyModality, b: OccupancyModality) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })),
    [modalitiesQuery.data],
  );
  const filterOptions = filterOptionsQuery.data ?? [];
  const startTimeOptions = useMemo(() => [...new Set(filterOptions.map((record) => record.startTime).filter((value): value is string => Boolean(value)))].sort(), [filterOptions]);
  const yearOptions = useMemo(() => [...new Set([currentOccupancyMonth().slice(0, 4), ...filterOptions.map((record) => record.month.slice(0, 4))])].sort().reverse(), [filterOptions]);
  const analyticsMonths = useMemo(
    () => occupancyAnalyticsMonths(filters),
    [filters.periodMode, filters.months, filters.year, filters.quarter],
  );

  const analyticsFilters = useMemo(() => ({
    viewMode,
    ...(analyticsMonths ? { selectedMonths: analyticsMonths } : {}),
    ...(filters.periodMode === 'day' && filters.day ? { fromDate: filters.day, toDate: filters.day } : {}),
    ...(filters.periodMode === 'range' && filters.fromDate && filters.toDate && filters.fromDate <= filters.toDate ? { fromDate: filters.fromDate, toDate: filters.toDate } : {}),
    modalityId: filters.modalityId || undefined,
    startTimes: filters.startTimes,
    weekdays: filters.weekdays,
  }), [viewMode, analyticsMonths, filters.periodMode, filters.day, filters.fromDate, filters.toDate, filters.modalityId, filters.startTimes, filters.weekdays]);
  const analytics = useMemo(
    () => buildOccupancyChartAnalytics(filterInvalid ? [] : recordsQuery.data ?? [], analyticsFilters),
    [filterInvalid, recordsQuery.data, analyticsFilters],
  );

  const refresh = () => {
    void Promise.all([modalitiesQuery.refetch(), filterOptionsQuery.refetch(), ...(filterInvalid ? [] : [recordsQuery.refetch()])]);
  };
  const isRefreshing = modalitiesQuery.isFetching || recordsQuery.isFetching || filterOptionsQuery.isFetching;
  const selectedModality = modalities.find((item) => item.id === filters.modalityId);
  const donutData = analytics.donut
    ? [
      { name: 'Ocupada', value: Math.min(100, Math.max(0, analytics.donut.occupied)), fill: palette.purple },
      { name: 'Complemento', value: Math.max(0, 100 - Math.min(100, Math.max(0, analytics.donut.occupied))), fill: '#e3e4e8' },
    ]
    : [];
  const comparisonData = analytics.comparison.map((item) => ({
    ...item,
    label: item.modalityName,
  }));
  const evolutionData = analytics.evolution
    .map((point) => ({ ...point, label: periodLabel(point.period, viewMode), value: point.percentage }));
  const supportRows = analytics.supportRows;
  const comparisonMax = percentAxisMax(comparisonData.map((item) => item.percentage));
  const evolutionMax = percentAxisMax(evolutionData.map((item) => item.value));
  const hourMax = percentAxisMax(analytics.byHour.map((item) => item.percentage));
  const weekdayMax = percentAxisMax(analytics.byWeekday.map((item) => item.percentage));
  const comparisonExtremes = findChartExtremes(comparisonData, (row) => row.modalityId, (row) => row.percentage);
  const hourExtremes = findChartExtremes(analytics.byHour, (row) => row.key, (row) => row.percentage);
  const weekdayExtremes = findChartExtremes(analytics.byWeekday, (row) => row.key, (row) => row.percentage);
  const evolutionExtremes = findChartExtremes(evolutionData, (row) => row.period, (row) => row.value);
  const breakdown = analytics.totals.aggregatorBreakdown;
  const hasBreakdown = breakdown.detailedClassCount > 0;
  const originByMonth = analytics.aggregatorsByMonth.map((month) => {
    const value = (key: string) => month.origin.rows.find((row) => row.key === key)?.presences ?? 0;
    return { month: month.month, label: formatMonthKey(month.month), house: value('house'), totalPass: value('totalPass'), gympass: value('gympass'), classPass: value('classPass'), unspecified: value('aggregatorUnspecified'), unknown: value('unknown'), total: month.totalPresences };
  });
  const anyError = modalitiesQuery.isError || recordsQuery.isError || filterOptionsQuery.isError;
  const initialLoading = modalitiesQuery.isLoading || filterOptionsQuery.isLoading || (!filterInvalid && recordsQuery.isLoading);
  const occupancyPdfExportDisabled = initialLoading || isRefreshing || anyError;
  const hasContent = analytics.supportRows.length > 0;
  const occupancyExportPeriod = filters.periodMode === 'day' ? formatDay(filters.day)
    : filters.periodMode === 'range' ? `${filters.fromDate ? formatDay(filters.fromDate) : '—'} a ${filters.toDate ? formatDay(filters.toDate) : '—'}`
      : filters.periodMode === 'months' ? filters.months.map(formatMonthKey).join(', ') || 'Nenhum mês selecionado'
        : filters.year ? `Ano ${filters.year}${filters.quarter ? ` · ${filters.quarter}º trimestre` : ''}` : 'Todo o histórico';
  const occupancyExportFilters = `${occupancyFilterSummary(filters)} · Modalidade: ${selectedModality?.name ?? (filters.modalityId ? 'selecionada' : 'todas')} · Turma: ${filters.className.trim() || 'todas'} · Horários: ${filters.startTimes.length ? filters.startTimes.map((time) => time.slice(0, 5)).join(', ') : 'todos'} · Dias: ${filters.weekdays.length ? filters.weekdays.map(getWeekdayNameForIsoDay).join(', ') : 'todos'}`;

  const addMonth = () => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthToAdd) || filters.months.includes(monthToAdd)) return;
    updateOccupancyFilters({ months: [...filters.months, monthToAdd].sort() });
  };

  if (activeTab === 'dashboard') {
    return <OperationDashboard onOccupancy={() => setActiveTab('occupancy')} onFinancial={() => setActiveTab('financial')} onContracts={() => setActiveTab('contracts')} onComplete={() => setActiveTab('complete')} />;
  }
  if (activeTab === 'financial') {
    return <FinancialCharts onOccupancy={() => setActiveTab('occupancy')} onContracts={() => setActiveTab('contracts')} onComplete={() => setActiveTab('complete')} onDashboard={() => setActiveTab('dashboard')} />;
  }
  if (activeTab === 'contracts') {
    return <ActiveContractsDashboard onOccupancy={() => setActiveTab('occupancy')} onFinancial={() => setActiveTab('financial')} onComplete={() => setActiveTab('complete')} onDashboard={() => setActiveTab('dashboard')} />;
  }
  if (activeTab === 'complete') {
    return <CompleteManagementDashboard
      onOccupancy={() => setActiveTab('occupancy')}
      onFinancial={() => setActiveTab('financial')}
      onContracts={() => setActiveTab('contracts')}
      onDashboard={() => setActiveTab('dashboard')}
    />;
  }

  return (
    <section className="pdf-report-root space-y-5" aria-label="Gráficos de Check-in e Ocupação" data-testid="page-occupancy-charts">
      <div data-pdf-hide-on-export className="flex flex-col justify-between gap-4 rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#848891]">zero3 pro <span className="mx-1 text-[#abafb8]">/</span> gráficos</p>
          <h1 className="mt-1 font-[family-name:var(--app-font-serif)] text-3xl font-extrabold leading-none tracking-[-.07em] text-[#31343c] sm:text-[2.6rem]">Check-in e Ocupação<span className="ml-1 text-[var(--z3-purple)]">.</span></h1>
          <p className="mt-2 text-xs text-[#7b808b]">Percentuais registrados por período, turma e modalidade.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start rounded-full bg-[#f3f4f5] p-1 sm:self-auto" aria-label="Área de gráficos">
          <button type="button" onClick={() => setActiveTab('dashboard')} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" data-testid="switch-graficos-dashboard">Dashboard</button>
          <span className="rounded-full bg-[var(--z3-cyan-soft)] px-4 py-2 text-xs font-bold text-[var(--z3-cyan-ink-strong)]" aria-current="page" data-testid="switch-graficos-ocupacao">Check-in</span>
          <button type="button" onClick={() => setActiveTab('financial')} className="flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" aria-label="Abrir gráficos de faturamento" data-testid="switch-graficos-faturamento">
            Faturamento
          </button>
          <button type="button" onClick={() => setActiveTab('contracts')} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" aria-label="Abrir contratos ativos" data-testid="switch-graficos-contratos">Contratos ativos</button>
          <button type="button" onClick={() => setActiveTab('complete')} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" aria-label="Abrir painel completo" data-testid="switch-graficos-completa">Completa</button>
        </div>
      </div>

      <div className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" data-testid="panel-occupancy-filters" data-pdf-hide-on-export>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2"><SlidersHorizontal size={15} className="text-[var(--z3-cyan-ink)]" /><h2 className="text-sm font-extrabold text-[#3f444e]">Filtros do gráfico</h2></div>
          <div className="flex gap-2">
            <button type="button" onClick={clearOccupancyFilters} className="h-9 rounded-full px-3 text-xs font-bold text-[#595f6c] transition hover:bg-[#f3f8f9]" data-testid="button-clear-occupancy-chart-filters">Limpar filtros</button>
            <button type="button" onClick={refresh} disabled={isRefreshing} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e3e5e8] px-3 text-xs font-bold text-[#595f6c] transition hover:bg-[#f3f8f9] disabled:cursor-wait disabled:opacity-60" data-testid="button-refresh-occupancy-charts">
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} /> Atualizar
            </button>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          <div>
            <label className={labelClass} htmlFor="occupancy-period-mode">Período</label>
            <div className="relative">
              <select id="occupancy-period-mode" className={fieldClass} value={filters.periodMode} onChange={(event) => changeOccupancyPeriod(event.target.value as OccupancyPeriodMode)} data-testid="select-occupancy-period-mode">
                <option value="all">Todo o histórico</option><option value="day">Um dia</option><option value="range">Intervalo</option><option value="months">Mês ou meses</option>
              </select><ChevronDown size={14} className="pointer-events-none absolute right-3 top-4 text-[#7a8190]" />
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="occupancy-chart-year">Ano</label>
            <select id="occupancy-chart-year" className={fieldClass} value={filters.year} onChange={(event) => updateOccupancyYear(event.target.value)} data-testid="select-occupancy-chart-year" disabled={filters.periodMode === 'day' || filters.periodMode === 'range'}>
              <option value="">Todos os anos</option>{yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="occupancy-chart-quarter">Trimestre</label>
            <select id="occupancy-chart-quarter" className={fieldClass} value={filters.quarter} onChange={(event) => updateOccupancyQuarter(event.target.value)} data-testid="select-occupancy-chart-quarter" disabled={filters.periodMode === 'day' || filters.periodMode === 'range'}>
              <option value="">Todos os trimestres</option><option value="1">1º · jan–mar</option><option value="2">2º · abr–jun</option><option value="3">3º · jul–set</option><option value="4">4º · out–dez</option>
            </select>
          </div>
          {filters.periodMode === 'day' && <div>
            <label className={labelClass} htmlFor="occupancy-chart-day">Dia</label>
            <input id="occupancy-chart-day" type="date" className={fieldClass} value={filters.day} onChange={(event) => updateOccupancyFilters({ day: event.target.value })} data-testid="input-occupancy-chart-day" />
          </div>}
          {filters.periodMode === 'range' && <>
            <div><label className={labelClass} htmlFor="occupancy-chart-from">De</label><input id="occupancy-chart-from" type="date" className={fieldClass} value={filters.fromDate} onChange={(event) => updateOccupancyFilters({ fromDate: event.target.value })} data-testid="input-occupancy-chart-from" /></div>
            <div><label className={labelClass} htmlFor="occupancy-chart-to">Até</label><input id="occupancy-chart-to" type="date" className={fieldClass} value={filters.toDate} onChange={(event) => updateOccupancyFilters({ toDate: event.target.value })} data-testid="input-occupancy-chart-to" /></div>
          </>}
          {filters.periodMode === 'months' && <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="occupancy-chart-month">Meses selecionados</label>
            <div className="flex gap-2">
              <input id="occupancy-chart-month" type="month" className={fieldClass} value={monthToAdd} onChange={(event) => setMonthToAdd(event.target.value)} data-testid="input-occupancy-chart-month" />
              <button type="button" onClick={addMonth} disabled={!monthToAdd || filters.months.includes(monthToAdd)} className="mt-1.5 h-10 shrink-0 rounded-xl bg-[var(--z3-cyan-soft)] px-4 text-xs font-bold text-[var(--z3-cyan-ink-strong)] transition hover:bg-[#d9edf0] disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-add-occupancy-month">Adicionar</button>
            </div>
            <div className="mt-2 flex min-h-7 flex-wrap gap-1.5" data-testid="list-occupancy-chart-months">
              {filters.months.map((month) => <span key={month} className="inline-flex items-center gap-2 rounded-full bg-[#edf5f6] px-3 py-1 text-[11px] font-bold capitalize text-[var(--z3-cyan-ink-strong)]" data-testid={`chip-occupancy-chart-month-${month}`}>
                {formatMonthKey(month)}<button type="button" aria-label={`Remover ${formatMonthKey(month)}`} onClick={() => updateOccupancyFilters({ months: filters.months.filter((item) => item !== month) })} className="text-[#20727e] hover:text-[#17535c]" data-testid={`button-remove-occupancy-month-${month}`}>×</button>
              </span>)}
              {filters.months.length === 0 && <span className="py-1 text-xs text-[#888C97]">Adicione ao menos um mês.</span>}
            </div>
          </div>}
          <div>
            <label className={labelClass} htmlFor="occupancy-chart-modality">Modalidade</label>
            <PurpleSelect
              value={filters.modalityId || '__all_modalities__'}
              onValueChange={(value) => updateOccupancyFilters({ modalityId: value === '__all_modalities__' ? '' : value })}
              className="mt-1.5 rounded-xl"
              testId="select-occupancy-chart-modality"
              options={[
                { value: '__all_modalities__', label: 'Todas as modalidades' },
                ...modalities.map((modality) => ({ value: modality.id, label: modality.name })),
              ]}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="occupancy-chart-class">Turma / horário <span className="font-medium normal-case tracking-normal">(opcional)</span></label>
            <input id="occupancy-chart-class" type="search" maxLength={120} className={fieldClass} placeholder="Todas as turmas" value={filters.className} onChange={(event) => updateOccupancyFilters({ className: event.target.value })} data-testid="input-occupancy-chart-class" />
          </div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <fieldset><legend className={labelClass}>Horário inicial</legend><div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="filters-occupancy-chart-times">
            {startTimeOptions.map((time) => {
              const selected = filters.startTimes.includes(time);
              return <label key={time} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold tabular-nums ${selected ? 'border-[var(--z3-cyan-ink)] bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink-strong)]' : 'border-[#e3e5e8] bg-white text-[#6c717e]'}`}>
                <input type="checkbox" checked={selected} onChange={() => updateOccupancyFilters({ startTimes: selected ? filters.startTimes.filter((item) => item !== time) : [...filters.startTimes, time].sort() })} className="accent-[var(--z3-cyan-ink)]" data-testid={`filter-occupancy-chart-time-${time.replace(':', '')}`} />{time}
              </label>;
            })}
            {!startTimeOptions.length && <span className="text-xs text-[#888C97]">Os horários aparecem após cadastrar aulas.</span>}
          </div></fieldset>
          <fieldset><legend className={labelClass}>Dia da semana</legend><div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="filters-occupancy-chart-weekdays">
            {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((day, index) => {
              const weekday = index + 1;
              const selected = filters.weekdays.includes(weekday);
              return <label key={day} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold ${selected ? 'border-[var(--z3-cyan-ink)] bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink-strong)]' : 'border-[#e3e5e8] bg-white text-[#6c717e]'}`}>
                <input type="checkbox" checked={selected} onChange={() => updateOccupancyFilters({ weekdays: selected ? filters.weekdays.filter((item) => item !== weekday) : [...filters.weekdays, weekday].sort() })} className="accent-[var(--z3-cyan-ink)]" data-testid={`filter-occupancy-chart-weekday-${weekday}`} />{day}
              </label>;
            })}
          </div></fieldset>
        </div>
        {(filters.startTimes.length > 0 || filters.weekdays.length > 0) && <p className="mt-3 text-[10px] leading-4 text-[#848891]" role="status" data-testid="status-occupancy-chart-daily-only-filter">Horário e dia da semana filtram aulas diárias; registros mensais legados não têm esses dados.</p>}
        <p className="mt-3 text-[10px] font-semibold text-[#6d7483]" data-testid="text-occupancy-chart-applied-filters">Recorte aplicado: {occupancyFilterSummary(filters)}{filters.modalityId ? ` · ${modalities.find((modality) => modality.id === filters.modalityId)?.name ?? 'Modalidade'}` : ''}{filters.className.trim() ? ` · Turma ${filters.className.trim()}` : ''}</p>
        {filterProblem && <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-[#a24f4d]" role="alert" data-testid="status-invalid-occupancy-filter"><CircleAlert size={14} />{filterProblem}</p>}
      </div>

      {initialLoading ? <div className="grid gap-5 lg:grid-cols-2" aria-label="Carregando gráficos de ocupação" data-testid="loading-occupancy-charts">
        {[0, 1, 2].map((item) => <div key={item} className="min-h-[310px] animate-pulse rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-5"><div className="h-3 w-24 rounded bg-[var(--z3-cyan-soft)]" /><div className="mt-4 h-5 w-40 rounded bg-[var(--z3-cyan-soft)]" /><div className="mt-8 h-48 rounded-2xl bg-[#f3f4f5]" /></div>)}
      </div> : anyError ? <div className="rounded-[22px] border border-[#ecd5d4] bg-[#fff9f8] p-6" role="alert" data-testid="error-occupancy-charts">
        <div className="flex items-start gap-3"><CircleAlert size={18} className="mt-0.5 text-[#ad5955]" /><div><h2 className="text-sm font-extrabold text-[#673d3c]">Não foi possível montar os gráficos</h2>
          <p className="mt-1 text-xs leading-5 text-[#666C7C]">{formatError(recordsQuery.error ?? filterOptionsQuery.error ?? modalitiesQuery.error)}</p>
          <button type="button" onClick={refresh} className="mt-4 rounded-full bg-[var(--z3-cyan-ink-strong)] px-4 py-2 text-xs font-bold text-white hover:bg-[#195f6a]" data-testid="button-retry-occupancy-charts">Tentar novamente</button>
        </div></div>
      </div> : filterInvalid ? null : !hasContent ? <div className="rounded-[22px] border border-dashed border-[#dadce1] bg-[#f9fcfc] px-6 py-12 text-center" data-testid="empty-occupancy-records">
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]"><CalendarDays size={19} /></span>
        <h2 className="mt-4 text-base font-extrabold text-[#3f444e]">Nenhum percentual neste recorte</h2>
        <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[#7b808b]">Ajuste o período ou a turma. Os gráficos exibem apenas percentuais persistidos, sem completar dias ou meses ausentes.</p>
      </div> : <>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores de ocupação" data-testid="occupancy-indicators" data-pdf-hide-on-export data-pdf-kpis={JSON.stringify([{ label: 'Taxa de ocupação', value: formatPercent(analytics.totals.percentage) }, { label: 'Total de presenças', value: formatCount(analytics.totals.presences) }, { label: 'Vagas ofertadas', value: formatCount(analytics.totals.capacity) }, { label: 'Aulas registradas', value: formatCount(analytics.totals.classes) }])}>
          <article className="rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_10px_28px_-28px_rgba(55,40,72,.3)]" data-testid="metric-occupancy-classes">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Aulas registradas</p>
            <p className="mt-2 font-[family-name:var(--app-font-serif)] text-2xl font-extrabold tabular-nums tracking-[-.05em] text-[#31343c]">{formatCount(analytics.totals.classes)}</p>
            <p className="mt-1 text-[10px] text-[#7b808b]">No recorte aplicado</p>
          </article>
          <article className="rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_10px_28px_-28px_rgba(55,40,72,.3)]" data-testid="metric-occupancy-presences">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Total de presenças</p>
            <p className="mt-2 font-[family-name:var(--app-font-serif)] text-2xl font-extrabold tabular-nums tracking-[-.05em] text-[#31343c]">{formatCount(analytics.totals.presences)}</p>
            <p className="mt-1 text-[10px] text-[#7b808b]">Soma das aulas medidas</p>
          </article>
          <article className="rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_10px_28px_-28px_rgba(55,40,72,.3)]" data-testid="metric-occupancy-capacity">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Vagas ofertadas</p>
            <p className="mt-2 font-[family-name:var(--app-font-serif)] text-2xl font-extrabold tabular-nums tracking-[-.05em] text-[#31343c]">{formatCount(analytics.totals.capacity)}</p>
            <p className="mt-1 text-[10px] text-[#7b808b]">Capacidade total das aulas medidas</p>
          </article>
          <article className="rounded-[20px] border border-[#d6ebee] bg-[#f5fafb] p-4 shadow-[0_10px_28px_-28px_rgba(55,40,72,.3)]" data-testid="metric-occupancy-rate">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#1e6d79]">Taxa de ocupação</p>
            <p className="mt-2 font-[family-name:var(--app-font-serif)] text-2xl font-extrabold tabular-nums tracking-[-.05em] text-[var(--z3-cyan-ink-strong)]">{formatPercent(analytics.totals.percentage)}</p>
            <p className="mt-1 text-[10px] text-[#7b808b]">{analytics.totals.percentage == null ? 'Sem base de presenças e vagas' : `${formatCount(analytics.totals.presences)} de ${formatCount(analytics.totals.capacity)} presenças/vagas`}</p>
          </article>
        </section>
        <section className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" aria-label="Indicadores de agregadores e check-in" data-testid="panel-occupancy-aggregators" data-pdf-panel="occupancy-aggregators">
          <PdfPrintHeader title="Agregadores e check-in" period={occupancyExportPeriod} filters={occupancyExportFilters} />
          <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="agregadores · check-in" title="Participação nas aulas" detail="Contagem de presenças em aulas, não de pessoas únicas." /><DownloadPdfButton scope="occupancy-aggregators" title="Agregadores e check-in" period={occupancyExportPeriod} compact disabled={occupancyPdfExportDisabled} /></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <article className="rounded-2xl border border-[#e5e7ea] bg-[#fdfdfe] p-4" data-testid="metric-occupancy-aggregator-presences">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Presenças agregadoras</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#31343c]">{analytics.totals.aggregatorPresences === null ? 'Não informado' : formatCount(analytics.totals.aggregatorPresences)}</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">{formatCount(analytics.totals.aggregatorInformedClassCount)} de {formatCount(analytics.totals.measuredClassCount)} aulas com dado informado</p>
            </article>
            <article className="rounded-2xl border border-[#e5e7ea] bg-[#fdfdfe] p-4" data-testid="metric-occupancy-aggregator-total-presences">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Total de presenças</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#31343c]">{formatCount(analytics.totals.presences)}</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">Agregadores já estão incluídos neste total</p>
            </article>
            <article className="rounded-2xl border border-[#e5e7ea] bg-[#fdfdfe] p-4" data-testid="metric-occupancy-aggregator-share">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Participação agregadores</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--z3-cyan-ink-strong)]">{formatPercent(analytics.totals.aggregatorSharePercentage)}</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">{analytics.totals.aggregatorSharePercentage === null ? 'Cobertura incompleta ou sem presenças' : `${formatCount(analytics.totals.otherPresences)} demais presenças`}</p>
            </article>
            <article className="rounded-2xl border border-[#e5e7ea] bg-[#f5fafb] p-4" data-testid="metric-occupancy-aggregator-goal">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#1e6d79]">Meta mensal</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--z3-cyan-ink-strong)]">Meta não definida</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">A comparação depende de uma meta cadastrada</p>
            </article>
          </div>
          <div className="mt-5 rounded-2xl border border-[#ecedef] bg-white p-4" data-testid="panel-occupancy-aggregator-platforms">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#3f444e]">De onde vêm as presenças</h3>
              <span className="text-[10px] text-[#7b808b]">{hasBreakdown ? `TotalPass, Gympass e ClassPass detalhados em ${formatCount(breakdown.detailedClassCount)} aula(s)` : 'Preencha TotalPass, Gympass e ClassPass no check-in para detalhar'}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
              {analytics.studentOrigin.rows.map((row) => <article key={row.key} className="rounded-xl border border-[#eef0f3] px-3 py-2.5" data-testid={`metric-occupancy-origin-${row.key}`}>
                <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-[#5f6470]"><i className="h-2 w-2 rounded-sm" style={{ backgroundColor: originColors[row.key] }} />{row.label}</p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-[#31343c]">{formatCount(row.presences)}</p>
                <p className="text-[10px] tabular-nums text-[#7b808b]">{formatPercent(row.share)} das presenças</p>
              </article>)}
            </div>
            {originByMonth.length > 0 && <ChartContainer role="img" aria-label="Presenças por origem em cada mês: casa, TotalPass, Gympass, ClassPass e sem detalhe" config={{ house: { label: 'Alunos da casa', color: originColors.house } }} className="mt-4 h-[240px] w-full">
              <BarChart data={originByMonth} margin={{ top: 8, right: 8, bottom: 4, left: -12 }}>
                <CartesianGrid vertical={false} stroke="#eef0f3" />
                <XAxis dataKey="label" tick={{ fill: palette.ink, fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={(value) => Number(value).toLocaleString('pt-BR')} tick={{ fill: palette.muted, fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(value, name) => [`${formatCount(Number(value))} presenças`, String(name)]} />
                <Legend verticalAlign="top" height={26} iconType="square" wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="house" name="Alunos da casa" stackId="origin" fill={originColors.house} />
                <Bar dataKey="totalPass" name="TotalPass" stackId="origin" fill={originColors.totalPass} />
                <Bar dataKey="gympass" name="Gympass" stackId="origin" fill={originColors.gympass} />
                <Bar dataKey="classPass" name="ClassPass" stackId="origin" fill={originColors.classPass} />
                <Bar dataKey="unspecified" name="Agregador sem detalhe" stackId="origin" fill={originColors.aggregatorUnspecified} />
                <Bar dataKey="unknown" name="Sem informação" stackId="origin" fill={originColors.unknown} radius={[4, 4, 0, 0]}>
                  <LabelList dataKey="total" content={topLabel((index) => { const row = originByMonth[index]; return row ? formatCount(row.total) : null; })} />
                </Bar>
              </BarChart>
            </ChartContainer>}
            <p className="mt-2 text-[10px] leading-4 text-[#7b808b]">Alunos da casa = presenças − agregadores nas aulas com o total informado. Aulas sem dado de agregador ficam em “Sem informação”, nunca como casa.</p>
          </div>
          <div className="mt-5 rounded-2xl border border-[#ecedef] bg-[#fafcfc] p-4" data-testid="panel-occupancy-aggregator-monthly">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#3f444e]">Comparativo mensal</h3>
              <span className="text-[10px] text-[#7b808b]">Percentual só aparece quando todas as aulas medidas têm o dado.</span>
            </div>
            {analytics.aggregatorsByMonth.length ? (
              <div className="space-y-3">
                {analytics.aggregatorsByMonth.map((month) => {
                  const maxAggregators = Math.max(1, ...analytics.aggregatorsByMonth.map((item) => item.aggregatorPresences ?? 0));
                  const barWidth = month.aggregatorPresences === null ? 0 : month.aggregatorPresences / maxAggregators * 100;
                  return <div key={month.month} className="grid gap-2 sm:grid-cols-[90px_1fr_auto] sm:items-center" data-testid={`row-occupancy-aggregator-month-${month.month}`}>
                    <span className="text-[11px] font-bold text-[var(--z3-cyan-ink-strong)]">{formatMonthKey(month.month)}</span>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--z3-cyan-soft)]" role="img" aria-label={`${formatMonthKey(month.month)}: ${month.aggregatorPresences === null ? 'agregadores não informados' : `${formatCount(month.aggregatorPresences)} presenças agregadoras`}`}>
                      <div className="h-full rounded-full bg-[var(--z3-cyan-ink)]" style={{ width: `${barWidth}%` }} />
                    </div>
                    <span className="text-[10px] tabular-nums text-[#686D79]">
                      {month.aggregatorPresences === null ? 'Não informado' : `${formatCount(month.aggregatorPresences)} agregadores`}
                      {month.breakdown.detailedClassCount > 0 ? ` (TotalPass ${formatCount(month.breakdown.totalPass)} · Gympass ${formatCount(month.breakdown.gympass)} · ClassPass ${formatCount(month.breakdown.classPass)}${month.breakdown.unspecified ? ` · sem detalhe ${formatCount(month.breakdown.unspecified)}` : ''})` : ''}
                      {' · '}{formatCount(month.totalPresences)} presenças
                      {' · '}{month.sharePercentage === null ? `cobertura ${month.aggregatorInformedClassCount}/${month.measuredClassCount}` : formatPercent(month.sharePercentage)}
                    </span>
                  </div>;
                })}
              </div>
            ) : <p className="text-xs text-[#7b808b]">Nenhuma aula medida neste recorte.</p>}
          </div>
          <PdfPrintTable
            headers={['Mês', 'Agregadores', 'TotalPass', 'Gympass', 'ClassPass', 'Sem detalhe', 'Presenças totais', 'Participação', 'Aulas informadas']}
            rows={analytics.aggregatorsByMonth.map((row) => [formatMonthKey(row.month), row.aggregatorPresences == null ? 'Não informado' : formatCount(row.aggregatorPresences), formatCount(row.breakdown.totalPass), formatCount(row.breakdown.gympass), formatCount(row.breakdown.classPass), formatCount(row.breakdown.unspecified), formatCount(row.totalPresences), formatPercent(row.sharePercentage), `${formatCount(row.aggregatorInformedClassCount)} de ${formatCount(row.measuredClassCount)}`])}
          />
        </section>
        {analytics.totals.legacyRecordCount > 0 && <p className="rounded-xl bg-[#f2f8f9] px-4 py-2.5 text-[10px] leading-4 text-[#686D79]" role="status" data-testid="status-occupancy-legacy-count">{formatCount(analytics.totals.legacyRecordCount)} registro(s) legado(s) sem presenças/vagas permanecem fora do cálculo ponderado.</p>}
        <div className="grid gap-5 lg:grid-cols-[.9fr_1.1fr]">
          <section className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" data-testid="card-occupancy-donut" data-pdf-panel="occupancy-donut">
            <PdfPrintHeader title="Ocupação e capacidade restante" period={occupancyExportPeriod} filters={occupancyExportFilters} />
            <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="ocupação calculada" title="Ocupação e capacidade restante" detail={selectedModality?.name ?? 'Todas as modalidades'} /><DownloadPdfButton scope="occupancy-donut" title="Ocupação e capacidade restante" period={occupancyExportPeriod} compact disabled={occupancyPdfExportDisabled} /></div>
            {analytics.donut ? <>
              <div className="mb-2 flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-[#f5fafb] px-4 py-3">
                <div><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#1e6d79]">Taxa real</p><p className="mt-1 font-[family-name:var(--app-font-serif)] text-3xl font-extrabold tracking-[-.06em] text-[var(--z3-cyan-ink-strong)]" data-testid="text-occupancy-donut-real-rate">{formatPercent(analytics.donut.occupied)}</p></div>
                {analytics.donut.occupied > 100 && <p className="max-w-[230px] text-right text-[10px] font-semibold leading-4 text-[#765c31]" data-testid="text-occupancy-capacity-exceeded">{analytics.donut.presences != null && analytics.donut.capacity != null ? `Excedente: ${formatCount(analytics.donut.presences - analytics.donut.capacity)} presença(s) acima das vagas` : `Ocupação acima da capacidade em ${formatPercent(analytics.donut.occupied - 100)} p.p.`}</p>}
              </div>
              <div className="dashboard-pdf-chart relative mx-auto h-[220px] max-w-[360px]" role="img" aria-label={`${selectedModality?.name ?? 'Todas as modalidades'}: ${formatPercent(analytics.donut.occupied)} de ocupação real e ${formatPercent(analytics.donut.unoccupied)} de complemento visual`}>
                <ChartContainer config={{ occupied: { label: 'Ocupada', color: palette.purple }, unoccupied: { label: 'Complemento', color: '#e3e4e8' } }} className="h-full w-full">
                  <PieChart>
                    <Pie data={donutData} dataKey="value" nameKey="name" innerRadius="65%" outerRadius="88%" paddingAngle={2} stroke="none">
                      {donutData.map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                    </Pie>
                  <Tooltip formatter={(value, name) => [String(name) === 'Ocupada' ? formatPercent(analytics.donut?.occupied) : formatPercent(Number(value)), String(name)]} />
                  </PieChart>
                </ChartContainer>
              </div>
              <div className="mt-1 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs">
                <span className="inline-flex items-center gap-2 text-[#595f6c]"><i className="h-2.5 w-2.5 rounded-sm bg-[var(--z3-cyan-ink)]" />Ocupada <b>{formatPercent(analytics.donut.occupied)}</b></span>
                <span className="inline-flex items-center gap-2 text-[#595f6c]"><i className="h-2.5 w-2.5 rounded-sm bg-[#e3e4e8]" />Complemento <b>{formatPercent(analytics.donut.unoccupied)}</b></span>
              </div>
              <p className="mt-3 text-center text-[10px] text-[#7b808b]" data-testid="text-occupancy-donut-source">
                {sourceLabel(analytics.donut.source)}
              </p>
              <CoverageNote covered={analytics.donut.coveredPeriods} available={analytics.donut.availablePeriods} />
            </> : <ChartEmpty title="Sem base para calcular" detail="A rosca exige contagens agregáveis ou uma única observação percentual numa modalidade e período definidos." />}
            <PdfPrintTable headers={['Indicador', 'Valor']} rows={[
              ['Ocupação', formatPercent(analytics.donut?.occupied)],
              ['Complemento', formatPercent(analytics.donut?.unoccupied)],
              ['Presenças', formatCount(analytics.donut?.presences ?? null)],
              ['Capacidade', formatCount(analytics.donut?.capacity ?? null)],
              ['Fonte', analytics.donut ? sourceLabel(analytics.donut.source) : 'Sem dados'],
            ]} />
          </section>

          <section className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" data-testid="card-occupancy-comparison" data-pdf-panel="occupancy-comparison">
            <PdfPrintHeader title="Comparativo de ocupação por modalidade" period={occupancyExportPeriod} filters={occupancyExportFilters} />
            <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="mesmo período selecionado" title="Comparativo por modalidade" detail={comparisonMax > 100 ? `Escala até ${formatPercent(comparisonMax)}` : 'Escala de 0 a 100%'} /><DownloadPdfButton scope="occupancy-comparison" title="Comparativo por modalidade" period={occupancyExportPeriod} compact disabled={occupancyPdfExportDisabled} /></div>
            {comparisonData.length ? <ChartContainer role="img" aria-label={`Percentuais de ocupação comparados por modalidade, escala de zero a ${formatPercent(comparisonMax)}`} config={{ percentage: { label: 'Ocupação', color: palette.purple } }} className="h-[270px] w-full">
              <BarChart data={comparisonData} margin={{ top: 22, right: 10, bottom: 38, left: 0 }}>
                <CartesianGrid vertical={false} stroke="#e8ecf1" />
                <XAxis dataKey="label" interval={0} angle={-20} textAnchor="end" height={62} tick={{ fill: palette.ink, fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis type="number" domain={[0, comparisonMax]} ticks={percentAxisTicks(comparisonMax)} tickFormatter={(value) => `${value}%`} tick={{ fill: palette.muted, fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(value) => value == null ? 'Sem dados' : formatPercent(Number(value))} labelStyle={{ color: palette.ink }} />
                <Bar dataKey="percentage" name="Ocupação" radius={[6, 6, 0, 0]} maxBarSize={34} fill={palette.purple}>
                  {comparisonData.map((row) => extremeCell(comparisonExtremes, row.modalityId, palette.purple))}
                  <LabelList dataKey="percentage" content={topLabel((index) => { const row = comparisonData[index]; return row ? formatPercent(row.percentage) : null; })} />
                </Bar>
              </BarChart>
            </ChartContainer> : <ChartEmpty title="Sem comparação disponível" detail="Não há modalidades com percentuais registrados neste recorte." />}
            <ExtremesLegend extremes={comparisonExtremes} best={extremeText(comparisonData, comparisonExtremes.maxKeys, (row) => row.modalityId, (row) => `${row.modalityName} (${formatPercent(row.percentage)})`)} worst={extremeText(comparisonData, comparisonExtremes.minKeys, (row) => row.modalityId, (row) => `${row.modalityName} (${formatPercent(row.percentage)})`)} />
            <p className="mt-1 text-[10px] leading-4 text-[#7b808b]" data-testid="text-comparison-coverage">Aulas com presenças e vagas são ponderadas pelos totais; percentuais legados permanecem separados. Períodos sem registro não contam como 0%.</p>
            <PdfPrintTable headers={['Modalidade', 'Ocupação', 'Períodos cobertos']} rows={comparisonData.map((row) => [row.modalityName, formatPercent(row.percentage), `${formatCount(row.coveredPeriods)} de ${formatCount(row.availablePeriods)}`])} />
          </section>
        </div>

        <section className="grid gap-5 lg:grid-cols-2" aria-label="Ocupação por horário e dia da semana">
          <article className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" data-testid="card-occupancy-by-hour" data-pdf-panel="occupancy-hour">
            <PdfPrintHeader title="Ocupação por horário" period={occupancyExportPeriod} filters={occupancyExportFilters} />
            <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="horário inicial · ordem cronológica" title="Ocupação por horário" detail="Aulas diárias com horário registrado" /><DownloadPdfButton scope="occupancy-hour" title="Ocupação por horário" period={occupancyExportPeriod} compact disabled={occupancyPdfExportDisabled} /></div>
            {analytics.byHour.length ? <>
              <ChartContainer role="img" aria-label="Ocupação calculada por horário inicial, em ordem cronológica" config={{ percentage: { label: 'Ocupação', color: palette.purple } }} className="dashboard-pdf-chart h-[270px] w-full">
                <BarChart data={analytics.byHour} margin={{ top: 24, right: 12, bottom: 4, left: -18 }}>
                  <CartesianGrid vertical={false} stroke="#e8ecf1" />
                  <XAxis dataKey="label" interval={0} height={36} tick={twoLineTick((index) => { const row = analytics.byHour[index]; return row ? daysLabel(row.dayCount) : null; })} tickLine={false} axisLine={false} />
                  <YAxis type="number" domain={[0, hourMax]} ticks={percentAxisTicks(hourMax)} tickFormatter={(value) => `${value}%`} tick={{ fill: palette.muted, fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value) => value == null ? 'Sem dados' : formatPercent(Number(value))} labelStyle={{ color: palette.ink }} />
                  <Bar dataKey="percentage" name="Ocupação" radius={[6, 6, 0, 0]} maxBarSize={38} fill={palette.purple}>
                    {analytics.byHour.map((row) => extremeCell(hourExtremes, row.key, palette.purple))}
                    <LabelList dataKey="percentage" content={topLabel((index) => { const row = analytics.byHour[index]; return row ? formatPercent(row.percentage) : null; })} />
                  </Bar>
                </BarChart>
              </ChartContainer>
              <ExtremesLegend extremes={hourExtremes} best={extremeText(analytics.byHour, hourExtremes.maxKeys, (row) => row.key, (row) => `${row.label} (${formatPercent(row.percentage)})`)} worst={extremeText(analytics.byHour, hourExtremes.minKeys, (row) => row.key, (row) => `${row.label} (${formatPercent(row.percentage)})`)} />
              <p className="mt-1 text-[10px] leading-4 text-[#7b808b]">Só entram aulas diárias com horário de início. Resumos mensais não são atribuídos a um horário; percentuais legados não se misturam às medições.</p>
            </> : <ChartEmpty title="Sem aulas com horário inicial" detail="Não há registros diários com horário no recorte atual." />}
            <PdfPrintTable headers={['Horário', 'Dias de aula', 'Aulas', 'Presenças', 'Vagas', 'Ocupação']} rows={analytics.byHour.map((row) => [row.label, formatCount(row.dayCount), formatCount(row.recordCount), formatCount(row.presences), formatCount(row.capacity), formatPercent(row.percentage)])} />
          </article>

          <article className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" data-testid="card-occupancy-by-weekday" data-pdf-panel="occupancy-weekday">
            <PdfPrintHeader title="Ocupação por dia da semana" period={occupancyExportPeriod} filters={occupancyExportFilters} />
            <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="segunda a domingo" title="Ocupação por dia da semana" detail="Aulas diárias do recorte aplicado" /><DownloadPdfButton scope="occupancy-weekday" title="Ocupação por dia da semana" period={occupancyExportPeriod} compact disabled={occupancyPdfExportDisabled} /></div>
            {analytics.byWeekday.length ? <>
              <ChartContainer role="img" aria-label="Ocupação calculada por dia da semana, de segunda a domingo" config={{ percentage: { label: 'Ocupação', color: palette.purple } }} className="dashboard-pdf-chart h-[270px] w-full">
                <BarChart data={analytics.byWeekday} margin={{ top: 24, right: 12, bottom: 4, left: -18 }}>
                  <CartesianGrid vertical={false} stroke="#e8ecf1" />
                  <XAxis dataKey="label" interval={0} height={36} tick={twoLineTick((index) => { const row = analytics.byWeekday[index]; return row ? daysLabel(row.dayCount) : null; })} tickLine={false} axisLine={false} />
                  <YAxis type="number" domain={[0, weekdayMax]} ticks={percentAxisTicks(weekdayMax)} tickFormatter={(value) => `${value}%`} tick={{ fill: palette.muted, fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value) => value == null ? 'Sem dados' : formatPercent(Number(value))} labelStyle={{ color: palette.ink }} />
                  <Bar dataKey="percentage" name="Ocupação" radius={[6, 6, 0, 0]} maxBarSize={38} fill={palette.purple}>
                    {analytics.byWeekday.map((row) => extremeCell(weekdayExtremes, row.key, palette.purple))}
                    <LabelList dataKey="percentage" content={topLabel((index) => { const row = analytics.byWeekday[index]; return row ? formatPercent(row.percentage) : null; })} />
                  </Bar>
                </BarChart>
              </ChartContainer>
              <ExtremesLegend extremes={weekdayExtremes} best={extremeText(analytics.byWeekday, weekdayExtremes.maxKeys, (row) => row.key, (row) => `${row.label} (${formatPercent(row.percentage)})`)} worst={extremeText(analytics.byWeekday, weekdayExtremes.minKeys, (row) => row.key, (row) => `${row.label} (${formatPercent(row.percentage)})`)} />
              <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--z3-cyan-soft)]" data-testid="table-occupancy-weekday-details">
                <table className="w-full min-w-[440px] text-left text-[10px]">
                  <thead className="bg-[#f8fbfb] text-[9px] uppercase tracking-[.08em] text-[#7b808b]">
                    <tr><th className="px-3 py-2">Dia</th><th className="px-3 py-2 text-right">Dias de aula</th><th className="px-3 py-2 text-right">Aulas</th><th className="px-3 py-2 text-right">Presenças</th><th className="px-3 py-2 text-right">Vagas</th><th className="px-3 py-2 text-right">Taxa de ocupação</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[#edeef1]">
                    {analytics.byWeekday.map((group) => <tr key={group.key} className={extremeTone(weekdayExtremes, group.key) === 'best' ? 'bg-[var(--z3-cyan-soft)]' : extremeTone(weekdayExtremes, group.key) === 'worst' ? 'bg-[var(--z3-purple-soft)]' : ''} data-testid={`row-occupancy-weekday-${group.key}`}>
                      <th scope="row" className="px-3 py-2 font-semibold text-[#4a4f5b]">{group.label}</th>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCount(group.dayCount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCount(group.recordCount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCount(group.presences)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCount(group.capacity)}</td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums">{formatPercent(group.percentage)}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-[10px] leading-4 text-[#7b808b]">Dias sem registros não são convertidos em ocupação zero.</p>
            </> : <ChartEmpty title="Sem aulas diárias no recorte" detail="A comparação por dia da semana precisa de registros com data diária." />}
            <PdfPrintTable headers={['Dia', 'Dias de aula', 'Aulas', 'Presenças', 'Vagas', 'Ocupação']} rows={analytics.byWeekday.map((row) => [row.label, formatCount(row.dayCount), formatCount(row.recordCount), formatCount(row.presences), formatCount(row.capacity), formatPercent(row.percentage)])} />
          </article>
        </section>

        <section className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5" data-testid="card-occupancy-evolution" data-pdf-panel="occupancy-evolution">
          <PdfPrintHeader title="Evolução da ocupação" period={occupancyExportPeriod} filters={`${occupancyExportFilters} · Visão: ${viewMode === 'daily' ? 'diária' : viewMode === 'monthly' ? 'mensal' : 'trimestral'}`} />
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
             <div className="flex items-start justify-between gap-2"><SectionHeading eyebrow="histórico do recorte" title="Evolução da ocupação" detail={selectedModality?.name ?? 'Todas as modalidades'} /><DownloadPdfButton scope="occupancy-evolution" title="Evolução da ocupação" period={occupancyExportPeriod} compact disabled={occupancyPdfExportDisabled} /></div>
            <div className="flex w-fit rounded-full bg-[#f1f2f4] p-1" role="group" aria-label="Granularidade da evolução" data-pdf-hide-on-export>
              <button type="button" aria-pressed={viewMode === 'daily'} onClick={() => setViewMode('daily')} className={`rounded-full px-4 py-2 text-xs font-bold transition ${viewMode === 'daily' ? 'bg-[var(--z3-cyan-ink-strong)] text-white shadow-sm' : 'text-[#686D79] hover:bg-white'}`} data-testid="button-view-daily">Diária</button>
              <button type="button" aria-pressed={viewMode === 'monthly'} onClick={() => setViewMode('monthly')} className={`rounded-full px-4 py-2 text-xs font-bold transition ${viewMode === 'monthly' ? 'bg-[var(--z3-cyan-ink-strong)] text-white shadow-sm' : 'text-[#686D79] hover:bg-white'}`} data-testid="button-view-monthly">Mensal</button>
              <button type="button" aria-pressed={viewMode === 'quarterly'} onClick={() => setViewMode('quarterly')} className={`rounded-full px-4 py-2 text-xs font-bold transition ${viewMode === 'quarterly' ? 'bg-[var(--z3-cyan-ink-strong)] text-white shadow-sm' : 'text-[#686D79] hover:bg-white'}`} data-testid="button-view-quarterly">Trimestral</button>
            </div>
          </div>
          {evolutionData.some((point) => point.value !== null) ? <>
            <ChartContainer role="img" aria-label={`Evolução ${viewMode === 'daily' ? 'diária' : viewMode === 'monthly' ? 'mensal' : 'trimestral'} de ocupação para ${selectedModality?.name ?? 'todas as modalidades'}`} config={{ value: { label: 'Ocupação', color: palette.purple } }} className="dashboard-pdf-chart h-[270px] w-full">
              <BarChart data={evolutionData} margin={{ top: 22, right: 12, bottom: 5, left: -18 }}>
                <CartesianGrid vertical={false} stroke="#e8ecf1" />
                <XAxis dataKey="label" tick={{ fill: palette.muted, fontSize: 10 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis type="number" domain={[0, evolutionMax]} ticks={percentAxisTicks(evolutionMax)} tickFormatter={(value) => `${value}%`} tick={{ fill: palette.muted, fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(value) => value == null ? 'Sem dados' : formatPercent(Number(value))} labelStyle={{ color: palette.ink }} />
                <Bar dataKey="value" name="Ocupação" radius={[5, 5, 0, 0]} maxBarSize={34} fill={palette.purple}>
                  {evolutionData.map((row) => extremeCell(evolutionExtremes, row.period, palette.purple))}
                  <LabelList dataKey="value" content={topLabel((index) => { const row = evolutionData[index]; return row && row.value != null && (evolutionData.length <= 14 || extremeTone(evolutionExtremes, row.period)) ? formatPercent(row.value) : null; })} />
                </Bar>
              </BarChart>
            </ChartContainer>
            <ExtremesLegend extremes={evolutionExtremes} best={extremeText(evolutionData, evolutionExtremes.maxKeys, (row) => row.period, (row) => `${row.label} (${formatPercent(row.value)})`)} worst={extremeText(evolutionData, evolutionExtremes.minKeys, (row) => row.period, (row) => `${row.label} (${formatPercent(row.value)})`)} />
            <CoverageNote
              covered={analytics.evolution.filter((point) => point.percentage !== null).length}
              available={analytics.evolution.length}
            />
          </> : <ChartEmpty title="Sem dados de evolução" detail="Não há percentuais registrados para o período e os filtros selecionados." />}
          <PdfPrintTable headers={['Período', 'Ocupação', 'Presenças', 'Capacidade', 'Aulas']} rows={analytics.evolution.map((row) => [periodLabel(row.period, viewMode), formatPercent(row.percentage), formatCount(row.presences), formatCount(row.capacity), formatCount(row.recordCount)])} />
        </section>

        <section className="overflow-hidden rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)]" data-testid="card-occupancy-support-table" data-pdf-hide-on-export>
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--z3-cyan-soft)] px-4 py-4 sm:px-5">
            <div><p className="text-[9px] font-bold uppercase tracking-[.15em] text-[var(--z3-cyan-ink)]">rastreabilidade</p><h2 className="mt-1 font-[family-name:var(--app-font-serif)] text-xl font-extrabold tracking-[-.045em] text-[#31343c]">Dados que compõem a leitura</h2></div>
            <p className="text-[10px] text-[#7b808b]" data-testid="text-support-row-count">{supportRows.length} {supportRows.length === 1 ? 'linha' : 'linhas'} · sem soma de percentuais</p>
          </div>
          {supportRows.length ? <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
              <thead><tr className="bg-[#f8fbfb] text-[9px] font-bold uppercase tracking-[.1em] text-[#7b808b]">
                <th scope="col" className="px-5 py-3">Período</th><th scope="col" className="px-5 py-3">Modalidade</th><th scope="col" className="px-5 py-3">Turma</th><th scope="col" className="px-5 py-3">Horário</th><th scope="col" className="px-5 py-3 text-right">Presenças</th><th scope="col" className="px-5 py-3 text-right">Vagas</th><th scope="col" className="px-5 py-3 text-right">Aulas</th><th scope="col" className="px-5 py-3 text-right">Taxa usada</th><th scope="col" className="px-5 py-3">Base</th>
              </tr></thead>
              <tbody>{supportRows.map((row) => <tr key={row.key} className="border-t border-[#edeef1] hover:bg-[#fafcfc]" data-testid={`row-occupancy-chart-${row.key}`}>
                <td className="whitespace-nowrap px-5 py-3 font-semibold capitalize text-[#454a55]">{periodLabel(row.period, viewMode)}{viewMode === 'daily' && getWeekdayName(row.period) && <span className="ml-1 font-medium text-[var(--z3-cyan-ink)]">· {getWeekdayName(row.period)}</span>}</td>
                <td className="px-5 py-3 font-semibold text-[#454a55]">{row.modalityName}</td>
                <td className="px-5 py-3 text-[#686D79]">{row.className || '—'}</td>
                <td className="whitespace-nowrap px-5 py-3 tabular-nums text-[#686D79]">{row.startTime ?? '—'}</td>
                <td className="px-5 py-3 text-right tabular-nums text-[#454a55]">{formatCount(row.presences)}</td>
                <td className="px-5 py-3 text-right tabular-nums text-[#454a55]">{formatCount(row.capacity)}</td>
                <td className="px-5 py-3 text-right tabular-nums text-[#454a55]">{formatCount(row.recordCount)}</td>
                <td className="px-5 py-3 text-right font-extrabold tabular-nums text-[var(--z3-cyan-ink-strong)]">{formatPercent(row.percentage)}</td>
                <td className="px-5 py-3 text-[#686D79]">{sourceLabel(row.source)}</td>
              </tr>)}</tbody>
            </table>
          </div> : <div className="px-5 py-8 text-center text-xs text-[#7b808b]">Sem linhas para o período selecionado.</div>}
          <div className="border-t border-[var(--z3-cyan-soft)] px-4 py-3 sm:px-5">
            <p className="flex items-start gap-2 text-[10px] leading-5 text-[#7b808b]"><Clock3 size={13} className="mt-0.5 shrink-0 text-[var(--z3-cyan-ink)]" />Aulas medidas são consolidadas pela soma das presenças dividida pela soma das vagas. Registros legados não entram nesse cálculo e períodos sem dados não são tratados como 0%.</p>
          </div>
        </section>
      </>}
    </section>
  );
}
