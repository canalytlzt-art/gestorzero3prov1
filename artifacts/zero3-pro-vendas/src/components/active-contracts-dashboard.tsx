import { CalendarDays, CircleAlert, RefreshCw, UsersRound } from 'lucide-react';
import {
  getGetActiveContractsQueryKey,
  useGetActiveContracts,
} from '@workspace/api-client-react';
import { ChartContainer } from '@/components/ui/chart';
import { DownloadPdfButton, PdfPrintHeader, PdfPrintTable } from '@/components/dashboard-pdf-tools';
import { buildActiveContractPeriodRows } from '@/lib/active-contracts';
import { formatMonthKey } from '@/lib/sales-utils';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const panelClass = 'rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:p-5';

function count(value: number | null | undefined) {
  return value == null ? '—' : value.toLocaleString('pt-BR');
}

function monthDifference(current: number, previous: number) {
  const difference = current - previous;
  return `${difference > 0 ? '+' : ''}${difference.toLocaleString('pt-BR')}`;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function errorText(error: unknown) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message
    : 'Confira a conexão e tente atualizar novamente.';
}

export default function ActiveContractsDashboard({
  onOccupancy,
  onFinancial,
  onComplete,
  onDashboard,
}: {
  onOccupancy: () => void;
  onFinancial: () => void;
  onComplete: () => void;
  onDashboard?: () => void;
}) {
  const queryKey = getGetActiveContractsQueryKey();
  const contractsQuery = useGetActiveContracts({
    query: { queryKey, refetchOnMount: 'always' },
  });
  const records = [...(contractsQuery.data ?? [])].sort((left, right) => left.month.localeCompare(right.month));
  const contractRows = buildActiveContractPeriodRows(records.map((record) => record.month), records);
  const latestRow = contractRows.at(-1);
  const latest = latestRow?.record ?? undefined;
  const previous = records.at(-2);
  const targetDifference = latestRow?.difference ?? null;
  const achievement = latestRow?.attainment ?? null;
  const chartRows = contractRows.slice(-24);
  const chartRecords = chartRows.map(({ month, record }) => ({
    month,
    activeCount: record?.activeCount ?? null,
    targetCount: record?.targetCount ?? null,
  }));

  return (
    <section className="pdf-report-root space-y-5" aria-label="Painel de contratos ativos" data-testid="page-active-contracts-dashboard">
      <div data-pdf-hide-on-export className="flex flex-col justify-between gap-4 rounded-[22px] border border-[#e5e7ea] bg-[#fdfdfe] p-4 shadow-[0_14px_35px_-30px_rgba(55,40,72,.28)] sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#848891]">zero3 pro <span className="mx-1 text-[#abafb8]">/</span> painel de gestão</p>
          <h1 className="mt-1 font-[family-name:var(--app-font-serif)] text-3xl font-extrabold leading-none tracking-[-.07em] text-[#31343c] sm:text-[2.6rem]">Contratos ativos<span className="ml-1 text-[var(--z3-purple)]">.</span></h1>
          <p className="mt-2 text-xs text-[#7b808b]">Saldos mensais informados pela administração, independentes das vendas.</p>
        </div>
        <nav className="flex flex-wrap items-center gap-1 self-start rounded-full bg-[#f3f4f5] p-1 sm:self-auto" aria-label="Painéis de gestão">
{onDashboard && <button type="button" onClick={onDashboard} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" data-testid="switch-contracts-dashboard">Dashboard</button>}
          <button type="button" onClick={onOccupancy} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" data-testid="switch-contracts-occupancy">Check-in</button>
          <button type="button" onClick={onFinancial} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" data-testid="switch-contracts-financial">Faturamento</button>
          <span className="rounded-full bg-[var(--z3-cyan-soft)] px-3 py-2 text-xs font-bold text-[var(--z3-cyan-ink-strong)]" aria-current="page" data-testid="switch-contracts-active">Contratos ativos</span>
          <button type="button" onClick={onComplete} className="rounded-full px-3 py-2 text-xs font-semibold text-[#686D79] transition hover:bg-white hover:text-[var(--z3-cyan-ink-strong)]" data-testid="switch-contracts-complete">Completa</button>
        </nav>
      </div>

      {contractsQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-label="Carregando contratos ativos" data-testid="loading-active-contracts-dashboard">
          {[0, 1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl border border-[#e5e7ea] bg-[#fdfdfe]" />)}
        </div>
      ) : contractsQuery.isError ? (
        <div className="rounded-[22px] border border-[#ecd5d4] bg-[#fff9f8] p-6" role="alert" data-testid="error-active-contracts-dashboard">
          <div className="flex items-start gap-3"><CircleAlert size={18} className="mt-0.5 text-[#ad5955]" /><div>
            <h2 className="text-sm font-extrabold text-[#673d3c]">Não foi possível carregar os contratos ativos</h2>
            <p className="mt-1 text-xs leading-5 text-[#666C7C]">{errorText(contractsQuery.error)}</p>
            <button type="button" onClick={() => void contractsQuery.refetch()} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--z3-cyan-ink-strong)] px-4 py-2 text-xs font-bold text-white" data-testid="button-retry-active-contracts"><RefreshCw size={13} /> Tentar novamente</button>
          </div></div>
        </div>
      ) : !records.length ? (
        <div className={`${panelClass} border-dashed py-14 text-center`} data-testid="empty-active-contracts-dashboard">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]"><CalendarDays size={19} /></span>
          <h2 className="mt-4 text-base font-extrabold text-[#3f444e]">Nenhum saldo mensal cadastrado</h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[#7b808b]">Cadastre os contratos ativos em Lançamentos. Meses sem registro permanecem sem valor; não são tratados como zero.</p>
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores de contratos ativos" data-testid="summary-active-contracts" data-pdf-hide-on-export>
            <article className="rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe] p-4" data-testid="metric-active-contracts-latest">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Último saldo registrado</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-[-.04em] text-[#31343c]">{count(latest?.activeCount)}</p>
              <p className="mt-1 text-[10px] capitalize text-[#7b808b]">{latest ? formatMonthKey(latest.month) : 'Sem mês registrado'}</p>
            </article>
            <article className="rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe] p-4" data-testid="metric-active-contracts-change">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Variação do último registro</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-[-.04em] text-[#31343c]">{latest && previous ? monthDifference(latest.activeCount, previous.activeCount) : '—'}</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">{previous ? `Comparado a ${formatMonthKey(previous.month)}` : 'É necessário ter dois meses registrados'}</p>
            </article>
            <article className="rounded-[20px] border border-[#e5e7ea] bg-[#fdfdfe] p-4" data-testid="metric-active-contracts-target">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#848891]">Meta do último mês</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-[-.04em] text-[#31343c]">{latest?.targetCount == null ? 'Não definida' : count(latest.targetCount)}</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">Contratos previstos para o mês</p>
            </article>
            <article className="rounded-[20px] border border-[#d6ebee] bg-[#f5fafb] p-4" data-testid="metric-active-contracts-achievement">
              <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#1e6d79]">Atingimento da meta</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-[-.04em] text-[var(--z3-cyan-ink-strong)]">{achievement == null ? '—' : `${achievement.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}</p>
              <p className="mt-1 text-[10px] text-[#7b808b]">{targetDifference == null ? 'Meta não definida ou igual a zero' : targetDifference >= 0 ? `${count(targetDifference)} acima da meta` : `Faltam ${count(Math.abs(targetDifference))} contratos`}</p>
            </article>
          </section>

          <section className={panelClass} data-testid="chart-active-contracts-monthly" data-pdf-panel="contracts-monthly">
            <PdfPrintHeader title="Contratos ativos e meta" period="Histórico mensal registrado" filters="Exibição do gráfico: até 24 meses; sem valores presumidos para meses sem cadastro" />
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div><p className="text-[9px] font-bold uppercase tracking-[.15em] text-[var(--z3-cyan-ink)]">evolução mensal</p><h2 className="mt-1 font-[family-name:var(--app-font-serif)] text-xl font-extrabold tracking-[-.045em] text-[#31343c]">Contratos ativos e meta</h2><p className="mt-1 text-[10px] text-[#7b808b]">{chartRecords.length} meses com registro · sem valores presumidos</p></div>
              <DownloadPdfButton scope="contracts-monthly" title="Contratos ativos e meta" period="Histórico mensal" compact disabled={contractsQuery.isFetching || contractsQuery.isError} />
            </div>
            <ChartContainer role="img" aria-label="Gráfico de barras mensais de contratos ativos comparados à meta" config={{ activeCount: { label: 'Contratos ativos', color: '#049ab5' }, targetCount: { label: 'Meta', color: '#8455ea' } }} className="dashboard-pdf-chart h-[310px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRecords} margin={{ top: 8, right: 12, bottom: 36, left: 4 }} barGap={4}>
                  <CartesianGrid vertical={false} stroke="#e8ecf1" />
                  <XAxis dataKey="month" interval="preserveStartEnd" angle={-25} textAnchor="end" height={58} tickFormatter={(value) => formatMonthKey(String(value))} tick={{ fill: '#7b808b', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} width={48} tick={{ fill: '#7b808b', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(value) => formatMonthKey(String(value))} formatter={(value, name) => [count(Number(value)), String(name)]} />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                  <Bar dataKey="activeCount" name="Contratos ativos" fill="#049ab5" radius={[5, 5, 0, 0]} maxBarSize={34} />
                  <Bar dataKey="targetCount" name="Meta" fill="#8455ea" radius={[5, 5, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </ChartContainer>
            {records.length > 24 && <p className="mt-2 text-[10px] text-[#7b808b]" data-testid="status-active-contracts-chart-window">O gráfico mostra os 24 meses mais recentes; a tabela abaixo mantém todo o histórico.</p>}
            <PdfPrintTable
              headers={['Mês', 'Contratos ativos', 'Meta', 'Diferença', 'Atingimento']}
              rows={chartRows.map((row) => {
                const record = row.record;
                return [
                  formatMonthKey(row.month),
                  count(record?.activeCount),
                  count(record?.targetCount),
                  row.difference == null ? '—' : monthDifference(row.difference, 0),
                  row.attainment == null ? '—' : `${row.attainment.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
                ];
              })}
            />
          </section>

          <section className={panelClass} data-testid="table-active-contracts-history" data-pdf-hide-on-export>
            <div className="mb-3 flex items-center gap-2"><UsersRound size={16} className="text-[var(--z3-cyan-ink)]" /><h2 className="text-sm font-extrabold text-[#3f444e]">Comparativo mensal</h2></div>
            <div className="overflow-x-auto rounded-xl border border-[#ecedef]">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead className="bg-[#f5fafb] text-[9px] uppercase tracking-[.08em] text-[#7b7f89]">
                  <tr><th className="px-3 py-2.5">Mês/ano</th><th className="px-3 py-2.5">Contratos ativos</th><th className="px-3 py-2.5">Meta</th><th className="px-3 py-2.5">Diferença</th><th className="px-3 py-2.5">Atingimento</th><th className="px-3 py-2.5">Observações</th><th className="px-3 py-2.5">Atualizado</th></tr>
                </thead>
                <tbody className="divide-y divide-[#edeef1] bg-white">
                  {[...contractRows].reverse().map((row) => {
                    const record = row.record;
                    if (!record) return null;
                    return <tr key={record.month} data-testid={`row-active-contracts-dashboard-${record.month}`}>
                      <td className="whitespace-nowrap px-3 py-3 font-bold capitalize text-[#454a55]">{formatMonthKey(record.month)}</td>
                      <td className="px-3 py-3 font-extrabold tabular-nums text-[#31343c]">{count(record.activeCount)}{row.changeFromPrevious == null ? null : <span className="ml-1.5 text-[9px] font-medium text-[#7b808b]">({monthDifference(row.changeFromPrevious, 0)} vs. mês anterior registrado)</span>}</td>
                      <td className="px-3 py-3 tabular-nums text-[#686D79]">{record.targetCount == null ? 'Não definida' : count(record.targetCount)}</td>
                      <td className="px-3 py-3 tabular-nums text-[#686D79]">{row.difference == null ? '—' : monthDifference(row.difference, 0)}</td>
                      <td className="px-3 py-3 tabular-nums text-[var(--z3-cyan-ink-strong)]">{row.attainment == null ? '—' : `${row.attainment.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}</td>
                      <td className="max-w-56 truncate px-3 py-3 text-[#7b808b]" title={record.notes ?? undefined}>{record.notes || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-[10px] text-[#7b808b]">{formatDateTime(record.updatedAt)}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </section>
  );
}
