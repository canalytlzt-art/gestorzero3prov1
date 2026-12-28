import type { Sale, SalesRefund } from '@workspace/api-client-react';

/**
 * Organização do histórico de vendas por cliente e por mês.
 * Funções puras: não alteram vendas, IDs nem cálculos do Scoreboard — só agrupam o que já veio da API.
 */

type SaleLike = Pick<Sale, 'id' | 'saleDate' | 'productName' | 'customerName' | 'totalCents' | 'status'>
  & Partial<Pick<Sale, 'quantity' | 'effectiveProductName' | 'notes'>>;
type RefundLike = Pick<SalesRefund, 'saleId' | 'amountCents' | 'status'> & Partial<Pick<SalesRefund, 'refundDate'>>;

export const UNKNOWN_CUSTOMER_KEY = '__sem-cliente__';
export const UNKNOWN_CUSTOMER_LABEL = 'Cliente não informado';

/** Texto para busca: sem acentos, minúsculo e com espaços simples. */
export function normalizeSearchText(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chave estável do cliente: "Ana  Souza" e "ana souza" são a mesma pessoa no agrupamento. */
export function customerKey(name: string | null | undefined) {
  return normalizeSearchText(name) || UNKNOWN_CUSTOMER_KEY;
}

export function customerDisplayName(name: string | null | undefined) {
  const trimmed = (name ?? '').trim().replace(/\s+/g, ' ');
  return trimmed || UNKNOWN_CUSTOMER_LABEL;
}

/** Link da aba Clientes para um cliente (o nome vai no parâmetro, nunca dados sensíveis). */
export function customerHref(name: string | null | undefined) {
  const key = customerKey(name);
  return key === UNKNOWN_CUSTOMER_KEY ? '/clientes' : `/clientes?cliente=${encodeURIComponent(customerDisplayName(name))}`;
}

/** Busca por cliente, produto (original ou vinculado) e observação; todas as palavras precisam aparecer. */
export function matchesSalesSearch(sale: SaleLike, query: string) {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  if (!terms.length) return true;
  const haystack = normalizeSearchText([
    sale.customerName,
    sale.productName,
    sale.effectiveProductName,
    sale.notes,
  ].filter(Boolean).join(' '));
  return terms.every((term) => haystack.includes(term));
}

export type SalesMonthGroup<T extends SaleLike = SaleLike> = {
  month: string;
  sales: T[];
  activeCount: number;
  cancelledCount: number;
  /** Soma das vendas ativas do mês (centavos). Canceladas não entram. */
  activeTotalCents: number;
};

/** Agrupa por mês civil da venda (YYYY-MM), do mais recente ao mais antigo, preservando a ordem interna. */
export function groupSalesByMonth<T extends SaleLike>(sales: readonly T[]): SalesMonthGroup<T>[] {
  const groups = new Map<string, SalesMonthGroup<T>>();
  for (const sale of sales) {
    const month = sale.saleDate.slice(0, 7);
    const group = groups.get(month) ?? { month, sales: [], activeCount: 0, cancelledCount: 0, activeTotalCents: 0 };
    group.sales.push(sale);
    if (sale.status === 'cancelled') group.cancelledCount += 1;
    else {
      group.activeCount += 1;
      group.activeTotalCents += sale.totalCents;
    }
    groups.set(month, group);
  }
  return [...groups.values()].sort((a, b) => b.month.localeCompare(a.month));
}

export type SalesKanbanMode = 'status' | 'month' | 'sector';

export type SalesKanbanColumn<T extends SaleLike = SaleLike> = {
  key: string;
  label: string;
  hint: string;
  tone: 'cyan' | 'purple' | 'warning' | 'neutral';
  sales: T[];
  activeTotalCents: number;
};

type KanbanOptions<T> = {
  needsReview: (sale: T) => boolean;
  sectorOf: (sale: T) => { key: string; label: string };
  refundedSaleIds?: ReadonlySet<string>;
};

function column<T extends SaleLike>(key: string, label: string, hint: string, tone: SalesKanbanColumn['tone'], sales: T[]): SalesKanbanColumn<T> {
  return {
    key,
    label,
    hint,
    tone,
    sales,
    activeTotalCents: sales.reduce((sum, sale) => sum + (sale.status === 'cancelled' ? 0 : sale.totalCents), 0),
  };
}

/**
 * Quadro Kanban somente de leitura: cada venda aparece em exatamente uma coluna.
 * Situação: cancelada > com estorno ativo > pendente de verificação > ativa conferida.
 * Mudanças de situação continuam pelos fluxos existentes (editar, cancelar, estornar).
 */
export function buildSalesKanban<T extends SaleLike>(sales: readonly T[], mode: SalesKanbanMode, options: KanbanOptions<T>): SalesKanbanColumn<T>[] {
  if (mode === 'month') {
    return groupSalesByMonth(sales).map((group) => column(group.month, group.month, `${group.sales.length} lançamento(s)`, 'cyan', group.sales));
  }
  if (mode === 'sector') {
    const groups = new Map<string, { label: string; sales: T[] }>();
    for (const sale of sales) {
      const sector = options.sectorOf(sale);
      const group = groups.get(sector.key) ?? { label: sector.label, sales: [] };
      group.sales.push(sale);
      groups.set(sector.key, group);
    }
    return [...groups.entries()]
      .map(([key, group]) => column(key, group.label, `${group.sales.length} lançamento(s)`, key === 'unclassified' ? 'neutral' as const : 'purple' as const, group.sales))
      .sort((a, b) => b.activeTotalCents - a.activeTotalCents || a.label.localeCompare(b.label, 'pt-BR', { sensitivity: 'base' }));
  }
  const review: T[] = [];
  const active: T[] = [];
  const refunded: T[] = [];
  const cancelled: T[] = [];
  for (const sale of sales) {
    if (sale.status === 'cancelled') cancelled.push(sale);
    else if (options.refundedSaleIds?.has(sale.id)) refunded.push(sale);
    else if (options.needsReview(sale)) review.push(sale);
    else active.push(sale);
  }
  return [
    column('review', 'Pendentes de verificação', 'Faltam informações; use Editar para completar.', 'warning', review),
    column('active', 'Ativas conferidas', 'Entram no Scoreboard.', 'cyan', active),
    column('refunded', 'Com estorno', 'Venda ativa com estorno lançado.', 'purple', refunded),
    column('cancelled', 'Canceladas', 'Registro preservado; fora do Scoreboard.', 'neutral', cancelled),
  ];
}

/** IDs das vendas com estorno ativo (estornos anulados não contam). */
export function activeRefundSaleIds(refunds: readonly RefundLike[] | undefined) {
  return new Set((refunds ?? []).filter((refund) => refund.status === 'active').map((refund) => refund.saleId));
}

export type CustomerProductSummary = { name: string; count: number; activeTotalCents: number };

export type CustomerSummary<T extends SaleLike = SaleLike> = {
  key: string;
  name: string;
  salesCount: number;
  activeCount: number;
  cancelledCount: number;
  /** Vendas ativas (centavos). */
  activeTotalCents: number;
  /** Estornos ativos das vendas deste cliente (centavos). */
  refundedCents: number;
  /** Vendas ativas − estornos ativos (centavos). */
  netCents: number;
  firstSaleDate: string;
  lastSaleDate: string;
  products: CustomerProductSummary[];
  months: SalesMonthGroup<T>[];
  sales: T[];
};

/** Resume cada cliente: totais em centavos, primeira/última compra, produtos e vendas por mês. */
export function buildCustomerSummaries<T extends SaleLike>(sales: readonly T[], refunds?: readonly RefundLike[]): CustomerSummary<T>[] {
  const refundBySale = new Map<string, number>();
  for (const refund of refunds ?? []) {
    if (refund.status !== 'active') continue;
    refundBySale.set(refund.saleId, (refundBySale.get(refund.saleId) ?? 0) + refund.amountCents);
  }
  const groups = new Map<string, { names: Map<string, number>; sales: T[] }>();
  for (const sale of sales) {
    const key = customerKey(sale.customerName);
    const group = groups.get(key) ?? { names: new Map<string, number>(), sales: [] };
    const display = customerDisplayName(sale.customerName);
    group.names.set(display, (group.names.get(display) ?? 0) + 1);
    group.sales.push(sale);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => {
    const ordered = [...group.sales].sort((a, b) => b.saleDate.localeCompare(a.saleDate) || a.id.localeCompare(b.id));
    const activeSales = ordered.filter((sale) => sale.status !== 'cancelled');
    const activeTotalCents = activeSales.reduce((sum, sale) => sum + sale.totalCents, 0);
    const refundedCents = ordered.reduce((sum, sale) => sum + (refundBySale.get(sale.id) ?? 0), 0);
    const products = new Map<string, CustomerProductSummary>();
    for (const sale of ordered) {
      const name = (sale.effectiveProductName || sale.productName || 'Produto não informado').trim();
      const product = products.get(name) ?? { name, count: 0, activeTotalCents: 0 };
      product.count += 1;
      if (sale.status !== 'cancelled') product.activeTotalCents += sale.totalCents;
      products.set(name, product);
    }
    // Nome exibido: a grafia mais usada (empate: a mais recente).
    const name = [...group.names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? UNKNOWN_CUSTOMER_LABEL;
    const dates = ordered.map((sale) => sale.saleDate.slice(0, 10)).sort();
    return {
      key,
      name: key === UNKNOWN_CUSTOMER_KEY ? UNKNOWN_CUSTOMER_LABEL : name,
      salesCount: ordered.length,
      activeCount: activeSales.length,
      cancelledCount: ordered.length - activeSales.length,
      activeTotalCents,
      refundedCents,
      netCents: activeTotalCents - refundedCents,
      firstSaleDate: dates[0] ?? '',
      lastSaleDate: dates[dates.length - 1] ?? '',
      products: [...products.values()].sort((a, b) => b.activeTotalCents - a.activeTotalCents || b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')),
      months: groupSalesByMonth(ordered),
      sales: ordered,
    };
  });
}

export type CustomerSort = 'recent' | 'name' | 'value';

export function sortAndFilterCustomers<T extends SaleLike>(customers: readonly CustomerSummary<T>[], query: string, sort: CustomerSort = 'recent') {
  const needle = normalizeSearchText(query);
  return customers
    .filter((customer) => !needle || normalizeSearchText(customer.name).includes(needle))
    .sort((a, b) => {
      const aUnknown = a.key === UNKNOWN_CUSTOMER_KEY;
      const bUnknown = b.key === UNKNOWN_CUSTOMER_KEY;
      if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;
      if (sort === 'name') return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
      if (sort === 'value') return b.netCents - a.netCents || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
      return b.lastSaleDate.localeCompare(a.lastSaleDate) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
    });
}
