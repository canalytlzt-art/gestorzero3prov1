import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";
import { resolveTiktokShortLink } from "./campaigns-store";

/** Testes de integração da V1.6 (D1 local, workerd). Nada remoto. */
const env = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

async function call<T = any>(actor: TimerActor, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const request = new Request(`${ORIGIN}/api${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let response: Response;
  try {
    response = await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

const block = (id: string, description: string) => ({ id, category: "wod", name: "WOD", description, timer: { format: "amrap", durationSec: 600 } });

async function setup(tag: string) {
  const room = (await call(admin, "POST", "/timer/rooms", { name: `Sala ${tag}` })).data;
  const mk = async (name: string, role: "coach" | "head_coach") =>
    (await call(admin, "POST", "/timer/members", { email: `${name}-${tag}@example.invalid`, displayName: name, role, modality: "CrossFit" })).data;
  const bruno = await mk("Bruno", "coach");
  const carla = await mk("Carla", "coach");
  const actor = (m: { id: string; email: string; displayName: string; role: TimerActor["role"] }): TimerActor => ({
    role: m.role, userId: `user_${m.id}`, email: m.email, name: m.displayName, memberId: m.id, roomId: null, deviceId: null,
  });
  return { room, bruno, carla, asBruno: actor(bruno), asCarla: actor(carla) };
}

describe("V1.6 — presença por ocorrência", () => {
  it("capacidade herdada; zero ≠ não informado; coach só na própria aula; conflito não sobrescreve; 06h e 07h independentes", async () => {
    const date = "2027-04-05"; // segunda
    const { room, bruno, carla, asBruno, asCarla } = await setup("attn");
    const s6 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "06:00", durationMin: 60, title: "CrossFit", defaultCoachId: bruno.id, capacity: 18 })).data;
    const s7 = (await call(admin, "POST", "/timer/slots", { roomId: room.id, weekday: 1, startTime: "07:00", durationMin: 60, title: "CrossFit", defaultCoachId: carla.id, capacity: 18 })).data;
    const c6 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    const c7 = (await call(asBruno, "POST", "/timer/classes/ensure", { slotId: s7.id, date })).data;
    expect(c6.capacity).toBe(18);
    expect(c6.presentCount).toBeNull(); // nunca presumido pela capacidade
    expect(c6.attendanceRev).toBe(0);

    // Coach não registra presença da aula de outro coach.
    expect((await call(asBruno, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: 3, expectedRev: 0 })).status).toBe(403);
    const ok = await call(asBruno, "PUT", `/timer/classes/${c6.id}/attendance`, { presentCount: 15, expectedRev: 0 });
    expect(ok.status).toBe(200);
    expect([ok.data.presentCount, ok.data.presentByName, ok.data.attendanceRev]).toEqual([15, "Bruno", 1]);

    // Segunda tela com revisão antiga: 409 com o valor atual, sem sobrescrever.
    const stale = await call(admin, "PUT", `/timer/classes/${c6.id}/attendance`, { presentCount: 12, expectedRev: 0 });
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe("attendance_conflict");
    expect(stale.data.current.presentCount).toBe(15);
    expect((await call(admin, "GET", `/timer/classes/${c6.id}`)).data.class.presentCount).toBe(15);

    // Zero é um valor; null volta a "não informado".
    expect((await call(asCarla, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: 0, expectedRev: 0 })).data.presentCount).toBe(0);
    expect((await call(asCarla, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: null, expectedRev: 1 })).data.presentCount).toBeNull();

    // Mudança futura da capacidade na grade não altera a aula já materializada.
    await call(admin, "PATCH", `/timer/slots/${s6.id}`, { ...s6, capacity: 24 });
    expect((await call(admin, "GET", `/timer/classes/${c6.id}`)).data.class.capacity).toBe(18);

    // Observações técnica e operacional, independentes por horário.
    await call(asBruno, "POST", `/timer/classes/${c6.id}/notes`, { text: "Aluno novo: ring row no lugar de pull-up", kind: "tecnica" });
    await call(asBruno, "POST", `/timer/classes/${c6.id}/notes`, { text: "Ar-condicionado desligado" });
    const n6 = (await call(asBruno, "GET", `/timer/classes/${c6.id}/notes`)).data;
    const n7 = (await call(asCarla, "GET", `/timer/classes/${c7.id}/notes`)).data;
    expect(n6.map((n: { kind: string }) => n.kind)).toEqual(["tecnica", "operacional"]);
    expect(n6[0].authorName).toBe("Bruno");
    expect(n7).toHaveLength(0);

    // Auditoria registra a presença.
    const log = (await call(admin, "GET", `/timer/audit?classId=${c6.id}`)).data;
    expect(log.some((a: { action: string }) => a.action === "class.attendance")).toBe(true);
  });
});

async function raw(actor: TimerActor, path: string): Promise<Response> {
  const request = new Request(`${ORIGIN}/api${path}`, { method: "GET", headers: { origin: ORIGIN } });
  try {
    return await routeTimer(request, env, actor, new URL(request.url).pathname.slice(4));
  } catch (error) {
    return routeError(error, request);
  }
}
const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join("");

describe("V1.6 — briefing diário em PDF", () => {
  it("somente Gestor; PDF real com fichas por treino distinto, presença e consolidado", async () => {
    const date = "2027-04-12"; // segunda
    const { room, bruno, carla, asBruno, asCarla } = await setup("brief");
    const room2 = (await call(admin, "POST", "/timer/rooms", { name: "Bela Vista brief" })).data;
    const main = (await call(admin, "POST", "/timer/programs", { date, title: "Treino Força e Ação", content: { blocks: [{ id: "w", category: "wod", name: "Fran", description: "21-15-9 Thruster e Pull-up", timer: { format: "for_time", capSec: 600 } }] } })).data;
    await call(admin, "POST", `/timer/programs/${main.id}/publish`, { expectedRevision: 1 });
    const lpo = (await call(admin, "POST", "/timer/programs", { date, title: "LPO Técnica", content: { blocks: [{ id: "t", category: "tecnica", name: "Snatch", description: "5x2 @ 70%", timer: { format: "emom", intervalSec: 60, intervals: 10 } }] } })).data;
    await call(admin, "POST", `/timer/programs/${lpo.id}/publish`, { expectedRevision: 1 });
    const mk = async (r: string, t: string, coach: string, cap: number) => (await call(admin, "POST", "/timer/slots", { roomId: r, weekday: 1, startTime: t, durationMin: 60, title: "CrossFit", defaultCoachId: coach, capacity: cap })).data;
    const s6 = await mk(room.id, "06:00", bruno.id, 18);
    const s7 = await mk(room.id, "07:00", carla.id, 18);
    const s8 = await mk(room2.id, "08:00", bruno.id, 12);
    const c6 = (await call(admin, "POST", "/timer/classes/ensure", { slotId: s6.id, date })).data;
    const c7 = (await call(admin, "POST", "/timer/classes/ensure", { slotId: s7.id, date })).data;
    const c8 = (await call(admin, "POST", "/timer/classes/ensure", { slotId: s8.id, date })).data;
    await call(admin, "PATCH", `/timer/classes/${c6.id}`, { expectedRevision: c6.revision, programId: main.id });
    await call(admin, "PATCH", `/timer/classes/${c8.id}`, { expectedRevision: c8.revision, programId: lpo.id });
    await call(asBruno, "PUT", `/timer/classes/${c6.id}/attendance`, { presentCount: 15, expectedRev: 0 });
    await call(asCarla, "PUT", `/timer/classes/${c7.id}/attendance`, { presentCount: 0, expectedRev: 0 });
    // c8 fica sem presença informada.
    await call(asBruno, "POST", `/timer/classes/${c6.id}/notes`, { text: "Ombro do aluno novo: adaptar para ring row", kind: "tecnica" });

    // Coach chamando a rota diretamente: recusado no servidor.
    const denied = await raw(asBruno, `/timer/briefing.pdf?date=${date}`);
    expect(denied.status).toBe(403);

    const res = await raw(admin, `/timer/briefing.pdf?date=${date}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-disposition")).toContain(`briefing-zero3-${date}.pdf`);
    const text = latin1(new Uint8Array(await res.arrayBuffer()));
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Encoding /WinAnsiEncoding");
    // Acentos em WinAnsi (é = 0xE9, ç = 0xE7) e texto selecionável (operadores Tj).
    expect(text).toContain("LPO T\xe9cnica");
    expect(text).toContain("Ficha 1 \xb7 Treino For\xe7a e A\xe7\xe3o");
    expect(text).toContain("Ficha 2 \xb7 LPO T\xe9cnica");
    expect(text).toContain("Sem v\xednculo expl\xedcito"); // 07:00 sem vínculo explícito sinalizado
    expect(text).toContain("Ombro do aluno novo");
    // Consolidado: (15 + 0) / (18 + 18) = 41,7% — 08:00 sem presença fica fora; 2 de 3 incluídas.
    expect(text).toContain("15 presentes \xb7 36 vagas \xb7 41,7%");
    // 2 incluídas (06:00 e 07:00); o total inclui aulas de outras grades de segunda do banco de teste.
    expect(text).toMatch(/ 2 de \d+ aula\\\(s\\\)/); // parênteses escapados no fluxo PDF
    expect(text).toContain("n/i");
    const audit = (await call(admin, "GET", `/timer/audit?date=${date}`)).data;
    expect(audit.some((a: { action: string }) => a.action === "briefing.download")).toBe(true);
  });
});

describe("V1.6 — campanhas na TV", () => {
  it("só gestão cria; imagem validada; fila por sala; exibição registrada não repete; cancelar remove; edição sem sobrescrita", async () => {
    const { room, asBruno } = await setup("camp");
    const room2 = (await call(admin, "POST", "/timer/rooms", { name: "Bela Vista camp" })).data;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const base = { date: today, startTime: "00:00", endTime: "23:59" };
    expect((await call(asBruno, "POST", "/timer/campaigns", { ...base, title: "x", kind: "youtube", youtubeId: "dQw4w9WgXcQ" })).status).toBe(403);
    // Tipo declarado PNG mas conteúdo não é PNG: recusado.
    expect((await call(admin, "POST", "/timer/campaigns", { ...base, title: "falsa", kind: "image", imageDataUrl: "data:image/png;base64,SGVsbG8gd29ybGQh", durationSec: 15 })).status).toBe(400);
    const img = await call(admin, "POST", "/timer/campaigns", { ...base, title: "Aula aberta sábado", kind: "image", imageDataUrl: PNG, imageWidth: 1, imageHeight: 1, durationSec: 15, rooms: [room2.id] });
    expect(img.status).toBe(201);
    const vid = (await call(admin, "POST", "/timer/campaigns", { ...base, title: "Trailer", kind: "youtube", youtubeId: "dQw4w9WgXcQ", rooms: [room.id] })).data;

    // TV da Bela Vista vê só a imagem; TV da outra sala só o vídeo.
    const tv2 = (await call(admin, "GET", `/timer/display/campaigns?room=${room2.id}`)).data;
    expect(tv2.campaigns.map((c: { title: string }) => c.title)).toEqual(["Aula aberta sábado"]);
    expect(tv2.campaigns[0].imageDataUrl).toBe(PNG);
    const tv1 = (await call(admin, "GET", `/timer/display/campaigns?room=${room.id}`)).data;
    expect(tv1.campaigns.map((c: { title: string }) => c.title)).toEqual(["Trailer"]);

    // Início registrado: após reconexão a exibição consta como já iniciada.
    expect((await call(admin, "POST", `/timer/display/campaign-log?room=${room2.id}`, { campaignId: img.data.id, event: "start" })).status).toBe(200);
    expect((await call(admin, "GET", `/timer/display/campaigns?room=${room2.id}`)).data.played).toEqual([`${img.data.id}@${room2.id}`]);
    // Sala errada não registra campanha de outra sala.
    expect((await call(admin, "POST", `/timer/display/campaign-log?room=${room.id}`, { campaignId: img.data.id, event: "start" })).status).toBe(404);

    // Edição com revisão antiga: 409; cancelar remove da TV.
    expect((await call(admin, "PATCH", `/timer/campaigns/${vid.id}`, { ...base, title: "Trailer 2", kind: "youtube", youtubeId: "dQw4w9WgXcQ", rooms: [room.id], expectedRevision: 1 })).status).toBe(200);
    expect((await call(admin, "PATCH", `/timer/campaigns/${vid.id}`, { ...base, title: "Trailer 3", kind: "youtube", youtubeId: "dQw4w9WgXcQ", rooms: [room.id], expectedRevision: 1 })).status).toBe(409);
    expect((await call(admin, "POST", `/timer/campaigns/${vid.id}/cancel`)).data.cancelledAt).toBeTruthy();
    expect((await call(admin, "GET", `/timer/display/campaigns?room=${room.id}`)).data.campaigns).toHaveLength(0);
    const log = (await call(admin, "GET", `/timer/campaigns/${img.data.id}/log`)).data;
    expect(log[0].event).toBe("start");
  });
});

describe("Campanhas com vídeo do TikTok e do Instagram (28/12/2026)", () => {
  it("grava TikTok e Instagram (com a migration 0022), mostra na TV, edita trocando a plataforma e reconhece o link", async () => {
    const room = (await call(admin, "POST", "/timer/rooms", { name: "Sala social" })).data;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const base = { date: today, startTime: "00:00", endTime: "23:59", rooms: [room.id] };
    const tt = await call(admin, "POST", "/timer/campaigns", { ...base, title: "Desafio no TikTok", kind: "tiktok", videoId: "7301234567890123456", videoUrl: "https://www.tiktok.com/@zero3/video/7301234567890123456", durationSec: null });
    expect(tt.status).toBe(201);
    expect(tt.data).toMatchObject({ kind: "tiktok", videoId: "7301234567890123456", youtubeId: null, durationSec: null });
    const ig = await call(admin, "POST", "/timer/campaigns", { ...base, title: "Reel da turma", kind: "instagram", videoId: "C9xYz_AbCdE", videoUrl: "https://www.instagram.com/reel/C9xYz_AbCdE/", durationSec: 3600 });
    expect(ig.status).toBe(201);
    expect(ig.data).toMatchObject({ kind: "instagram", videoId: "C9xYz_AbCdE", durationSec: 3600 });
    // Instagram sem tempo na tela e TikTok com ID inválido: recusados.
    expect((await call(admin, "POST", "/timer/campaigns", { ...base, title: "x", kind: "instagram", videoId: "C9xYz_AbCdE", durationSec: null })).status).toBe(400);
    expect((await call(admin, "POST", "/timer/campaigns", { ...base, title: "x", kind: "tiktok", videoId: "abc", durationSec: 15 })).status).toBe(400);

    const tv = (await call(admin, "GET", `/timer/display/campaigns?room=${room.id}`)).data;
    expect(tv.campaigns.map((c: { kind: string; videoId: string }) => [c.kind, c.videoId])).toEqual([["tiktok", "7301234567890123456"], ["instagram", "C9xYz_AbCdE"]]);
    // Lista do Gestor (sem a imagem) também traz a plataforma.
    const list = (await call(admin, "GET", `/timer/campaigns?from=${today}&to=${today}`)).data as Array<{ id: string; kind: string }>;
    expect(list.find((c) => c.id === tt.data.id)?.kind).toBe("tiktok");

    // Edição troca TikTok por YouTube (e volta): colunas da plataforma acompanham.
    const toYt = await call(admin, "PATCH", `/timer/campaigns/${tt.data.id}`, { ...base, title: "Agora no YouTube", kind: "youtube", youtubeId: "dQw4w9WgXcQ", videoUrl: "https://youtu.be/dQw4w9WgXcQ", durationSec: 20, expectedRevision: 1 });
    expect(toYt.status).toBe(200);
    expect(toYt.data).toMatchObject({ kind: "youtube", youtubeId: "dQw4w9WgXcQ", videoId: null, durationSec: 20 });

    // Reconhecimento do link no servidor.
    expect((await call(admin, "POST", "/timer/campaigns/resolve-link", { link: "https://www.instagram.com/reel/C9xYz_AbCdE/?igsh=x" })).data).toEqual({ kind: "instagram", id: "C9xYz_AbCdE" });
    expect((await call(admin, "POST", "/timer/campaigns/resolve-link", { link: "https://www.tiktok.com/@z/video/7301234567890123456" })).data).toEqual({ kind: "tiktok", id: "7301234567890123456" });
    expect((await call(admin, "POST", "/timer/campaigns/resolve-link", { link: "https://vimeo.com/1" })).status).toBe(400);
    const { asBruno } = await setup("social");
    expect((await call(asBruno, "POST", "/timer/campaigns/resolve-link", { link: "https://youtu.be/dQw4w9WgXcQ" })).status).toBe(403);
  });

  it("link curto do TikTok: segue o redirecionamento só dentro do tiktok.com", async () => {
    const hops: string[] = [];
    const fake = (map: Record<string, string>) => (async (input: RequestInfo | URL) => {
      const u = String(input);
      hops.push(u);
      return new Response(null, { status: 301, headers: map[u] ? { location: map[u] } : {} });
    }) as typeof fetch;
    const ok = await resolveTiktokShortLink("https://vm.tiktok.com/ZMabc123/", fake({ "https://vm.tiktok.com/ZMabc123/": "https://www.tiktok.com/@zero3/video/7301234567890123456?_r=1" }));
    expect(ok).toBe("7301234567890123456");
    // Redirecionamento para fora do TikTok: para sem buscar o outro endereço.
    hops.length = 0;
    expect(await resolveTiktokShortLink("vm.tiktok.com/ZMevil/", fake({ "https://vm.tiktok.com/ZMevil/": "http://169.254.169.254/latest" }))).toBeNull();
    expect(hops).toEqual(["https://vm.tiktok.com/ZMevil/"]);
    expect(await resolveTiktokShortLink("https://example.com/ZM1", fake({}))).toBeNull();
  });
});
