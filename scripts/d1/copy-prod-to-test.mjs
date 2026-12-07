#!/usr/bin/env node
/**
 * Cópia SEGURA dos dados do Gestor (D1 oficial) para o D1 de TESTE.
 *
 * O script não acessa nenhum banco: só lê um export SQL já baixado (somente leitura na produção)
 * e gera um arquivo de importação filtrado e ordenado para o banco de teste.
 *
 *   node scripts/d1/copy-prod-to-test.mjs prepare <export-producao.sql> <saida-import.sql>
 *   node scripts/d1/copy-prod-to-test.mjs checks  <saida-checks.sql>
 *
 * Regras:
 * - Só copia as tabelas do Gestor (migrações 0001–0008). Tabelas internas (d1_migrations, sqlite_*,
 *   _cf_*) e a tabela transitória idempotency_keys ficam de fora. O Timer começa vazio no teste.
 * - Recusa export com CREATE TABLE/ALTER/DROP (o esquema vem das migrações do teste) ou com tabelas desconhecidas.
 * - INSERT simples, sem OR REPLACE/IGNORE: uma linha duplicada derruba a importação em vez de mesclar.
 *   Por isso a importação só é feita com o banco de teste SEM dados do Gestor (pré-checagem incluída).
 * - Ordem respeita as chaves estrangeiras.
 * - Arquivos com dados reais ficam em .local/ (ignorado pelo Git) e devem ser apagados depois.
 */
import { readFileSync, writeFileSync } from "node:fs";

// Ordem de importação (pais antes de filhos).
const TABLES = [
  "occupancy_modalities",
  "products",
  "sales",
  "sales_refunds",
  "sales_goals",
  "sales_history",
  "sales_import_batches",
  "sales_pending_drafts",
  "occupancy_aggregator_adjustments",
  "occupancy_records",
  "occupancy_history",
  "active_contracts_monthly",
  "occupancy_monthly_goals",
];
const SKIPPED = new Set(["d1_migrations", "idempotency_keys", "sqlite_sequence"]);

const [, , command, input, output] = process.argv;

const tableOf = (stmt) => {
  const m = /^INSERT\s+INTO\s+["`\[]?([A-Za-z0-9_]+)["`\]]?/i.exec(stmt);
  return m ? m[1] : null;
};

/** Divide o SQL em instruções, respeitando strings com ';' e aspas escapadas (''). */
function splitStatements(sql) {
  const out = [];
  let cur = "";
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    cur += ch;
    if (ch === "'") {
      if (inStr && sql[i + 1] === "'") {
        cur += sql[++i];
        continue;
      }
      inStr = !inStr;
    } else if (ch === ";" && !inStr) {
      const s = cur.trim();
      if (s && s !== ";") out.push(s);
      cur = "";
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function prepare() {
  if (!input || !output) throw new Error("uso: prepare <export.sql> <saida.sql>");
  const statements = splitStatements(readFileSync(input, "utf8"));
  const byTable = new Map(TABLES.map((t) => [t, []]));
  const skipped = new Map();
  const problems = [];
  for (const stmt of statements) {
    const head = stmt.replace(/^(--[^\n]*\n|\s)+/, "");
    if (!head) continue;
    if (/^(PRAGMA|BEGIN|COMMIT)\b/i.test(head)) continue;
    if (/^(CREATE|ALTER|DROP)\b/i.test(head)) {
      if (/^CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?["`]?(_cf_|sqlite_)/i.test(head)) continue;
      problems.push(`instrução de esquema no export (use --no-schema): ${head.slice(0, 60)}…`);
      continue;
    }
    const table = tableOf(head);
    if (!table) {
      problems.push(`instrução não reconhecida: ${head.slice(0, 60)}…`);
      continue;
    }
    if (SKIPPED.has(table) || table.startsWith("_cf_") || table.startsWith("sqlite_")) {
      skipped.set(table, (skipped.get(table) ?? 0) + 1);
      continue;
    }
    if (!byTable.has(table)) {
      problems.push(`tabela desconhecida no export: ${table} (atualize a lista após nova migração)`);
      continue;
    }
    if (/^INSERT\s+OR\s+/i.test(head)) problems.push(`INSERT com OR (mescla silenciosa) em ${table}`);
    byTable.get(table).push(head.endsWith(";") ? head : `${head};`);
  }
  if (problems.length) {
    console.error("[copy-prod-to-test] Export recusado:\n - " + problems.join("\n - "));
    process.exit(1);
  }
  const lines = [
    "-- Gerado por scripts/d1/copy-prod-to-test.mjs — DADOS REAIS: não versionar, apagar após importar.",
    "-- Destino: SOMENTE o D1 de teste zero3-pro-gestao-db-teste, com as migrações 0001–0011 aplicadas e sem dados do Gestor.",
    "PRAGMA defer_foreign_keys = true;",
  ];
  for (const t of TABLES) lines.push(`-- ${t}: ${byTable.get(t).length} linha(s)`, ...byTable.get(t));
  writeFileSync(output, lines.join("\n") + "\n");
  console.log("[copy-prod-to-test] Arquivo de importação gerado:", output);
  console.table(TABLES.map((t) => ({ tabela: t, linhas: byTable.get(t).length })));
  if (skipped.size) console.log("Ignoradas (internas/transitórias):", Object.fromEntries(skipped));
}

function checks() {
  if (!input) throw new Error("uso: checks <saida.sql>");
  const sql = [
    "-- Validação pós-importação (somente leitura).",
    ...TABLES.map((t) => `SELECT '${t}' AS tabela, COUNT(*) AS linhas FROM ${t};`),
    "-- Chaves estrangeiras quebradas (deve voltar vazio):",
    "PRAGMA foreign_key_check;",
    "-- Órfãos explícitos (todos devem ser 0):",
    "SELECT 'estorno sem venda' AS checagem, COUNT(*) AS n FROM sales_refunds r LEFT JOIN sales s ON s.id = r.sale_id WHERE s.id IS NULL;",
    "SELECT 'venda com produto inexistente' AS checagem, COUNT(*) AS n FROM sales s LEFT JOIN products p ON p.id = s.product_id WHERE s.product_id IS NOT NULL AND p.id IS NULL;",
    "SELECT 'checkin com modalidade inexistente' AS checagem, COUNT(*) AS n FROM occupancy_records o LEFT JOIN occupancy_modalities m ON m.id = o.modality_id WHERE m.id IS NULL;",
    "-- O Timer começa vazio no teste:",
    "SELECT 'timer_classes' AS tabela, COUNT(*) AS linhas FROM timer_class_instances;",
  ];
  writeFileSync(input, sql.join("\n") + "\n");
  console.log("[copy-prod-to-test] Consultas de validação geradas:", input);
}

if (command === "prepare") prepare();
else if (command === "checks") checks();
else {
  console.error("uso: node scripts/d1/copy-prod-to-test.mjs prepare <export.sql> <saida.sql> | checks <saida.sql>");
  process.exit(2);
}
