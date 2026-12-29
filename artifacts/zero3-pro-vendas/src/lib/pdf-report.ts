/**
 * Ficha em PDF do Gestor (Scoreboard, gráficos, check-in, painel completo).
 *
 * O PDF não é mais uma "foto" da tela: cada página do Gestor já declara as tabelas que entram no
 * relatório (PdfPrintTable / ReportTable, com os mesmos totais da tela). Aqui esses dados viram um
 * documento A4 próprio: cabeçalho preto com a logo, resumo do período em indicadores, gráficos
 * desenhados a partir dos números e as tabelas completas. Funções puras, testadas no Node.
 */

export interface ReportTable {
  headers: string[];
  rows: string[][];
  summary?: string[];
  empty?: string;
}

export interface ReportKpi {
  label: string;
  value: string;
}

export interface ReportSection {
  title?: string;
  table: ReportTable;
  /** Tabelas do anexo (lista de vendas etc.): sem gráfico. */
  detail?: boolean;
}

export interface ReportChapter {
  title?: string;
  kpis: ReportKpi[];
  sections: ReportSection[];
}

export interface ReportDocument {
  title: string;
  period: string;
  filters?: string;
  generatedAt: string;
  logoSrc: string;
  /** Logo para fundo claro (rodapé). */
  logoLightSrc: string;
  graphicSrc?: string;
  kpis: ReportKpi[];
  chapters: ReportChapter[];
  charts: boolean;
  tables: boolean;
}

const KPI_TABLE_HEADERS = /^(indicador|m[ée]trica)$/i;

/** "R$ 1.234,56" → 1234.56 · "45,3%" → 45.3 · "1.200" → 1200 · texto → null. */
export function parseCellNumber(value: string | undefined): number | null {
  if (!value) return null;
  const text = value.trim();
  if (!/\d/.test(text)) return null;
  // Datas, horários e intervalos não são valores.
  if (/^\d{1,2}[/:]\d{1,2}/.test(text) || /\d\s+(a|de)\s+\d/i.test(text)) return null;
  const cleaned = text.replace(/[^\d,.\-]/g, '');
  if (!cleaned || cleaned === '-' ) return null;
  const negative = /^-|^\(|−/.test(text) || cleaned.startsWith('-');
  const digits = cleaned.replace(/-/g, '');
  let normalized: string;
  if (digits.includes(',')) normalized = digits.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(digits)) normalized = digits.replace(/\./g, '');
  else normalized = digits;
  const number = Number(normalized);
  if (!Number.isFinite(number)) return null;
  // Exige que o texto seja essencialmente numérico (evita "Março 2026", "3 de 4").
  const letters = text.replace(/R\$|%|un\.?|unidades?|pp/gi, '').replace(/[\d\s,.\-−()+]/g, '');
  if (letters.length > 0) return null;
  return negative ? -number : number;
}

const EMPTY_CELL = /^(—|-|n[ãa]o informad|sem dados|sem movimenta|desconhecid|meta n[ãa]o)/i;

export function isNumericColumn(table: ReportTable, column: number): boolean {
  const cells = table.rows.map((row) => row[column]).filter((cell): cell is string => cell !== undefined && cell.trim() !== '' && !EMPTY_CELL.test(cell.trim()));
  if (!cells.length) return false;
  const numeric = cells.filter((cell) => parseCellNumber(cell) !== null).length;
  return numeric / cells.length >= 0.7;
}

const CHART_PRIORITY = [/l[íi]quido/i, /faturamento|vendas brutas|bruto/i, /ocupa[çc][ãa]o/i, /presen[çc]as/i, /contratos/i, /agregadores/i, /unidades|quantidade/i, /vendas/i, /participa/i];

/** Coluna que vira gráfico de barras (ou null quando a tabela não tem um valor bom para desenhar). */
export function pickChartColumn(table: ReportTable): number | null {
  if (table.rows.length < 2 || table.rows.length > 24 || table.headers.length < 2) return null;
  if (isNumericColumn(table, 0)) return null;
  const candidates = table.headers.map((_, index) => index).filter((index) => index > 0 && isNumericColumn(table, index));
  if (!candidates.length) return null;
  for (const pattern of CHART_PRIORITY) {
    const found = candidates.find((index) => pattern.test(table.headers[index] ?? ''));
    if (found !== undefined) return found;
  }
  return candidates[0] ?? null;
}

/** Tabela "Indicador / Resultado" vira cartões de indicador. */
export function isKpiTable(table: ReportTable): boolean {
  return table.headers.length === 2 && KPI_TABLE_HEADERS.test(table.headers[0]?.trim() ?? '') && table.rows.length > 0 && table.rows.length <= 12;
}

export function kpisFromTable(table: ReportTable): ReportKpi[] {
  if (isKpiTable(table)) return table.rows.map(([label = '', value = '']) => ({ label, value })).filter((kpi) => kpi.label && kpi.value);
  if (!table.summary) return [];
  return table.headers
    .map((header, index) => ({ label: header, value: table.summary?.[index] ?? '' }))
    .filter((kpi, index) => index > 0 && /\d/.test(kpi.value) && kpi.value.trim() !== '100%')
    .slice(0, 6);
}

/** Resumo do capítulo: tabela de indicadores, senão o total da primeira tabela com total. */
export function chapterKpis(sections: ReportSection[]): ReportKpi[] {
  const kpiTable = sections.find((section) => isKpiTable(section.table));
  if (kpiTable) return kpisFromTable(kpiTable.table);
  const withSummary = sections.find((section) => !section.detail && section.table.summary && kpisFromTable(section.table).length);
  return withSummary ? kpisFromTable(withSummary.table) : [];
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function kpiGrid(kpis: ReportKpi[], dark: boolean) {
  if (!kpis.length) return '';
  const cls = dark ? 'z3r-kpis z3r-kpis-dark' : 'z3r-kpis';
  const count = kpis.length <= 4 ? kpis.length : kpis.length <= 6 ? 3 : 4;
  return `<div class="${cls}" style="--z3r-cols:${count}">${kpis.map((kpi, index) => `
    <div class="z3r-kpi${index === 0 ? ' z3r-kpi-lead' : ''}"><span>${escapeHtml(kpi.label)}</span><b>${escapeHtml(kpi.value)}</b></div>`).join('')}</div>`;
}

function chartHtml(table: ReportTable, column: number) {
  // Linhas sem número (sem dado, "—") ficam só na tabela: barra vazia não informa nada.
  const plotted = table.rows.filter((row) => parseCellNumber(row[column]) !== null);
  if (plotted.length < 2) return '';
  const values = plotted.map((row) => Math.max(0, parseCellNumber(row[column]) ?? 0));
  const max = Math.max(...values, 0);
  if (max <= 0) return '';
  const rows = plotted.map((row, index) => {
    const width = Math.max(1.5, (values[index]! / max) * 100);
    const lead = values[index] === max;
    return `<div class="z3r-bar-row"><span class="z3r-bar-label">${escapeHtml(row[0] ?? '')}</span><span class="z3r-bar-track"><i class="${lead ? 'z3r-bar-lead' : ''}" style="width:${width.toFixed(1)}%"></i></span><span class="z3r-bar-value">${escapeHtml(row[column] ?? '')}</span></div>`;
  }).join('');
  return `<figure class="z3r-chart"><figcaption>${escapeHtml(table.headers[column] ?? '')} por ${escapeHtml((table.headers[0] ?? '').toLowerCase())}</figcaption>${rows}</figure>`;
}

function tableCells(table: ReportTable) {
  const numeric = table.headers.map((_, index) => index > 0 && isNumericColumn(table, index));
  return (value: string, index: number, tag: 'td' | 'th') => `<${tag}${numeric[index] ? ' class="z3r-num"' : ''}>${escapeHtml(value)}</${tag}>`;
}

/**
 * Tabela (ou um pedaço dela, quando quebra de página): cabeçalho sempre; total só no último pedaço.
 * rows = linhas deste pedaço; withSummary = este é o último pedaço.
 */
export function tableChunkHtml(table: ReportTable, rows: string[][] = table.rows, withSummary = true, continued = false) {
  const cell = tableCells(table);
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((value, index) => cell(value, index, 'td')).join('')}</tr>`).join('')
    : `<tr><td colspan="${table.headers.length}" class="z3r-empty">${escapeHtml(table.empty || 'Sem dados no período selecionado.')}</td></tr>`;
  const foot = withSummary && table.summary ? `<tfoot><tr>${table.summary.map((value, index) => cell(value, index, 'td')).join('')}</tr></tfoot>` : '';
  const small = table.rows.length <= 14 ? ' z3r-keep' : '';
  return `<div class="z3r-table${small}${table.headers.length >= 7 ? ' z3r-table-wide' : ''}${continued ? ' z3r-table-cont' : ''}"><table><thead><tr>${table.headers.map((value, index) => cell(value, index, 'th')).join('')}</tr></thead><tbody>${body}</tbody>${foot}</table></div>`;
}

/** Peças de uma seção, na ordem: título, gráfico (inteiro) e tabela (pode quebrar por linhas). */
export type ReportBlock =
  | { kind: 'chapter'; html: string }
  | { kind: 'title'; html: string }
  | { kind: 'chart'; html: string }
  | { kind: 'table'; table: ReportTable };

export function reportBlocks(report: ReportDocument): ReportBlock[] {
  const multi = report.chapters.length > 1;
  const blocks: ReportBlock[] = [];
  report.chapters.forEach((chapter, index) => {
    const sections: ReportBlock[] = [];
    for (const section of chapter.sections) {
      if (isKpiTable(section.table)) continue;
      const column = report.charts && !section.detail ? pickChartColumn(section.table) : null;
      const chart = column !== null ? chartHtml(section.table, column) : '';
      const showTable = report.tables || !chart;
      if (!chart && !showTable) continue;
      if (section.title) sections.push({ kind: 'title', html: `<h3 class="z3r-h3">${escapeHtml(section.title)}</h3>` });
      if (chart) sections.push({ kind: 'chart', html: chart });
      if (showTable) sections.push({ kind: 'table', table: section.table });
    }
    if (!sections.length && !(multi && chapter.kpis.length)) return;
    if (multi && chapter.title) {
      blocks.push({ kind: 'chapter', html: `<header class="z3r-chapter-head"><span>Seção ${String(index + 1).padStart(2, '0')}</span><h2>${escapeHtml(chapter.title)}</h2></header>${kpiGrid(chapter.kpis, false)}` });
    }
    blocks.push(...sections);
  });
  return blocks;
}

export function coverHtml(report: ReportDocument) {
  const filters = report.filters ? `<p class="z3r-filters">${escapeHtml(report.filters)}</p>` : '';
  const [mainTitle = report.title, ...rest] = report.title.split(' — ');
  const title = `${escapeHtml(mainTitle)}<i>.</i>${rest.length ? `<small>${escapeHtml(rest.join(' — '))}</small>` : ''}`;
  return `<header class="z3r-cover">
    ${report.graphicSrc ? `<img class="z3r-graphic" src="${escapeHtml(report.graphicSrc)}" alt="">` : ''}
    <div class="z3r-cover-top">
      <img class="z3r-logo" src="${escapeHtml(report.logoSrc)}" alt="Zero3 PRO">
      <div class="z3r-stamp"><b>Relatório de gestão</b><span>Gerado em ${escapeHtml(report.generatedAt)}</span></div>
    </div>
    <p class="z3r-eyebrow">Zero3 PRO Gestor · ficha do período</p>
    <h1>${title}</h1>
    <div class="z3r-meta"><span class="z3r-period">${escapeHtml(report.period)}</span></div>
    ${filters}
    ${report.kpis.length ? `<p class="z3r-kpi-title">Resumo do período</p>${kpiGrid(report.kpis, true)}` : ''}
    <div class="z3r-cover-bar"></div>
  </header>`;
}

/** Fechamento do relatório (faixa escura de ponta a ponta no fim da última página). */
export function closingHtml(report: ReportDocument) {
  return `<footer class="z3r-closing"><div class="z3r-closing-bar"></div><img src="${escapeHtml(report.logoSrc)}" alt="Zero3 PRO"><p><b>Fim do relatório · ${escapeHtml(report.period)}</b><span>Documento interno de gestão. Os valores seguem os mesmos totais do Scoreboard e dos gráficos no momento da geração (${escapeHtml(report.generatedAt)}).</span></p></footer>`;
}

/** Documento contínuo (usado só se o PDF direto falhar e for preciso imprimir). */
export function buildReportHtml(report: ReportDocument): string {
  const body = reportBlocks(report).map((block) => block.kind === 'table' ? tableChunkHtml(block.table) : block.html).join('');
  return `<article class="z3r">${coverHtml(report)}<div class="z3r-body">${body || '<p class="z3r-empty">Sem dados no período selecionado.</p>'}</div>${closingHtml(report)}</article>`;
}
