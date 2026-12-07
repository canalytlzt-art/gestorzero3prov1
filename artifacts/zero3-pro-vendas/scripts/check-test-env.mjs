#!/usr/bin/env node
/**
 * Trava de isolamento do ambiente de TESTE (Worker gestorzero3prov1).
 * Roda antes do build e do deploy de teste e para tudo se algo apontar para a produção.
 *
 *   node scripts/check-test-env.mjs build    -> valida wrangler.test.jsonc + variáveis VITE_* do build
 *   node scripts/check-test-env.mjs deploy   -> valida só wrangler.test.jsonc (o deploy não recompila)
 *
 * Não lê nem imprime segredos: só confere prefixos e formatos.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");

// Identificadores da PRODUÇÃO que o teste nunca pode usar.
const PROD_WORKER = "zero3-gestor";
const PROD_D1_ID = "e2cf36df-1146-48bc-8975-19d2400410cd";
const PROD_D1_NAME = "zero3-pro-gestao-db";
const PLACEHOLDER_D1_ID = "00000000-0000-4000-8000-000000000001";

const mode = process.argv[2] ?? "build";
const errors = [];

const stripJsonc = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"\\])\/\/.*$/gm, "$1")
    .replace(/,(\s*[}\]])/g, "$1");

let cfg;
try {
  cfg = JSON.parse(stripJsonc(readFileSync(resolve(app, "wrangler.test.jsonc"), "utf8")));
} catch (err) {
  console.error(`[check-test-env] wrangler.test.jsonc ilegível: ${err.message}`);
  process.exit(1);
}

if (!cfg.name || cfg.name === PROD_WORKER) errors.push(`Worker de teste inválido: "${cfg.name}" (produção é "${PROD_WORKER}").`);
const db = (cfg.d1_databases ?? []).find((d) => d.binding === "DB");
if (!db) errors.push("Binding D1 \"DB\" ausente em wrangler.test.jsonc.");
else {
  if (db.database_id === PROD_D1_ID || db.database_name === PROD_D1_NAME) errors.push("wrangler.test.jsonc aponta para o D1 de PRODUÇÃO.");
  if (!db.database_id || db.database_id === PLACEHOLDER_D1_ID) errors.push("database_id do D1 de teste ainda é o placeholder.");
}
const doBinding = cfg.durable_objects?.bindings?.find((b) => b.name === "TIMER_ROOM" && b.class_name === "TimerRoom");
if (!doBinding) errors.push("Durable Object TIMER_ROOM → TimerRoom ausente.");
if (!(cfg.migrations ?? []).some((m) => (m.new_sqlite_classes ?? []).includes("TimerRoom"))) errors.push("Migração do Durable Object (new_sqlite_classes: TimerRoom) ausente.");
if (cfg.routes || cfg.route) errors.push("O ambiente de teste não pode ter rotas/domínio próprio (só workers.dev).");
if (cfg.keep_vars !== true) errors.push("wrangler.test.jsonc precisa de \"keep_vars\": true (o deploy não pode apagar as variáveis do painel).");
if (cfg.vars && Object.keys(cfg.vars).length) errors.push("Não declare \"vars\" em wrangler.test.jsonc: variáveis ficam só no painel da Cloudflare.");

if (mode === "build") {
  const pk = process.env.VITE_CLERK_PUBLISHABLE_KEY ?? "";
  const proxy = process.env.VITE_CLERK_PROXY_URL ?? "";
  if (!pk) errors.push("VITE_CLERK_PUBLISHABLE_KEY não definida (use a chave pk_test_ da instância Development do Clerk).");
  else if (!pk.startsWith("pk_test_")) errors.push("VITE_CLERK_PUBLISHABLE_KEY precisa ser de DESENVOLVIMENTO (pk_test_…); chaves pk_live_ são da produção.");
  if (!proxy) errors.push("VITE_CLERK_PROXY_URL não definida.");
  else {
    let url;
    try {
      url = new URL(proxy);
    } catch {
      errors.push(`VITE_CLERK_PROXY_URL inválida: "${proxy}".`);
    }
    if (url) {
      if (url.protocol !== "https:") errors.push("VITE_CLERK_PROXY_URL precisa ser https.");
      if (!url.hostname.endsWith(".workers.dev") || !url.hostname.startsWith(`${cfg.name}.`)) errors.push(`VITE_CLERK_PROXY_URL deve ser https://${cfg.name}.<subdominio>.workers.dev/api/__clerk.`);
      if (url.pathname.replace(/\/$/, "") !== "/api/__clerk") errors.push("VITE_CLERK_PROXY_URL deve terminar em /api/__clerk.");
    }
  }
  if (process.env.VITE_ZERO3_DEMO) errors.push("VITE_ZERO3_DEMO não pode estar definido no build publicado.");
}

if (errors.length) {
  console.error("[check-test-env] Ambiente de teste NÃO isolado:\n - " + errors.join("\n - "));
  process.exit(1);
}
console.log(`[check-test-env] ok (${mode}): Worker "${cfg.name}", D1 "${db.database_name}" (${db.database_id}), Durable Object TIMER_ROOM.`);
