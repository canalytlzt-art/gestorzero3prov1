import type { WorkerEnv } from "./types";

// Wrangler defines this constant only in the test build.
declare const ZERO3_REQUIRE_USER_ID: boolean;

export function usesClerkUserIds(env: WorkerEnv): boolean {
  return (typeof ZERO3_REQUIRE_USER_ID !== "undefined" && ZERO3_REQUIRE_USER_ID)
    || env.ZERO3_ALLOWED_USER_IDS !== undefined;
}
