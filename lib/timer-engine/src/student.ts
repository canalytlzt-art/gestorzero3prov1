import { z } from "zod";
import type { ClockState } from "./clock";
import { findMovement } from "./movements";
import { type Block, type ProgramContent, categoryLabel, programContentSchema, publicProgramContent } from "./model";
import { type RoomState, initialRoom } from "./room";
import { compileTimeline } from "./timeline";

/**
 * App do aluno (29/12/2026): regras puras de comentários, PR (repetição máxima) e a tela do
 * cronômetro do aluno espelhada numa TV por link temporário. Sem React, sem D1.
 */

// ------------------------------------------------------------------ comentários (D9)

/** O aluno apaga o próprio comentário até 10 min depois de enviar; a equipe apaga qualquer um. */
export const COMMENT_DELETE_WINDOW_MS = 10 * 60 * 1000;

export function canDeleteComment(input: { viewer: "student" | "staff"; mine: boolean; createdAt: string; now: number }): boolean {
  if (input.viewer === "staff") return true;
  if (!input.mine) return false;
  const created = Date.parse(input.createdAt);
  if (!Number.isFinite(created)) return false;
  return input.now - created <= COMMENT_DELETE_WINDOW_MS;
}

// ------------------------------------------------------------------ PR (D8)

export type PrKind = "load" | "reps";
export const PR_GROUPS = ["lpo", "forca", "musculacao", "ginastica"] as const;
export type PrGroup = (typeof PR_GROUPS)[number];
export const PR_GROUP_LABELS: Record<PrGroup, string> = {
  lpo: "LPO (levantamento olímpico)",
  forca: "Força com barra",
  musculacao: "Musculação",
  ginastica: "Ginástica (máximo de repetições)",
};

export interface PrMovement {
  id: string;
  name: string;
  group: PrGroup;
  kind: PrKind;
  /** Nomes extras reconhecidos no texto do treino (além dos sinônimos do catálogo). */
  aliases: string[];
}

const pr = (id: string, name: string, group: PrGroup, aliases: string[] = []): PrMovement => ({
  id,
  name,
  group,
  kind: group === "ginastica" ? "reps" : "load",
  aliases,
});

/** Catálogo de PR. Os ids repetem os do catálogo de movimentos quando o movimento já existe lá. */
export const PR_MOVEMENTS: PrMovement[] = [
  pr("snatch", "Snatch", "lpo", ["arranco", "squat snatch", "full snatch"]),
  pr("power-snatch", "Power Snatch", "lpo"),
  pr("hang-snatch", "Hang Snatch", "lpo"),
  pr("hang-power-snatch", "Hang Power Snatch", "lpo"),
  pr("overhead-squat", "Overhead Squat", "lpo", ["ohs"]),
  pr("snatch-balance", "Snatch Balance", "lpo"),
  pr("clean", "Clean", "lpo", ["squat clean", "full clean"]),
  pr("power-clean", "Power Clean", "lpo"),
  pr("hang-clean", "Hang Clean", "lpo"),
  pr("hang-power-clean", "Hang Power Clean", "lpo"),
  pr("clean-and-jerk", "Clean and Jerk", "lpo", ["c&j", "arremesso"]),
  pr("split-jerk", "Split Jerk", "lpo"),
  pr("push-jerk", "Push Jerk", "lpo"),
  pr("back-squat", "Back Squat", "forca", ["agachamento", "agachamento livre com barra"]),
  pr("front-squat", "Front Squat", "forca", ["agachamento frontal"]),
  pr("deadlift", "Deadlift", "forca", ["levantamento terra", "terra"]),
  pr("sumo-deadlift", "Sumo Deadlift", "forca", ["terra sumo"]),
  pr("bench-press", "Bench Press", "forca", ["supino", "supino reto"]),
  pr("strict-press", "Strict Press", "forca", ["shoulder press", "desenvolvimento"]),
  pr("push-press", "Push Press", "forca"),
  pr("thruster", "Thruster", "forca"),
  pr("romanian-deadlift", "Romanian Deadlift", "forca", ["rdl", "stiff"]),
  pr("leg-press", "Leg Press", "musculacao", ["leg press 45"]),
  pr("hip-thrust", "Hip Thrust", "musculacao", ["elevação pélvica"]),
  pr("barbell-row", "Remada curvada", "musculacao", ["bent over row", "remada com barra"]),
  pr("lat-pulldown", "Puxada alta", "musculacao", ["lat pulldown", "puxada frontal"]),
  pr("incline-bench-press", "Supino inclinado", "musculacao", ["incline bench press"]),
  pr("barbell-curl", "Rosca direta", "musculacao", ["barbell curl"]),
  pr("weighted-pull-up", "Pull-up com carga", "musculacao", ["weighted pull up"]),
  pr("bulgarian-split-squat", "Agachamento búlgaro", "musculacao", ["bulgarian split squat"]),
  pr("pull-up", "Pull-up", "ginastica", ["barra fixa"]),
  pr("strict-pull-up", "Strict Pull-up", "ginastica"),
  pr("chest-to-bar", "Chest-to-Bar", "ginastica", ["c2b"]),
  pr("toes-to-bar", "Toes-to-Bar", "ginastica", ["t2b"]),
  pr("bar-muscle-up", "Bar Muscle-up", "ginastica", ["bmu"]),
  pr("ring-muscle-up", "Ring Muscle-up", "ginastica", ["muscle-up", "rmu"]),
  pr("handstand-push-up", "Handstand Push-up", "ginastica", ["hspu"]),
  pr("strict-handstand-push-up", "Strict Handstand Push-up", "ginastica", ["strict hspu"]),
  pr("ring-dip", "Ring Dip", "ginastica"),
  pr("push-up", "Push-up", "ginastica", ["flexão"]),
  pr("double-under", "Double Under", "ginastica", ["du", "corda dupla"]),
  pr("pistol", "Pistol", "ginastica", ["pistol squat"]),
];

export function prMovement(id: string): PrMovement | null {
  return PR_MOVEMENTS.find((m) => m.id === id) ?? null;
}

/** Arredondamento da carga sugerida: padrão 1 kg; opções 0,5 kg e 2,5 kg (anilhas). */
export const PR_ROUNDING_STEPS = [1, 0.5, 2.5] as const;
export type PrRounding = (typeof PR_ROUNDING_STEPS)[number];
export const PR_PERCENTS = [40, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105] as const;

/** Arredonda para o múltiplo mais próximo do passo (meio passo arredonda para cima). */
export function roundLoad(kg: number, step: PrRounding = 1): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  const units = Math.floor(kg / step + 0.5 + 1e-9);
  return Math.round(units * step * 100) / 100;
}

export function percentLoad(baseKg: number, percent: number, step: PrRounding = 1): number {
  return roundLoad((baseKg * percent) / 100, step);
}

/** Formata "75 kg" / "72,5 kg" em pt-BR. */
export function formatKg(kg: number): string {
  return `${kg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`;
}

export interface PrRecord {
  id: string;
  movementId: string;
  /** Carga em gramas (null em PR de repetições, ex.: pull-ups). */
  loadG: number | null;
  reps: number;
  date: string;
  note: string;
  createdAt: string;
}

export const prInputSchema = z
  .object({
    movementId: z.string().min(1).max(64).refine((id) => !!prMovement(id), "Escolha um movimento do catálogo."),
    loadKg: z.number().min(0.5, "Informe a carga.").max(600, "Carga acima do limite (600 kg).").nullable().default(null),
    reps: z.number().int().min(1, "Mínimo de 1 repetição.").max(500).default(1),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
    note: z.string().trim().max(200).default(""),
  })
  .superRefine((v, ctx) => {
    const m = prMovement(v.movementId);
    if (m?.kind === "load" && v.loadKg === null) ctx.addIssue({ code: "custom", message: "Informe a carga em kg.", path: ["loadKg"] });
    if (m?.kind === "load" && v.reps > 20) ctx.addIssue({ code: "custom", message: "Para carga, registre de 1 a 20 repetições.", path: ["reps"] });
  });
export type PrInput = z.output<typeof prInputSchema>;

/** Carga em gramas inteiras (evita frações binárias no banco). */
export const kgToGrams = (kg: number) => Math.round(kg * 1000);
export const gramsToKg = (g: number) => Math.round(g) / 1000;

export interface PrBest {
  movementId: string;
  /** Melhor carga de 1 repetição (base das porcentagens), em kg. */
  oneRmKg: number | null;
  oneRmDate: string | null;
  /** Melhor marca de repetições (ginástica). */
  maxReps: number | null;
  maxRepsDate: string | null;
  count: number;
}

/** Melhor marca por movimento: 1RM (reps = 1) para carga; máximo de repetições para ginástica. */
export function bestPrs(records: PrRecord[]): Map<string, PrBest> {
  const map = new Map<string, PrBest>();
  for (const r of records) {
    const best = map.get(r.movementId) ?? { movementId: r.movementId, oneRmKg: null, oneRmDate: null, maxReps: null, maxRepsDate: null, count: 0 };
    best.count++;
    if (r.loadG !== null && r.reps === 1) {
      const kg = gramsToKg(r.loadG);
      if (best.oneRmKg === null || kg > best.oneRmKg) {
        best.oneRmKg = kg;
        best.oneRmDate = r.date;
      }
    }
    if (r.loadG === null && (best.maxReps === null || r.reps > best.maxReps)) {
      best.maxReps = r.reps;
      best.maxRepsDate = r.date;
    }
    map.set(r.movementId, best);
  }
  return map;
}

const norm = (value: string) =>
  ` ${value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9&%]+/g, " ")
    .trim()} `;

/** Nomes de cada movimento de carga, do mais longo ao mais curto (Power Clean antes de Clean). */
const LOAD_NAMES: Array<{ id: string; key: string }> = PR_MOVEMENTS.filter((m) => m.kind === "load")
  .flatMap((m) => [m.name, ...m.aliases].map((n) => ({ id: m.id, key: norm(n) })))
  .filter((n) => n.key.trim().length >= 3)
  .sort((a, b) => b.key.length - a.key.length);

/** Movimento de carga citado num texto (o nome mais longo vence). */
export function findPrMovementInText(text: string): PrMovement | null {
  const t = norm(text);
  for (const n of LOAD_NAMES) if (t.includes(n.key)) return prMovement(n.id);
  return null;
}

const PERCENT_RE = /(\d{2,3}(?:[.,]\d)?)\s*%/g;
const parsePercents = (text: string): number[] =>
  [...text.matchAll(PERCENT_RE)].map((m) => Number(m[1]!.replace(",", "."))).filter((p) => p >= 20 && p <= 130);

export interface SuggestedLoad {
  blockId: string;
  blockLabel: string;
  movementId: string;
  movementName: string;
  percent: number;
  kg: number;
}

function blockLabel(b: Block): string {
  return b.name.trim() || categoryLabel(b);
}

/**
 * Cargas sugeridas pelo PR do aluno: movimento + % no treino → carga arredondada.
 * Fontes: linhas de movimento com %, sequência de cargas da etapa (nome da etapa = movimento) e
 * linhas da descrição que citam um movimento e uma porcentagem ("Snatch 3x2 @ 75%").
 * Só aparece quem tem 1RM registrado para aquele movimento.
 */
export function suggestedLoads(content: ProgramContent | null, best: Map<string, PrBest>, step: PrRounding = 1): SuggestedLoad[] {
  if (!content) return [];
  const out: SuggestedLoad[] = [];
  const seen = new Set<string>();
  const push = (b: Block, movementId: string, percent: number) => {
    const m = prMovement(movementId);
    const base = best.get(movementId)?.oneRmKg ?? null;
    if (!m || m.kind !== "load" || base === null) return;
    const key = `${b.id}|${movementId}|${percent}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ blockId: b.id, blockLabel: blockLabel(b), movementId, movementName: m.name, percent, kg: percentLoad(base, percent, step) });
  };
  for (const b of content.blocks) {
    for (const line of b.movements) {
      const id = (line.movementId && prMovement(line.movementId)?.id) || findMovement(line.name)?.id || findPrMovementInText(line.name)?.id;
      if (!id) continue;
      for (const p of parsePercents(`${line.percent} ${line.load} ${line.notes}`)) push(b, id, p);
    }
    if (b.loadSequence.length) {
      const m = findPrMovementInText(`${b.name} ${b.description.split("\n")[0] ?? ""}`);
      if (m) for (const step of b.loadSequence) push(b, m.id, step.percent);
    }
    for (const text of [b.description, b.variants.rx, b.variants.scaled, b.variants.beginner]) {
      for (const line of text.split("\n")) {
        const percents = parsePercents(line);
        if (!percents.length) continue;
        const m = findPrMovementInText(line) ?? findPrMovementInText(b.name);
        if (m) for (const p of percents) push(b, m.id, p);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ tela do aluno na TV (D7)

/** Link temporário da TV do aluno: vale por 3 h a partir de quando ele inicia o cronômetro. */
export const STUDENT_SCREEN_TTL_MS = 3 * 60 * 60 * 1000;
/** A TV do aluno consulta o estado a cada 2 s (sem WebSocket; o tempo é calculado localmente). */
export const STUDENT_SCREEN_POLL_MS = 2000;

const msRecord = z.record(z.string().regex(/^\d{1,4}$/), z.number().finite().min(-86_400_000).max(86_400_000));
const anchor = z.number().finite().min(0).max(8.64e15).nullable();

export const clockStateSchema = z.object({
  status: z.enum(["waiting", "running", "paused", "finished", "cancelled"]),
  segmentIndex: z.number().int().min(0).max(5000),
  segmentStartedAt: anchor,
  pausedAt: anchor,
  endedAt: anchor,
  adjustmentsMs: msRecord.default({}),
  completedMs: msRecord.default({}),
  holds: z.record(z.string().regex(/^\d{1,4}$/), z.boolean()).optional(),
  stepMemory: z.record(z.string().regex(/^\d{1,4}$/), z.object({ segmentIndex: z.number().int().min(0).max(5000), elapsedMs: z.number().finite().min(0).max(86_400_000) })).optional(),
  armed: z.boolean().optional(),
});

export const studentScreenSchema = z.object({
  /** Identifica a execução (avisos sonoros não se repetem entre treinos diferentes). */
  runId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).default("aluno"),
  title: z.string().trim().max(80).default("Treino"),
  content: programContentSchema.refine((c) => c.blocks.length > 0, "O treino precisa de ao menos uma etapa."),
  clock: clockStateSchema,
  roundCounts: z.record(z.string().max(64), z.number().int().min(0).max(999)).default({}),
  showWorkout: z.boolean().default(true),
  colorFlow: z.enum(["roxo", "azul", "cinza"]).default("roxo"),
});
export type StudentScreen = z.output<typeof studentScreenSchema>;

/**
 * Monta a "sala" local do cronômetro do aluno a partir do estado salvo (no celular ou recebido pela TV).
 * Mesmo motor e mesma tela da TV do box: qualquer ajuste no design da TV vale para o aluno.
 */
export function studentRoom(screen: StudentScreen, ownerName: string, createdAt: number): RoomState {
  const content = publicProgramContent(screen.content);
  const room = initialRoom("aluno", ownerName ? `Treino de ${ownerName}` : "Treino do aluno", createdAt);
  return {
    ...room,
    display: { ...room.display, colorFlow: screen.colorFlow, rotation: "stage" },
    session: {
      id: screen.runId,
      kind: "quick",
      classInstanceId: null,
      title: screen.title || "Treino",
      coachName: null,
      controllerUserId: "aluno",
      controllerName: ownerName || null,
      assignedUserId: null,
      content,
      contentRevision: 0,
      timeline: compileTimeline(content),
      clock: screen.clock as unknown as ClockState,
      message: null,
      roundCounts: screen.roundCounts,
      startedAt: screen.clock.segmentStartedAt,
      createdAt,
    },
  };
}

/** Tempo restante do link (ms, nunca negativo). */
export function screenRemainingMs(expiresAt: string, now: number): number {
  const end = Date.parse(expiresAt);
  return Number.isFinite(end) ? Math.max(0, end - now) : 0;
}

// ------------------------------------------------------------------ sugestão de troca de aula (Coach)

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export interface SwitchCandidate {
  key: string;
  startTime: string;
  durationMin: number;
  status: string;
}

/**
 * Sugestão MANUAL de troca de aula pelo horário de Brasília: a aula do horário atual (ou a próxima,
 * a até `leadMin` minutos do início) quando ela é diferente da que está carregada na TV.
 * Nunca troca sozinha: o coach confirma.
 */
export function suggestClassSwitch<T extends SwitchCandidate>(classes: T[], nowTime: string, loadedKey: string | null, leadMin = 10): { cls: T; reason: "current" | "upcoming" } | null {
  const now = toMin(nowTime);
  const open = classes.filter((c) => c.status !== "cancelled" && c.status !== "done").sort((a, b) => a.startTime.localeCompare(b.startTime));
  const upcoming = open.find((c) => toMin(c.startTime) > now && toMin(c.startTime) - now <= leadMin);
  const current = [...open].reverse().find((c) => toMin(c.startTime) <= now && now < toMin(c.startTime) + c.durationMin);
  const pick = upcoming && (!current || current.key === loadedKey) ? { cls: upcoming, reason: "upcoming" as const } : current ? { cls: current, reason: "current" as const } : null;
  if (!pick || pick.cls.key === loadedKey) return null;
  return pick;
}
