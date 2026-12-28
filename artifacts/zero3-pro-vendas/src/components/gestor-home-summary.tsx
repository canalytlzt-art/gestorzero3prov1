import { MascoteMeta, MetaBatida } from '@/features/mascote';
import { useMemo } from 'react';
import { ArrowRight, BarChart3, ClipboardList, Target, TrendingUp } from 'lucide-react';
import { Link } from 'wouter';
import {
  getGetSalesGoalsQueryKey,
  getGetSalesHistoryQueryKey,
  getGetSalesScoreboardQueryKey,
  useGetSalesGoals,
  useGetSalesHistory,
  useGetSalesScoreboard,
} from '@workspace/api-client-react';
import { buildScoreboardQueryParams, formatCents, formatMonthKey, getSalesGoalComparison, getSaoPauloMonthKey } from '@/lib/sales-utils';

/**
 * Resumo de gestão no topo do Gestor (somente leitura). Usa as mesmas rotas e chaves de cache do
 * Scoreboard e dos Lançamentos; quando um dado não existe, diz isso em vez de mostrar um número.
 */
const card = 'rounded-[20px] border border-[var(--z3-border)] bg-white p-5 shadow-[0_4px_14px_rgba(31,41,55,.035)]';

function Skeleton({ className = 'h-8 w-32' }: { className?: string }) {
  return <span className={`block animate-pulse rounded-lg bg-[#eef0f3] ${className}`} />;
}

function shortDate(date: string) {
  const [, m, d] = date.split('-');
  return `${d}/${m}`;
}

export function GestorHomeSummary() {
  const monthKey = getSaoPauloMonthKey();
  const params = useMemo(() => buildScoreboardQueryParams({
    periodMode: 'current', currentMonthKey: monthKey, selectedMonth: monthKey, selectedMonths: [monthKey], dateFrom: '', dateTo: '', filterProduct: '',
  }), [monthKey]);
  const scoreboard = useGetSalesScoreboard(params, { query: { queryKey: getGetSalesScoreboardQueryKey(params) } });
  const goals = useGetSalesGoals({ query: { queryKey: getGetSalesGoalsQueryKey() } });
  const history = useGetSalesHistory({ query: { queryKey: getGetSalesHistoryQueryKey() } });

  const totals = scoreboard.data?.totals;
  const goal = totals && goals.data
    ? getSalesGoalComparison(BigInt(totals.netCents), [monthKey], 'complete', null, goals.data)
    : null;
  const recent = useMemo(() => (history.data ?? [])
    .filter((s) => s.status === 'active')
    .sort((a, b) => b.saleDate.localeCompare(a.saleDate) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5), [history.data]);
  const pct = goal?.status === 'complete' ? Number(goal.achievementTenthsPercent) / 10 : null;

  return (
    <section className="mb-8 grid gap-4 lg:grid-cols-[1.1fr_1fr_1.2fr]" aria-label="Resumo do mês" data-testid="gestor-home-summary">
      <article className={card} data-testid="summary-month">
        <p className="eyebrow flex items-center gap-2 text-[9px] font-bold text-[var(--z3-text-3)]"><TrendingUp size={13} className="text-[var(--z3-cyan-ink)]" aria-hidden="true" /> resumo do mês · {formatMonthKey(monthKey)}</p>
        {scoreboard.isLoading ? <div className="mt-4 space-y-2"><Skeleton className="h-9 w-44" /><Skeleton className="h-4 w-32" /></div>
          : scoreboard.isError || !totals ? <p className="mt-4 text-sm font-semibold text-[#85554e]" role="alert">Não foi possível carregar o resumo. <button type="button" className="underline" onClick={() => void scoreboard.refetch()}>Tentar novamente</button></p>
          : (
            <>
              <p className="mt-3 text-[clamp(1.6rem,2.6vw,2.2rem)] font-extrabold tabular-nums tracking-[-.045em] text-[var(--z3-text)]" data-testid="summary-net">{formatCents(totals.netCents)}</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">Saldo líquido (vendas − estornos)</p>
              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-[var(--z3-border)] pt-4 text-xs">
                <div><dt className="text-[var(--z3-text-3)]">Vendas</dt><dd className="mt-1 font-bold tabular-nums text-[var(--z3-text)]" data-testid="summary-count">{totals.saleCount}</dd></div>
                <div><dt className="text-[var(--z3-text-3)]">Bruto</dt><dd className="mt-1 font-bold tabular-nums text-[var(--z3-text)]">{formatCents(totals.salesCents)}</dd></div>
                <div><dt className="text-[var(--z3-text-3)]">Estornos</dt><dd className="mt-1 font-bold tabular-nums text-[var(--z3-text)]">{formatCents(totals.refundCents)}</dd></div>
              </dl>
            </>
          )}
      </article>

      <article className={card} data-testid="summary-goal">
        <div className="flex items-start justify-between gap-2">
          <p className="eyebrow flex items-center gap-2 text-[9px] font-bold text-[var(--z3-text-3)]"><Target size={13} className="text-[var(--z3-purple-ink)]" aria-hidden="true" /> meta do mês</p>
          {!scoreboard.isLoading && !goals.isLoading && !goals.isError ? <MascoteMeta pct={goal?.status === 'complete' ? pct : null} tamanho={52} /> : null}
        </div>
        {scoreboard.isLoading || goals.isLoading ? <div className="mt-4 space-y-2"><Skeleton className="h-9 w-32" /><Skeleton className="h-3 w-full" /></div>
          : goals.isError ? <p className="mt-4 text-sm font-semibold text-[#85554e]" role="alert">Não foi possível carregar a meta. <button type="button" className="underline" onClick={() => void goals.refetch()}>Tentar novamente</button></p>
          : goal?.status === 'complete' && pct !== null ? (
            <>
              <p className="mt-3 text-[clamp(1.6rem,2.6vw,2.2rem)] font-extrabold tabular-nums tracking-[-.045em] text-[var(--z3-text)]" data-testid="summary-goal-pct">
                {totals && <MetaBatida key={monthKey + String(goal.targetCents)} vendas={BigInt(totals.netCents)} alvo={BigInt(goal.targetCents)} />}{pct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</p>
              <p className="mt-1 text-xs text-[var(--z3-text-3)]">de {formatCents(goal.targetCents)} · {goal.attainment === 'below' ? `faltam ${formatCents(goal.differenceCents)}` : goal.attainment === 'equal' ? 'meta atingida' : `${formatCents(goal.differenceCents)} acima`}</p>
              <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-[var(--z3-purple-soft)]" role="progressbar" aria-label="Progresso da meta do mês" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(pct))}>
                <div className="h-full rounded-full bg-[var(--z3-purple)]" style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            </>
          ) : (
            <div className="mt-3" data-testid="summary-goal-empty">
              <p className="text-sm font-bold text-[var(--z3-text)]">Meta do mês não cadastrada</p>
              <p className="mt-1 text-xs leading-5 text-[var(--z3-text-3)]">Cadastre a meta geral no Scoreboard para acompanhar o progresso aqui.</p>
            </div>
          )}
        <Link href="/scoreboard" className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--z3-purple-ink)] hover:underline" data-testid="summary-link-scoreboard">
          <BarChart3 size={14} aria-hidden="true" /> Abrir Scoreboard <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </article>

      <article className={card} data-testid="summary-recent">
        <div className="flex items-center justify-between gap-3">
          <p className="eyebrow text-[9px] font-bold text-[var(--z3-text-3)]">últimas vendas</p>
          <a href="#lancamentos" className="inline-flex items-center gap-1.5 rounded-full bg-[var(--z3-cyan)] px-3.5 py-1.5 text-xs font-extrabold text-[var(--z3-graphite)] hover:bg-[var(--z3-cyan-hover)]" data-testid="summary-link-lancamentos">
            <ClipboardList size={14} aria-hidden="true" /> Lançamentos
          </a>
        </div>
        {history.isLoading ? <div className="mt-4 space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
          : history.isError ? <p className="mt-4 text-sm font-semibold text-[#85554e]" role="alert">Não foi possível carregar as vendas. <button type="button" className="underline" onClick={() => void history.refetch()}>Tentar novamente</button></p>
          : recent.length === 0 ? <p className="mt-4 text-sm text-[var(--z3-text-3)]">Nenhuma venda registrada ainda.</p>
          : (
            <ul className="mt-3 divide-y divide-[var(--z3-border)]">
              {recent.map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-2 text-xs">
                  <span className="w-10 shrink-0 tabular-nums text-[var(--z3-text-3)]">{shortDate(s.saleDate)}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-[var(--z3-text-2)]">{s.effectiveProductName ?? s.productName}</span>
                  <span className="shrink-0 font-bold tabular-nums text-[var(--z3-text)]">{formatCents(s.totalCents)}</span>
                </li>
              ))}
            </ul>
          )}
      </article>
    </section>
  );
}
