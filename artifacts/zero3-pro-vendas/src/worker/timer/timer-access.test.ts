import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCookie, normalizePairingCode, pairingCode, parseCookies, randomToken, resolveTimerActor, sha256Hex } from "./access";
import type { WorkerEnv } from "../types";

describe("perfis do Timer por Clerk User ID", () => {
  for (const role of ["head_coach", "coach"] as const) {
    it(`resolve ${role} pelo vínculo ativo, mesmo sem e-mail`, async () => {
      const env = {
        ZERO3_ALLOWED_USER_IDS: "",
        ZERO3_TIMER_MEMBER_IDS: JSON.stringify({ user_demo: "prof-1" }),
        DB: { prepare(sql: string) {
          // V1.5: primeiro procura o vínculo aprovado pelo Clerk (aqui inexistente).
          if (/clerk_instance = \? AND clerk_user_id = \?/.test(sql)) return { bind: () => ({ first: async () => null }) };
          assert.match(sql, /WHERE id = \? AND active = 1 AND access_status = 'active'/);
          return { bind(id: string) {
            assert.equal(id, "prof-1");
            return { first: async () => ({ id, display_name: "Coach Teste", role }) };
          } };
        } },
      } as unknown as WorkerEnv;
      const actor = await resolveTimerActor(env, { userId: "user_demo", email: null, authorized: false });
      assert.equal(actor?.role, role);
      assert.equal(actor?.memberId, "prof-1");
      assert.equal(await resolveTimerActor(env, { userId: "user_outro", email: "coach@example.test", authorized: false }), null);
    });
  }
});

describe("timer access helpers", () => {
  it("cookies do dispositivo são HttpOnly, SameSite=Strict e restritos a /api/timer", () => {
    const cookie = buildCookie("z3_device", "abc", new Request("https://app.example/api/timer/pairing/status"), 60);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Path=\/api\/timer/);
    assert.match(cookie, /Secure/);
    const local = buildCookie("z3_device", "abc", new Request("http://localhost:8787/api/timer/x"), 60);
    assert.doesNotMatch(local, /Secure/);
  });

  it("lê cookies sem confundir nomes", () => {
    assert.deepEqual(parseCookies("a=1; z3_device=tok%20en; __session=x"), { a: "1", z3_device: "tok en", __session: "x" });
    assert.deepEqual(parseCookies(null), {});
  });

  it("códigos de pareamento não usam caracteres ambíguos e são validados", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = pairingCode();
      assert.match(code, /^[2-9A-HJKMNP-Z]{6}$/);
      assert.equal(normalizePairingCode(code.toLowerCase()), code);
    }
    assert.equal(normalizePairingCode("ABC10O"), null);
    // Hífens/espaços são ignorados; o que importa são 6 caracteres válidos.
    assert.equal(normalizePairingCode("abc-def"), "ABCDEF");
    assert.equal(normalizePairingCode("abc-de"), null);
    assert.equal(normalizePairingCode(123), null);
  });

  it("token e hash têm formato esperado", async () => {
    const token = randomToken();
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.match(await sha256Hex(token), /^[a-f0-9]{64}$/);
    assert.notEqual(await sha256Hex(token), token);
  });
});
