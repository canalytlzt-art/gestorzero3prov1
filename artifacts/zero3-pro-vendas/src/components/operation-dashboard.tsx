import { useMemo, useState } from 'react';
import { CircleAlert, Lightbulb, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import {
  getGetOccupancyRecordsQueryKey,
  getGetSalesScoreboardQueryKey,
  useGetOccupancyRecords,
  useGetSalesScoreboard,
} from '@workspace/api-client-react';
import type { GetOccupancyRecordsParams, GetSalesScoreboardParams } from '@workspace/api-client-react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartContainer } from '@/components/ui/chart';
import { buildOccupancyChartAnalytics } from '@/lib/occupancy-chart-data';
import { buildOperationInsights, type DashboardAction, type DashboardDay, type DashboardGroup } from '@/lib/operation-dashboard';
import { compactCents, extremeTone, findChartExtremes, HIGHLIGHT_COLORS } from '@/lib/chart-highlights';
import { buildScoreboardQueryParams, formatCents, formatMonthKey, getSaoPauloMonthKey } from '@/lib/sales-utils';
import type { StudentOriginKey } from '@/lib/aggregator-breakdown';
import { ExtremesLegend, rightLabel, topLabel } from './chart-bits';

type Props = { onOccupancy: () => void; onFinancial: () => void; onContracts: () => void; onComplete: () => void };

const ORIGIN_COLORS: Record<StudentOriginKey, string> = {
  // Validado (dataviz, todos os pares, daltonismo e visão normal): própria casa, TotalPass, Gympass, ClassPass.
  house: '#00849c',
  totalPass: '#04bedf',
  gympass: '#8455ea',
  classPass: '#f47230',
  aggregatorUnspecified: '#9aa3b2',
  unknown: '#dfe2e7',
};

const card = 'rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5';

function percent(value: number | null | undefined) {
  return value == null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function count(value: number | null | undefined) {
  return value == null ? '—' : value.toLocaleString('pt-BR');
}

function dayLabel(date: string) {
  const [, month, day] = date.split('-');
  return `${day}/${month}`;
}

function Heading({ eyebrow, title, detail }: { eyebrow: string; title: string; detail?: string }) {
  return <div className="mb-4">
    <p className="text-[9px] font-bold uppercase tracking-[.15em] text-[var(--z3-cyan-ink)]">{eyebrow}</p>
    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="font-[family-name:var(--app-font-serif)] text-lg font-extrabold tracking-[-.04em] text-[#31343c]">{title}</h2>
      {detail && <p className="text-[11px] text-[#7b808b]">{detail}</p>}
    </div>
  </div>;
}

function Kpi({ label, value, hint, accent }: { label: string; value: string; hint: string; accent?: 'cyan' | 'purple' }) {
  return <article className={`rounded-[20px] border p-4 ${accent === 'cyan' ? 'border-[#c6eef6] bg-[var(--z3-cyan-soft)]' : accent === 'purple' ? 'border-[#e0d4fa] bg-[var(--z3-purple-soft)]' : 'border-[#e5e7ea] bg-[#fdfdfe]'}`}>
    <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#4a5160]">{label}</p>
    <p className={`mt-2 font-[family-name:var(--app-font-serif)] text-2xl font-extrabold tabular-nums tracking-[-.05em] ${accent === 'cyan' ? 'text-[var(--z3-cyan-ink)]' : accent === 'purple' ? 'text-[var(--z3-purple-ink)]' : 'text-[#31343c]'}`}>{value}</p>
    <p className="mt-1 text-[10px] text-[#5f6470]">{hint}</p>
  </article>;
}

function DayList({ days, tone }: { days: DashboardDay[]; tone: 'best' | 'worst' }) {
  if (!days.length) return <p className="text-xs text-[#7b808b]">Precisa de pelo menos dois dias com presenças e vagas no mês.</p>;
  return <ol className="space-y-1.5">
    {days.map((day, index) => <li key={day.date} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2" data-testid={`dashboard-${tone}-day-${day.date}`}>
      <span className="flex items-center gap-2 text-xs font-bold text-[#31343c]"><span className="grid h-5 w-5 place-items-center rounded-full text-[10px] text-white" style={{ backgroundColor: HIGHLIGHT_COLORS[tone] }}>{index + 1}</span>{dayLabel(day.date)} <span className="font-medium capitalize text-[#7b808b]">{day.weekday}</span></span>
      <span className="text-right text-[11px] tabular-nums text-[#4a5160]"><b className="text-xs text-[#31343c]">{percent(day.percentage)}</b>{day.presences != null && day.capacity != null ? ` · ${count(day.presences)}/${count(day.capacity)}` : ''} · {day.classes} aula(s)</span>
    </li>)}
  </ol>;
}

function GroupLine({ label, group, tone }: { label: string; group: DashboardGroup | null; tone: 'best' | 'worst' }) {
  return <p className="flex items-center justify-between gap-2 text-[11px] text-[#4a5160]">
    <span className="font-semibold">{label}</span>
    {group
      ? <span className="tabular-nums"><b style={{ color: tone === 'best' ? 'var(--z3-cyan-ink)' : 'var(--z3-purple-ink)' }}>{group.label}</b> · {percent(group.percentage)} · {group.dayCount} dia(s) de aula</span>
      : <span className="text-[#9aa1ae]">dados insuficientes</span>}
  </p>;
}

const actionStyle: Record<DashboardAction['tone'], { box: string; icon: string; label: string }> = {
  opportunity: { box: 'border-[#c6eef6] bg-[var(--z3-cyan-soft)]', icon: 'text-[var(--z3-cyan-ink)]', label: 'Oportunidade' },
  attention: { box: 'border-[#e0d4fa] bg-[var(--z3-purple-soft)]', icon: 'text-[var(--z3-purple-ink)]', label: 'Atenção' },
  info: { box: 'border-[#e5e7ea] bg-[#f7f8fa]', icon: 'text-[#4a5160]', label: 'Informação' },
};

/** Dashboard principal da área de gráficos: leitura rápida do mês. */
export default function OperationDashboard({ onOccupancy, onFinancial, onContracts, onComplete }: Props) {
  const [month, setMonth] = useState(getSaoPauloMonthKey());
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const recordsParams = useMemo<GetOccupancyRecordsParams>(() => ({ kind: 'all', months: month }), [month]);
  const records = useGetOccupancyRecords(recordsParams, {
    query: { queryKey: getGetOccupancyRecordsQueryKey(recordsParams), enabled: validMonth, refetchOnMount: 'always', refetchOnWindowFocus: true, staleTime: 20_000 },
  });
  const scoreParams = useMemo<GetSalesScoreboardParams>(() => buildScoreboardQueryParams({
    periodMode: 'single', currentMonthKey: month, selectedMonth: month, selectedMonths: [month], dateFrom: '', dateTo: '', filterProduct: '',
  }), [month]);
  const scoreboard = useGetSalesScoreboard(scoreParams, {
    query: { queryKey: getGetSalesScoreboardQueryKey(scoreParams), enabled: validMonth, refetchOnMount: 'always', refetchOnWindowFocus: true, staleTime: 20_000 },
  });
  const analytics = useMemo(
    () => buildOccupancyChartAnalytics(validMonth ? records.data ?? [] : [], { viewMode: 'daily', selectedMonths: validMonth ? [month] : [] }),
    [records.data, month, validMonth],
  );
  const insights = useMemo(() => buildOperationInsights(analytics, scoreboard.data), [analytics, scoreboard.data]);
  const dailyRows = useMemo(() => analytics.evolution.map((point) => ({ key: point.period, label: dayLabel(point.period), value: point.percentage, presences: point.presences, capacity: point.capacity })), [analytics.evolution]);
  const dailyExtremes = useMemo(() => findChartExtremes(dailyRows, (row) => row.key, (row) => row.value), [dailyRows]);
  const originRows = insights.origin.rows.filter((row) => row.presences > 0);
  const productRows = (insights.revenue?.byProduct ?? []).filter((row) => row.netCents !== 0).slice(0, 8);
  const revenueDays = insights.revenue?.byDay ?? [];
  const revenueDayExtremes = useMemo(() => findChartExtremes(revenueDays, (row) => row.date, (row) => row.netCents), [revenueDays]);
  const refreshing = records.isFetching || scoreboard.isFetching;
  const loading = validMonth && (records.isLoading || scoreboard.isLoading);
  const error = records.isError || scoreboard.isError;
  const refresh = () => void Promise.all([records.refetch(), scoreboard.refetch()]);
  const bestDaily = dailyRows.find((row) => dailyExtremes.maxKeys.has(row.key));
  const worstDaily = dailyRows.find((row) => dailyExtremes.minKeys.has(row.key));

  return <section className="space-y-5" aria-label="Dashboard da operação" data-testid="page-operation-dashboard">
    <div className="flex flex-col justify-between gap-4 rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] lg:flex-row lg:items-center sm:px-6">
      <div>
        <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#848891]">zero3 pro <span className="mx-1 text-[#abafb8]">/</span> gráficos</p>
        <h1 className="mt-1 font-[family-name:var(--app-font-serif)] text-3xl font-extrabold leading-none tracking-[-.07em] text-[#31343c] sm:text-[2.6rem]">Dashboard da operação<span className="ml-1 text-[var(--z3-purple)]">.</span></h1>
        <p className="mt-2 text-xs text-[#7b808b]">Leitura rápida do mês: dias mais e menos cheios, origem dos alunos, valores arrecadados e o que fazer.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 self-start rounded-full bg-[#f3f4f5] p-1 lg:self-auto" aria-label="Área de gráficos">
        <span className="rounded-full bg-[var(--z3-purple-soft)] px-4 py-2 text-xs font-bold text-[var(--z3-purple-ink)]" aria-current="page" data-testid="switch-graficos-dashboard">Dashboard</span>
        <button type="button" onClick={onOccupancy} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] hover:bg-white" data-testid="switch-dashboard-occupancy">Check-in</button>
        <button type="button" onClick={onFinancial} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] hover:bg-white" data-testid="switch-dashboard-financial">Faturamento</button>
        <button type="button" onClick={onContracts} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] hover:bg-white" data-testid="switch-dashboard-contracts">Contratos ativos</button>
        <button type="button" onClick={onComplete} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] hover:bg-white" data-testid="switch-dashboard-complete">Completa</button>
      </div>
    </div>

    <div className="flex flex-wrap items-end justify-between gap-3 rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] px-4 py-3 sm:px-6">
      <label className="text-[10px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">Mês analisado
        <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="mt-1.5 block h-10 rounded-xl border border-[#e3e5e8] bg-white px-3 text-sm font-medium text-[#3f444e] outline-none focus:border-[var(--z3-cyan-ink)]" data-testid="input-dashboard-month" />
      </label>
      <p className="text-xs font-semibold capitalize text-[#4a5160]">{validMonth ? formatMonthKey(month) : 'Escolha um mês válido'}</p>
      <button type="button" onClick={refresh} disabled={refreshing || !validMonth} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e3e5e8] px-3 text-xs font-bold text-[#595f6c] hover:bg-[#f3f8f9] disabled:opacity-60" data-testid="button-refresh-dashboard"><RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />{refreshing ? 'Atualizando…' : 'Atualizar'}</button>
    </div>

    {loading ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" aria-label="Carregando dashboard" data-testid="loading-dashboard">{[0, 1, 2, 3].map((item) => <div key={item} className="h-28 animate-pulse rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe]" />)}</div>
      : error ? <div className="rounded-[22px] border border-[#ecd5d4] bg-[#fff9f8] p-6" role="alert" data-testid="error-dashboard"><p className="font-bold text-[#673d3c]">Não foi possível montar o dashboard.</p><button type="button" onClick={refresh} className="mt-3 rounded-full bg-[var(--z3-cyan-ink-strong)] px-4 py-2 text-xs font-bold text-white">Tentar novamente</button></div>
        : <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores do mês" data-testid="dashboard-kpis">
            <Kpi label="Ocupação do mês" value={percent(insights.occupancy.percentage)} hint={insights.occupancy.presences != null ? `${count(insights.occupancy.presences)} presenças em ${count(insights.occupancy.capacity)} vagas` : 'Sem aulas com presenças e vagas'} accent="cyan" />
            <Kpi label="Aulas no mês" value={count(insights.occupancy.classes)} hint={`${count(insights.occupancy.measuredClasses)} com presenças e vagas`} />
            <Kpi label="Arrecadado (líquido)" value={insights.revenue ? formatCents(insights.revenue.netCents) : '—'} hint={insights.revenue ? `${formatCents(insights.revenue.salesCents)} em vendas − ${formatCents(insights.revenue.refundCents)} de estornos` : 'Scoreboard indisponível'} accent="purple" />
            <Kpi label="Alunos de agregadores" value={percent(insights.origin.aggregatorShare)} hint={insights.origin.leadingPlatform ? `${insights.origin.leadingPlatform.label} lidera entre as plataformas` : 'Das presenças com origem informada'} />
          </section>

          <section className="grid gap-5 lg:grid-cols-2" aria-label="Dias com mais e menos efetividade">
            <article className={`${card} bg-[var(--z3-cyan-soft)]`} data-testid="dashboard-best">
              <div className="mb-3 flex items-center gap-2"><TrendingUp size={17} className="text-[var(--z3-cyan-ink)]" /><h2 className="text-sm font-extrabold text-[var(--z3-cyan-ink)]">Mais efetivos</h2><span className="text-[10px] text-[#4a5160]">maior ocupação</span></div>
              <DayList days={insights.bestDays} tone="best" />
              <div className="mt-3 space-y-1.5 border-t border-white/70 pt-3"><GroupLine label="Melhor dia da semana" group={insights.bestWeekday} tone="best" /><GroupLine label="Melhor horário" group={insights.bestHour} tone="best" /></div>
            </article>
            <article className={`${card} bg-[var(--z3-purple-soft)]`} data-testid="dashboard-worst">
              <div className="mb-3 flex items-center gap-2"><TrendingDown size={17} className="text-[var(--z3-purple-ink)]" /><h2 className="text-sm font-extrabold text-[var(--z3-purple-ink)]">Menos efetivos</h2><span className="text-[10px] text-[#4a5160]">menor ocupação</span></div>
              <DayList days={insights.worstDays} tone="worst" />
              <div className="mt-3 space-y-1.5 border-t border-white/70 pt-3"><GroupLine label="Dia da semana mais vazio" group={insights.worstWeekday} tone="worst" /><GroupLine label="Horário mais vazio" group={insights.worstHour} tone="worst" /></div>
            </article>
          </section>

          <section className={card} aria-label="Ações sugeridas" data-testid="dashboard-actions">
            <Heading eyebrow="o que fazer" title="Ações sugeridas" detail="Regras simples sobre os números do mês (ex.: ≥ 90% lotado, < 50% vazio)." />
            <ul className="grid gap-2 md:grid-cols-2">
              {insights.actions.map((action) => {
                const style = actionStyle[action.tone];
                return <li key={action.id} className={`flex gap-3 rounded-2xl border p-3 ${style.box}`} data-testid={`dashboard-action-${action.id}`}>
                  {action.tone === 'attention' ? <CircleAlert size={17} className={`mt-0.5 shrink-0 ${style.icon}`} /> : <Lightbulb size={17} className={`mt-0.5 shrink-0 ${style.icon}`} />}
                  <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#5f6470]">{style.label}</p><p className="mt-0.5 text-xs font-extrabold text-[#31343c]">{action.title}</p><p className="mt-1 text-[11px] leading-5 text-[#4a5160]">{action.detail}</p></div>
                </li>;
              })}
            </ul>
          </section>

          <section className={card} aria-label="Ocupação por dia do mês" data-testid="dashboard-daily-occupancy">
            <Heading eyebrow="dias de aula" title="Ocupação por dia do mês" detail="Colunas = presenças ÷ vagas; dias sem aula ficam vazios" />
            {dailyRows.some((row) => row.value != null) ? <>
              <ChartContainer role="img" aria-label="Ocupação por dia do mês com destaque do maior e do menor dia" config={{ value: { label: 'Ocupação', color: '#049ab5' } }} className="h-[260px] w-full">
                <BarChart data={dailyRows} margin={{ top: 22, right: 8, bottom: 4, left: -18 }}>
                  <CartesianGrid vertical={false} stroke="#e8ecf1" />
                  <XAxis dataKey="label" tick={{ fill: '#7b808b', fontSize: 9 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis domain={[0, (max: number) => Math.max(100, Math.ceil(max / 10) * 10)]} tickFormatter={(value) => `${value}%`} tick={{ fill: '#7b808b', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value) => value == null ? 'Sem aula' : percent(Number(value))} />
                  <Bar dataKey="value" name="Ocupação" radius={[4, 4, 0, 0]} maxBarSize={22}>
                    {dailyRows.map((row) => {
                      const tone = extremeTone(dailyExtremes, row.key);
                      return <Cell key={row.key} fill={tone ? HIGHLIGHT_COLORS[tone] : '#049ab5'} fillOpacity={tone ? 1 : 0.55} />;
                    })}
                    <LabelList dataKey="value" content={topLabel((index) => {
                      const row = dailyRows[index];
                      return row && row.value != null && (extremeTone(dailyExtremes, row.key) || dailyRows.length <= 12) ? percent(row.value) : null;
                    })} />
                  </Bar>
                </BarChart>
              </ChartContainer>
              <ExtremesLegend extremes={dailyExtremes} best={bestDaily ? `${bestDaily.label} (${percent(bestDaily.value)})` : undefined} worst={worstDaily ? `${worstDaily.label} (${percent(worstDaily.value)})` : undefined} />
            </> : <p className="rounded-xl border border-dashed border-[#dadce1] px-4 py-8 text-center text-xs text-[#7b808b]">Sem aulas com presenças e vagas neste mês.</p>}
          </section>

          <section className="grid gap-5 xl:grid-cols-2 [&>*]:min-w-0">
            <article className={card} aria-label="De onde vêm os alunos" data-testid="dashboard-origin">
              <Heading eyebrow="origem das presenças" title="De onde vêm os alunos" detail="Presenças em aulas, não pessoas únicas" />
              {originRows.length ? <div className="grid items-center gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                <div className="h-[180px]"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={originRows} dataKey="presences" nameKey="label" innerRadius="58%" outerRadius="90%" paddingAngle={2} stroke="none">{originRows.map((row) => <Cell key={row.key} fill={ORIGIN_COLORS[row.key]} />)}</Pie><Tooltip formatter={(value, name) => [`${count(Number(value))} presenças`, String(name)]} /></PieChart></ResponsiveContainer></div>
                <ul className="space-y-1.5" data-testid="list-dashboard-origin">
                  {insights.origin.rows.map((row) => <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" data-testid={`dashboard-origin-${row.key}`}>
                    <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#31343c]"><i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: ORIGIN_COLORS[row.key] }} />{row.label}</span>
                    <span className="text-right text-[11px] tabular-nums text-[#4a5160]"><b className="text-[#31343c]">{count(row.presences)}</b> · {percent(row.share)}</span>
                    <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-[#eef0f3]"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, row.share)}%`, backgroundColor: ORIGIN_COLORS[row.key] }} /></span>
                  </li>)}
                </ul>
              </div> : <p className="rounded-xl border border-dashed border-[#dadce1] px-4 py-8 text-center text-xs text-[#7b808b]">Sem presenças registradas neste mês.</p>}
              <p className="mt-3 text-[10px] leading-4 text-[#7b808b]">Alunos da casa = presenças − agregadores das aulas com o total informado. “Agregador sem detalhe” vem de registros antigos ou do ajuste mensal, que só têm o total.</p>
            </article>

            <article className={card} aria-label="Valores arrecadados no mês" data-testid="dashboard-revenue">
              <Heading eyebrow="scoreboard oficial" title="Valores arrecadados no mês" detail="Líquido por produto · % do total" />
              {insights.revenue ? <>
                <div className="mb-4 grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#f7f8fa] px-3 py-2"><p className="text-[9px] font-bold uppercase tracking-[.08em] text-[#5f6470]">Vendas</p><p className="mt-1 text-sm font-extrabold tabular-nums text-[#31343c]">{formatCents(insights.revenue.salesCents)}</p><p className="text-[10px] text-[#7b808b]">{count(insights.revenue.saleCount)} venda(s)</p></div>
                  <div className="rounded-xl bg-[#f7f8fa] px-3 py-2"><p className="text-[9px] font-bold uppercase tracking-[.08em] text-[#5f6470]">Estornos</p><p className="mt-1 text-sm font-extrabold tabular-nums text-[#31343c]">{formatCents(insights.revenue.refundCents)}</p><p className="text-[10px] text-[#7b808b]">{percent(insights.revenue.refundShare)} do bruto</p></div>
                  <div className="rounded-xl bg-[var(--z3-purple-soft)] px-3 py-2"><p className="text-[9px] font-bold uppercase tracking-[.08em] text-[var(--z3-purple-ink)]">Líquido</p><p className="mt-1 text-sm font-extrabold tabular-nums text-[var(--z3-purple-ink)]">{formatCents(insights.revenue.netCents)}</p><p className="text-[10px] text-[#7b808b]">{count(insights.revenue.quantity)} unidade(s)</p></div>
                </div>
                {productRows.length ? <ChartContainer role="img" aria-label="Valor líquido por produto no mês" config={{ netCents: { label: 'Líquido', color: '#8455ea' } }} className="w-full" style={{ height: Math.max(160, productRows.length * 34 + 20) }}>
                  <BarChart data={productRows} layout="vertical" margin={{ top: 4, right: 110, bottom: 4, left: 4 }}>
                    <CartesianGrid horizontal={false} stroke="#eef0f3" />
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={140} tick={{ fill: '#31343c', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(value) => formatCents(Number(value))} />
                    <Bar dataKey="netCents" name="Líquido" fill="#8455ea" radius={[0, 6, 6, 0]} maxBarSize={20}>
                      <LabelList dataKey="netCents" content={rightLabel((index) => {
                        const row = productRows[index];
                        return row ? `${compactCents(row.netCents)} · ${percent(row.share)}` : null;
                      })} />
                    </Bar>
                  </BarChart>
                </ChartContainer> : <p className="rounded-xl border border-dashed border-[#dadce1] px-4 py-6 text-center text-xs text-[#7b808b]">Sem vendas registradas neste mês.</p>}
              </> : <p className="text-xs text-[#7b808b]">Scoreboard indisponível.</p>}
            </article>
          </section>

          {revenueDays.length > 0 && <section className={card} aria-label="Arrecadação por dia" data-testid="dashboard-revenue-days">
            <Heading eyebrow="ritmo de vendas" title="Arrecadação líquida por dia" detail="Data da venda; estornos pela data do estorno" />
            <ChartContainer role="img" aria-label="Valor líquido arrecadado por dia do mês" config={{ netCents: { label: 'Líquido', color: '#049ab5' } }} className="h-[240px] w-full">
              <BarChart data={revenueDays} margin={{ top: 22, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid vertical={false} stroke="#e8ecf1" />
                <XAxis dataKey="date" tickFormatter={(value) => dayLabel(String(value))} tick={{ fill: '#7b808b', fontSize: 9 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis tickFormatter={(value) => compactCents(Number(value))} tick={{ fill: '#7b808b', fontSize: 10 }} tickLine={false} axisLine={false} width={70} />
                <Tooltip labelFormatter={(label) => dayLabel(String(label))} formatter={(value) => formatCents(Number(value))} />
                <Bar dataKey="netCents" name="Líquido" radius={[4, 4, 0, 0]} maxBarSize={24}>
                  {revenueDays.map((row) => {
                    const tone = extremeTone(revenueDayExtremes, row.date);
                    return <Cell key={row.date} fill={tone ? HIGHLIGHT_COLORS[tone] : '#049ab5'} fillOpacity={tone ? 1 : 0.55} />;
                  })}
                  <LabelList dataKey="netCents" content={topLabel((index) => {
                    const row = revenueDays[index];
                    return row && (extremeTone(revenueDayExtremes, row.date) || revenueDays.length <= 10) ? compactCents(row.netCents) : null;
                  })} />
                </Bar>
              </BarChart>
            </ChartContainer>
            <ExtremesLegend extremes={revenueDayExtremes} unit="arrecadação" best={(() => { const row = revenueDays.find((item) => revenueDayExtremes.maxKeys.has(item.date)); return row ? `${dayLabel(row.date)} (${formatCents(row.netCents)})` : undefined; })()} worst={(() => { const row = revenueDays.find((item) => revenueDayExtremes.minKeys.has(item.date)); return row ? `${dayLabel(row.date)} (${formatCents(row.netCents)})` : undefined; })()} />
          </section>}
        </>}
  </section>;
}
