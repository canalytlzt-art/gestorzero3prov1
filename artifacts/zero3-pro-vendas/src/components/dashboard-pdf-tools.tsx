import { useState, type ReactNode } from 'react';
import { brandLogoSrc } from '@/components/brand-logo';
import { buildReportHtml, chapterKpis, type ReportChapter, type ReportDocument, type ReportSection, type ReportTable } from '@/lib/pdf-report';
import { Download, FileText } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const appBasePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const PDF_READY_TIMEOUT_MS = 5_000;
const CHART_SETTLE_TIMEOUT_MS = 4_000;
const CHART_QUIET_WINDOW_MS = 350;

function waitForFrame() {
  return new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
}

function waitForTimeout(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
}

async function waitForChartQuiet(root: ParentNode) {
  const charts = [...root.querySelectorAll('svg.recharts-surface')];
  if (!charts.length) {
    await waitForFrame();
    await waitForFrame();
    return;
  }

  let lastMutation = performance.now();
  const observer = new MutationObserver(() => { lastMutation = performance.now(); });
  charts.forEach((chart) => observer.observe(chart, {
    attributes: true,
    childList: true,
    characterData: true,
    subtree: true,
  }));

  const startedAt = performance.now();
  try {
    while (performance.now() - startedAt < CHART_SETTLE_TIMEOUT_MS
      && performance.now() - lastMutation < CHART_QUIET_WINDOW_MS) {
      await waitForTimeout(50);
    }
  } finally {
    observer.disconnect();
  }
}

async function waitForPdfAssets(root: ParentNode) {
  const fontsReady = document.fonts?.ready.catch(() => undefined) ?? Promise.resolve();
  const imageReady = [...root.querySelectorAll('img')].map(async (image) => {
    if (!image.complete) {
      await new Promise<void>((resolve) => {
        image.addEventListener('load', () => resolve(), { once: true });
        image.addEventListener('error', () => resolve(), { once: true });
      });
    }
    if (image.decode) await image.decode().catch(() => undefined);
  });

  await Promise.race([
    Promise.allSettled([fontsReady, ...imageReady]).then(() => undefined),
    waitForTimeout(PDF_READY_TIMEOUT_MS),
  ]);
}

async function prepareDashboardPdf() {
  const root = document.querySelector('.pdf-report-root') ?? document.body;
  await waitForPdfAssets(root);
  await waitForFrame();
  await waitForFrame();
  await waitForChartQuiet(root);
  await waitForFrame();
}

function fileSlug(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const REPORT_CONTAINER_ID = 'zero3-print-report';
let reportCleanupTimer: number | undefined;

function readJson<T>(value: string | undefined): T | null {
  if (!value) return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}

/** Quais blocos da página entram na ficha, conforme o botão de PDF usado. */
function reportRoots(scope: string, includeDetails: boolean): Element[] {
  if (scope === 'complete-full') {
    const page = document.querySelector('[data-testid="page-complete-management-dashboard"]') ?? document;
    const panels = [...page.querySelectorAll('[data-pdf-panel^="complete-"]')].filter((el) => el.getAttribute('data-pdf-panel') !== 'complete-goals');
    const appendix = includeDetails ? [...page.querySelectorAll('.dashboard-pdf-appendix')] : [];
    return [...panels, ...appendix];
  }
  return [...document.querySelectorAll(`[data-pdf-panel="${scope}"]`)];
}

function insideHiddenAppendix(el: Element, root: Element, includeDetails: boolean) {
  if (includeDetails) return false;
  const appendix = el.closest('[data-pdf-appendix], .dashboard-pdf-appendix');
  return !!appendix && appendix !== root && root.contains(appendix);
}

/**
 * Monta a ficha a partir dos dados que cada tela já declara para o PDF (mesmos totais da tela),
 * em vez de imprimir a tela. Retorna null se a página não tiver dados declarados.
 */
export function collectDashboardReport(
  scope: string,
  period: string,
  options: { includeDetails?: boolean; charts?: boolean; tables?: boolean },
): ReportDocument | null {
  const includeDetails = scope === 'complete-full' ? options.includeDetails !== false : options.includeDetails === true;
  const roots = reportRoots(scope, includeDetails);
  if (!roots.length) return null;
  let meta: { title: string; period: string; filters: string } | null = null;
  const chapters: ReportChapter[] = [];
  for (const root of roots) {
    const nodes = [...root.querySelectorAll('[data-pdf-heading], [data-pdf-table], [data-pdf-title]')]
      .filter((el) => !insideHiddenAppendix(el, root, includeDetails));
    let chapterTitle: string | undefined;
    let pendingTitle: string | undefined;
    const sections: ReportSection[] = [];
    for (const el of nodes) {
      const heading = readJson<{ title: string; period: string; filters: string }>(el.getAttribute('data-pdf-heading') ?? undefined);
      if (heading) {
        meta ??= heading;
        chapterTitle ??= heading.title;
        continue;
      }
      const sectionTitle = el.getAttribute('data-pdf-title');
      if (sectionTitle !== null) { pendingTitle = sectionTitle || el.textContent?.trim() || undefined; continue; }
      const table = readJson<ReportTable>(el.getAttribute('data-pdf-table') ?? undefined);
      if (!table) continue;
      const detail = !!el.closest('[data-pdf-appendix], .dashboard-pdf-appendix') || table.rows.length > 40;
      sections.push({ title: pendingTitle, table, detail });
      pendingTitle = undefined;
    }
    if (sections.length) chapters.push({ title: chapterTitle, kpis: chapterKpis(sections), sections });
  }
  if (!chapters.length) return null;
  const multi = chapters.length > 1;
  // Indicadores do topo da tela (mesmos números dos cartões), quando a página declara.
  const pageRoot = roots[0]?.closest('.pdf-report-root');
  const pageKpis = readJson<Array<{ label: string; value: string }>>(pageRoot?.querySelector('[data-pdf-kpis]')?.getAttribute('data-pdf-kpis') ?? undefined) ?? [];
  const baseKpis = multi ? chapters.flatMap((chapter) => chapter.kpis.slice(0, 2)) : chapters[0]!.kpis;
  const kpis = (pageKpis.length ? pageKpis : baseKpis).slice(0, 8);
  const title = scope === 'complete-full' ? 'Relatório completo de gestão' : meta?.title ?? 'Relatório Zero3 PRO';
  return {
    title,
    period: meta?.period || period,
    filters: meta?.filters,
    generatedAt: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date()),
    logoSrc: brandLogoSrc('dark'),
    logoLightSrc: brandLogoSrc('light'),
    graphicSrc: `${appBasePath}/brand/zero3-03-grafismo.svg`,
    kpis,
    chapters,
    charts: options.charts !== false,
    tables: options.tables !== false,
  };
}

async function printReportDocument(report: ReportDocument, fileTitle: string) {
  window.clearTimeout(reportCleanupTimer);
  document.getElementById(REPORT_CONTAINER_ID)?.remove();
  const container = document.createElement('div');
  container.id = REPORT_CONTAINER_ID;
  container.setAttribute('aria-hidden', 'true');
  container.innerHTML = buildReportHtml(report);
  document.body.append(container);
  const previousTitle = document.title;
  document.body.dataset.zero3PrintReport = 'true';
  document.title = fileTitle;
  const cleanup = () => {
    document.title = previousTitle;
    delete document.body.dataset.zero3PrintReport;
    container.remove();
  };
  // No celular o "afterprint" pode chegar antes de o sistema terminar de gerar o PDF:
  // a ficha só sai do documento um tempo depois (na tela ela nunca aparece).
  window.addEventListener('afterprint', () => {
    window.clearTimeout(reportCleanupTimer);
    reportCleanupTimer = window.setTimeout(cleanup, 20_000);
  }, { once: true });
  reportCleanupTimer = window.setTimeout(cleanup, 180_000);
  await waitForPdfAssets(container);
  await waitForFrame();
  await waitForFrame();
  if (typeof window.print === 'function') window.print();
}

export async function beginDashboardPdf(
  scope: string,
  title: string,
  period = '',
  options: { includeDetails?: boolean; charts?: boolean; tables?: boolean } = {},
) {
  if (document.body.dataset.zero3PdfPreparing === 'true') return;

  const report = collectDashboardReport(scope, period, options);
  if (report) {
    document.body.dataset.zero3PdfPreparing = 'true';
    const fileName = `Zero3-PRO-${fileSlug(title)}${period ? `-${fileSlug(period)}` : ''}`;
    try {
      // PDF de verdade, baixado direto (sem margens nem cabeçalho do navegador).
      const { downloadReportPdf } = await import('./pdf-report-export');
      await downloadReportPdf(report, fileName);
    } catch {
      // Navegador sem suporte: cai para a impressão da ficha.
      await printReportDocument(report, fileName);
    } finally {
      delete document.body.dataset.zero3PdfPreparing;
    }
    return;
  }

  const previousTitle = document.title;
  const previousScope = document.body.dataset.zero3PdfScope;
  const previousDetails = document.body.dataset.zero3PdfDetails;
  const previousPreparing = document.body.dataset.zero3PdfPreparing;
  const previousCharts = document.body.dataset.zero3PdfCharts;
  const previousTables = document.body.dataset.zero3PdfTables;
  const printStyleId = 'zero3-dashboard-pdf-page-style';
  const previousPrintStyle = document.getElementById(printStyleId) as HTMLStyleElement | null;
  const previousPrintRule = previousPrintStyle?.textContent ?? null;
  const printStyle = previousPrintStyle ?? document.createElement('style');
  // Sempre em pé (A4 retrato): a maioria abre o PDF no celular.
  const landscape = false;

  printStyle.id = printStyleId;
  printStyle.textContent = `@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 9mm; }`;
  if (!previousPrintStyle) document.head.append(printStyle);
  document.body.dataset.zero3PdfScope = scope;
  document.body.dataset.zero3PdfDetails = String(
    scope === 'complete-full' ? options.includeDetails !== false : options.includeDetails === true,
  );
  document.body.dataset.zero3PdfPreparing = 'true';
  document.body.dataset.zero3PdfCharts = String(options.charts !== false);
  document.body.dataset.zero3PdfTables = String(options.tables !== false);
  document.title = `Zero3-PRO-${fileSlug(title)}${period ? `-${fileSlug(period)}` : ''}`;

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    window.removeEventListener('afterprint', restore);
    document.title = previousTitle;
    if (previousScope) document.body.dataset.zero3PdfScope = previousScope;
    else delete document.body.dataset.zero3PdfScope;
    if (previousDetails !== undefined) document.body.dataset.zero3PdfDetails = previousDetails;
    else delete document.body.dataset.zero3PdfDetails;
    if (previousPreparing !== undefined) document.body.dataset.zero3PdfPreparing = previousPreparing;
    else delete document.body.dataset.zero3PdfPreparing;
    if (previousCharts !== undefined) document.body.dataset.zero3PdfCharts = previousCharts;
    else delete document.body.dataset.zero3PdfCharts;
    if (previousTables !== undefined) document.body.dataset.zero3PdfTables = previousTables;
    else delete document.body.dataset.zero3PdfTables;
    if (previousPrintRule !== null) printStyle.textContent = previousPrintRule;
    else printStyle.remove();
  };
  window.addEventListener('afterprint', restore, { once: true });

  try {
    await prepareDashboardPdf();
    if (typeof window.print !== 'function') {
      restore();
      return;
    }
    window.print();
  } catch {
    restore();
  }
}

export function DownloadPdfButton({
  scope,
  title,
  period,
  compact = false,
  disabled = false,
}: {
  scope: string;
  title: string;
  period?: string;
  compact?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [charts, setCharts] = useState(true);
  const [tables, setTables] = useState(true);
  const generate = () => {
    setOpen(false);
    // Fecha a janela antes de gerar (no caminho de impressão o diálogo não pode aparecer no PDF).
    window.setTimeout(() => { void beginDashboardPdf(scope, title, period, { charts, tables: tables || !charts }); }, 120);
  };
  return (
    <>
    <PdfOptionsDialog
      open={open}
      onOpenChange={setOpen}
      title={title}
      period={period}
      onGenerate={generate}
      options={[
        { key: 'charts', label: 'Gráfico', hint: 'O gráfico como aparece na tela, redimensionado para A4 em pé.', checked: charts, onChange: setCharts },
        { key: 'tables', label: 'Tabela com os valores', hint: 'Números, totais e percentuais de cada item.', checked: tables || !charts, onChange: setTables, disabled: !charts },
      ]}
    />
    <button
      type="button"
      onClick={() => setOpen(true)}
      disabled={disabled}
      className={`dashboard-pdf-hide inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#dbebee] bg-[#f8fcfc] font-bold text-[var(--z3-cyan-ink-strong)] transition hover:bg-[#e9f5f7] disabled:cursor-not-allowed disabled:opacity-50 ${compact ? 'h-8 px-2.5 text-[10px]' : 'h-9 px-3 text-xs'}`}
      aria-label={`Baixar PDF de ${title}`}
      data-testid={`button-download-pdf-${scope}`}
    >
      <Download size={13} aria-hidden="true" />
      <span>PDF</span>
    </button>
    </>
  );
}

export interface PdfOption {
  key: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}

/**
 * Janela "Como deixar o PDF": escolhe o que entra no relatório antes de gerar.
 * O PDF sai sempre em A4 em pé, com a marca Zero3 PRO.
 */
export function PdfOptionsDialog({
  open,
  onOpenChange,
  title,
  period,
  options,
  presets,
  extra,
  onGenerate,
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  period?: string;
  options: PdfOption[];
  presets?: Array<{ label: string; apply: () => void }>;
  extra?: ReactNode;
  onGenerate: () => void;
  busy?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="dashboard-pdf-hide max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto border-[#e2e4e8] bg-[#fdfdfe] p-5 sm:rounded-[22px]" data-testid="dialog-pdf-options">
        <DialogHeader className="text-left">
          <div className="mb-1 h-1 w-14 rounded-full bg-gradient-to-r from-[#04BEDF] to-[#8455EA]" aria-hidden="true" />
          <DialogTitle className="flex items-center gap-2 text-base font-extrabold tracking-[-.03em] text-[#31343c]"><FileText size={17} className="text-[var(--z3-cyan-ink)]" /> Como deixar o PDF</DialogTitle>
          <DialogDescription className="text-xs leading-5 text-[#7b808b]">{title}{period ? ` · ${period}` : ''}. O arquivo PDF é baixado direto, em A4 em pé, com a marca Zero3 PRO (no celular e no computador).</DialogDescription>
        </DialogHeader>
        {presets?.length ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Modelos prontos">
            {presets.map((preset) => (
              <button key={preset.label} type="button" onClick={preset.apply} className="rounded-full border border-[var(--z3-cyan-line)] bg-white px-3 py-1.5 text-[11px] font-bold text-[var(--z3-cyan-ink-strong)] hover:bg-[#f4f9fa]" data-testid={`pdf-preset-${preset.label}`}>{preset.label}</button>
            ))}
          </div>
        ) : null}
        {extra}
        <div className="space-y-2">
          {options.map((option) => (
            <label key={option.key} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 ${option.checked ? 'border-[#bfe3ea] bg-[#f4fbfc]' : 'border-[#e6e8eb] bg-white'} ${option.disabled ? 'cursor-not-allowed opacity-60' : ''}`}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--z3-cyan-ink)]" checked={option.checked} disabled={option.disabled} onChange={(event) => option.onChange(event.target.checked)} data-testid={`pdf-option-${option.key}`} />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-[#3c4049]">{option.label}</span>
                {option.hint ? <span className="mt-0.5 block text-[10px] leading-4 text-[#7b808b]">{option.hint}</span> : null}
              </span>
            </label>
          ))}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => onOpenChange(false)} className="h-10 w-full rounded-xl border border-[#e0e2e6] px-4 text-sm font-bold text-[#6a6e79] hover:bg-[#f6fafa] sm:w-auto">Cancelar</button>
          <button type="button" onClick={onGenerate} disabled={busy} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--z3-cyan-ink)] px-4 text-sm font-bold text-white hover:bg-[#1a6975] disabled:opacity-50 sm:w-auto" data-testid="button-pdf-generate">
            <Download size={14} aria-hidden="true" /> {busy ? 'Atualizando dados…' : 'Gerar PDF'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PdfPrintHeader({
  title,
  period,
  filters,
}: {
  title: string;
  period: string;
  filters: string;
}) {
  return (
    <>
    <header className="dashboard-pdf-only dashboard-pdf-page-heading" data-pdf-heading={JSON.stringify({ title, period, filters })}>
      <img src={brandLogoSrc('light')} alt="Zero3 PRO" />
      <div className="dashboard-pdf-page-title">
        <p>RELATÓRIO DE INDICADOR · ZERO3 PRO GESTOR</p>
        <h1>{title}</h1>
        <span>Período: {period}</span>
        <span>Filtros: {filters}</span>
        <span>Gerado em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date())}</span>
      </div>
    </header>
    <div className="dashboard-pdf-only dashboard-pdf-brand-bar" aria-hidden="true" />
    <footer className="dashboard-pdf-only dashboard-pdf-brand-footer" aria-hidden="true">
      <img src={brandLogoSrc('light')} alt="" />
      <span>Zero3 PRO Gestor · documento interno de gestão</span>
    </footer>
    </>
  );
}

export function PdfPrintTable({
  headers,
  rows,
  summary,
}: {
  headers: string[];
  rows: string[][];
  summary?: string[];
}) {
  return (
    <div className="dashboard-pdf-table" data-pdf-table={JSON.stringify({ headers, rows, summary })}>
      <table>
        <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>
          {rows.length
            ? rows.map((row, rowIndex) => <tr key={`${row[0]}-${rowIndex}`}>{row.map((cell, cellIndex) => <td key={`${cellIndex}-${cell}`}>{cell}</td>)}</tr>)
            : <tr><td colSpan={headers.length} className="dashboard-pdf-empty">Sem dados no período selecionado.</td></tr>}
        </tbody>
        {summary && <tfoot><tr>{summary.map((cell, cellIndex) => <td key={`${cellIndex}-${cell}`}><strong>{cell}</strong></td>)}</tr></tfoot>}
      </table>
    </div>
  );
}
