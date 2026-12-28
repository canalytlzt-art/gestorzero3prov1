import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { ArrowLeft, CircleHelp, RefreshCw, Search, UsersRound } from 'lucide-react';
import {
  getGetSalesHistoryQueryKey,
  getGetSalesRefundsQueryKey,
  useGetSalesHistory,
  useGetSalesRefunds,
} from '@workspace/api-client-react';
import type { Sale } from '@workspace/api-client-react';
import { formatCents, formatMonthKey } from '@/lib/sales-utils';
import { getSaleVerificationIssues } from '@/lib/sales-workbook';
import {
  buildCustomerSummaries,
  customerHref,
  customerKey,
  sortAndFilterCustomers,
  UNKNOWN_CUSTOMER_KEY,
  type CustomerSort,
  type CustomerSummary,
} from '@/lib/sales-customers';

const LIST_PAGE = 60;

function formatDay(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

/** Aba Clientes: todas as compras de cada cliente, organizadas por mês. Somente leitura. */
export default function CustomersPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const selectedName = new URLSearchParams(search).get('cliente') ?? '';
  const selectedKey = selectedName ? customerKey(selectedName) : '';
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<CustomerSort>('recent');
  const [month, setMonth] = useState('all');
  const [visible, setVisible] = useState(LIST_PAGE);

  const salesQuery = useGetSalesHistory({
    query: { queryKey: getGetSalesHistoryQueryKey(), refetchOnMount: 'always', refetchOnWindowFocus: true },
  });
  const refundsQuery = useGetSalesRefunds({
    query: { queryKey: getGetSalesRefundsQueryKey(), refetchOnMount: 'always' },
  });

  const customers = useMemo(
    () => buildCustomerSummaries(salesQuery.data ?? [], refundsQuery.data ?? []),
    [salesQuery.data, refundsQuery.data],
  );
  const months = useMemo(
    () => [...new Set((salesQuery.data ?? []).map((sale) => sale.saleDate.slice(0, 7)))].sort().reverse(),
    [salesQuery.data],
  );
  const listed = useMemo(() => sortAndFilterCustomers(
    month === 'all' ? customers : customers.filter((customer) => customer.months.some((group) => group.month === month)),
    deferredQuery,
    sort,
  ), [customers, deferredQuery, sort, month]);
  const selected = selectedKey ? customers.find((customer) => customer.key === selectedKey) ?? null : null;
  const refundBySale = useMemo(() => {
    const map = new Map<string, number>();
    for (const refund of refundsQuery.data ?? []) {
      if (refund.status === 'active') map.set(refund.saleId, (map.get(refund.saleId) ?? 0) + refund.amountCents);
    }
    return map;
  }, [refundsQuery.data]);

  const open = (customer: CustomerSummary<Sale>) => {
    setLocation(customer.key === UNKNOWN_CUSTOMER_KEY ? '/clientes' : customerHref(customer.name));
  };

  if (salesQuery.isLoading) {
    return <div className="space-y-3" role="status" aria-label="Carregando clientes" data-testid="status-customers-loading"><div className="skeleton h-16 rounded-2xl" /><div className="skeleton h-16 rounded-2xl" /><div className="skeleton h-16 rounded-2xl" /></div>;
  }
  if (salesQuery.isError) {
    return <div className="grid min-h-[220px] place-items-center rounded-2xl border border-dashed border-[#e3e4e8] bg-white p-6 text-center" data-testid="status-customers-error"><div><CircleHelp className="mx-auto text-[#a6584b]" size={23} /><p className="mt-3 font-bold">Não foi possível carregar os clientes</p><button type="button" onClick={() => void salesQuery.refetch()} className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#dbdde2] bg-white px-4 py-2 text-xs font-bold text-[#565c69]"><RefreshCw size={13} /> Tentar novamente</button></div></div>;
  }

  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]" data-testid="page-customers">
    <section className={`rounded-[24px] border border-[#e6e7ea] bg-white p-4 shadow-[0_7px_28px_rgba(47,38,63,.035)] ${selected ? 'order-2 lg:order-1' : ''}`} aria-labelledby="customers-list-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div><p className="eyebrow text-[9px] font-bold text-[#848994]">clientes</p><h2 id="customers-list-title" className="mt-1 text-base font-extrabold tracking-[-.03em]">Quem comprou</h2></div>
        <span className="rounded-full bg-[var(--z3-cyan-soft)] px-2.5 py-1 text-[10px] font-bold tabular-nums text-[var(--z3-cyan-ink)]" data-testid="text-customers-count">{listed.length} {listed.length === 1 ? 'cliente' : 'clientes'}</span>
      </div>
      <label className="block text-[10px] font-semibold text-[#7b7f89]">Buscar cliente
        <span className="relative mt-1 block">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8c9099]" aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setVisible(LIST_PAGE); }} placeholder="Nome do cliente" className="h-10 w-full rounded-lg border border-[#e3e5e8] bg-white pl-8 pr-2.5 text-xs outline-none focus:border-[var(--z3-cyan-ink)]" data-testid="input-customers-search" />
        </span>
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-[10px] font-semibold text-[#7b7f89]">Comprou em
          <select value={month} onChange={(event) => { setMonth(event.target.value); setVisible(LIST_PAGE); }} className="mt-1 h-9 w-full rounded-lg border border-[#e3e5e8] bg-white px-2 text-[11px] capitalize outline-none" data-testid="select-customers-month">
            <option value="all">Todos os meses</option>
            {months.map((item) => <option key={item} value={item}>{formatMonthKey(item)}</option>)}
          </select>
        </label>
        <label className="text-[10px] font-semibold text-[#7b7f89]">Ordenar
          <select value={sort} onChange={(event) => setSort(event.target.value as CustomerSort)} className="mt-1 h-9 w-full rounded-lg border border-[#e3e5e8] bg-white px-2 text-[11px] outline-none" data-testid="select-customers-sort">
            <option value="recent">Compra mais recente</option><option value="value">Maior valor líquido</option><option value="name">Nome (A–Z)</option>
          </select>
        </label>
      </div>
      <ul className="mt-3 max-h-[640px] space-y-1.5 overflow-y-auto pr-1" data-testid="list-customers">
        {listed.slice(0, visible).map((customer) => {
          const active = customer.key === selectedKey;
          return <li key={customer.key}>
            <button type="button" onClick={() => open(customer)} aria-current={active ? 'true' : undefined} className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${active ? 'border-[var(--z3-purple)] bg-[var(--z3-purple-soft)]' : 'border-[#eeeff1] hover:border-[var(--z3-cyan)] hover:bg-[#fbfeff]'}`} data-testid={`button-customer-${customer.key}`}>
              <span className="flex items-start justify-between gap-2">
                <span className={`min-w-0 break-words text-xs font-bold [overflow-wrap:anywhere] ${customer.key === UNKNOWN_CUSTOMER_KEY ? 'italic text-[#7b7f89]' : 'text-[#2e3139]'}`}>{customer.name}</span>
                <span className="shrink-0 text-xs font-extrabold tabular-nums text-[#2e3139]">{formatCents(customer.netCents)}</span>
              </span>
              <span className="mt-0.5 block text-[10px] text-[#7b7f89]">{customer.activeCount} {customer.activeCount === 1 ? 'compra ativa' : 'compras ativas'}{customer.cancelledCount ? ` · ${customer.cancelledCount} cancelada(s)` : ''} · última em {formatDay(customer.lastSaleDate)}</span>
            </button>
          </li>;
        })}
      </ul>
      {listed.length > visible && <button type="button" onClick={() => setVisible((value) => value + LIST_PAGE)} className="mt-2 w-full rounded-lg border border-[#e3e5e8] py-2 text-[11px] font-bold text-[var(--z3-cyan-ink)] hover:bg-[var(--z3-cyan-soft)]" data-testid="button-customers-more">Mostrar mais ({listed.length - visible})</button>}
      {listed.length === 0 && <p className="mt-4 text-center text-xs text-[#7b7f89]" data-testid="status-customers-empty">{customers.length ? 'Nenhum cliente encontrado com esse filtro.' : 'Ainda não há vendas registradas.'}</p>}
    </section>

    <section className={`min-w-0 rounded-[24px] border border-[#e6e7ea] bg-white p-5 shadow-[0_7px_28px_rgba(47,38,63,.035)] md:p-6 ${selected ? 'order-1 lg:order-2' : ''}`} aria-live="polite" data-testid="panel-customer-detail">
      <Link href="/" className="mb-3 inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--z3-cyan-ink)] hover:underline" data-testid="link-customers-back"><ArrowLeft size={13} /> Voltar aos lançamentos</Link>
      {!selected
        ? <div className="grid min-h-[260px] place-items-center text-center" data-testid="status-customer-none">
          <div>
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-[17px] bg-[var(--z3-purple-soft)] text-[var(--z3-purple-ink)]"><UsersRound size={21} /></span>
            <h2 className="mt-4 font-bold">{selectedName ? `Nenhuma venda para “${selectedName}”` : 'Escolha um cliente'}</h2>
            <p className="mx-auto mt-1.5 max-w-[320px] text-xs leading-5 text-[#80848e]">Veja o total comprado, os produtos e cada venda separada por mês. Clique no nome de um cliente nos Lançamentos ou na lista ao lado.</p>
          </div>
        </div>
        : <CustomerDetail customer={selected} refundBySale={refundBySale} />}
    </section>
  </div>;
}

function CustomerDetail({ customer, refundBySale }: { customer: CustomerSummary<Sale>; refundBySale: ReadonlyMap<string, number> }) {
  const kpis = [
    { label: 'Total líquido', value: formatCents(customer.netCents), hint: customer.refundedCents ? `${formatCents(customer.activeTotalCents)} em vendas − ${formatCents(customer.refundedCents)} estornados` : 'Vendas ativas, sem estornos', tone: 'text-[var(--z3-purple-ink)]' },
    { label: 'Compras ativas', value: customer.activeCount.toLocaleString('pt-BR'), hint: customer.cancelledCount ? `${customer.cancelledCount} cancelada(s) preservada(s)` : 'Nenhuma cancelada', tone: 'text-[#2e3139]' },
    { label: 'Primeira compra', value: formatDay(customer.firstSaleDate), hint: `Última em ${formatDay(customer.lastSaleDate)}`, tone: 'text-[#2e3139]' },
    { label: 'Meses com compra', value: customer.months.length.toLocaleString('pt-BR'), hint: `${customer.products.length} produto(s) diferente(s)`, tone: 'text-[var(--z3-cyan-ink)]' },
  ];
  return <div data-testid={`detail-customer-${customer.key}`}>
    <p className="eyebrow text-[9px] font-bold text-[#848994]">cliente</p>
    <h2 className="mt-1 break-words text-2xl font-extrabold tracking-[-.04em] text-[#2e3139] [overflow-wrap:anywhere]" data-testid="text-customer-name">{customer.name}</h2>
    <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {kpis.map((kpi) => <div key={kpi.label} className="rounded-xl border border-[#eeeff1] bg-[#fafbfc] px-3 py-2.5">
        <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#7b7f89]">{kpi.label}</p>
        <p className={`mt-1 text-lg font-extrabold tabular-nums ${kpi.tone}`}>{kpi.value}</p>
        <p className="mt-0.5 text-[10px] text-[#7b7f89]">{kpi.hint}</p>
      </div>)}
    </div>

    <h3 className="mt-6 text-sm font-extrabold text-[#2e3139]">Produtos</h3>
    <div className="mt-2 overflow-x-auto rounded-xl border border-[#eeeff1]">
      <table className="w-full min-w-[420px] text-left text-xs" data-testid="table-customer-products">
        <thead className="bg-[#f7f8f9] text-[10px] uppercase tracking-[.08em] text-[#7b7f89]"><tr><th className="px-3 py-2">Produto</th><th className="px-3 py-2 text-right">Compras</th><th className="px-3 py-2 text-right">Total ativo</th></tr></thead>
        <tbody>{customer.products.map((product) => <tr key={product.name} className="border-t border-[#f0f1f3]"><td className="px-3 py-2 font-semibold text-[#343840]">{product.name}</td><td className="px-3 py-2 text-right tabular-nums">{product.count}</td><td className="px-3 py-2 text-right font-bold tabular-nums">{formatCents(product.activeTotalCents)}</td></tr>)}</tbody>
      </table>
    </div>

    <h3 className="mt-6 text-sm font-extrabold text-[#2e3139]">Compras por mês</h3>
    <div className="mt-2 space-y-3" data-testid="list-customer-months">
      {customer.months.map((group) => <section key={group.month} aria-label={formatMonthKey(group.month)} className="rounded-xl border border-[#eeeff1]" data-testid={`group-customer-month-${group.month}`}>
        <header className="flex flex-wrap items-baseline justify-between gap-2 rounded-t-xl bg-[var(--z3-cyan-soft)] px-3 py-2">
          <h4 className="text-xs font-extrabold capitalize text-[var(--z3-cyan-ink)]">{formatMonthKey(group.month)}</h4>
          <span className="text-[10px] font-semibold text-[#4a5160]">{group.activeCount} ativa(s) · <span className="tabular-nums">{formatCents(group.activeTotalCents)}</span>{group.cancelledCount ? ` · ${group.cancelledCount} cancelada(s)` : ''}</span>
        </header>
        <ul className="divide-y divide-[#f0f1f3]">
          {group.sales.map((sale) => {
            const cancelled = sale.status === 'cancelled';
            const refunded = refundBySale.get(sale.id) ?? 0;
            const issues = getSaleVerificationIssues(sale);
            return <li key={sale.id} className="grid gap-1 px-3 py-2.5 sm:grid-cols-[92px_minmax(0,1fr)_auto] sm:items-center" data-testid={`row-customer-sale-${sale.id}`}>
              <span className="text-[11px] font-medium text-[#6b7280]">{formatDay(sale.saleDate)}</span>
              <span className="min-w-0">
                <span className={`block break-words text-xs font-bold [overflow-wrap:anywhere] ${cancelled ? 'text-[#7b7e86]' : 'text-[#343840]'}`}>{sale.productName}{sale.quantity > 1 ? ` · ${sale.quantity} un.` : ''}</span>
                <span className="mt-0.5 flex flex-wrap gap-1">
                  {cancelled && <span className="rounded-full bg-[#edeef1] px-2 py-0.5 text-[9px] font-bold text-[#656B79]">Cancelada</span>}
                  {refunded > 0 && <span className="rounded-full bg-[var(--z3-purple-soft)] px-2 py-0.5 text-[9px] font-bold text-[var(--z3-purple-ink)]">Estorno {formatCents(refunded)}</span>}
                  {issues.length > 0 && !cancelled && <span className="rounded-full bg-[#fdf3e3] px-2 py-0.5 text-[9px] font-bold text-[#7a5212]">Pendente: {issues.join(' e ')}</span>}
                </span>
              </span>
              <span className={`text-sm font-extrabold tabular-nums sm:text-right ${cancelled ? 'text-[#7b7e86] line-through' : 'text-[#2e3139]'}`}>{formatCents(sale.totalCents)}</span>
            </li>;
          })}
        </ul>
      </section>)}
    </div>
  </div>;
}
