/**
 * Gera o arquivo PDF da ficha direto no navegador (sem a janela de impressão).
 *
 * A impressão do celular coloca margens brancas e o endereço/data do navegador em volta da página,
 * e isso não dá para controlar. Aqui cada página A4 é montada com tamanho fixo (capa de ponta a
 * ponta, faixa no topo e no rodapé, fechamento no fim), desenhada em imagem e juntada num PDF.
 * As bibliotecas (jsPDF e html2canvas-pro) só são baixadas quando alguém pede o PDF.
 */
import { closingHtml, coverHtml, reportBlocks, tableChunkHtml, escapeHtml, type ReportBlock, type ReportDocument, type ReportTable } from '@/lib/pdf-report';

const PAGE_W = 794; // A4 a 96 dpi
const PAGE_H = 1123;
const SIDE = 46;
const TOP_STRIP = 46;
const FOOT_STRIP = 38;
const GAP = 22;
const CLOSING_H = 118;

function html(markup: string): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = markup.trim();
  return holder.firstElementChild as HTMLElement;
}

interface PageRef { page: HTMLElement; content: HTMLElement; max: number }

function createStage() {
  document.getElementById('zero3-pdf-stage')?.remove();
  const stage = document.createElement('div');
  stage.id = 'zero3-pdf-stage';
  stage.setAttribute('aria-hidden', 'true');
  document.body.append(stage);
  return stage;
}

function showBusy(text: string) {
  document.getElementById('zero3-pdf-busy')?.remove();
  const busy = document.createElement('div');
  busy.id = 'zero3-pdf-busy';
  busy.setAttribute('role', 'status');
  busy.innerHTML = `<div><span></span><b>${escapeHtml(text)}</b><small>Montando as páginas com os dados do período…</small></div>`;
  document.body.append(busy);
  return () => busy.remove();
}

async function waitAssets(root: HTMLElement) {
  const fonts = document.fonts;
  if (fonts) {
    await Promise.allSettled([
      fonts.load('400 12px Montserrat'), fonts.load('600 12px Montserrat'), fonts.load('700 12px Montserrat'),
      fonts.load('800 12px Montserrat'), fonts.load('800 16px "Barlow Condensed"'),
    ]);
    await fonts.ready.catch(() => undefined);
  }
  await Promise.allSettled([...root.querySelectorAll('img')].map((img) => img.complete ? img.decode?.().catch(() => undefined) : new Promise<void>((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  })));
}

/** Distribui o conteúdo em páginas de tamanho fixo. Retorna as páginas montadas no palco. */
export function paginateReport(report: ReportDocument, stage: HTMLElement): HTMLElement[] {
  const pages: PageRef[] = [];
  const newPage = (): PageRef => {
    const first = pages.length === 0;
    const page = document.createElement('section');
    page.className = 'z3p-page';
    page.style.width = `${PAGE_W}px`;
    page.style.height = `${PAGE_H}px`;
    let top: number;
    if (first) {
      const cover = html(coverHtml(report));
      page.append(cover);
      stage.append(page);
      top = cover.offsetHeight + GAP;
    } else {
      page.append(html(`<header class="z3p-top"><img src="${escapeHtml(report.logoSrc)}" alt=""><span><b>${escapeHtml(report.title.split(' — ')[0] ?? report.title)}</b> · ${escapeHtml(report.period)}</span></header>`));
      stage.append(page);
      top = TOP_STRIP + GAP;
    }
    page.append(html(`<footer class="z3p-foot"><span>Zero3 PRO Gestor · documento interno de gestão</span><b class="z3p-num"></b></footer>`));
    const content = document.createElement('div');
    content.className = 'z3p-content';
    const max = PAGE_H - FOOT_STRIP - GAP - top;
    Object.assign(content.style, { top: `${top}px`, left: `${SIDE}px`, right: `${SIDE}px`, maxHeight: 'none' });
    page.append(content);
    const ref = { page, content, max };
    pages.push(ref);
    return ref;
  };
  const fits = (ref: PageRef) => ref.content.scrollHeight <= ref.max + 0.5;
  let current = newPage();

  /** Ao mudar de página, leva junto títulos que ficariam sozinhos no fim da anterior. */
  const moveToNewPage = (): PageRef => {
    const orphans: Element[] = [];
    let last = current.content.lastElementChild;
    while (last && (last.classList.contains('z3r-h3') || last.classList.contains('z3p-chapter'))) {
      orphans.unshift(last);
      last = last.previousElementSibling;
    }
    // Só leva os títulos se sobrar algo na página anterior.
    const moving = orphans.length && orphans.length < current.content.children.length ? orphans : [];
    moving.forEach((el) => el.remove());
    current = newPage();
    moving.forEach((el) => current.content.append(el));
    return current;
  };

  const placeAtomic = (el: HTMLElement) => {
    current.content.append(el);
    if (fits(current) || current.content.children.length === 1) return;
    el.remove();
    moveToNewPage();
    current.content.append(el);
  };

  const placeTable = (table: ReportTable) => {
    let remaining = table.rows;
    let continued = false;
    let justMoved = false;
    for (let guard = 0; guard < 500; guard += 1) {
      const chunk = html(tableChunkHtml(table, remaining, true, continued));
      current.content.append(chunk);
      if (fits(current)) return;
      // Tabela pequena não quebra: vai inteira para a próxima página.
      if (!continued && !justMoved && table.rows.length <= 14 && current.content.children.length > 1) {
        chunk.remove();
        moveToNewPage();
        justMoved = true;
        continue;
      }
      // Corta na primeira linha que passa do limite da página.
      const limit = current.content.getBoundingClientRect().top + current.max;
      const rows = [...chunk.querySelectorAll('tbody tr')];
      let cut = rows.findIndex((row) => row.getBoundingClientRect().bottom > limit);
      if (cut === -1) cut = rows.length - 1; // só o total não coube: leva a última linha junto
      if (!remaining.length || cut <= 0) {
        // Já está numa página nova e mesmo assim não cabe: deixa como está (não cria páginas vazias).
        if (justMoved || current.content.children.length === 1) return;
        chunk.remove();
        moveToNewPage();
        justMoved = true;
        continue;
      }
      justMoved = false;
      chunk.remove();
      current.content.append(html(tableChunkHtml(table, remaining.slice(0, cut), false, continued)));
      remaining = remaining.slice(cut);
      continued = true;
      moveToNewPage();
    }
  };

  const blocks: ReportBlock[] = reportBlocks(report);
  if (!blocks.length) placeAtomic(html('<p class="z3r-empty">Sem dados no período selecionado.</p>'));
  for (const block of blocks) {
    if (block.kind === 'table') placeTable(block.table);
    else if (block.kind === 'chapter') placeAtomic(html(`<div class="z3p-chapter">${block.html}</div>`));
    else placeAtomic(html(block.html));
  }

  // Fechamento de ponta a ponta no fim da última página.
  if (current.content.scrollHeight > current.max - CLOSING_H) current = newPage();
  const closing = html(closingHtml(report));
  closing.style.height = `${CLOSING_H}px`;
  current.page.append(closing);

  pages.forEach((ref, index) => {
    const num = ref.page.querySelector('.z3p-num');
    if (num) num.textContent = `Página ${index + 1} de ${pages.length}`;
  });
  return pages.map((ref) => ref.page);
}

/** Gera e baixa o PDF. Lança erro se o navegador não conseguir (quem chama cai para a impressão). */
export async function downloadReportPdf(report: ReportDocument, fileName: string): Promise<void> {
  const hideBusy = showBusy('Gerando PDF');
  const stage = createStage();
  try {
    const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas-pro')]);
    // Monta uma página provisória só para carregar fontes e imagens antes de medir.
    stage.innerHTML = `<section class="z3p-page" style="width:${PAGE_W}px;height:${PAGE_H}px">${coverHtml(report)}${closingHtml(report)}<p class="z3r-empty">.</p><span class="z3r-kpi"><b>0</b></span></section>`;
    await waitAssets(stage);
    stage.innerHTML = '';
    const pages = paginateReport(report, stage);
    await waitAssets(stage);
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    for (let index = 0; index < pages.length; index += 1) {
      const canvas = await html2canvas(pages[index]!, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, width: PAGE_W, height: PAGE_H, windowWidth: PAGE_W });
      if (index > 0) pdf.addPage('a4', 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    }
    pdf.setProperties({ title: report.title, subject: report.period, author: 'Zero3 PRO Gestor', creator: 'Zero3 PRO Gestor' });
    pdf.save(`${fileName}.pdf`);
  } finally {
    stage.remove();
    hideBusy();
  }
}
