import { env as rawEnv } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routeError } from "../http";
import type { WorkerEnv } from "../types";
import type { TimerActor } from "./access";
import { routeTimer } from "./routes";

/** Acesso do aluno (29/12/2026): login criado pela equipe no Clerk (API simulada; nada remoto). */
const baseEnv = rawEnv as unknown as WorkerEnv;
const ORIGIN = "https://zero3.test";
const admin: TimerActor = { role: "admin", userId: "user_admin", email: "worker-test@example.invalid", name: "Admin", memberId: null, roomId: null, deviceId: null };

async function call<T = any>(env: WorkerEnv, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const request = new Request(`${ORIGIN}/api${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let response: Response;
  try {
    response = await routeTimer(request, env, admin, new URL(request.url).pathname.slice(4));
  } catch (error) {
    response = routeError(error, request);
  }
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

afterEach(() => vi.restoreAllMocks());

describe("Acesso do aluno criado pela equipe", () => {
  it("cria o login com a senha padrão, vincula o aluno e depois só troca a senha", async () => {
    const env = { ...baseEnv, CLERK_SECRET_KEY: "sk_test_fixture_local" } as WorkerEnv;
    const aluno = (await call(env, "POST", "/timer/students", { displayName: "Rafa Acesso Silva", email: "rafa.acesso@example.invalid" })).data;
    const calls: Array<{ method: string; url: string; body: any }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (method === "GET") return new Response("[]", { status: 200 });
      if (method === "POST") return new Response(JSON.stringify({ id: "user_aluno_fixture" }), { status: 200 });
      return new Response(JSON.stringify({ id: "user_aluno_fixture" }), { status: 200 });
    });
    const created = await call(env, "POST", `/timer/students/${aluno.id}/access`, { password: "1234567890" });
    expect(created.status).toBe(200);
    expect(created.data).toMatchObject({ created: true, login: "rafa.acesso@example.invalid" });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("https://api.clerk.com/v1/users");
    expect(post.body).toMatchObject({ email_address: ["rafa.acesso@example.invalid"], password: "1234567890", skip_password_checks: true, first_name: "Rafa", last_name: "Acesso Silva" });
    const listed = (await call(env, "GET", "/timer/students")).data.find((s: { id: string }) => s.id === aluno.id);
    expect(listed.linked).toBe(true);
    // Senha nunca vai para a auditoria.
    const { results = [] } = await env.DB.prepare("SELECT summary, after_json FROM timer_audit_log WHERE action = 'student.access'").all<{ summary: string; after_json: string | null }>();
    expect(results.length).toBe(1);
    expect(JSON.stringify(results)).not.toContain("1234567890");
    // Já vinculado: troca a senha (PATCH), não cria outro login.
    calls.length = 0;
    const again = await call(env, "POST", `/timer/students/${aluno.id}/access`, { password: "novaSenha99" });
    expect(again.data.created).toBe(false);
    expect(calls.map((c) => c.method)).toEqual(["PATCH"]);
    expect(calls[0].url).toBe("https://api.clerk.com/v1/users/user_aluno_fixture");
    // Senha curta é recusada antes de chamar o Clerk.
    expect((await call(env, "POST", `/timer/students/${aluno.id}/access`, { password: "123" })).status).toBe(400);
  });

  it("mostra o erro do Clerk e avisa quando o ambiente não tem a chave", async () => {
    const env = { ...baseEnv, CLERK_SECRET_KEY: "sk_test_fixture_local" } as WorkerEnv;
    const aluno = (await call(env, "POST", "/timer/students", { displayName: "Bia Erro", email: "bia.erro@example.invalid" })).data;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) =>
      (init?.method ?? "GET") === "GET"
        ? new Response("[]", { status: 200 })
        : new Response(JSON.stringify({ errors: [{ message: "x", long_message: "Password authentication is disabled." }] }), { status: 422 }));
    const failed = await call(env, "POST", `/timer/students/${aluno.id}/access`, { password: "1234567890" });
    expect(failed.status).toBe(422);
    expect(failed.data.error).toBe("Password authentication is disabled.");
    const noKey = await call({ ...baseEnv, CLERK_SECRET_KEY: undefined } as WorkerEnv, "POST", `/timer/students/${aluno.id}/access`, { password: "1234567890" });
    expect(noKey.status).toBe(503);
  });
});
