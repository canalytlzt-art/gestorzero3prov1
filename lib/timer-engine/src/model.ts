import { z } from "zod";
import { type SequenceEnd, expandSequence, tabataTotalSec } from "./sequence";

/**
 * Domínio do Zero3 PRO Timer.
 *
 * Conceitos separados (não misturar):
 * - ProgramContent: conteúdo de treino (blocos). Usado pela programação diária,
 *   pela adaptação de uma aula e pelos modelos da biblioteca.
 * - Programação diária (D1 `timer_programs`): data + conteúdo + status de publicação.
 * - Instância de aula (D1 `timer_class_instances`): horário/coach/vínculo com a programação,
 *   com adaptação própria opcional.
 * - Sessão ativa (Durable Object): snapshot congelado do conteúdo + relógio.
 * - Modelo reutilizável (D1 `timer_templates`): só existe quando salvo explicitamente.
 */

export const BLOCK_CATEGORIES = [
  "briefing",
  "aquecimento",
  "mobilidade",
  "ativacao",
  "skill",
  "tecnica",
  "forca",
  "weightlifting",
  "ginastica",
  "condicionamento",
  "wod",
  "core",
  "acessorios",
  "descanso",
  "volta_calma",
  "personalizada",
] as const;
export type BlockCategory = (typeof BLOCK_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<BlockCategory, string> = {
  briefing: "Briefing",
  aquecimento: "Aquecimento",
  mobilidade: "Mobilidade",
  ativacao: "Ativação",
  skill: "Skill",
  tecnica: "Técnica",
  forca: "Força",
  weightlifting: "Weightlifting",
  ginastica: "Ginástica",
  condicionamento: "Condicionamento",
  wod: "WOD",
  core: "Core",
  acessorios: "Acessórios",
  descanso: "Descanso",
  volta_calma: "Volta à calma",
  personalizada: "Personalizada",
};

export const TIMER_FORMATS = [
  "none",
  "amrap",
  "for_time",
  "rounds_for_time",
  "emom",
  "tabata",
  "intervals",
  "strength",
  "countdown",
  "stopwatch",
] as const;
export type TimerFormat = (typeof TIMER_FORMATS)[number];

export const FORMAT_LABELS: Record<TimerFormat, string> = {
  none: "Livre (sem cronômetro)",
  amrap: "AMRAP",
  for_time: "For Time",
  rounds_for_time: "Rounds For Time",
  emom: "EMOM",
  tabata: "Tabata",
  intervals: "Intervalos",
  strength: "Strength",
  countdown: "Countdown",
  stopwatch: "Stopwatch",
};

/** Limites de segurança: evitam timelines gigantes ou durações absurdas. */
export const LIMITS = {
  maxDurationSec: 4 * 60 * 60,
  maxIntervalSec: 60 * 60,
  maxRounds: 100,
  maxIntervals: 120,
  maxSteps: 20,
  maxBlocks: 40,
  maxSegments: 2000,
  maxPrepSec: 120,
  maxText: 4000,
} as const;

const durationSec = z.number().int().min(1).max(LIMITS.maxDurationSec);
const optionalCapSec = z.number().int().min(1).max(LIMITS.maxDurationSec).nullable();
const intervalSec = z.number().int().min(1).max(LIMITS.maxIntervalSec);
const rounds = z.number().int().min(1).max(LIMITS.maxRounds);

export const timerConfigSchema = z.discriminatedUnion("format", [
  z.object({ format: z.literal("none") }),
  z.object({ format: z.literal("amrap"), durationSec }),
  z.object({ format: z.literal("for_time"), capSec: optionalCapSec }),
  z.object({ format: z.literal("rounds_for_time"), rounds, capSec: optionalCapSec }),
  z.object({
    format: z.literal("emom"),
    intervalSec,
    intervals: z.number().int().min(1).max(LIMITS.maxIntervals),
    /** Movimentos alternados por intervalo (minuto 1: A, minuto 2: B...). */
    labels: z.array(z.string().max(80)).max(LIMITS.maxSteps).default([]),
    /**
     * V1.6: sequência ordenada A, B, C… (trabalho ou REST, duração explícita). Vazia = EMOM
     * legado (intervalSec × intervals com labels alternados).
     */
    sequence: z
      .array(z.object({
        name: z.string().max(80).default(""),
        instruction: z.string().max(400).default(""),
        kind: z.enum(["work", "rest"]).default("work"),
        durationSec: intervalSec.default(60),
      }))
      .max(LIMITS.maxSteps)
      .default([]),
    /** "intervals" (legado), "total" (duração total exata) ou "rounds" (número de voltas). */
    endMode: z.enum(["intervals", "total", "rounds"]).default("intervals"),
    totalSec: durationSec.nullable().default(null),
    rounds: rounds.nullable().default(null),
    /** Só no modo voltas: inclui o descanso após a última volta. */
    restAfterLast: z.boolean().default(false),
  }),
  z.object({
    format: z.literal("tabata"),
    workSec: intervalSec,
    restSec: z.number().int().min(0).max(LIMITS.maxIntervalSec),
    rounds,
    /** V1.6: inclui o descanso após a última rodada (8 × (20 + 10) = 04:00). Padrão antigo: sem. */
    lastRest: z.boolean().default(false),
  }),
  z.object({
    format: z.literal("intervals"),
    steps: z
      .array(
        z.object({
          label: z.string().max(80).default(""),
          kind: z.enum(["work", "rest"]),
          durationSec: intervalSec,
        }),
      )
      .min(1)
      .max(LIMITS.maxSteps),
    repeat: rounds,
  }),
  z.object({
    format: z.literal("strength"),
    sets: z.number().int().min(1).max(30),
    restSec: z.number().int().min(0).max(LIMITS.maxIntervalSec),
    /** null = série concluída manualmente pelo coach. */
    workSec: intervalSec.nullable(),
  }),
  z.object({ format: z.literal("countdown"), durationSec }),
  z.object({ format: z.literal("stopwatch"), capSec: optionalCapSec }),
]);
export type TimerConfig = z.infer<typeof timerConfigSchema>;

export const movementLineSchema = z.object({
  id: z.string().min(1).max(64),
  /** Nome livre (aceita nomes personalizados). */
  name: z.string().max(120),
  /** Referência opcional ao catálogo. */
  movementId: z.string().max(64).nullable().default(null),
  reps: z.string().max(60).default(""),
  load: z.string().max(60).default(""),
  percent: z.string().max(30).default(""),
  distance: z.string().max(30).default(""),
  calories: z.string().max(30).default(""),
  unit: z.string().max(20).default(""),
  notes: z.string().max(400).default(""),
});
export type MovementLine = z.infer<typeof movementLineSchema>;

export const alertsSchema = z.object({
  countdown: z.boolean().default(true),
  halfway: z.boolean().default(false),
  lastMinute: z.boolean().default(true),
  last10: z.boolean().default(true),
});
export type BlockAlerts = z.infer<typeof alertsSchema>;

/** Link aceito nas informações ao profissional (somente http/https). */
const safeUrl = z
  .string()
  .max(600)
  .refine((v) => /^https?:\/\//i.test(v.trim()), "Use um link http(s).");

/** Imagem anexada (print) como data URL comprimida no navegador. Limite por imagem: ~350 KB. */
export const MAX_STAFF_IMAGE_CHARS = 480_000;
export const MAX_STAFF_IMAGES = 4;
export const staffImageSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(120).default(""),
  dataUrl: z
    .string()
    .max(MAX_STAFF_IMAGE_CHARS)
    .refine((v) => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v), "Formato de imagem inválido."),
});

/**
 * Informações ao profissional: PRIVADAS. Nunca vão para a TV nem para a visão pública.
 * Texto livre, links (inclusive vídeo) e prints anexados.
 */
export const staffInfoSchema = z.object({
  text: z.string().max(LIMITS.maxText).default(""),
  links: z.array(z.object({ label: z.string().max(120).default(""), url: safeUrl })).max(10).default([]),
  images: z.array(staffImageSchema).max(MAX_STAFF_IMAGES).default([]),
});
export type StaffInfo = z.infer<typeof staffInfoSchema>;

export const blockSchema = z.object({
  id: z.string().min(1).max(64),
  category: z.enum(BLOCK_CATEGORIES),
  customCategory: z.string().max(40).default(""),
  name: z.string().max(80).default(""),
  /** Texto público exibido na TV. */
  description: z.string().max(LIMITS.maxText).default(""),
  /**
   * Forma da descrição escolhida pelo coach: curta (texto direto, grande na TV) ou
   * completa (multilinha com exercícios e instruções; a TV adapta ao espaço). Não altera a contagem.
   */
  descriptionMode: z.enum(["short", "full"]).default("short"),
  /** Informações ao profissional desta etapa (privadas). */
  staffInfo: staffInfoSchema.default({}),
  /** Notas privadas dos professores: nunca vão para a TV. */
  coachNotes: z.string().max(LIMITS.maxText).default(""),
  movements: z.array(movementLineSchema).max(40).default([]),
  variants: z
    .object({
      rx: z.string().max(LIMITS.maxText).default(""),
      scaled: z.string().max(LIMITS.maxText).default(""),
      beginner: z.string().max(LIMITS.maxText).default(""),
    })
    .default({}),
  timer: timerConfigSchema,
  /** null = usa a preparação padrão do programa. */
  prepSec: z.number().int().min(0).max(LIMITS.maxPrepSec).nullable().default(null),
  /**
   * Ao terminar o bloco: segue sozinho (auto), aguarda o coach em silêncio (manual)
   * ou aguarda o coach mostrando contagem de aviso para confirmar/adiar (confirm).
   */
  transition: z.enum(["auto", "manual", "confirm"]).default("manual"),
  /** Duração planejada da etapa (s) — usada no planejamento quando o formato não define o tempo. */
  plannedSec: z.number().int().min(0).max(LIMITS.maxDurationSec).nullable().default(null),
  /** Aviso antecipado da mudança de etapa (s antes do fim). */
  warnBeforeSec: z.number().int().min(0).max(120).default(10),
  alerts: alertsSchema.default({}),
  /**
   * TV V7 — sequência de cargas por rodada (% da carga de referência e repetições), exibida em
   * cartões na TV com a rodada atual em destaque. Vazio = sem grade (a descrição aparece normal).
   */
  loadSequence: z
    .array(z.object({ percent: z.number().min(1).max(200), reps: z.string().trim().max(12).default("") }))
    .max(30)
    .default([]),
});
export type Block = z.infer<typeof blockSchema>;
export type BlockInput = z.input<typeof blockSchema>;

export const programContentSchema = z.object({
  blocks: z.array(blockSchema).max(LIMITS.maxBlocks).default([]),
  defaultPrepSec: z.number().int().min(0).max(LIMITS.maxPrepSec).default(10),
  /** Se true, a preparação conta no tempo esportivo (padrão: não conta). */
  prepCountsAsSport: z.boolean().default(false),
  publicNotes: z.string().max(LIMITS.maxText).default(""),
  /** Informações ao profissional gerais da aula (privadas). */
  staffInfo: staffInfoSchema.default({}),
  /** Duração total da aula (min) — padrão 60, editável. */
  classDurationMin: z.number().int().min(5).max(240).default(60),
  /** Modelos da biblioteca importados (referência de origem; o modelo original não muda). */
  sources: z
    .array(z.object({ templateId: z.string().max(64), name: z.string().max(80), importedAt: z.string().max(40) }))
    .max(20)
    .default([]),
});
export type ProgramContent = z.infer<typeof programContentSchema>;
export type ProgramContentInput = z.input<typeof programContentSchema>;

export function emptyProgramContent(): ProgramContent {
  return programContentSchema.parse({});
}

const EMPTY_STAFF: StaffInfo = { text: "", links: [], images: [] };

/**
 * Conteúdo público: remove notas privadas e informações ao profissional (texto, links e anexos).
 * Usado para TV e pessoas sem autorização.
 */
export function publicProgramContent(content: ProgramContent): ProgramContent {
  return {
    ...content,
    staffInfo: EMPTY_STAFF,
    blocks: content.blocks.map((block) => ({ ...block, coachNotes: "", staffInfo: EMPTY_STAFF })),
  };
}

/** Remove apenas os anexos (imagens) — usado no snapshot da sessão ao vivo para mantê-la leve. */
export function withoutStaffImages(content: ProgramContent): ProgramContent {
  return {
    ...content,
    staffInfo: { ...content.staffInfo, images: [] },
    blocks: content.blocks.map((block) => ({ ...block, staffInfo: { ...block.staffInfo, images: [] } })),
  };
}

/** Tamanho aproximado dos anexos do conteúdo (caracteres). Usado para limitar o registro salvo. */
export function staffImageChars(content: ProgramContent): number {
  let total = content.staffInfo.images.reduce((sum, image) => sum + image.dataUrl.length, 0);
  for (const block of content.blocks) total += block.staffInfo.images.reduce((sum, image) => sum + image.dataUrl.length, 0);
  return total;
}
export const MAX_CONTENT_IMAGE_CHARS = 1_200_000;

export function categoryLabel(block: Pick<Block, "category" | "customCategory">): string {
  if (block.category === "personalizada" && block.customCategory.trim()) {
    return block.customCategory.trim();
  }
  return CATEGORY_LABELS[block.category];
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();

/**
 * Título exibido da etapa: "Tipo – Título" (ex.: "Técnica – Power Snatch"), sem repetir o tipo
 * quando o título já começa com ele ("Técnica: Power Snatch" fica como está). Sem título, só o tipo.
 */
export function stepTitle(block: Pick<Block, "category" | "customCategory" | "name">): string {
  const type = categoryLabel(block);
  const name = block.name.trim();
  if (!name) return type;
  const folded = fold(name);
  const prefix = fold(type);
  if (folded === prefix || (folded.startsWith(prefix) && /^[\s:\-–—·|/]/.test(folded.slice(prefix.length)))) return name;
  return `${type} – ${name}`;
}

export interface StepIssue {
  blockId: string;
  index: number;
  level: "error" | "warning";
  message: string;
}

/** Validação da montagem por etapa (indica a aba com problema). Treinos antigos continuam válidos. */
export function contentIssues(content: Pick<ProgramContent, "blocks">): StepIssue[] {
  const issues: StepIssue[] = [];
  content.blocks.forEach((block, index) => {
    const add = (level: StepIssue["level"], message: string) => issues.push({ blockId: block.id, index, level, message });
    if (block.category === "personalizada" && !block.customCategory.trim()) add("error", "Informe o nome do tipo personalizado.");
    if (!timerConfigSchema.safeParse(block.timer).success) add("error", "Formato ou tempo inválido.");
    if (block.description.length > LIMITS.maxText) add("error", `Descrição acima de ${LIMITS.maxText} caracteres.`);
    if (block.name.length > 60 || block.name.includes("\n")) add("warning", "Título longo: deixe o treino na Descrição para a TV.");
  });
  return issues;
}

/** Duração estimada de um bloco em segundos (null quando depende do coach). */
export function estimateBlockSec(block: Block, defaultPrepSec = 10): number | null {
  const t = block.timer;
  let core: number | null;
  switch (t.format) {
    case "none":
      core = null;
      break;
    case "amrap":
    case "countdown":
      core = t.durationSec;
      break;
    case "for_time":
    case "rounds_for_time":
    case "stopwatch":
      core = t.capSec;
      break;
    case "emom": {
      const end = emomSequenceEnd(t);
      core = end ? expandSequence(t.sequence, end).totalSec : t.intervalSec * t.intervals;
      break;
    }
    case "tabata":
      core = tabataTotalSec(t.workSec, t.restSec, t.rounds, t.lastRest);
      break;
    case "intervals": {
      // Mesma regra da timeline: o descanso final da última volta não é cobrado.
      const cycle = t.steps.reduce((sum, step) => sum + step.durationSec, 0);
      const last = t.steps[t.steps.length - 1];
      core = cycle * t.repeat - (last?.kind === "rest" ? last.durationSec : 0);
      break;
    }
    case "strength":
      core = t.workSec === null ? null : t.workSec * t.sets + t.restSec * Math.max(0, t.sets - 1);
      break;
  }
  if (core === null) return null;
  const prep = t.format === "none" ? 0 : (block.prepSec ?? (block.category === "descanso" ? 0 : defaultPrepSec));
  return core + prep;
}

/** Estimativa total da aula; blocos manuais entram como desconhecidos. */
export function estimateProgramSec(content: ProgramContent): { knownSec: number; openBlocks: number } {
  let knownSec = 0;
  let openBlocks = 0;
  for (const block of content.blocks) {
    const sec = estimateBlockSec(block, content.defaultPrepSec);
    if (sec === null) openBlocks += 1;
    else knownSec += sec;
  }
  return { knownSec, openBlocks };
}

/** V1.6: EMOM com sequência A, B, C… e encerramento por total ou voltas (null = EMOM legado). */
export function emomSequenceEnd(t: Extract<TimerConfig, { format: "emom" }>): SequenceEnd | null {
  if (!t.sequence?.length || t.endMode === "intervals") return null;
  if (t.endMode === "total") return t.totalSec ? { mode: "total", totalSec: t.totalSec } : null;
  return t.rounds ? { mode: "rounds", rounds: t.rounds, restAfterLast: t.restAfterLast } : null;
}
