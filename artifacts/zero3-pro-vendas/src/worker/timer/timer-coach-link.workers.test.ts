import { env as rawEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/** App do coach (29/12/2026): vincular treino ao horário, modo manual e descrição do horário. D1 local. */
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


describe("Coach: vincular treino ao horário e descrição (29/12/2026)", () => {
  it("modo manual deixa a aula sem treino; coach vincula e desvincula só a própria aula; descrição opcional", async () => {
    const { room, bruno, asBruno, asCarla } = await setup("vinculo");
    const date = "2033-03-07";
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: bruno.id, title: "CrossFit", roomId: room.id, startDate: date, endDate: date, weekdays: [weekday], times: ["07:00"], durationMin: 60 })).data;
    const main = (await call(admin, "POST", "/timer/programs", { date, title: "Treino do dia", content: { blocks: [block("m", "Principal")] } })).data;
    await call(admin, "POST", `/timer/programs/${main.id}/publish`, { expectedRevision: 1 });
    const cls = (await call(admin, "POST", "/timer/classes/ensure", { slotId: grade.created[0].id, date })).data;
    const detail = async () => (await call(admin, "GET", `/timer/classes/${cls.id}`)).data;

    // Automático (padrão): sem vínculo, a aula usa o treino principal do dia.
    expect((await detail()).source).toBe("program");
    // Modo de vínculo: só valores válidos e só quem gerencia a grade.
    expect((await call(admin, "PUT", "/timer/settings/workout_link", "talvez")).status).toBe(400);
    expect((await call(asBruno, "PUT", "/timer/settings/workout_link", "manual")).status).toBe(403);
    expect((await call(admin, "PUT", "/timer/settings/workout_link", "manual")).status).toBe(200);
    // Manual: sem vínculo não há treino (a TV mostra "Aguardando o treino").
    expect((await detail()).content).toBeNull();

    // Outro coach não vincula; o coach da aula vincula.
    expect((await call(asCarla, "POST", `/timer/classes/${cls.id}/activate`, { programId: main.id, scope: "class" })).status).toBe(403);
    expect((await call(asBruno, "POST", `/timer/classes/${cls.id}/activate`, { programId: main.id, scope: "class" })).status).toBe(200);
    const linked = await detail();
    expect(linked.source).toBe("program");
    expect(linked.content.blocks[0].description).toBe("Principal");

    // Descrição do horário: padrão null; coach da aula edita; outro coach não; vazio volta ao padrão.
    expect(linked.class.label).toBeNull();
    expect((await call(asCarla, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: linked.class.revision, label: "Turma da Carla" })).status).toBe(403);
    const labeled = await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: linked.class.revision, label: "  Turma das 7h  " });
    expect(labeled.status).toBe(200);
    expect(labeled.data.label).toBe("Turma das 7h");
    const listed = (await call(admin, "GET", `/timer/classes?from=${date}&to=${date}`)).data.find((c: { id: string }) => c.id === cls.id);
    expect(listed.label).toBe("Turma das 7h");
    expect((await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: labeled.data.revision, label: "x".repeat(41) })).status).toBe(400);
    const reset = await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: labeled.data.revision, label: "   " });
    expect(reset.data.label).toBeNull();

    // Desvincular no modo manual: volta a ficar sem treino.
    expect((await call(asBruno, "POST", `/timer/classes/${cls.id}/activate`, { programId: null, scope: "class" })).status).toBe(200);
    expect((await detail()).content).toBeNull();
    // De volta ao automático: o treino principal reaparece.
    await call(admin, "PUT", "/timer/settings/workout_link", "auto");
    expect((await detail()).source).toBe("program");
  });
});

describe("Visualizar como aluno (29/12/2026)", () => {
  async function asPreview(actor: TimerActor, studentId: string, method: string, path: string, body?: unknown) {
    const request = new Request(`${ORIGIN}/api${path}`, {
      method,
      headers: { "content-type": "application/json", origin: ORIGIN, "x-zero3-student-preview": studentId },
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

  it("equipe vê o app do aluno escolhido só para leitura", async () => {
    const aluna = (await call(admin, "POST", "/timer/students", { displayName: "Lia Prévia", email: "lia.previa@example.invalid" })).data;
    const me = await asPreview(admin, aluna.id, "GET", "/timer/student/me");
    expect(me.status).toBe(200);
    expect(me.data.displayName ?? me.data.name ?? JSON.stringify(me.data)).toContain("Lia Prévia");
    expect((await asPreview(admin, aluna.id, "GET", "/timer/student/workouts")).status).toBe(200);
    // Nada é gravado em nome do aluno.
    const blocked = await asPreview(admin, aluna.id, "POST", "/timer/student/prs", { movement: "back-squat", kind: "load", value: 100000, date: "2026-12-29" });
    expect(blocked.status).toBe(403);
    expect(blocked.data.error).toMatch(/somente leitura/);
    expect((await call(admin, "GET", "/timer/students")).status).toBe(200);
    expect((await asPreview(admin, "aluno-inexistente", "GET", "/timer/student/me")).status).toBe(404);
  });
});

describe("Coach: horário da aula pelo painel de vínculo (29/12/2026)", () => {
  it("coach muda o horário só da própria aula e cria horário avulso só para ele", async () => {
    const { room, bruno, carla, asBruno, asCarla } = await setup("horario");
    const date = "2033-04-04";
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: bruno.id, title: "CrossFit", roomId: room.id, startDate: date, endDate: date, weekdays: [weekday], times: ["07:00"], durationMin: 60 })).data;
    const cls = (await call(admin, "POST", "/timer/classes/ensure", { slotId: grade.created[0].id, date })).data;
    // Outro coach não muda; o coach da aula muda só o horário (só esta data).
    expect((await call(asCarla, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: cls.revision, startTime: "07:30" })).status).toBe(403);
    const moved = await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: cls.revision, startTime: "07:30" });
    expect(moved.status).toBe(200);
    expect(moved.data.startTime).toBe("07:30");
    // Título/duração continuam com quem gerencia a grade.
    expect((await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: moved.data.revision, durationMin: 90 })).status).toBe(403);
    // Horário avulso: o coach cria só para ele (mesmo pedindo outro professor) e sem treino.
    const program = (await call(admin, "POST", "/timer/programs", { date, title: "Treino avulso", content: { blocks: [block("x", "Avulso")] } })).data;
    const created = await call(asBruno, "POST", "/timer/classes", { date, roomId: room.id, startTime: "19:15", durationMin: 60, title: "Aula", coachId: carla.id, programId: program.id });
    expect(created.status).toBe(201);
    expect(created.data.coachId).toBe(bruno.id);
    expect(created.data.programId).toBeNull();
    expect(created.data.slotId).toBeNull();
  });
});

describe("Coach: treino de outro dia (29/12/2026)", () => {
  it("coach põe na própria aula o treino publicado de outro dia; sem vínculo volta ao padrão do dia", async () => {
    const { room, bruno, asBruno } = await setup("outrodia");
    const date = "2033-05-02";
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    expect((await call(admin, "PUT", "/timer/settings/workout_link", "auto")).status).toBe(200);
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: bruno.id, title: "CrossFit", roomId: room.id, startDate: date, endDate: date, weekdays: [weekday], times: ["06:00"], durationMin: 60 })).data;
    const cls = (await call(admin, "POST", "/timer/classes/ensure", { slotId: grade.created[0].id, date })).data;
    const own = (await call(admin, "POST", "/timer/programs", { date, title: "Treino de segunda", content: { blocks: [block("a", "Do dia")] } })).data;
    await call(admin, "POST", `/timer/programs/${own.id}/publish`, { expectedRevision: 1 });
    const other = (await call(admin, "POST", "/timer/programs", { date: "2033-05-03", title: "Treino de terça", content: { blocks: [block("b", "Outro dia")] } })).data;
    await call(admin, "POST", `/timer/programs/${other.id}/publish`, { expectedRevision: 1 });
    const draft = (await call(admin, "POST", "/timer/programs", { date: "2033-04-28", title: "Rascunho antigo", content: { blocks: [block("c", "Rascunho")] } })).data;
    const detail = async () => (await call(admin, "GET", `/timer/classes/${cls.id}`)).data;

    expect((await detail()).content.blocks[0].description).toBe("Do dia");
    // Treino publicado de outro dia: permitido para o coach da aula.
    const linked = await call(asBruno, "POST", `/timer/classes/${cls.id}/activate`, { programId: other.id, scope: "class" });
    expect(linked.status).toBe(200);
    expect((await detail()).content.blocks[0].description).toBe("Outro dia");
    // Rascunho de outro dia continua só para quem vê rascunhos.
    expect((await call(asBruno, "POST", `/timer/classes/${cls.id}/activate`, { programId: draft.id, scope: "class" })).status).toBe(403);
    // A auditoria registra a data do treino escolhido.
    const audited = await env.DB.prepare("SELECT summary FROM timer_audit_log WHERE action = 'class.activate' AND summary LIKE ?").bind("%treino de 03/05%").first<{ summary: string }>();
    expect(audited?.summary).toContain("somente 06:00");
    // Tirar o vínculo volta ao treino padrão do dia.
    expect((await call(asBruno, "POST", `/timer/classes/${cls.id}/activate`, { programId: null, scope: "class" })).status).toBe(200);
    expect((await detail()).content.blocks[0].description).toBe("Do dia");
  });
});

describe("Coach: treino de aluno numa aula (29/12/2026)", () => {
  it("treino da biblioteca usado na aula aparece mesmo sem treino do dia; etapas próprias sem origem continuam escondidas", async () => {
    const { room, bruno, asBruno, asCarla } = await setup("aluno");
    const date = "2033-05-10";
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const grade = (await call(admin, "POST", "/timer/grade", { memberId: bruno.id, title: "CrossFit", roomId: room.id, startDate: date, endDate: date, weekdays: [weekday], times: ["06:00"], durationMin: 60 })).data;
    const cls = (await call(admin, "POST", "/timer/classes/ensure", { slotId: grade.created[0].id, date })).data;
    const tpl = (await call(admin, "POST", "/timer/templates", { name: "Treino A aluno", category: "Treino de aluno", description: "", content: { blocks: [block("a", "10 burpees")] }, favorite: false, kind: "workout" })).data;
    expect((await call(asBruno, "GET", `/timer/classes/${cls.id}`)).data.source).toBe("none");

    // Etapas próprias sem origem na biblioteca: sem treino do dia, não aparecem (regra antiga mantida).
    const own = await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: cls.revision, override: { blocks: [block("x", "rascunho")] } });
    expect(own.status).toBe(200);
    expect((await call(asBruno, "GET", `/timer/classes/${cls.id}`)).data.source).toBe("none");

    // Outro coach não mexe; o dono usa o treino de aluno (com origem) e ele aparece.
    expect((await call(asCarla, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: own.data.revision, override: { ...tpl.content, sources: [{ templateId: tpl.id, name: tpl.name, importedAt: "2033-05-01T00:00:00Z" }] } })).status).toBe(403);
    const used = await call(asBruno, "PATCH", `/timer/classes/${cls.id}`, { expectedRevision: own.data.revision, override: { ...tpl.content, sources: [{ templateId: tpl.id, name: tpl.name, importedAt: "2033-05-01T00:00:00Z" }] } });
    expect(used.status).toBe(200);
    const detail = (await call(asBruno, "GET", `/timer/classes/${cls.id}`)).data;
    expect(detail.source).toBe("override");
    expect(detail.content.blocks[0].description).toBe("10 burpees");
  });
});
