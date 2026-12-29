import { Mascote } from '@/features/mascote';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ClerkProvider, Show, SignIn, SignUp, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { ptBR } from '@clerk/localizations';
import { shadcn } from '@clerk/themes';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowRight, BarChart3, CalendarCheck, CalendarDays, Check, CircleHelp, ClipboardList, FileText, LockKeyhole, LogOut, Receipt, RefreshCw, Trophy, Users } from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { BrandLogo, brandLogoSrc } from '@/components/brand-logo';
import { LandingHero } from '@/components/landing-hero';
import { GestorHomeSummary } from '@/components/gestor-home-summary';
import { SideNavLayout, type SideGroup } from '@/components/side-nav';
import { timerSideGroups } from '@/features/timer/side-groups';
import { StudentLoginScreen } from '@/features/timer/pages/student-login';
import { Toaster } from '@/components/ui/toaster';
import { PurpleSelect } from '@/components/ui/purple-select';
import { TooltipProvider } from '@/components/ui/tooltip';
import { accessValidationError } from '@/lib/access-validation-error';
import {
  getGetActiveContractsQueryKey,
  getGetAccessStatusQueryKey,
  getGetProductsQueryKey,
  getGetSalesHistoryQueryKey,
  getGetSalesRefundsQueryKey,
  getGetSalesGoalsQueryKey,
  getGetSalesScoreboardQueryKey,
  useGetActiveContracts,
  useGetAccessStatus,
  useGetProducts,
  useGetSalesHistory,
  useGetSalesRefunds,
  useGetSalesGoals,
  useGetSalesScoreboard,
} from '@workspace/api-client-react';
import type { GetSalesScoreboardParams, SalesScoreboardProduct } from '@workspace/api-client-react';
import NotFound from '@/pages/not-found';
import { Link, Redirect, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import SalesManagement from '@/components/sales-management';
import ScoreboardGoals from '@/components/scoreboard-goals';
import OccupancyManagement from '@/components/occupancy-management';
import { normalizeSearchText } from '@/lib/sales-customers';
import { buildScoreboardQueryParams, formatCents, formatMonthKey, getSaoPauloMonthKey, isCompleteCalendarMonthRange, monthKeysBetween, monthsForYearQuarter, productNameKey, type ScoreboardPeriodMode } from '@/lib/sales-utils';
import { getIsoWeekday, getWeekdayNameForIsoDay } from '@/lib/occupancy-calendar';
import { buildActiveContractPeriodRows } from '@/lib/active-contracts';
import { filterSalesForScoreboard } from '@/lib/scoreboard-sales-history';
import { ScoreboardSalesHistory } from '@/components/scoreboard-sales-history';
import { loadScoreboardFilters, saveScoreboardFilters } from '@/lib/scoreboard-filter-memory';
import { buildSalesSectorGroups } from '@/lib/sales-channel-report';

const queryClient = new QueryClient();
const OccupancyChartsPage = lazy(() => import('@/components/occupancy-charts-page'));
const CustomersPage = lazy(() => import('@/components/customers-page'));
// Zero3 PRO Timer: módulo independente, carregado sob demanda.
const TimerModule = lazy(() => import('@/features/timer/timer-module'));
const TimerTvRoute = lazy(() => import('@/features/timer/timer-module').then((m) => ({ default: m.TimerTvRoute })));
const StudentScreenTvRoute = lazy(() => import('@/features/timer/timer-module').then((m) => ({ default: m.StudentScreenTvRoute })));
const TimerOnlyGate = lazy(() => import('@/features/timer/timer-module').then((m) => ({ default: m.TimerOnlyGate })));
const StudentPreviewApp = lazy(() => import('@/features/timer/timer-module').then((m) => ({ default: m.StudentPreviewApp })));
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${brandLogoSrc('light', 'primary')}`,
  },
  variables: {
    colorPrimary: '#1A717E',
    colorForeground: '#144850',
    colorMutedForeground: '#6D727D',
    colorDanger: '#BC4141',
    colorBackground: '#FDFDFE',
    colorInput: '#F8F9FB',
    colorInputForeground: '#144850',
    colorNeutral: '#E2E3E7',
    fontFamily: "'Montserrat', sans-serif",
    borderRadius: '14px',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[#fdfdfe] rounded-[24px] w-[440px] max-w-full overflow-hidden shadow-[0_22px_70px_rgba(54,43,76,.12)]',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#144850] font-bold tracking-[-0.04em]',
    headerSubtitle: 'text-[#6d727d]',
    socialButtonsBlockButtonText: 'text-[#144850] font-semibold',
    formFieldLabel: 'text-[#3c404a] font-semibold',
    footerActionLink: 'text-[#186a77] font-semibold',
    footerActionText: 'text-[#6d727d]',
    dividerText: 'text-[#6d727d]',
    identityPreviewEditButton: 'text-[#186a77]',
    formFieldSuccessText: 'text-[#422580]',
    alertText: 'text-[#7f3030]',
    logoBox: 'mb-1',
    logoImage: 'max-h-10',
    socialButtonsBlockButton: 'border-[#e3e5e8] hover:bg-[#f4fafb]',
    formButtonPrimary: 'bg-[var(--z3-cyan-ink)] hover:bg-[#186976] text-white font-semibold',
    formFieldInput: 'bg-[#f8f9fb] border-[#e2e3e7] text-[#144850]',
    footerAction: 'mt-5',
    dividerLine: 'bg-[#e6e7ea]',
    alert: 'bg-[#fff3f1] border-[#f1d0ca]',
    otpCodeFieldInput: 'bg-[#f8f9fb] border-[#e2e3e7] text-[#144850]',
    formFieldRow: 'mb-4',
    main: 'px-8 py-7',
  },
};

function Brand({ tone = 'light', height = 26, variant = 'line' }: { tone?: 'light' | 'dark'; height?: number; variant?: 'line' | 'primary' }) {
  return (
    <Link href="/" aria-label="Zero3 PRO — início" className="inline-flex items-center no-underline" data-testid="link-brand-home">
      <BrandLogo tone={tone} height={height} variant={variant} />
    </Link>
  );
}

function Landing() {
  return <LandingHero />;
}

function MetricCard({
  icon,
  label,
  value,
  detail,
  testId,
  accent = 'purple',
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  testId: string;
  accent?: 'purple' | 'lime';
}) {
  return (
    <article className="flex min-h-[118px] items-center gap-3 rounded-2xl border border-[#dfe3eb] bg-white px-4 py-4 shadow-[0_4px_14px_rgba(31,41,55,.035)] sm:px-5">
      <span
        className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${accent === 'lime' ? 'bg-[#8455ea] text-white' : 'bg-[#edfafc] text-[#067c8f]'}`}
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#5e6472]">{label}</p>
        <p className="mt-1 whitespace-nowrap text-[clamp(1.2rem,2vw,1.85rem)] font-extrabold leading-tight tracking-[-.045em] tabular-nums text-[#111827]" data-testid={testId}>
          {value}
        </p>
        <p className="mt-1 text-[10px] leading-4 text-[#737a8a]">{detail}</p>
      </div>
    </article>
  );
}

function scoreboardPeriodLabel(
  mode: ScoreboardPeriodMode,
  monthKeys: string[],
  dateFrom: string,
  dateTo: string,
) {
  if (mode === 'range' && dateFrom && dateTo) {
    const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR');
    return `${dateLabel(dateFrom)} a ${dateLabel(dateTo)}`;
  }
  const ordered = [...monthKeys].sort();
  if (!ordered.length) return 'Período sem meses selecionados';
  if (ordered.length === 1) return formatMonthKey(ordered[0]!);
  return `${formatMonthKey(ordered[0]!)} a ${formatMonthKey(ordered[ordered.length - 1]!)}`;
}

function ScoreboardContent() {
  const {
    data: activeContracts,
    isLoading: isContractsLoading,
    isFetching: isContractsFetching,
    isError: isContractsError,
    error: contractsError,
    refetch: refetchContracts,
  } = useGetActiveContracts({
    query: {
      queryKey: getGetActiveContractsQueryKey(),
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
    },
  });
  const { data: productRecords, isLoading: isProductsLoading, isFetching: isProductsFetching, isError: isProductsError, refetch: refetchProducts } = useGetProducts({
    query: { queryKey: getGetProductsQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true },
  });
  const {
    data: salesGoals,
    isLoading: isGoalsLoading,
    isFetching: isGoalsFetching,
    isError: isGoalsError,
    refetch: refetchSalesGoals,
  } = useGetSalesGoals({
    query: { queryKey: getGetSalesGoalsQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true },
  });
  const {
    data: salesHistory,
    isLoading: isSalesHistoryLoading,
    isError: isSalesHistoryError,
    refetch: refetchSalesHistory,
  } = useGetSalesHistory({
    query: { queryKey: getGetSalesHistoryQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true },
  });
  const {
    data: salesRefunds,
    isFetching: areSalesRefundsFetching,
    isError: isSalesRefundsError,
    refetch: refetchSalesRefunds,
  } = useGetSalesRefunds({
    query: { queryKey: getGetSalesRefundsQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true },
  });
  const currentMonthKey = getSaoPauloMonthKey();
  const currentYear = currentMonthKey.slice(0, 4);
  const currentQuarter = String(Math.ceil(Number(currentMonthKey.slice(5, 7)) / 3));
  // Período lembrado por conta: continua ao trocar de página; volta ao mês atual 3 h após a última mudança.
  const { user: scoreboardUser } = useUser();
  const scoreboardUserId = scoreboardUser?.id ?? null;
  const [remembered] = useState(() => loadScoreboardFilters(scoreboardUserId));
  const [periodMode, setPeriodMode] = useState<ScoreboardPeriodMode>(remembered?.periodMode ?? 'current');
  const [selectedMonth, setSelectedMonth] = useState(remembered?.selectedMonth ?? currentMonthKey);
  const [selectedMonths, setSelectedMonths] = useState<string[]>(remembered?.selectedMonths ?? [currentMonthKey]);
  const [monthToAdd, setMonthToAdd] = useState(currentMonthKey);
  const [selectedYear, setSelectedYear] = useState(remembered?.selectedYear ?? currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState(remembered?.selectedQuarter ?? currentQuarter);
  const [filterProduct, setFilterProduct] = useState(remembered?.filterProduct ?? '');
  const [detailProduct, setDetailProduct] = useState<SalesScoreboardProduct | null>(null);
  const [weekdays, setWeekdays] = useState<number[]>(remembered?.weekdays ?? []);
  const [dateFrom, setDateFrom] = useState(remembered?.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(remembered?.dateTo ?? '');
  const filtersSnapshot = JSON.stringify({ periodMode, selectedMonth, selectedMonths, selectedYear, selectedQuarter, filterProduct, weekdays, dateFrom, dateTo });
  const lastSavedSnapshot = useRef(filtersSnapshot);
  useEffect(() => {
    // Só grava quando o usuário muda algo (abrir a página não renova o prazo de 3 h).
    if (filtersSnapshot === lastSavedSnapshot.current) return;
    lastSavedSnapshot.current = filtersSnapshot;
    saveScoreboardFilters(scoreboardUserId, JSON.parse(filtersSnapshot));
  }, [filtersSnapshot, scoreboardUserId]);
  const quickPeriod = (months: number) => {
    const keys = Array.from({ length: months }, (_, index) => {
      const [y, m] = currentMonthKey.split('-').map(Number);
      const d = new Date(Date.UTC(y!, m! - 1 - (months - 1 - index), 1));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    });
    setDateFrom('');
    setDateTo('');
    if (months === 1) {
      setPeriodMode('current');
      setSelectedMonth(currentMonthKey);
    } else {
      setPeriodMode('multiple');
      setSelectedMonths(keys);
    }
  };
  const invalidRange = periodMode === 'range' && (!dateFrom || !dateTo || dateFrom > dateTo);
  const invalidMonthSelection = (periodMode === 'single' && !selectedMonth)
    || (periodMode === 'multiple' && selectedMonths.length === 0);
  const invalidYearSelection = (periodMode === 'year' || periodMode === 'quarter')
    && monthsForYearQuarter(selectedYear, periodMode === 'quarter' ? selectedQuarter : undefined).length === 0;
  const scoreboardParams = useMemo<GetSalesScoreboardParams>(() => {
    return buildScoreboardQueryParams({
      periodMode,
      currentMonthKey,
      selectedMonth,
      selectedMonths,
      selectedYear,
      selectedQuarter,
      dateFrom,
      dateTo,
      filterProduct,
      weekdays,
    });
  }, [periodMode, currentMonthKey, selectedMonth, selectedMonths, selectedYear, selectedQuarter, dateFrom, dateTo, filterProduct, weekdays]);
  const {
    data: scoreboardData,
    isLoading: isScoreboardLoading,
    isFetching: isScoreboardFetching,
    isError: isScoreboardError,
    refetch: refetchScoreboard,
  } = useGetSalesScoreboard(scoreboardParams, {
    query: {
      queryKey: getGetSalesScoreboardQueryKey(scoreboardParams),
      enabled: !invalidRange && !invalidMonthSelection && !invalidYearSelection,
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
    },
  });
  const products = useMemo(() => (productRecords ?? [])
    .map((product) => ({
      id: product.id,
      key: productNameKey(product.name),
      name: product.name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })),
  [productRecords]);
  const allMonthKeys = [...new Set([
    ...(scoreboardData?.months ?? []).map((month) => month.month),
    ...(activeContracts ?? []).map((record) => record.month),
    ...(salesHistory ?? []).map((sale) => sale.saleDate.slice(0, 7)),
  ])].sort();
  const periodMonthKeys = useMemo(() => {
    switch (periodMode) {
      case 'current':
        return [currentMonthKey];
      case 'single':
        return selectedMonth ? [selectedMonth] : [];
      case 'multiple':
        return [...new Set(selectedMonths)].sort();
      case 'quarter':
        return monthsForYearQuarter(selectedYear, selectedQuarter);
      case 'year':
        return monthsForYearQuarter(selectedYear);
      case 'range':
        return invalidRange ? [] : monthKeysBetween(dateFrom.slice(0, 7), dateTo.slice(0, 7));
      case 'all':
        return allMonthKeys;
    }
  }, [periodMode, currentMonthKey, selectedMonth, selectedMonths, selectedYear, selectedQuarter, invalidRange, dateFrom, dateTo, allMonthKeys]);
  const goalComparisonMode = invalidRange || invalidMonthSelection || invalidYearSelection
    ? 'invalid'
    : weekdays.length > 0
      ? 'partial-range'
      : periodMode === 'range'
        ? isCompleteCalendarMonthRange(dateFrom, dateTo)
          ? 'complete'
          : 'partial-range'
        : periodMonthKeys.length > 0
          ? 'complete'
          : 'invalid';
  const emptyScoreboard = {
    totals: { saleCount: 0, quantity: 0, salesCents: 0, refundCents: 0, netCents: 0 },
    products: [],
    months: [],
    days: [],
    weeks: [],
  };
  const report = invalidRange || invalidMonthSelection || invalidYearSelection ? emptyScoreboard : scoreboardData ?? emptyScoreboard;
  const salesSectorGroups = useMemo(() => buildSalesSectorGroups(report.products), [report.products]);
  const scoreboardProductCount = new Set(report.products.map((product) => (
    product.productId ?? product.productName.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
  ))).size;
  const [scoreboardProductQuery, setScoreboardProductQuery] = useState('');
  const visibleScoreboardProducts = useMemo(() => {
    const query = normalizeSearchText(scoreboardProductQuery);
    return query
      ? report.products.filter((product) => normalizeSearchText(`${product.productName} ${product.modalityName ?? ''}`).includes(query))
      : report.products;
  }, [report.products, scoreboardProductQuery]);
  // Participação no líquido do período e destaque do melhor e do pior mês (só leitura dos totais já calculados).
  const shareOfNet = (cents: number) => report.totals.netCents > 0 ? `${(cents / report.totals.netCents * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—';
  const monthsWithSales = report.months.filter((month) => month.saleCount > 0 || month.refundCents > 0);
  const bestMonthKey = monthsWithSales.length > 1 ? [...monthsWithSales].sort((a, b) => b.netCents - a.netCents)[0]?.month : undefined;
  const worstMonthKey = monthsWithSales.length > 1 ? [...monthsWithSales].sort((a, b) => a.netCents - b.netCents)[0]?.month : undefined;
  const activeContractRows = buildActiveContractPeriodRows(periodMonthKeys, activeContracts ?? []);
  const selectedProductName = filterProduct
    ? products.find((product) => product.id === filterProduct)?.name ?? null
    : null;
  const periodHistorySales = useMemo(() => filterSalesForScoreboard(salesHistory ?? [], {
    months: periodMonthKeys,
    fromDate: periodMode === 'range' && !invalidRange ? dateFrom : undefined,
    toDate: periodMode === 'range' && !invalidRange ? dateTo : undefined,
    productId: filterProduct || undefined,
    weekdays,
    weekdayForDate: getIsoWeekday,
  }), [salesHistory, periodMonthKeys, periodMode, invalidRange, dateFrom, dateTo, filterProduct, weekdays]);
  const periodRefunds = useMemo(() => (salesRefunds ?? []).filter((refund) => {
    const date = refund.refundDate.slice(0, 10);
    if (periodMode === 'range' && !invalidRange) {
      if (date < dateFrom || date > dateTo) return false;
    } else if (!periodMonthKeys.includes(date.slice(0, 7))) {
      return false;
    }
    if (weekdays.length && !weekdays.includes(getIsoWeekday(date) ?? 0)) return false;
    return true;
  }), [salesRefunds, periodMode, invalidRange, dateFrom, dateTo, periodMonthKeys, weekdays]);
  const periodLabel = scoreboardPeriodLabel(periodMode, periodMonthKeys, dateFrom, dateTo);
  const scoreboardFilterLabel = [
    selectedProductName ?? 'Todos os produtos',
    weekdays.length ? `Dias: ${weekdays.map(getWeekdayNameForIsoDay).join(', ')}` : null,
  ].filter(Boolean).join(' · ');
  const isLoading = isScoreboardLoading || isProductsLoading;
  const isError = isScoreboardError || isProductsError;
  const isRefreshing = isScoreboardFetching || isProductsFetching || isGoalsFetching || isContractsFetching || areSalesRefundsFetching;
  const refreshScoreboard = () => {
    void Promise.all([refetchScoreboard(), refetchProducts(), refetchSalesGoals(), refetchContracts(), refetchSalesHistory(), refetchSalesRefunds()]);
  };
  const changePeriodMode = (mode: ScoreboardPeriodMode) => {
    setPeriodMode(mode);
    if (mode === 'range') {
      setSelectedMonth('');
      setSelectedMonths([]);
    } else {
      setDateFrom('');
      setDateTo('');
      if (mode === 'single' && !selectedMonth) setSelectedMonth(currentMonthKey);
      if (mode === 'multiple' && selectedMonths.length === 0) setSelectedMonths([currentMonthKey]);
    }
    if (mode === 'multiple') setMonthToAdd(currentMonthKey);
  };
  const addSelectedMonth = () => {
    if (!monthToAdd || monthKeysBetween(monthToAdd, monthToAdd).length === 0) return;
    setSelectedMonths((months) => [...new Set([...months, monthToAdd])].sort());
  };
  const clearFilters = () => {
    setPeriodMode('all');
    setSelectedMonth(currentMonthKey);
    setSelectedMonths([currentMonthKey]);
    setMonthToAdd(currentMonthKey);
    setDateFrom('');
    setDateTo('');
    setFilterProduct('');
    setWeekdays([]);
  };

  if (isLoading) return <div className="space-y-4"><Mascote estado="carregando" /><div className="skeleton h-44 rounded-[26px]" /><div className="skeleton h-52 rounded-[26px]" /></div>;
  if (isError) return <div className="grid min-h-[360px] place-items-center rounded-[26px] border border-dashed border-[#dbdde2] bg-white p-6 text-center" data-testid="status-scoreboard-error"><div><Mascote estado="erro" /><p className="mt-4 font-bold">O relatório não carregou</p><p className="mt-1 text-sm text-[#7b808b]">Não foi possível consultar as vendas persistidas. Tente atualizar a base.</p><button onClick={refreshScoreboard} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--z3-cyan-ink)] px-4 py-2.5 text-xs font-bold text-white" data-testid="button-refresh-scoreboard-error"><RefreshCw size={13} /> Atualizar</button></div></div>;

  return (
    <div className="space-y-5" data-testid="report-scoreboard">
      <section className="rounded-[24px] border border-[#e2e4e8] bg-[#fdfdfe] p-4 shadow-[0_8px_28px_rgba(47,39,62,.035)] sm:p-6" aria-labelledby="scoreboard-heading">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="eyebrow text-[9px] font-bold text-[#848891]">relatório de vendas</p>
            <h2 id="scoreboard-heading" className="mt-1 text-2xl font-extrabold tracking-[-.04em] text-[#124249] sm:text-[30px]">Scoreboard</h2>
            <p className="mt-1 text-sm text-[#71757f]">Vendas e faturamento por período</p>
          </div>
          <button
            type="button"
            onClick={refreshScoreboard}
            disabled={isRefreshing}
            aria-busy={isRefreshing}
            className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-[var(--z3-cyan-line)] bg-white px-4 text-xs font-bold text-[var(--z3-cyan-ink-strong)] transition hover:bg-[#f4f9fa] disabled:cursor-wait disabled:opacity-65 lg:self-auto"
            data-testid="button-refresh-scoreboard"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            {isRefreshing ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>
        <div className="mt-5 grid gap-3 border-t border-[#ecedef] pt-4 sm:grid-cols-2 xl:grid-cols-[minmax(170px,.8fr)_minmax(260px,1.5fr)_minmax(200px,1fr)_auto] xl:items-end">
          <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Período
            <select value={periodMode} onChange={(event) => changePeriodMode(event.target.value as typeof periodMode)} data-testid="select-scoreboard-period-mode" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-3 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]">
              <option value="current">Mês atual</option>
              <option value="single">Mês específico</option>
              <option value="multiple">Vários meses</option>
              <option value="quarter">Trimestre específico</option>
              <option value="year">Ano específico</option>
              <option value="range">Intervalo personalizado</option>
              <option value="all">Todos os meses</option>
            </select>
          </label>

          <div className="min-w-0" data-testid="controls-scoreboard-period">
            {periodMode === 'current' && (
              <div className="flex h-10 items-center rounded-lg border border-[#e3e5e8] bg-[#f7f7f8] px-3 text-xs font-semibold text-[#595d67]" data-testid="text-scoreboard-current-month">
                {formatMonthKey(currentMonthKey)}
              </div>
            )}
            {periodMode === 'single' && (
              <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Mês específico
                <input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} data-testid="input-scoreboard-month" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-3 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]" />
              </label>
            )}
            {periodMode === 'multiple' && (
              <div className="space-y-2">
                <div className="flex items-end gap-2">
                  <label className="block min-w-0 flex-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Adicionar mês
                    <input type="month" value={monthToAdd} onChange={(event) => setMonthToAdd(event.target.value)} data-testid="input-scoreboard-month-to-add" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-3 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]" />
                  </label>
                  <button type="button" onClick={addSelectedMonth} disabled={!monthToAdd || selectedMonths.includes(monthToAdd)} className="h-10 shrink-0 rounded-lg bg-[var(--z3-cyan-ink)] px-3 text-xs font-bold text-white transition hover:bg-[#1a6975] disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-add-scoreboard-month">Adicionar</button>
                </div>
                <div className="flex min-h-7 flex-wrap gap-1.5" aria-label="Meses selecionados" data-testid="list-scoreboard-selected-months">
                  {selectedMonths.map((month) => (
                    <span key={month} className="inline-flex items-center gap-1 rounded-full bg-[var(--z3-cyan-soft)] py-1 pl-2.5 pr-1 text-[10px] font-semibold text-[var(--z3-cyan-ink-strong)]" data-testid={`chip-scoreboard-month-${month}`}>
                      {formatMonthKey(month)}
                      <button type="button" onClick={() => setSelectedMonths((months) => months.filter((item) => item !== month))} aria-label={`Remover ${formatMonthKey(month)}`} className="grid h-5 w-5 place-items-center rounded-full text-[var(--z3-cyan-ink)] hover:bg-white" data-testid={`button-remove-scoreboard-month-${month}`}>×</button>
                    </span>
                  ))}
                  {selectedMonths.length === 0 && <span className="self-center text-[10px] text-[#848891]">Selecione ao menos um mês.</span>}
                </div>
              </div>
            )}
            {(periodMode === 'quarter' || periodMode === 'year') && (
              <div className={`grid gap-2 ${periodMode === 'quarter' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Ano
                  <input type="number" min="1000" max="9999" step="1" value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} data-testid="input-scoreboard-year" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-3 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]" />
                </label>
                {periodMode === 'quarter' && <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Trimestre
                  <select value={selectedQuarter} onChange={(event) => setSelectedQuarter(event.target.value)} data-testid="select-scoreboard-quarter" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-3 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]">
                    <option value="1">1º trimestre</option><option value="2">2º trimestre</option><option value="3">3º trimestre</option><option value="4">4º trimestre</option>
                  </select>
                </label>}
              </div>
            )}
            {periodMode === 'range' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Data inicial
                  <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} data-testid="filter-scoreboard-date-from" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-2 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]" />
                </label>
                <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Data final
                  <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} data-testid="filter-scoreboard-date-to" className="mt-1.5 h-10 w-full rounded-lg border border-[#e3e5e8] bg-[#fdfdfe] px-2 text-xs font-medium normal-case tracking-normal text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]" />
                </label>
              </div>
            )}
            {periodMode === 'all' && (
              <div className="flex h-10 items-center rounded-lg border border-[#e3e5e8] bg-[#f7f7f8] px-3 text-[10px] font-medium text-[#666b76]" data-testid="text-scoreboard-all-months">
                {allMonthKeys.length ? `${formatMonthKey(allMonthKeys[0])} a ${formatMonthKey(allMonthKeys[allMonthKeys.length - 1])}` : 'Todos os meses'}
              </div>
            )}
          </div>

          <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Plano ou produto
            <PurpleSelect
              value={filterProduct || '__all_products__'}
              onValueChange={(value) => setFilterProduct(value === '__all_products__' ? '' : value)}
              testId="filter-scoreboard-product"
              className="mt-1.5 rounded-lg"
              options={[
                { value: '__all_products__', label: 'Todos os produtos' },
                ...products.map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
          </label>
          <button type="button" onClick={clearFilters} className="h-10 rounded-lg px-3 text-xs font-semibold text-[#6d7483] transition hover:bg-[#f2f8f9] xl:whitespace-nowrap" data-testid="button-clear-scoreboard-filters">Limpar filtros</button>
        </div>
        {invalidRange && <p className="mt-3 text-xs font-semibold text-[#a24f45]" role="alert" data-testid="status-scoreboard-date-range">{!dateFrom || !dateTo ? 'Informe as datas inicial e final para consultar o intervalo.' : 'A data inicial deve ser anterior ou igual à data final.'}</p>}
        {invalidMonthSelection && <p className="mt-3 text-xs font-semibold text-[#a24f45]" role="alert" data-testid="status-scoreboard-month">Selecione o mês que deseja consultar.</p>}
        {invalidYearSelection && <p className="mt-3 text-xs font-semibold text-[#a24f45]" role="alert" data-testid="status-scoreboard-year">Informe um ano válido entre 1000 e 9999.</p>}
        <fieldset className="mt-4 border-t border-[#ecedef] pt-3">
          <legend className="text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Dia da semana da movimentação</legend>
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="filters-scoreboard-weekdays">
            {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
              const selected = weekdays.includes(weekday);
              return <label key={weekday} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold ${selected ? 'border-[var(--z3-cyan-ink)] bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink-strong)]' : 'border-[#e3e5e8] bg-white text-[#6c717e]'}`}>
                <input type="checkbox" checked={selected} onChange={() => setWeekdays((current) => selected ? current.filter((item) => item !== weekday) : [...current, weekday].sort())} className="accent-[var(--z3-cyan-ink)]" data-testid={`filter-scoreboard-weekday-${weekday}`} />
                {getWeekdayNameForIsoDay(weekday)}
              </label>;
            })}
          </div>
          {weekdays.length > 0 && <p className="mt-2 text-[10px] leading-4 text-[#7b808b]" role="status" data-testid="status-scoreboard-weekday-filter">Vendas são agrupadas pela data da venda; estornos, pela data efetiva do estorno. A meta mensal não é comparada em um recorte de dias da semana.</p>}
        </fieldset>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Resumo do período">
        <MetricCard
          icon={<BarChart3 size={19} aria-hidden="true" />}
          label="Vendas registradas"
          value={formatCents(report.totals.salesCents)}
          detail="Pela data de cada venda"
          testId="text-scoreboard-sales"
        />
        <MetricCard
          icon={<ArrowDownRight size={19} aria-hidden="true" />}
          label="Estornos"
          value={formatCents(report.totals.refundCents)}
          detail="Pela data de cada estorno"
          testId="text-scoreboard-refunds"
        />
        <MetricCard
          icon={<ArrowRight size={19} aria-hidden="true" />}
          label="Faturamento após estornos"
          value={formatCents(report.totals.netCents)}
          detail="Vendas menos estornos"
          testId="text-scoreboard-net"
          accent="lime"
        />
        <MetricCard
          icon={<ClipboardList size={19} aria-hidden="true" />}
          label="Quantidade vendida"
          value={report.totals.quantity.toLocaleString('pt-BR')}
          detail="Soma das quantidades vendidas"
          testId="text-scoreboard-quantity"
        />
      </section>

      {report.products.length === 0 && !invalidRange && !invalidMonthSelection && (
        <section className="flex items-start gap-3 rounded-[18px] border border-dashed border-[#d8dadf] bg-[#f9fcfc] px-4 py-4" data-testid="status-scoreboard-empty">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]"><Mascote estado="vazio" tamanho={36} /></span>
          <div>
            <p className="text-sm font-bold text-[#3c4049]">{(productRecords ?? []).length ? 'Nenhuma movimentação neste recorte' : 'Ainda não há produtos registrados'}</p>
            <p className="mt-1 text-xs leading-5 text-[#7b808b]">{(productRecords ?? []).length ? 'Altere os filtros para consultar outros períodos ou produtos.' : 'Quando houver vendas e estornos, os totais e as tabelas serão preenchidos aqui.'}</p>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-[22px] border border-[#e2e4e8] bg-[#fdfdfe]" aria-labelledby="scoreboard-sectors-heading" data-testid="scoreboard-sector-breakdown">
        <div className="border-b border-[#e8eaed] px-4 py-4 sm:px-5">
          <p className="eyebrow text-[9px] font-bold text-[#848891]">classificação atual dos produtos</p>
          <h2 id="scoreboard-sectors-heading" className="mt-1 text-base font-extrabold tracking-[-.035em] text-[#31343c]">Resultado por setor / modalidade</h2>
          <p className="mt-1 text-[10px] leading-4 text-[#7b808b]">Cada venda aparece em uma única classificação efetiva. Abra um setor para conferir os produtos.</p>
        </div>
        {salesSectorGroups.length ? <div className="space-y-2 p-3 sm:p-4">
          {salesSectorGroups.map((group) => {
            const share = report.totals.salesCents > 0
              ? group.totals.salesCents / report.totals.salesCents * 100
              : 0;
            return <details key={group.key} className="overflow-hidden rounded-xl border border-[#ebecef] bg-white" data-testid={`scoreboard-sector-${group.key}`}>
              <summary className="flex cursor-pointer list-none flex-col gap-3 px-3.5 py-3 marker:hidden hover:bg-[#f8fcfc] sm:flex-row sm:items-center sm:justify-between sm:px-4">
                <div className="min-w-0">
                  <span className="text-sm font-extrabold text-[#3c4049]">{group.label}</span>
                  <span className="ml-2 text-[10px] font-semibold text-[#848891]">{group.products.length} {group.products.length === 1 ? 'produto' : 'produtos'}</span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[10px] sm:grid-cols-5 sm:gap-x-5">
                  <span><span className="block text-[#898D97]">Vendas / unidades</span><b className="text-[#464b56]">{group.totals.saleCount.toLocaleString('pt-BR')} / {group.totals.quantity.toLocaleString('pt-BR')}</b></span>
                  <span><span className="block text-[#898D97]">Faturamento bruto</span><b className="text-[#464b56]">{formatCents(group.totals.salesCents)}</b></span>
                  <span><span className="block text-[#898D97]">Estornos</span><b className="text-[#464b56]">{formatCents(group.totals.refundCents)}</b></span>
                  <span><span className="block text-[#898D97]">Faturamento líquido</span><b className="text-[#464b56]">{formatCents(group.totals.netCents)}</b></span>
                  <span><span className="block text-[#898D97]">Participação no bruto</span><b className="text-[#1c646f]">{share.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</b></span>
                </div>
              </summary>
              <div className="overflow-x-auto border-t border-[#ebecef]">
                <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                  <thead><tr className="bg-[#f7f7f8] text-[9px] font-bold uppercase tracking-[.08em] text-[#7b7f89]">
                    <th className="px-3 py-2.5 sm:px-4">Produto</th><th className="px-3 py-2.5 text-right">Vendas</th><th className="px-3 py-2.5 text-right">Unidades</th><th className="px-3 py-2.5 text-right">Bruto</th><th className="px-3 py-2.5 text-right">Estornos</th><th className="px-3 py-2.5 text-right sm:px-4">Líquido</th>
                  </tr></thead>
                  <tbody>{group.products.map((product) => <tr key={`${product.productId ?? 'unlinked'}-${product.modalityId ?? 'unlinked'}-${product.explicitlyUnclassified ? 'explicit-null' : 'inherited'}-${product.productName}`} className="border-t border-[#edeef1]">
                    <th scope="row" className="max-w-[300px] truncate px-3 py-2.5 font-semibold text-[#434852] sm:px-4">{product.productName}</th>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#595d67]">{product.saleCount.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#595d67]">{product.quantity.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#595d67]">{formatCents(product.salesCents)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#595d67]">{formatCents(product.refundCents)}</td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#3F444E] sm:px-4">{formatCents(product.netCents)}</td>
                  </tr>)}</tbody>
                  <tfoot><tr className="border-t border-[#e2e3e7] bg-[#f2f8f9] font-extrabold text-[#3a3d46]">
                    <th className="px-3 py-2.5 sm:px-4">Subtotal</th><td className="px-3 py-2.5 text-right tabular-nums">{group.totals.saleCount.toLocaleString('pt-BR')}</td><td className="px-3 py-2.5 text-right tabular-nums">{group.totals.quantity.toLocaleString('pt-BR')}</td><td className="px-3 py-2.5 text-right tabular-nums">{formatCents(group.totals.salesCents)}</td><td className="px-3 py-2.5 text-right tabular-nums">{formatCents(group.totals.refundCents)}</td><td className="px-3 py-2.5 text-right tabular-nums sm:px-4">{formatCents(group.totals.netCents)}</td>
                  </tr></tfoot>
                </table>
              </div>
            </details>;
          })}
        </div> : <p className="px-4 py-8 text-center text-xs text-[#7b808b]" data-testid="scoreboard-sector-empty">Sem vendas por setor neste período.</p>}
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
        <section className="overflow-hidden rounded-[22px] border border-[#e2e4e8] bg-[#fdfdfe]" aria-labelledby="scoreboard-products-heading" data-testid="table-scoreboard-products">
          <div className="flex items-end justify-between border-b border-[#e8eaed] px-4 py-4 sm:px-5">
            <div><p className="eyebrow text-[9px] font-bold text-[#848891]">por produto</p><h2 id="scoreboard-products-heading" className="mt-1 text-base font-extrabold tracking-[-.035em] text-[#31343c]">Resultado por produto</h2></div>
            <span className="text-[10px] font-semibold text-[#848891]" data-testid="text-scoreboard-product-groups">{scoreboardProductCount} {scoreboardProductCount === 1 ? 'produto' : 'produtos'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-[#eef0f2] px-4 py-2.5 sm:px-5">
            <input type="search" value={scoreboardProductQuery} onChange={(event) => setScoreboardProductQuery(event.target.value)} placeholder="Buscar produto ou modalidade" aria-label="Buscar produto ou modalidade no Scoreboard" className="h-9 min-w-[200px] flex-1 rounded-lg border border-[#e3e5e8] bg-white px-3 text-xs outline-none focus:border-[var(--z3-cyan-ink)]" data-testid="input-scoreboard-product-search" />
            {scoreboardProductQuery && <span className="text-[10px] font-semibold text-[#6b7280]" data-testid="text-scoreboard-product-search-count">Mostrando {visibleScoreboardProducts.length} de {report.products.length} linhas · o total abaixo é do período inteiro</span>}
          </div>
          <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-xs">
              <thead><tr className="bg-[#f7f7f8] text-[9px] font-bold uppercase tracking-[.1em] text-[#7b7f89]"><th className="px-4 py-3 sm:px-5">Plano / produto</th><th className="px-4 py-3 text-right">Quantidade</th><th className="px-4 py-3 text-right">Vendas</th><th className="px-4 py-3 text-right">Estornos</th><th className="px-4 py-3 text-right sm:px-5">Após estornos</th><th className="px-4 py-3 text-right">% do líquido</th><th className="px-4 py-3 text-right">Detalhes</th></tr></thead>
              <tbody>
                 {visibleScoreboardProducts.map((product) => <tr key={`${product.productId ?? 'unlinked'}-${product.modalityId ?? 'unlinked'}-${product.explicitlyUnclassified ? 'explicit-null' : 'inherited'}-${product.productName}`} className="border-t border-[#edeef1]" data-testid={`row-scoreboard-product-${product.productId ?? 'unlinked'}-${product.modalityId ?? 'unlinked'}-${product.explicitlyUnclassified ? 'explicit-null' : 'inherited'}`}><th scope="row" className="max-w-[260px] truncate px-4 py-3.5 font-semibold text-[#434852] sm:px-5">{product.productName}</th><td className="px-4 py-3.5 text-right font-medium tabular-nums text-[#595d67]">{product.quantity.toLocaleString('pt-BR')}</td><td className="px-4 py-3.5 text-right font-medium tabular-nums text-[#595d67]">{formatCents(product.salesCents)}</td><td className="px-4 py-3.5 text-right font-medium tabular-nums text-[#595d67]">{formatCents(product.refundCents)}</td><td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#3F444E] sm:px-5">{formatCents(product.netCents)}</td><td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--z3-purple-ink)]">{shareOfNet(product.netCents)}</td><td className="px-4 py-3.5 text-right"><button type="button" onClick={() => setDetailProduct(product)} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#dcecee] px-2.5 text-[10px] font-bold text-[var(--z3-cyan-ink-strong)] transition hover:bg-[#eff7f8]" aria-label={`Ver detalhes de ${product.productName}${product.modalityName ? ` · ${product.modalityName}` : product.explicitlyUnclassified ? ' · sem classificação definida na venda' : ''}`} data-testid={`button-scoreboard-product-details-${product.productId ?? 'unlinked'}-${product.modalityId ?? 'unlinked'}-${product.explicitlyUnclassified ? 'explicit-null' : 'inherited'}`}><FileText size={12} aria-hidden="true" /> Ver detalhes</button></td></tr>)}
              </tbody>
              <tfoot><tr className="border-t border-[#e2e3e7] bg-[#f2f8f9] font-extrabold text-[#3a3d46]" data-testid="row-scoreboard-products-total"><th scope="row" className="px-4 py-3.5 sm:px-5">Total</th><td className="px-4 py-3.5 text-right tabular-nums" data-testid="text-scoreboard-product-quantity-total">{report.totals.quantity.toLocaleString('pt-BR')}</td><td className="px-4 py-3.5 text-right tabular-nums">{formatCents(report.totals.salesCents)}</td><td className="px-4 py-3.5 text-right tabular-nums">{formatCents(report.totals.refundCents)}</td><td className="px-4 py-3.5 text-right tabular-nums sm:px-5" data-testid="text-scoreboard-product-net-total">{formatCents(report.totals.netCents)}</td><td className="px-4 py-3.5 text-right tabular-nums">{report.totals.netCents > 0 ? '100%' : '—'}</td><td className="px-4 py-3.5 text-right">—</td></tr></tfoot>
            </table>
          </div>
        </section>

        <section className="overflow-hidden rounded-[22px] border border-[#e2e4e8] bg-[#fdfdfe]" aria-labelledby="scoreboard-months-heading" data-testid="table-scoreboard-months">
          <div className="border-b border-[#e8eaed] px-4 py-4 sm:px-5">
            <p className="eyebrow text-[9px] font-bold text-[#848891]">evolução mensal</p><h2 id="scoreboard-months-heading" className="mt-1 text-base font-extrabold tracking-[-.035em] text-[#31343c]">Resumo por mês</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead><tr className="bg-[#f7f7f8] text-[9px] font-bold uppercase tracking-[.1em] text-[#7b7f89]"><th className="px-4 py-3 sm:px-5">Mês / ano</th><th className="px-4 py-3 text-right">Quantidade</th><th className="px-4 py-3 text-right">Vendas</th><th className="px-4 py-3 text-right">Estornos</th><th className="px-4 py-3 text-right sm:px-5">Após estornos</th><th className="px-4 py-3 text-right">% do líquido</th></tr></thead>
              <tbody>
                {report.months.map((month) => {
                  const monthLabel = formatMonthKey(month.month);
                  const highlight = month.month === bestMonthKey ? 'best' : month.month === worstMonthKey ? 'worst' : null;
                  return <tr key={month.month} className={`border-t border-[#edeef1] ${highlight === 'best' ? 'bg-[var(--z3-cyan-soft)]' : highlight === 'worst' ? 'bg-[var(--z3-purple-soft)]' : ''}`} data-testid={`row-scoreboard-month-${month.month}`}><th scope="row" className="px-4 py-3.5 font-semibold capitalize text-[#434852] sm:px-5">{monthLabel}{highlight && <span className={`ml-2 rounded-full px-2 py-0.5 text-[9px] font-bold normal-case ${highlight === 'best' ? 'bg-white text-[var(--z3-cyan-ink)]' : 'bg-white text-[var(--z3-purple-ink)]'}`} data-testid={`badge-scoreboard-month-${highlight}`}>{highlight === 'best' ? 'Melhor mês' : 'Menor resultado'}</span>}</th><td className="px-4 py-3.5 text-right font-medium tabular-nums text-[#595d67]">{month.quantity.toLocaleString('pt-BR')}</td><td className="px-4 py-3.5 text-right font-medium tabular-nums text-[#595d67]">{formatCents(month.salesCents)}</td><td className="px-4 py-3.5 text-right font-medium tabular-nums text-[#595d67]">{formatCents(month.refundCents)}</td><td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#3F444E] sm:px-5">{formatCents(month.netCents)}</td><td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--z3-purple-ink)]">{shareOfNet(month.netCents)}</td></tr>;
                })}
              </tbody>
              <tfoot><tr className="border-t border-[#e2e3e7] bg-[#f2f8f9] font-extrabold text-[#3a3d46]" data-testid="row-scoreboard-months-total"><th scope="row" className="px-4 py-3.5 sm:px-5">Total</th><td className="px-4 py-3.5 text-right tabular-nums" data-testid="text-scoreboard-month-quantity-total">{report.totals.quantity.toLocaleString('pt-BR')}</td><td className="px-4 py-3.5 text-right tabular-nums">{formatCents(report.totals.salesCents)}</td><td className="px-4 py-3.5 text-right tabular-nums">{formatCents(report.totals.refundCents)}</td><td className="px-4 py-3.5 text-right tabular-nums sm:px-5" data-testid="text-scoreboard-month-net-total">{formatCents(report.totals.netCents)}</td><td className="px-4 py-3.5 text-right tabular-nums">{report.totals.netCents > 0 ? '100%' : '—'}</td></tr></tfoot>
            </table>
          </div>
        </section>
      </div>

      <ScoreboardSalesHistory
        sales={periodHistorySales}
        periodRefunds={periodRefunds}
        isLoading={isSalesHistoryLoading}
        isError={isSalesHistoryError}
        pdfDisabled={invalidRange || isSalesRefundsError}
        onRetry={() => { void refetchSalesHistory(); }}
        refunds={salesRefunds ?? []}
        productSummaries={report.products}
        totals={report.totals}
        months={report.months}
        periodMonthKeys={periodMonthKeys}
        periodLabel={periodLabel}
        filterLabel={scoreboardFilterLabel}
        rangeFrom={periodMode === 'range' && !invalidRange ? dateFrom : undefined}
        rangeTo={periodMode === 'range' && !invalidRange ? dateTo : undefined}
        weekdays={weekdays}
        onQuickPeriod={quickPeriod}
        periodBusy={isScoreboardFetching}
        weekdayForDate={getIsoWeekday}
        selectedProduct={detailProduct}
        onProductDialogClose={() => setDetailProduct(null)}
      />

      <ScoreboardGoals
        actualRevenueCents={BigInt(report.totals.netCents)}
        monthKeys={periodMonthKeys}
        comparisonMode={goalComparisonMode}
        selectedProductName={selectedProductName}
        products={products}
        goals={salesGoals ?? []}
        isLoading={isGoalsLoading}
        isError={isGoalsError}
        onRetry={() => { void refetchSalesGoals(); }}
      />

      <section className="overflow-hidden rounded-[22px] border border-[#e2e4e8] bg-[#fdfdfe]" aria-labelledby="scoreboard-active-contracts-heading" data-testid="scoreboard-active-contracts">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#e8eaed] px-4 py-4 sm:px-5">
          <div>
            <p className="eyebrow text-[9px] font-bold text-[#848891]">saldo administrativo mensal</p>
            <h2 id="scoreboard-active-contracts-heading" className="mt-1 text-base font-extrabold tracking-[-.035em] text-[#31343c]">Contratos ativos</h2>
            <p className="mt-1 text-[10px] text-[#7b808b]">Independentes das vendas; não são filtrados por produto ou dia da semana.</p>
          </div>
          {isContractsFetching && <span className="text-[10px] text-[#7b808b]" role="status">Atualizando…</span>}
        </div>
        {isContractsLoading ? (
          <div className="p-5" aria-label="Carregando contratos ativos"><div className="h-16 animate-pulse rounded-xl bg-[#f3f4f5]" /></div>
        ) : isContractsError ? (
          <div className="p-4 sm:p-5" role="alert" data-testid="status-scoreboard-contracts-error">
            <p className="text-xs font-semibold text-[#85554e]">
              Não foi possível carregar contratos ativos. {contractsError && typeof contractsError === 'object' && 'message' in contractsError ? String(contractsError.message) : 'Tente atualizar os dados.'}
            </p>
            <button type="button" onClick={() => void refetchContracts()} className="mt-2 text-xs font-bold text-[var(--z3-cyan-ink-strong)] underline">Tentar novamente</button>
          </div>
        ) : activeContractRows.length === 0 ? (
          <p className="p-5 text-xs text-[#7b808b]" data-testid="status-scoreboard-contracts-empty">Sem dados cadastrados para o período selecionado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead><tr className="bg-[#f7f7f8] text-[9px] font-bold uppercase tracking-[.08em] text-[#7b7f89]">
                <th className="px-4 py-3 sm:px-5">Mês / ano</th><th className="px-4 py-3 text-right">Contratos ativos</th><th className="px-4 py-3 text-right">Meta</th><th className="px-4 py-3 text-right">Diferença</th><th className="px-4 py-3 text-right">Atingimento</th><th className="px-4 py-3 text-right sm:px-5">Variação vs. mês anterior registrado</th>
              </tr></thead>
              <tbody>
                {activeContractRows.map(({ month, record, difference, attainment, changeFromPrevious }) => (
                  <tr key={month} className="border-t border-[#edeef1]" data-testid={`row-scoreboard-active-contracts-${month}`}>
                    <th scope="row" className="whitespace-nowrap px-4 py-3.5 font-semibold capitalize text-[#434852] sm:px-5">{formatMonthKey(month)}</th>
                    {!record ? (
                      <td colSpan={5} className="px-4 py-3.5 text-right italic text-[#7b808b]" data-testid={`status-scoreboard-contracts-missing-${month}`}>Sem dados cadastrados</td>
                    ) : (
                      <>
                        <td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#3F444E]">{record.activeCount.toLocaleString('pt-BR')}</td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#595d67]">{record.targetCount == null ? 'Não definida' : record.targetCount.toLocaleString('pt-BR')}</td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#595d67]">{difference == null ? '—' : `${difference > 0 ? '+' : ''}${difference.toLocaleString('pt-BR')}`}</td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--z3-cyan-ink-strong)]">{attainment == null ? '—' : `${attainment.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}</td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#595d67] sm:px-5">{changeFromPrevious == null ? '—' : `${changeFromPrevious > 0 ? '+' : ''}${changeFromPrevious.toLocaleString('pt-BR')}`}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-1 border-t border-[#e4e6e9] pt-3 text-[10px] text-[#858991] sm:flex-row sm:items-center sm:justify-between" data-testid="status-scoreboard-audit">
        <span>Totais conciliados pelo mesmo conjunto filtrado: vendas, estornos, saldo e quantidade.</span>
        <span className="inline-flex items-center gap-1.5"><LockKeyhole size={12} /> Visível somente para pessoas autorizadas</span>
      </div>
    </div>
  );
}

// Galeria do mascote só na prévia local: fora do gate o build de produção emitiria previa-*.js.
const PreviaMascote = import.meta.env.DEV && import.meta.env.VITE_ZERO3_DEMO === '1' ? lazy(() => import('@/features/mascote/previa')) : null;

function Workspace({ timerOnly = false }: { timerOnly?: boolean }) {
  const [location, setLocation] = useLocation();
  const tab: 'sales' | 'customers' | 'scoreboard' | 'occupancy' | 'charts' | 'timer' = timerOnly || location === '/timer' || location.startsWith('/timer/')
    ? 'timer'
    : location.endsWith('/clientes')
    ? 'customers'
    : location.endsWith('/scoreboard')
    ? 'scoreboard'
    : location.endsWith('/ocupacao')
      ? 'occupancy'
      : location.endsWith('/graficos')
        ? 'charts'
        : 'sales';
  const { user } = useUser();
  const { signOut } = useClerk();
  const name = user?.firstName || 'Equipe';
  const initial = name.slice(0, 1).toLocaleUpperCase('pt-BR');
  const allTabs = [
    { id: 'sales', label: 'Lançamentos', path: '/', testId: 'tab-lancamentos', eyebrow: 'rotina comercial' },
    { id: 'customers', label: 'Clientes', path: '/clientes', testId: 'tab-clientes', eyebrow: 'compras por cliente' },
    { id: 'occupancy', label: 'Check-in', path: '/ocupacao', testId: 'tab-ocupacao', eyebrow: 'aulas e modalidades' },
    { id: 'scoreboard', label: 'Scoreboard', path: '/scoreboard', testId: 'tab-scoreboard', eyebrow: 'visão do time' },
    { id: 'charts', label: 'Gráficos', path: '/graficos', testId: 'tab-graficos', eyebrow: 'check-in e ocupação' },
    { id: 'timer', label: 'Timer', path: '/timer', testId: 'tab-timer', eyebrow: 'treinos e aulas' },
  ] as const;
  // Coaches (perfil do Timer, fora da allowlist) veem apenas o Timer.
  const tabs = timerOnly ? allTabs.filter((item) => item.id === 'timer') : allTabs;
  const activeTab = tabs.find((item) => item.id === tab) ?? tabs[0];
  // Menu principal em grupos expansíveis (V1.4). Rotas inalteradas.
  // Perfil do Timer (coach/head coach) já carregado pelo TimerOnlyGate: o menu segue as permissões.
  const queryClient = useQueryClient();
  const timerPermissions = timerOnly ? (queryClient.getQueryData<{ permissions?: string[] }>(['timer', 'http', 'me'])?.permissions ?? []) : null;
  const allowed = (permission?: string) => !permission || timerPermissions === null || timerPermissions.includes(permission);
  // Menu lateral (29/12/2026): Gestor, Timer e Treino dos alunos. Rotas inalteradas; permissões do Timer seguem o perfil.
  const timerGroups = timerSideGroups({ base: '/timer', tvPath: '/tv', studentLoginPath: '/aluno/entrar', allowed });
  const navGroups: SideGroup[] = timerOnly
    ? timerGroups
    : [
        {
          id: 'gestor',
          label: 'Gestor',
          items: [
            { label: 'Lançamentos', path: '/', testId: 'tab-lancamentos', icon: Receipt, match: (l) => tab === 'sales' && !l.startsWith('/timer') },
            { label: 'Clientes', path: '/clientes', testId: 'tab-clientes', icon: Users },
            { label: 'Scoreboard', path: '/scoreboard', testId: 'tab-scoreboard', icon: Trophy },
            { label: 'Gráficos', path: '/graficos', testId: 'tab-graficos', icon: BarChart3 },
            { label: 'Ocupação · Check-in', path: '/ocupacao', testId: 'tab-ocupacao', icon: CalendarCheck },
          ],
        },
        ...timerGroups,
      ];
  const inStudents = location === '/timer/alunos' || location.startsWith('/timer/alunos/');
  const heading = inStudents ? { label: 'Treino dos alunos', eyebrow: 'área do profissional e do aluno' } : activeTab;

  return (
    <SideNavLayout
      groups={navGroups}
      location={location}
      onNavigate={setLocation}
      hrefFor={(path) => `${basePath}${path}`}
      topbar={(menuButton) => (
      <header className="z3-brand-header sticky top-0 z-20 h-[72px] border-b border-[var(--z3-graphite-3)] bg-[var(--z3-graphite)] text-white">
        <div className="flex h-[72px] items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 sm:gap-4">
            {menuButton}
            <Brand tone="dark" height={24} />
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right lg:block"><p className="text-xs font-bold text-white" data-testid="text-user-name">{name}</p><p className="mt-0.5 text-[10px] text-white/60">Acesso da equipe</p></div>
            <div className="grid h-9 w-9 place-items-center rounded-full bg-[var(--z3-purple)] text-xs font-extrabold text-white" aria-label={`Perfil de ${name}`}>{initial}</div>
            <button onClick={() => void signOut({ redirectUrl: basePath || '/' })} aria-label="Sair da conta" title="Sair da conta" className="grid h-9 w-9 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white" data-testid="button-sign-out"><LogOut size={16} /></button>
          </div>
        </div>
      </header>
      )}
    >
      <main className="mx-auto max-w-[1440px] px-4 pb-12 pt-8 sm:px-7 md:pt-10 lg:px-10">
        <div className="page-enter">
          <div className="mb-7 flex flex-col justify-between gap-4 md:mb-8 md:flex-row md:items-end">
            <div>
              <p className="eyebrow text-[9px] font-bold text-[#848891]">zero3 pro <span className="mx-1 text-[#abafb8]">/</span> {heading.eyebrow}</p>
              <h1 className="mt-2 font-[family-name:var(--app-font-serif)] text-[clamp(2.3rem,4vw,3.4rem)] font-extrabold leading-none tracking-[-.075em] text-[#2e3139]">{heading.label}<span className="ml-2 text-[var(--z3-cyan)]">.</span></h1>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#797d87]"><CalendarDays size={15} className="text-[var(--z3-cyan-ink)]" /> Acompanhe o ritmo do time</div>
          </div>
          {PreviaMascote && new URLSearchParams(window.location.search).has('mascote')
            ? <Suspense><PreviaMascote /></Suspense>
            : tab === 'timer'
            ? <Suspense fallback={<div className="rounded-[22px] border border-[#e1e4e8] bg-[#ffffff] px-5 py-8 text-sm font-semibold text-[#6b7280]" role="status">Carregando Timer…</div>}><TimerModule sideNav /></Suspense>
            : tab === 'customers'
            ? <Suspense fallback={<div className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] px-5 py-8 text-sm font-semibold text-[#6d7483]" role="status">Carregando clientes…</div>}><CustomersPage /></Suspense>
            : tab === 'scoreboard'
            ? <ScoreboardContent />
            : tab === 'occupancy'
              ? <OccupancyManagement />
              : tab === 'charts'
                ? <Suspense fallback={<div className="rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] px-5 py-8 text-sm font-semibold text-[#6d7483]" role="status">Carregando gráficos de check-in e ocupação…</div>}><OccupancyChartsPage /></Suspense>
                : <><GestorHomeSummary /><section id="lancamentos" className="scroll-mt-28" aria-label="Lançamentos"><SalesManagement /></section></>}
        </div>
      </main>
    </SideNavLayout>
  );
}

function HomeRedirect() {
  const { isLoaded } = useUser();
  if (!isLoaded) return <AuthLoading />;
  return <><Show when="signed-in"><AccessGate /></Show><Show when="signed-out"><Landing /></Show></>;
}

function AccessGate() {
  const { data, error, isLoading, isError, refetch } = useGetAccessStatus({
    query: { queryKey: getGetAccessStatusQueryKey() },
  });

  if (isLoading) return <AuthLoading />;
  if (isError) {
    const failure = accessValidationError(error);
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[#f1f3f7] px-5">
        <div className="max-w-sm rounded-[24px] border border-[#e6e7ea] bg-white p-7 text-center shadow-sm">
          <CircleHelp className="mx-auto text-[#ad6254]" size={26} />
          <h1 className="mt-4 text-lg font-bold text-[#154A53]">Não foi possível validar seu acesso</h1>
          <p className="mt-2 text-sm leading-6 text-[#7b808b]">{failure.message}</p>
          <p className="mt-2 text-[11px] text-[#9499a3]" data-testid="status-access-validation-detail">{failure.detail}</p>
          <button onClick={() => void refetch()} className="mt-5 rounded-full bg-[var(--z3-cyan-ink)] px-5 py-2.5 text-sm font-bold text-white" data-testid="button-retry-access">Tentar novamente</button>
        </div>
      </main>
    );
  }
  if (!data?.authorized) {
    // Fora da allowlist: pode ser coach/head coach cadastrado no Timer (somente o módulo Timer).
    return <Suspense fallback={<AuthLoading />}><TimerOnlyGate fallback={<AccessDenied />}><Workspace timerOnly /></TimerOnlyGate></Suspense>;
  }
  return <Workspace />;
}

function AccessDenied() {
  const { signOut } = useClerk();
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#f1f3f7] px-5">
      <div className="max-w-sm rounded-[24px] border border-[#e6e7ea] bg-white p-7 text-center shadow-sm" data-testid="status-access-denied">
        <LockKeyhole className="mx-auto text-[var(--z3-cyan-ink)]" size={27} />
        <h1 className="mt-4 text-lg font-bold text-[#154A53]">Acesso não autorizado</h1>
        <p className="mt-2 text-sm leading-6 text-[#7b808b]">Esta conta não está na lista de acesso do Zero3 PRO. Fale com o responsável pelo aplicativo.</p>
        <button onClick={() => void signOut({ redirectUrl: basePath || '/' })} className="mt-5 rounded-full border border-[#dbdde2] px-5 py-2.5 text-sm font-bold text-[#565c69] hover:bg-[#f6fafa]" data-testid="button-sign-out-unauthorized">Sair da conta</button>
      </div>
    </main>
  );
}

function AuthLoading() {
  return <main className="grid min-h-[100dvh] place-items-center bg-[#f1f3f7] px-5">
    <div className="w-full max-w-[260px] text-center">
      <div className="flex justify-center"><Brand variant="primary" height={64} /></div>
      <div className="mx-auto mt-8 h-2 w-32 overflow-hidden rounded-full bg-[#dfedef]"><div className="h-full w-1/2 animate-pulse rounded-full bg-[#7e55d7]" /></div>
      <p className="mt-4 text-xs font-medium text-[#7b7f89]">Preparando seu espaço…</p>
    </div>
  </main>;
}

/** Login do aluno (29/12/2026): só entrar; o cadastro é feito pela equipe. Depois de entrar vai para /aluno. */
function StudentSignInPage() {
  return (
    <StudentLoginScreen
      form={
        <SignIn
          routing="path"
          path={`${basePath}/aluno/entrar`}
          forceRedirectUrl={`${basePath}/aluno`}
          appearance={{ elements: { footerAction: { display: 'none' }, card: { boxShadow: 'none', border: 'none' }, cardBox: { boxShadow: 'none', width: '100%' }, rootBox: { width: '100%' } } }}
        />
      }
    />
  );
}

/** Entrada do aluno: logado vai para o app do aluno (pelo mesmo controle de acesso); sem login, para o login do aluno. */
function StudentHome() {
  const { isLoaded } = useUser();
  if (!isLoaded) return <AuthLoading />;
  return <><Show when="signed-in"><AccessGate /></Show><Show when="signed-out"><Redirect to="/aluno/entrar" /></Show></>;
}

/** Visualizar como aluno (abre dentro do celular em Treino dos alunos): exige login da equipe. */
function StudentPreviewRoute() {
  const { isLoaded } = useUser();
  if (!isLoaded) return <AuthLoading />;
  return <><Show when="signed-in"><Suspense fallback={<AuthLoading />}><StudentPreviewApp /></Suspense></Show><Show when="signed-out"><Redirect to="/sign-in" /></Show></>;
}

function SignInPage() {
  return <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#f1f3f7] px-4 py-10"><div className="mb-7 flex flex-col items-center text-center"><Brand variant="primary" height={60} /><p className="mt-3 text-sm text-[#71757f]">Entre para acompanhar o ritmo das vendas.</p></div><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></main>;
}

function SignUpPage() {
  return <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#f1f3f7] px-4 py-10"><div className="mb-7 flex flex-col items-center text-center"><Brand variant="primary" height={60} /><p className="mt-3 text-sm text-[#71757f]">Acesso privado para a equipe Zero3.</p></div><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></main>;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const cache = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) cache.clear();
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, cache]);
  return null;
}

function Router() {
  return <Switch>
    <Route path="/" component={HomeRedirect} />
    <Route path="/scoreboard"><ProtectedWorkspace /></Route>
    <Route path="/clientes"><ProtectedWorkspace /></Route>
    <Route path="/ocupacao"><ProtectedWorkspace /></Route>
    <Route path="/graficos"><ProtectedWorkspace /></Route>
    <Route path="/timer"><ProtectedWorkspace /></Route>
    <Route path="/timer/*"><ProtectedWorkspace /></Route>
    {/* Modo TV: sem menus do Gestor; acesso pelo link da sala (cookie da sala) ou usuário logado. */}
    <Route path="/tv"><Suspense fallback={<AuthLoading />}><TimerTvRoute /></Suspense></Route>
    {/* TV do aluno: link temporário (3 h) gerado em "Esperar a TV" no app do aluno; sem login. */}
    <Route path="/tv/aluno"><Suspense fallback={<AuthLoading />}><StudentScreenTvRoute /></Suspense></Route>
    <Route path="/aluno/entrar/*?" component={StudentSignInPage} />
    <Route path="/aluno/previa"><StudentPreviewRoute /></Route>
    <Route path="/aluno" component={StudentHome} />
    <Route path="/sign-in/*?" component={SignInPage} />
    <Route path="/sign-up/*?" component={SignUpPage} />
    <Route component={NotFound} />
  </Switch>;
}

function ProtectedWorkspace() {
  const { isLoaded } = useUser();
  if (!isLoaded) return <AuthLoading />;
  return <><Show when="signed-in"><AccessGate /></Show><Show when="signed-out"><Redirect to="/" /></Show></>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    appearance={clerkAppearance}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    localization={{
      ...ptBR,
      signIn: { ...ptBR.signIn, start: { ...ptBR.signIn?.start, title: 'Bem-vindo de volta', subtitle: 'Entre para acessar seu espaço de vendas.' } },
      signUp: { ...ptBR.signUp, start: { ...ptBR.signUp?.start, title: 'Acesso à equipe', subtitle: 'Crie sua conta para entrar no Zero3 PRO.' } },
    }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <ClerkQueryClientCacheInvalidator />
    <RoutedErrorBoundary><Router /></RoutedErrorBoundary>
  </ClerkProvider>;
}

function App() {
  if (!clerkPubKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
  return <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <WouterRouter base={basePath}><ClerkProviderWithRoutes /></WouterRouter>
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>;
}

export default App;
