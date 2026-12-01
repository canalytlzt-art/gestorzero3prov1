#!/usr/bin/env node
/**
 * Prévia LOCAL do Zero3 PRO Timer (modo demonstração).
 * - Sem Clerk, sem Worker, sem D1: dados fictícios no localStorage do navegador.
 * - Abra http://127.0.0.1:5173/demo/timer (gestor) e http://127.0.0.1:5173/demo/tv (TV) em abas separadas.
 * Uso: node scripts/dev/timer-demo.mjs [porta]
 */
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const app = resolve(root, "artifacts/zero3-pro-vendas");
const port = process.argv[2] ?? "5173";
const vite = resolve(app, "node_modules/vite/bin/vite.js");

const child = spawn(process.execPath, [vite, "--config", "vite.config.ts", "--host", "127.0.0.1", "--port", port, "--strictPort"], {
  cwd: app,
  stdio: "inherit",
  env: { ...process.env, PORT: port, BASE_PATH: "/", VITE_ZERO3_DEMO: "1", NODE_ENV: "development" },
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
