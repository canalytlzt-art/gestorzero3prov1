import { STUDENT_SCREEN_TTL_MS, type PrRecord, kgToGrams, prInputSchema, studentScreenSchema } from "@workspace/timer-engine";
import { z } from "zod";
import type { WorkerEnv } from "../types";
import { signValue, verifySignedValue } from "./display-links";
import { httpError } from "./store";

/**
 * App do aluno (29/12/2026): PR (repetição máxima) e a tela temporária da TV do aluno.
 *
 * PR: cada aluno só lê e grava os próprios registros (o id do aluno vem da sessão, nunca do corpo).
 *
 * TV do aluno ("Esperar a TV"): o aluno inicia o cronômetro no celular e gera um link que vale 3 h.
 * - O link é `/tv/aluno?tela=<id>#t=<assinatura>`; a assinatura é HMAC(chave dos links de TV,
 *   "student-screen|<id>"). O D1 não guarda segredo e o fragmento (#) não vai para logs.
 * - O celular envia o estado validado pelo motor a cada comando (iniciar, pausar, etapa); a TV
 *   consulta a cada 2 s e calcula o tempo localmente (sem requisição por segundo).
 * - Fechar, gerar outro link ou passar das 3 h encerra a tela na hora (410 para a TV).
 */

const MAX_STATE_CHARS = 150_000;
const nowIso = () => new Date().toISOString();

// ------------------------------------------------------------------ PR

type PrRow = { id: string; movement_id: string; load_g: number | null; reps: number; record_date: string; note: string; created_at: string };
const toRecord = (r: PrRow): PrRecord => ({ id: r.id, movementId: r.movement_id, loadG: r.load_g, reps: r.reps, date: r.record_date, note: r.note, createdAt: r.created_at });

export async function listPrs(env: WorkerEnv, studentId: string): Promise<PrRecord[]> {
  const { results = [] } = await env.DB.prepare(
    "SELECT id, movement_id, load_g, reps, record_date, note, created_at FROM timer_student_prs WHERE student_id = ? ORDER BY record_date DESC, created_at DESC LIMIT 2000",
  ).bind(studentId).all<PrRow>();
  return results.map(toRecord);
}

export async function addPr(env: WorkerEnv, studentId: string, raw: unknown, today: string): Promise<PrRecord[]> {
  const parsed = prInputSchema.safeParse(raw);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message ?? "Dados inválidos.", "invalid_request");
  const input = parsed.data;
  if (input.date > today) throw httpError(400, "A data do PR não pode ser no futuro.", "invalid_date");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM timer_student_prs WHERE student_id = ?").bind(studentId).first<{ n: number }>();
  if ((count?.n ?? 0) >= 2000) throw httpError(409, "Limite de registros de PR atingido.", "pr_limit");
  await env.DB.prepare("INSERT INTO timer_student_prs (id, student_id, movement_id, load_g, reps, record_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), studentId, input.movementId, input.loadKg === null ? null : kgToGrams(input.loadKg), input.reps, input.date, input.note, nowIso()).run();
  return listPrs(env, studentId);
}

export async function deletePr(env: WorkerEnv, studentId: string, id: string): Promise<PrRecord[]> {
  const res = await env.DB.prepare("DELETE FROM timer_student_prs WHERE id = ? AND student_id = ?").bind(id, studentId).run();
  if (!res.meta?.changes) throw httpError(404, "Registro de PR não encontrado.", "pr_not_found");
  return listPrs(env, studentId);
}

// ------------------------------------------------------------------ TV do aluno

type ScreenRow = { id: string; student_id: string; state_json: string; client_offset_ms: number; version: number; created_at: string; updated_at: string; expires_at: string; closed_at: string | null };
export interface StudentScreenView { id: string; version: number; expiresAt: string; path: string | null }

export const screenUpdateSchema = z.object({ state: studentScreenSchema, clientNow: z.number().finite().min(0) });

async function screenPath(env: WorkerEnv, id: string): Promise<string | null> {
  const sig = await signValue(env, `student-screen|${id}`);
  return sig ? `/tv/aluno?tela=${encodeURIComponent(id)}#t=${sig}` : null;
}

async function activeRow(env: WorkerEnv, studentId: string): Promise<ScreenRow | null> {
  return env.DB.prepare("SELECT * FROM timer_student_screens WHERE student_id = ? AND closed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1")
    .bind(studentId, nowIso()).first<ScreenRow>();
}

const view = async (env: WorkerEnv, row: ScreenRow): Promise<StudentScreenView> => ({ id: row.id, version: row.version, expiresAt: row.expires_at, path: await screenPath(env, row.id) });

function serialize(raw: unknown): { json: string; offset: number } {
  const parsed = screenUpdateSchema.safeParse(raw);
  if (!parsed.success) throw httpError(400, "Estado do cronômetro inválido.", "invalid_screen_state");
  const json = JSON.stringify(parsed.data.state);
  if (json.length > MAX_STATE_CHARS) throw httpError(413, "Treino grande demais para a TV. Reduza o texto das etapas.", "screen_state_too_large");
  // Diferença entre o relógio do servidor e o do celular (a TV corrige as âncoras com ela).
  const offset = Math.round(Date.now() - parsed.data.clientNow);
  return { json, offset: Math.max(-86_400_000, Math.min(86_400_000, offset)) };
}

export async function getActiveScreen(env: WorkerEnv, studentId: string): Promise<StudentScreenView | null> {
  const row = await activeRow(env, studentId);
  return row ? view(env, row) : null;
}

/** "Esperar a TV": encerra a tela anterior e abre outra por 3 h com o estado atual. */
export async function openScreen(env: WorkerEnv, studentId: string, raw: unknown): Promise<StudentScreenView> {
  const { json, offset } = serialize(raw);
  if (!(await signValue(env, "probe"))) throw httpError(503, "Links de TV indisponíveis neste ambiente.", "display_link_unavailable");
  const ts = nowIso();
  await env.DB.prepare("UPDATE timer_student_screens SET closed_at = ? WHERE student_id = ? AND closed_at IS NULL").bind(ts, studentId).run();
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + STUDENT_SCREEN_TTL_MS).toISOString();
  await env.DB.prepare("INSERT INTO timer_student_screens (id, student_id, state_json, client_offset_ms, version, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)")
    .bind(id, studentId, json, offset, ts, ts, expiresAt).run();
  return view(env, (await env.DB.prepare("SELECT * FROM timer_student_screens WHERE id = ?").bind(id).first<ScreenRow>())!);
}

/** Cada comando do cronômetro no celular atualiza a tela aberta (sem prorrogar as 3 h). */
export async function updateScreen(env: WorkerEnv, studentId: string, raw: unknown): Promise<StudentScreenView> {
  const { json, offset } = serialize(raw);
  const row = await activeRow(env, studentId);
  if (!row) throw httpError(410, "O link da TV expirou ou foi encerrado. Gere outro.", "screen_expired");
  await env.DB.prepare("UPDATE timer_student_screens SET state_json = ?, client_offset_ms = ?, version = version + 1, updated_at = ? WHERE id = ? AND closed_at IS NULL")
    .bind(json, offset, nowIso(), row.id).run();
  return view(env, { ...row, version: row.version + 1 });
}

export async function closeScreen(env: WorkerEnv, studentId: string): Promise<{ closed: true }> {
  await env.DB.prepare("UPDATE timer_student_screens SET closed_at = ? WHERE student_id = ? AND closed_at IS NULL").bind(nowIso(), studentId).run();
  return { closed: true };
}

export const screenViewSchema = z.object({ id: z.string().min(1).max(64), token: z.string().min(1).max(80), since: z.number().int().min(0).optional() });

/** Leitura pública da TV do aluno (sem login): só com a assinatura certa e dentro das 3 h. */
export async function viewScreen(env: WorkerEnv, raw: unknown): Promise<Record<string, unknown>> {
  const parsed = screenViewSchema.safeParse(raw);
  if (!parsed.success) throw httpError(400, "Link inválido.", "screen_invalid");
  const { id, token, since } = parsed.data;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !(await verifySignedValue(env, `student-screen|${id}`, token))) throw httpError(404, "Link de TV inválido.", "screen_invalid");
  const row = await env.DB.prepare(
    "SELECT sc.*, st.display_name, st.active AS student_active FROM timer_student_screens sc JOIN timer_students st ON st.id = sc.student_id WHERE sc.id = ?",
  ).bind(id).first<ScreenRow & { display_name: string; student_active: number }>();
  if (!row) throw httpError(404, "Link de TV inválido.", "screen_invalid");
  if (row.closed_at || row.student_active !== 1) throw httpError(410, "O aluno encerrou esta tela.", "screen_closed");
  if (Date.parse(row.expires_at) <= Date.now()) throw httpError(410, "Este link de TV expirou (vale 3 horas).", "screen_expired");
  const base = { version: row.version, serverNow: Date.now(), expiresAt: row.expires_at, clientOffsetMs: row.client_offset_ms };
  if (since === row.version) return { ...base, unchanged: true };
  let state: unknown = null;
  try {
    state = JSON.parse(row.state_json);
  } catch {
    throw httpError(500, "Estado da tela indisponível.", "screen_state_broken");
  }
  return { ...base, unchanged: false, ownerName: row.display_name.trim().split(/\s+/)[0] ?? "", state };
}
