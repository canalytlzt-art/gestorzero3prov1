import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCookie, normalizePairingCode, pairingCode, parseCookies, randomToken, sha256Hex } from "./access";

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
