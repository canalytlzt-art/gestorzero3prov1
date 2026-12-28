import assert from "node:assert/strict";
import test from "node:test";
import type { Sale, SalesRefundRecord } from "@workspace/api-client-react";
import {
  buildProductMonthlySalesSummary,
  filterSalesForScoreboard,
  paginateSalesHistory,
  sortAndFilterSalesHistory,
  summarizeSalesHistoryByMonth,
} from "./scoreboard-sales-history";
import {
  activeRefundSaleIds,
  buildCustomerSummaries,
  buildSalesKanban,
  customerHref,
  customerKey,
  groupSalesByMonth,
  matchesSalesSearch,
  sortAndFilterCustomers,
  UNKNOWN_CUSTOMER_KEY,
} from "./sales-customers";

function sale(overrides: Partial<Sale> & Pick<Sale, "id" | "saleDate" | "productName" | "customerName" | "totalCents">): Sale {
  return {
    productId: "product-a",
    modalityId: null,
    modalityOverride: false,
    quantity: 1,
    unitAmountCents: overrides.totalCents,
    notes: null,
    status: "active",
    cancellationReason: null,
    version: 1,
    createdAt: `${overrides.saleDate}T12:00:00.000Z`,
    updatedAt: `${overrides.saleDate}T12:00:00.000Z`,
    ...overrides,
  };
}

const fixtures = [
  sale({ id: "a", saleDate: "2026-10-02", productName: "Plano A", customerName: "Ana", totalCents: 1000 }),
  sale({ id: "b", saleDate: "2026-10-02", productName: "Plano A", customerName: "Bruna", totalCents: 3000 }),
  sale({ id: "c", saleDate: "2026-11-03", productName: "Plano B", customerName: "Caio", totalCents: 2000, productId: "product-b" }),
  sale({ id: "d", saleDate: "2026-10-04", productName: "Plano A", customerName: null, totalCents: 4000, status: "cancelled", cancellationReason: "Duplicidade" }),
];

test("Scoreboard scope returns each sale once and respects period, product and weekday", () => {
  const rows = filterSalesForScoreboard(
    [...fixtures, fixtures[0]!],
    {
      months: ["2026-10"],
      productId: "product-a",
      weekdays: [5],
      weekdayForDate: () => 5,
    },
  );
  assert.deepEqual(rows.map(({ id }) => id).sort(), ["a", "b", "d"]);
});

test("legacy sales resolved by an exact product name appear in product-filtered history", () => {
  const legacy = sale({
    id: "legacy",
    saleDate: "2026-10-03",
    productName: "Plano A",
    customerName: null,
    totalCents: 2_500,
    productId: null,
    resolvedProductId: "product-a",
    productResolution: "linked-name",
  });
  const rows = filterSalesForScoreboard([legacy], {
    months: ["2026-10"],
    productId: "product-a",
    weekdayForDate: () => 6,
  });
  assert.deepEqual(rows.map(({ id }) => id), ["legacy"]);
});

test("history search, status filter and sorting preserve one row per sale", () => {
  const active = sortAndFilterSalesHistory([...fixtures, fixtures[0]!], {
    search: "ana",
    status: "active",
    sort: "date-newest",
  });
  assert.deepEqual(active.map(({ id }) => id), ["a"]);

  const cancelled = sortAndFilterSalesHistory(fixtures, { status: "cancelled" });
  assert.deepEqual(cancelled.map(({ id }) => id), ["d"]);

  const byAmount = sortAndFilterSalesHistory(fixtures, { status: "all", sort: "amount-high" });
  assert.deepEqual(byAmount.map(({ id }) => id), ["d", "b", "c", "a"]);
});

test("pagination clamps invalid pages and reports stable page counts", () => {
  assert.deepEqual(paginateSalesHistory([1, 2, 3, 4, 5], 8, 2), {
    rows: [5],
    page: 3,
    pageCount: 3,
    total: 5,
  });
  assert.deepEqual(paginateSalesHistory([], 0, 10), {
    rows: [],
    page: 1,
    pageCount: 1,
    total: 0,
  });
});

test("product monthly history separates sale dates from refund dates and excludes cancelled sales", () => {
  const refunds: SalesRefundRecord[] = [
    {
      id: "refund-active",
      saleId: "a",
      refundDate: "2026-11-04",
      amountCents: 200,
      reason: "Estorno parcial",
      status: "active",
      voidReason: null,
      version: 1,
      createdAt: "2026-11-04T12:00:00.000Z",
      updatedAt: "2026-11-04T12:00:00.000Z",
      saleDate: "2026-10-02",
      productId: "product-a",
      productName: "Plano A",
      quantity: 1,
      unitAmountCents: 1000,
      totalCents: 1000,
      saleStatus: "active",
    },
    {
      id: "refund-cancelled",
      saleId: "d",
      refundDate: "2026-11-05",
      amountCents: 700,
      reason: "Registro anterior incompatível",
      status: "active",
      voidReason: null,
      version: 1,
      createdAt: "2026-11-05T12:00:00.000Z",
      updatedAt: "2026-11-05T12:00:00.000Z",
      saleDate: "2026-10-04",
      productId: "product-a",
      productName: "Plano A",
      quantity: 1,
      unitAmountCents: 4000,
      totalCents: 4000,
      saleStatus: "cancelled",
    },
  ];

  const monthly = buildProductMonthlySalesSummary(
    fixtures,
    refunds,
    {
      productId: "product-a",
      productName: "Plano A",
      modalityId: null,
      modalityName: null,
      saleCount: 2,
      quantity: 2,
      salesCents: 4000,
      refundCents: 200,
      netCents: 3800,
    },
    ["2026-10", "2026-11"],
    (date) => date.startsWith("2026-10") || date.startsWith("2026-11"),
  );

  assert.deepEqual(monthly, [
    { month: "2026-10", saleCount: 2, quantity: 2, salesCents: 4000, refundCents: 0, netCents: 4000 },
    { month: "2026-11", saleCount: 0, quantity: 0, salesCents: 0, refundCents: 200, netCents: -200 },
  ]);
});

test("monthly product history attaches legacy-sale refunds through the resolved sale link", () => {
  const legacy = sale({
    id: "legacy-refunded",
    saleDate: "2026-10-02",
    productName: "Plano A",
    customerName: null,
    totalCents: 1_000,
    productId: null,
    resolvedProductId: "product-a",
    productResolution: "linked-name",
  });
  const refund: SalesRefundRecord = {
    id: "legacy-refund",
    saleId: legacy.id,
    refundDate: "2026-11-04",
    amountCents: 250,
    reason: "Parcial",
    status: "active",
    voidReason: null,
    version: 1,
    createdAt: "2026-11-04T12:00:00.000Z",
    updatedAt: "2026-11-04T12:00:00.000Z",
    saleDate: legacy.saleDate,
    productId: null,
    productName: legacy.productName,
    quantity: 1,
    unitAmountCents: legacy.totalCents,
    totalCents: legacy.totalCents,
    saleStatus: "active",
  };
  const monthly = buildProductMonthlySalesSummary(
    [legacy],
    [refund],
    {
      productId: "product-a",
      productName: "Plano A",
      modalityId: null,
      modalityName: null,
      saleCount: 1,
      quantity: 1,
      salesCents: 1_000,
      refundCents: 250,
      netCents: 750,
    },
    ["2026-10", "2026-11"],
    () => true,
  );
  assert.deepEqual(monthly, [
    { month: "2026-10", saleCount: 1, quantity: 1, salesCents: 1_000, refundCents: 0, netCents: 1_000 },
    { month: "2026-11", saleCount: 0, quantity: 0, salesCents: 0, refundCents: 250, netCents: -250 },
  ]);
});

test("Scoreboard history search ignores accents, accepts dd/mm/aaaa and filters one month", () => {
  const rows = [
    ...fixtures,
    sale({ id: "e", saleDate: "2026-11-20", productName: "Plano Família", customerName: "João Ávila", totalCents: 5000 }),
  ];
  assert.deepEqual(sortAndFilterSalesHistory(rows, { search: "joao avila" }).map(({ id }) => id), ["e"]);
  assert.deepEqual(sortAndFilterSalesHistory(rows, { search: "familia" }).map(({ id }) => id), ["e"]);
  assert.deepEqual(sortAndFilterSalesHistory(rows, { search: "03/11/2026" }).map(({ id }) => id), ["c"]);
  assert.deepEqual(sortAndFilterSalesHistory(rows, { month: "2026-10", status: "all" }).map(({ id }) => id), ["d", "a", "b"]);
  assert.deepEqual(sortAndFilterSalesHistory(rows, { month: "all" }).length, 4);

  const totals = summarizeSalesHistoryByMonth(sortAndFilterSalesHistory(rows, { status: "all" }));
  assert.deepEqual(totals.get("2026-10"), { month: "2026-10", count: 3, activeCount: 2, activeCents: 4000 });
  assert.deepEqual(totals.get("2026-11"), { month: "2026-11", count: 2, activeCount: 2, activeCents: 7000 });
});

test("sales customers group spelling variants, keep cents and refunds, and organize by month", () => {
  const rows = [
    sale({ id: "s1", saleDate: "2026-10-05", productName: "Plano Mensal", customerName: "Ana Souza", totalCents: 25000 }),
    sale({ id: "s2", saleDate: "2026-11-05", productName: "Plano Mensal", customerName: "  ana   SOUZA ", totalCents: 25000 }),
    sale({ id: "s3", saleDate: "2026-11-10", productName: "Avulsa", customerName: "Ána Souza", totalCents: 4000, status: "cancelled" }),
    sale({ id: "s4", saleDate: "2026-09-01", productName: "Plano Anual", customerName: "Bruno", totalCents: 190000 }),
    sale({ id: "s5", saleDate: "2026-11-01", productName: "Avulsa", customerName: null, totalCents: 3000 }),
  ];
  const refunds = [
    { saleId: "s2", amountCents: 5000, status: "active" as const },
    { saleId: "s1", amountCents: 9999, status: "voided" as const },
  ];
  const customers = buildCustomerSummaries(rows, refunds);
  const ana = customers.find((customer) => customer.key === customerKey("ANA SOUZA"));
  assert.ok(ana);
  assert.equal(ana.salesCount, 3);
  assert.equal(ana.activeCount, 2);
  assert.equal(ana.cancelledCount, 1);
  assert.equal(ana.activeTotalCents, 50000);
  assert.equal(ana.refundedCents, 5000);
  assert.equal(ana.netCents, 45000);
  assert.equal(ana.firstSaleDate, "2026-10-05");
  assert.equal(ana.lastSaleDate, "2026-11-10");
  assert.deepEqual(ana.months.map((group) => [group.month, group.sales.length, group.activeTotalCents]), [
    ["2026-11", 2, 25000],
    ["2026-10", 1, 25000],
  ]);
  assert.deepEqual(ana.products.map((product) => [product.name, product.count, product.activeTotalCents]), [
    ["Plano Mensal", 2, 50000],
    ["Avulsa", 1, 0],
  ]);

  const byValue = sortAndFilterCustomers(customers, "", "value");
  assert.equal(byValue[0]?.name, "Bruno");
  assert.equal(byValue[byValue.length - 1]?.key, UNKNOWN_CUSTOMER_KEY);
  assert.deepEqual(sortAndFilterCustomers(customers, "souza").map((customer) => customer.salesCount), [3]);
  assert.equal(customerHref("  Ana   Souza "), "/clientes?cliente=Ana%20Souza");
  assert.equal(customerHref(null), "/clientes");
});

test("sales search, month groups and kanban columns place each sale exactly once", () => {
  const rows = [
    sale({ id: "k1", saleDate: "2026-12-01", productName: "Plano Mensal", customerName: "Carla Dias", totalCents: 10000 }),
    sale({ id: "k2", saleDate: "2026-12-02", productName: "Plano Mensal", customerName: null, totalCents: 10000 }),
    sale({ id: "k3", saleDate: "2026-11-02", productName: "Plano Trimestral", customerName: "Davi", totalCents: 27000 }),
    sale({ id: "k4", saleDate: "2026-11-03", productName: "Avulsa", customerName: "Eva", totalCents: 4000, status: "cancelled" }),
  ];
  assert.equal(matchesSalesSearch(rows[0]!, "carla mensal"), true);
  assert.equal(matchesSalesSearch(rows[0]!, "carla anual"), false);
  assert.equal(matchesSalesSearch(rows[2]!, ""), true);

  assert.deepEqual(groupSalesByMonth(rows).map((group) => [group.month, group.activeCount, group.cancelledCount, group.activeTotalCents]), [
    ["2026-12", 2, 0, 20000],
    ["2026-11", 1, 1, 27000],
  ]);

  const options = {
    needsReview: (item: Sale) => !item.customerName,
    sectorOf: (item: Sale) => item.productName.startsWith("Plano") ? { key: "modality:crossfit", label: "CrossFit" } : { key: "unclassified", label: "Sem classificação" },
    refundedSaleIds: activeRefundSaleIds([{ saleId: "k3", amountCents: 1000, status: "active" }]),
  };
  const status = buildSalesKanban(rows, "status", options);
  assert.deepEqual(status.map((column) => [column.key, column.sales.map((item) => item.id)]), [
    ["review", ["k2"]],
    ["active", ["k1"]],
    ["refunded", ["k3"]],
    ["cancelled", ["k4"]],
  ]);
  assert.equal(status.reduce((sum, column) => sum + column.sales.length, 0), rows.length);
  assert.equal(status.find((column) => column.key === "cancelled")?.activeTotalCents, 0);

  const sector = buildSalesKanban(rows, "sector", options);
  assert.deepEqual(sector.map((column) => [column.key, column.activeTotalCents]), [
    ["modality:crossfit", 47000],
    ["unclassified", 0],
  ]);
  assert.deepEqual(buildSalesKanban(rows, "month", options).map((column) => column.key), ["2026-12", "2026-11"]);
});
