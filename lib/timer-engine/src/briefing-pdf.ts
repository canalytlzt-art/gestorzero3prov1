/**
 * V1.6 — Briefing diário do Gestor em PDF (texto selecionável, acentos via WinAnsi, cabeçalho
 * de tabela repetido em quebras de página). Sem dependências: escreve o PDF diretamente.
 * Entrada própria do pacote (`@workspace/timer-engine/briefing`) para ficar fora do bundle do Coach.
 */
import { consolidatedOccupancy, attendanceSummary } from "./attendance";
import { FORMAT_LABELS, type ProgramContent, estimateBlockSec, stepTitle } from "./model";

// ---------------------------------------------------------------- dados

export type LinkKind = "explicit" | "implicit" | "override" | "none";

export interface BriefingClassInput {
  id: string | null;
  startTime: string;
  durationMin: number;
  title: string;
  roomName: string | null;
  coachName: string | null;
  substituted?: boolean;
  status: "scheduled" | "live" | "done" | "cancelled";
  capacity: number | null;
  enrolledCount: number | null;
  presentCount: number | null;
  checkinCount?: number | null;
  overrideByName?: string | null;
  overrideAt?: string | null;
  /** Treino resolvido para a aula. */
  programId: string | null;
  programTitle: string | null;
  programKind: "main" | "alternative" | null;
  programStatus: string | null;
  explicitLink: boolean;
  override: ProgramContent | null;
  content: ProgramContent | null;
  notes: Array<{ kind: "tecnica" | "operacional"; authorName: string | null; createdAt: string; text: string }>;
}

export interface BriefingSheet {
  key: string;
  title: string;
  origin: string;
  content: ProgramContent;
  classes: string[];
  flags: string[];
}

export interface BriefingData {
  date: string;
  generatedAtMs: number;
  generatedBy: string;
  sheets: BriefingSheet[];
  classes: Array<BriefingClassInput & { sheetIndex: number | null; link: LinkKind }>;
  /** Treinos alternativos cadastrados na data (para sinalizar ambiguidade). */
  alternatives: number;
}

const STATUS_LABEL: Record<BriefingClassInput["status"], string> = { scheduled: "Agendada", live: "Em andamento", done: "Realizada", cancelled: "Cancelada" };

/** Agrupa as aulas por treino distinto (vínculo explícito, principal da data ou adaptação do coach). */
export function buildBriefingData(input: { date: string; generatedAtMs: number; generatedBy: string; alternatives: number; classes: BriefingClassInput[] }): BriefingData {
  const sheets: BriefingSheet[] = [];
  const byKey = new Map<string, number>();
  const classes = [...input.classes]
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || (a.roomName ?? "").localeCompare(b.roomName ?? ""))
    .map((c) => {
      const link: LinkKind = c.override ? "override" : !c.content ? "none" : c.explicitLink ? "explicit" : "implicit";
      if (!c.content || c.status === "cancelled") return { ...c, link, sheetIndex: null };
      const key = c.override ? `ovr:${JSON.stringify(c.override.blocks)}` : `prg:${c.programId ?? "?"}`;
      let index = byKey.get(key);
      if (index === undefined) {
        index = sheets.length;
        byKey.set(key, index);
        const origin = c.override
          ? `Adaptado${c.overrideByName ? ` por ${c.overrideByName}` : ""} a partir de "${c.programTitle ?? "treino do dia"}"`
          : c.programKind === "alternative" ? "Treino alternativo (vínculo explícito)" : "Treino principal da data";
        sheets.push({ key, title: c.override ? `${c.programTitle ?? c.title} (adaptado)` : (c.programTitle ?? c.title), origin, content: c.content, classes: [], flags: [] });
      }
      const sheet = sheets[index];
      sheet.classes.push(`${c.startTime} ${c.roomName ?? ""} · ${c.coachName ?? "sem coach"}`.trim());
      if (link === "implicit") {
        const flag = input.alternatives > 0
          ? "Ambíguo: há aula(s) sem vínculo explícito usando o principal, e a data tem treino alternativo. Confirme o vínculo."
          : "Aula(s) sem vínculo explícito: usam o treino principal da data.";
        if (!sheet.flags.includes(flag)) sheet.flags.push(flag);
      }
      if (c.programStatus && c.programStatus !== "published" && !sheet.flags.some((f) => f.startsWith("Rascunho"))) sheet.flags.push("Rascunho: treino ainda não publicado.");
      return { ...c, link, sheetIndex: index };
    });
  return { date: input.date, generatedAtMs: input.generatedAtMs, generatedBy: input.generatedBy, sheets, classes, alternatives: input.alternatives };
}

// ---------------------------------------------------------------- escritor PDF mínimo

const WIN_ANSI_EXTRA: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "≠": 0x3f, "→": 0x3e, "÷": 0xf7, "Σ": 0x3f };

function winAnsi(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    if (code === 0x2192) { out += "->"; continue; }
    if (code === 0x3a3) { out += "Soma"; continue; }
    const mapped = WIN_ANSI_EXTRA[ch] ?? (code >= 32 && code <= 126 ? code : code >= 0xa0 && code <= 0xff ? code : 0x3f);
    out += String.fromCharCode(mapped);
  }
  return out;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)").replace(/[\r\n\t]/g, " ");

// Larguras Helvetica (AFM, 1/1000 em) para ASCII 32..126; acentuadas usam a letra base.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? HELV[c - 32] : 556;
  }
  return (w * size * (bold ? 1.07 : 1)) / 1000;
}

export function wrapText(text: string, size: number, maxWidth: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= maxWidth) { line = next; continue; }
      if (line) out.push(line);
      // Palavra maior que a linha: corta por caracteres.
      let rest = word;
      while (textWidth(rest, size, bold) > maxWidth) {
        let cut = rest.length;
        while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > maxWidth) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

class PdfWriter {
  readonly W = 595.28;
  readonly H = 841.89;
  readonly M = 40;
  pages: string[][] = [];
  private ops: string[] = [];
  y = 0;
  onNewPage: (() => void) | null = null;

  newPage() {
    this.ops = [];
    this.pages.push(this.ops);
    this.y = this.H - this.M - 34;
    this.onNewPage?.();
  }
  /** Garante espaço vertical; abre página nova (com cabeçalho de tabela, se houver). */
  ensure(h: number) {
    if (!this.pages.length || this.y - h < this.M + 26) this.newPage();
  }
  text(x: number, y: number, s: string, size: number, bold = false, gray = 0) {
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${gray} g ${x.toFixed(2)} ${y.toFixed(2)} Td (${esc(winAnsi(s))}) Tj ET`);
  }
  line(x1: number, y1: number, x2: number, y2: number, gray = 0.75, width = 0.6) {
    this.ops.push(`${gray} G ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }
  rect(x: number, y: number, w: number, h: number, gray: number) {
    this.ops.push(`${gray} g ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
  /** Parágrafo com quebra automática; avança `y`. */
  para(s: string, size: number, opts: { x?: number; width?: number; bold?: boolean; gray?: number; gap?: number } = {}) {
    const x = opts.x ?? this.M;
    const width = opts.width ?? this.W - this.M - x;
    const lh = size * 1.3;
    for (const ln of wrapText(s, size, width, opts.bold)) {
      this.ensure(lh);
      this.y -= lh;
      if (ln) this.text(x, this.y + 2, ln, size, opts.bold, opts.gray ?? 0);
    }
    this.y -= opts.gap ?? 0;
  }
  /** Monta o arquivo; `decorate(pageIndex, total)` devolve operações extras (cabeçalho/rodapé). */
  build(decorate: (i: number, total: number) => string[], info: { title: string }): Uint8Array {
    const objs: string[] = [];
    const total = this.pages.length;
    const pageIds: number[] = [];
    // 1 catálogo, 2 páginas, 3 Helvetica, 4 Helvetica-Bold, 5 info; depois pares página/conteúdo.
    objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    objs[5] = `<< /Title (${esc(winAnsi(info.title))}) /Producer (Zero3 PRO Timer) /Creator (Zero3 PRO) >>`;
    this.pages.forEach((ops, i) => {
      const pageId = 6 + i * 2;
      const contentId = pageId + 1;
      pageIds.push(pageId);
      const stream = [...ops, ...decorate(i, total)].join("\n");
      objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
      objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    });
    objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${total} >>`;
    let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    const offsets: number[] = [];
    for (let id = 1; id < objs.length; id++) {
      offsets[id] = out.length;
      out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
    }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objs.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}

// ---------------------------------------------------------------- layout

const brDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const brTime = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

const COLS: Array<[string, number]> = [["Hora", 34], ["Sala", 74], ["Coach efetivo", 86], ["Status", 62], ["Cap.", 32], ["Inscr.", 34], ["Pres.", 34], ["Ocup.", 44], ["Ajustes", 115.28]];

export function renderBriefingPdf(data: BriefingData): Uint8Array {
  const pdf = new PdfWriter();
  const M = pdf.M;
  const fullW = pdf.W - 2 * M;

  // --- Parte 1: fichas de treino
  pdf.newPage();
  pdf.para("Treinos do dia", 15, { bold: true, gap: 4 });
  if (!data.sheets.length) pdf.para("Nenhum treino vinculado às aulas desta data.", 10, { gray: 0.35, gap: 8 });
  data.sheets.forEach((sheet, i) => {
    pdf.ensure(60);
    pdf.y -= 6;
    pdf.rect(M, pdf.y - 18, fullW, 20, 0.92);
    pdf.text(M + 6, pdf.y - 13, `Ficha ${i + 1} · ${sheet.title}`, 11.5, true);
    pdf.y -= 22;
    pdf.para(sheet.origin, 9, { gray: 0.3 });
    pdf.para(`Aulas: ${sheet.classes.join(" | ")}`, 9, { gray: 0.3, gap: 2 });
    for (const flag of sheet.flags) pdf.para(`ATENÇÃO — ${flag}`, 9, { bold: true, gap: 1 });
    sheet.content.blocks.forEach((b, bi) => {
      const est = estimateBlockSec(b, sheet.content.defaultPrepSec);
      const fmt = b.timer.format === "none" ? "Livre" : FORMAT_LABELS[b.timer.format];
      pdf.y -= 3;
      pdf.para(`${bi + 1}. ${stepTitle(b)} · ${fmt}${est ? ` · ${mmss(est)}` : ""}`, 10.5, { bold: true });
      if (b.description.trim()) pdf.para(b.description.trim(), 9.5, { x: M + 12 });
      for (const m of b.movements) {
        const detail = [m.reps, m.load, m.percent, m.distance, m.calories].filter(Boolean).join(" · ");
        pdf.para(`• ${m.name}${detail ? ` — ${detail}` : ""}${m.notes ? ` (${m.notes})` : ""}`, 9.5, { x: M + 12 });
      }
      if (b.variants.rx) pdf.para(`RX: ${b.variants.rx}`, 9, { x: M + 12, gray: 0.25 });
      if (b.variants.scaled) pdf.para(`Scaled: ${b.variants.scaled}`, 9, { x: M + 12, gray: 0.25 });
      if (b.variants.beginner) pdf.para(`Iniciante: ${b.variants.beginner}`, 9, { x: M + 12, gray: 0.25 });
      if (b.coachNotes.trim()) pdf.para(`Nota interna: ${b.coachNotes.trim()}`, 9, { x: M + 12, gray: 0.35 });
    });
    pdf.y -= 6;
  });

  // --- Parte 2: aulas do dia (cabeçalho repetido a cada página)
  const tableHeader = () => {
    pdf.rect(M, pdf.y - 16, fullW, 16, 0.15);
    let x = M + 3;
    for (const [label, w] of COLS) { pdf.text(x, pdf.y - 11.5, label, 8.5, true, 1); x += w; }
    pdf.y -= 18;
  };
  pdf.ensure(80);
  pdf.y -= 10;
  pdf.para("Aulas do dia", 15, { bold: true, gap: 4 });
  pdf.onNewPage = () => { pdf.para("Aulas do dia (continuação)", 10, { bold: true, gray: 0.35, gap: 2 }); tableHeader(); };
  tableHeader();
  for (const c of data.classes) {
    const att = attendanceSummary(c.presentCount, c.capacity);
    const adjust = [
      c.override ? `Etapas adaptadas${c.overrideByName ? ` por ${c.overrideByName}` : ""}` : null,
      c.substituted ? "Coach substituto" : null,
      c.link === "implicit" ? "Sem vínculo explícito" : null,
      c.link === "none" ? "Sem treino" : null,
      att.over ? "Acima da capacidade" : null,
    ].filter(Boolean).join("; ") || "—";
    const cells = [
      c.startTime,
      c.roomName ?? "—",
      `${c.coachName ?? "Sem coach"}${c.substituted ? " (subst.)" : ""}`,
      STATUS_LABEL[c.status],
      c.capacity === null ? "n/i" : String(c.capacity),
      c.enrolledCount === null ? "n/i" : String(c.enrolledCount),
      c.presentCount === null ? "n/i" : String(c.presentCount),
      att.pct === null ? "—" : `${att.pct.toFixed(1).replace(".", ",")}%`,
      adjust,
    ];
    const wrapped = cells.map((v, i) => wrapText(v, 8.5, COLS[i][1] - 6));
    const rowH = Math.max(...wrapped.map((l) => l.length)) * 11 + 4;
    pdf.ensure(rowH + 4);
    let x = M + 3;
    wrapped.forEach((lines, i) => {
      lines.forEach((ln, k) => pdf.text(x, pdf.y - 10 - k * 11, ln, 8.5, i === 0, c.status === "cancelled" ? 0.45 : 0));
      x += COLS[i][1];
    });
    pdf.y -= rowH;
    const sub = [c.title, c.checkinCount != null ? `check-in no Gestor: ${c.checkinCount}` : null].filter(Boolean).join(" · ");
    pdf.para(sub, 8, { x: M + 37, gray: 0.4 });
    for (const n of c.notes) {
      pdf.para(`${n.kind === "tecnica" ? "Técnica" : "Operacional"} · ${n.authorName ?? "Profissional"} · ${brTime(Date.parse(n.createdAt))}: ${n.text}`, 8.5, { x: M + 37 });
    }
    pdf.y -= 2;
    pdf.line(M, pdf.y, M + fullW, pdf.y, 0.85, 0.4);
  }
  if (!data.classes.length) pdf.para("Nenhuma aula nesta data.", 10, { gray: 0.35 });

  // --- Consolidado
  pdf.onNewPage = null;
  const cons = consolidatedOccupancy(data.classes.map((c) => ({ present: c.presentCount, capacity: c.capacity, status: c.status })));
  pdf.ensure(60);
  pdf.y -= 10;
  pdf.para("Ocupação consolidada", 12, { bold: true, gap: 2 });
  pdf.para(cons.text, 10);
  pdf.para(`Fórmula: soma dos presentes ÷ soma da capacidade das aulas elegíveis. Fora do cálculo: ${cons.excluded.cancelled} cancelada(s), ${cons.excluded.notInformed} sem presença informada, ${cons.excluded.noCapacity} sem capacidade. "n/i" = não informado (diferente de zero).`, 8.5, { gray: 0.35 });

  const title = `Briefing do dia ${brDate(data.date)} · Zero3 PRO`;
  return pdf.build((i, total) => {
    const ops: string[] = [];
    const head = (s: string, x: number, y: number, size: number, bold: boolean, gray: number) => ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${gray} g ${x.toFixed(2)} ${y.toFixed(2)} Td (${esc(winAnsi(s))}) Tj ET`);
    const top = pdf.H - M;
    head("ZERO3 PRO · Briefing do dia", M, top - 12, 12, true, 0);
    const right = `${brDate(data.date)} · horário de Brasília`;
    head(right, pdf.W - M - textWidth(right, 10), top - 12, 10, false, 0.3);
    ops.push(`0.7 G 0.8 w ${M} ${top - 20} m ${pdf.W - M} ${top - 20} l S`);
    const foot = `Página ${i + 1} de ${total} · gerado em ${brTime(data.generatedAtMs)} por ${data.generatedBy} · uso interno da gestão`;
    head(foot, M, M - 14, 7.5, false, 0.4);
    return ops;
  }, { title });
}
