import assert from "node:assert/strict";
import test from "node:test";
import { sessionToken, sessionTokenCandidates } from "./auth";

test("prefers the Clerk session cookie over an Authorization bearer token", () => {
  const request = new Request("https://zero3.example/api/access-status", {
    headers: {
      cookie: "__session=clerk-session",
      authorization: "Bearer unrelated-bearer",
    },
  });

  assert.equal(sessionToken(request), "clerk-session");
});

test("prefers the legacy Clerk session cookie over a bearer token", () => {
  const request = new Request("https://zero3.example/api/access-status", {
    headers: {
      cookie: "__session_legacy=legacy-session",
      authorization: "Bearer unrelated-bearer",
    },
  });

  assert.equal(sessionToken(request), "legacy-session");
});

test("uses the bearer token when no Clerk session cookie is present", () => {
  const request = new Request("https://zero3.example/api/access-status", {
    headers: { authorization: "Bearer native-client-token" },
  });

  assert.equal(sessionToken(request), "native-client-token");
});

test("lists every Clerk session candidate: suffixed cookies first, then __session, legacy and bearer", () => {
  const request = new Request("https://zero3.example/api/access-status", {
    headers: {
      cookie: "a=1; __session=plain-1; __session_AbC123xy=suffixed; __session=plain-2; __session_legacy=legacy; __client_uat=9",
      authorization: "Bearer bearer-token",
    },
  });
  assert.deepEqual(sessionTokenCandidates(request), ["suffixed", "plain-1", "plain-2", "legacy", "bearer-token"]);
});

test("returns null when neither a Clerk cookie nor bearer token exists", () => {
  const request = new Request("https://zero3.example/api/access-status");

  assert.equal(sessionToken(request), null);
});
