import { findMovement } from "./movements";
import { type Block, type BlockCategory, type TimerConfig, blockSchema } from "./model";

/** Campos do EMOM em sequência (V1.6) com os valores do EMOM legado: o parser não muda de comportamento. */
const LEGACY_EMOM = { sequence: [], endMode: "intervals" as const, totalSec: null, rounds: null, restAfterLast: false };

/**
 * Interpretador de WOD em texto → blocos editáveis.
 * Regras:
 * - O texto original de cada seção é preservado em `description` (a prescrição não é alterada).
 * - Formatos/tempos só são definidos quando aparecem explicitamente no texto.
 * - Tudo que é inferência entra em `notes` como sugestão para revisão antes de publicar.
 */
export interface ParsedWod {
  blocks: Block[];
  notes: string[];
}

const CATEGORY_WORDS: Array<[RegExp, BlockCategory]> = [
  [/^(briefing|explica[cç][aã]o)/i, "briefing"],
  [/^(aquecimento|warm[- ]?up|wu)\b/i, "aquecimento"],
  [/^(mobilidade|mobility)/i, "mobilidade"],
  [/^(ativa[cç][aã]o|activation)/i, "ativacao"],
  [/^skill/i, "skill"],
  [/^(t[eé]cnica|technique)/i, "tecnica"],
  [/^(for[cç]a|strength)/i, "forca"],
  [/^(lpo|weightlifting|levantamento)/i, "weightlifting"],
  [/^(gin[aá]stica|gymnastics)/i, "ginastica"],
  [/^(condicionamento|conditioning|metcon)/i, "condicionamento"],
  [/^(wod|workout|treino do dia)\b/i, "wod"],
  [/^core\b/i, "core"],
  [/^(acess[oó]rios?|accessor)/i, "acessorios"],
  [/^(descanso|rest)\b/i, "descanso"],
  [/^(volta [aà] calma|cool[- ]?down|alongamento)/i, "volta_calma"],
];

const toSec = (value: number, unit: string | undefined): number => {
  const u = (unit ?? "min").toLowerCase();
  if (u.startsWith("s") || u === '"') return Math.round(value);
  return Math.round(value * 60);
};

function detectTimer(text: string, notes: string[], label: string): TimerConfig {
  const capMatch = text.match(/(?:time\s*cap|\btc\b|\bcap\b)\s*[:\-=]?\s*(\d+(?:[.,]\d+)?)\s*(min|m|'|s|seg|sec)?/i);
  const capSec = capMatch ? toSec(Number(capMatch[1].replace(",", ".")), capMatch[2]) : null;

  const amrap = text.match(/\bamrap\b\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(min|m|'|s|seg|sec)?/i) ?? text.match(/(\d+)\s*(min|')\s*amrap/i);
  if (amrap) return { format: "amrap", durationSec: toSec(Number(amrap[1].replace(",", ".")), amrap[2]) };
  if (/\bamrap\b/i.test(text)) notes.push(`${label}: AMRAP sem duração explícita — defina o tempo.`);

  const emom = text.match(/\be(\d*)mom\b\s*(?:x\s*)?(\d+)?\s*(min|m|'|rounds?|intervalos?)?/i);
  if (emom) {
    const every = emom[1] ? Number(emom[1]) : 1;
    const n = emom[2] ? Number(emom[2]) : null;
    if (n === null) {
      notes.push(`${label}: EMOM sem quantidade de intervalos — revise.`);
      return { format: "emom", intervalSec: every * 60, intervals: 10, labels: [], ...LEGACY_EMOM };
    }
    const unit = (emom[3] ?? "").toLowerCase();
    const countsIntervals = unit.startsWith("round") || unit.startsWith("interv");
    const intervals = countsIntervals ? n : Math.max(1, Math.floor(n / every));
    if (!countsIntervals && every > 1) notes.push(`${label}: interpretado E${every}MOM ${n} como ${n} min no total (${intervals} intervalos).`);
    return { format: "emom", intervalSec: every * 60, intervals, labels: [], ...LEGACY_EMOM };
  }
  const every = text.match(/every\s*(\d+)\s*(min|m|'|s|seg|sec)\w*\s*(?:x|for)\s*(\d+)/i) ?? text.match(/a cada\s*(\d+)\s*(min|m|'|s|seg)\w*\s*(?:x|por)\s*(\d+)/i);
  if (every) return { format: "emom", intervalSec: toSec(Number(every[1]), every[2]), intervals: Number(every[3]), labels: [], ...LEGACY_EMOM };

  if (/\btabata\b/i.test(text)) {
    const r = text.match(/(\d+)\s*rounds?/i);
    const wr = text.match(/(\d+)\s*(?:s|seg|sec|")?\s*(?:on|trabalho)\s*[/x:]?\s*(\d+)\s*(?:s|seg|sec|")?\s*(?:off|descanso)/i);
    if (!r && !wr) notes.push(`${label}: Tabata com padrão 20s/10s × 8 (editável).`);
    return { format: "tabata", workSec: wr ? Number(wr[1]) : 20, restSec: wr ? Number(wr[2]) : 10, rounds: r ? Number(r[1]) : 8, lastRest: false };
  }

  const rft = text.match(/(\d+)\s*(?:rounds?|rds?|rodadas?)\s*(?:for time|ft|por tempo)/i);
  if (rft) return { format: "rounds_for_time", rounds: Number(rft[1]), capSec };
  if (/\b(for time|ft|por tempo)\b/i.test(text)) {
    if (capSec === null) notes.push(`${label}: For Time sem time cap — o cronômetro sobe até o coach finalizar.`);
    return { format: "for_time", capSec };
  }

  const strength = text.match(/\b(\d+)\s*[x×]\s*(\d+(?:[-/]\d+)*)\b/);
  if (strength) {
    const rest = text.match(/(?:rest|descanso|desc\.?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(min|m|'|s|seg|sec|")?/i);
    const restSec = rest ? toSec(Number(rest[1].replace(",", ".")), rest[2] ?? "s") : 0;
    if (!rest) notes.push(`${label}: séries detectadas sem descanso definido — configure se desejar.`);
    return { format: "strength", sets: Math.min(30, Number(strength[1])), restSec, workSec: null };
  }

  const countdown = text.match(/^\s*(\d+)\s*(min|')\b/im);
  if (countdown) {
    notes.push(`${label}: duração "${countdown[0].trim()}" usada como contagem regressiva — confirme.`);
    return { format: "countdown", durationSec: toSec(Number(countdown[1]), countdown[2]) };
  }
  return { format: "none" };
}

const MOVEMENT_LINE = /^\s*[-•*]?\s*(\d+(?:[-/]\d+)*)\s*(cal(?:orias)?|m|km|reps?|x)?\s+([A-Za-zÀ-ÿ][^(@\n]*?)\s*(?:\(([^)]*)\)|@\s*(.+))?\s*$/i;

function extractMovements(lines: string[], idGen: () => string) {
  const out = [];
  for (const line of lines) {
    const match = line.match(MOVEMENT_LINE);
    if (!match) continue;
    const [, qty, unitRaw, nameRaw, paren, at] = match;
    const name = nameRaw.trim().replace(/[,;:.]$/, "");
    if (!name || /^(rounds?|min|minutos?|for time|amrap|emom)\b/i.test(name)) continue;
    const unit = (unitRaw ?? "").toLowerCase();
    const catalog = findMovement(name);
    out.push({
      id: idGen(),
      name,
      movementId: catalog?.id ?? null,
      reps: unit.startsWith("cal") || unit === "m" || unit === "km" ? "" : qty,
      calories: unit.startsWith("cal") ? qty : "",
      distance: unit === "m" || unit === "km" ? `${qty}${unit}` : "",
      load: (paren ?? at ?? "").trim(),
      unit: unit.startsWith("cal") ? "cal" : unit === "m" || unit === "km" ? unit : "",
    });
  }
  return out;
}

export function parseWodText(text: string, idGen: () => string): ParsedWod {
  const notes: string[] = [];
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return { blocks: [], notes };
  // Seções: separadas por linha em branco ou por cabeçalho de categoria.
  const sections: Array<{ header: string | null; lines: string[] }> = [];
  let current: { header: string | null; lines: string[] } | null = null;
  for (const raw of normalized.split("\n")) {
    const line = raw.trimEnd();
    const headerCategory = CATEGORY_WORDS.find(([re]) => re.test(line.trim()));
    // Cabeçalho: palavra de categoria no início e (sem números ou com ":" separando o conteúdo).
    const looksHeader = !!headerCategory && line.trim().length <= 60 && (!/\d/.test(line) || /^[^\d]*[:\-–]/.test(line.trim()));
    if (!line.trim()) {
      current = null;
      continue;
    }
    if (looksHeader || !current) {
      current = { header: looksHeader ? line.trim() : null, lines: looksHeader ? [] : [line] };
      sections.push(current);
      if (looksHeader) {
        // Cabeçalho com conteúdo na mesma linha (ex.: "WOD: AMRAP 12").
        const rest = line.split(/[:\-–]\s*/).slice(1).join(" ").trim();
        if (rest) current.lines.push(rest);
      }
      continue;
    }
    current.lines.push(line);
  }

  const blocks: Block[] = sections.map((section, index) => {
    const categoryMatch = section.header ? CATEGORY_WORDS.find(([re]) => re.test(section.header ?? "")) : undefined;
    const body = section.lines.join("\n");
    const label = section.header ?? `Bloco ${index + 1}`;
    const timer = detectTimer(`${section.header ?? ""}\n${body}`, notes, label);
    let category: BlockCategory = categoryMatch?.[1] ?? (timer.format === "strength" ? "forca" : timer.format === "none" ? "personalizada" : "wod");
    if (!categoryMatch && category === "personalizada") notes.push(`${label}: categoria não identificada — escolha uma categoria.`);
    if (!categoryMatch && category !== "personalizada") notes.push(`${label}: categoria sugerida "${category}".`);
    const movements = extractMovements(section.lines, idGen);
    if (timer.format === "emom" && movements.length > 1) {
      timer.labels = movements.map((mv) => [mv.reps || mv.calories, mv.name].filter(Boolean).join(" "));
      notes.push(`${label}: movimentos do EMOM alternados por intervalo (revise a ordem).`);
    }
    return blockSchema.parse({
      id: idGen(),
      category,
      customCategory: category === "personalizada" ? (section.header ?? "") : "",
      name: section.header?.replace(/[:\-–].*$/, "").trim() ?? "",
      description: body,
      movements,
      timer,
    });
  });
  return { blocks, notes };
}
