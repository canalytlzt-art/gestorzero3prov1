#!/usr/bin/env node
/**
 * Hook PreToolUse do Claude Code — proteção do Gestor Zero3 PRO.
 * Bloqueia (exit 2) operações que afetam produção ou o repositório remoto sem pedido explícito.
 * Recebe o JSON do hook via stdin: { tool_name, tool_input }.
 */
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let input;
  try {
    // Remove BOM (PowerShell 5.1 adiciona ao redirecionar texto) antes de interpretar.
    input = JSON.parse(raw.replace(/^﻿/, "").trim() || "{}");
  } catch {
    process.exit(0);
  }
  const tool = input.tool_name ?? "";
  const ti = input.tool_input ?? {};
  const block = (reason) => {
    process.stderr.write(`[zero3-guard] Bloqueado: ${reason}\nPeça autorização explícita ao usuário e execute manualmente se for o caso.\n`);
    process.exit(2);
  };

  if (/^(Bash|PowerShell)$/.test(tool)) {
    const cmd = String(ti.command ?? "");
    const c = cmd.toLowerCase();
    if (/\bwrangler\b[^\n]*\bdeploy\b/.test(c) && !/--dry-run/.test(c)) block("wrangler deploy (publicação). Use apenas --dry-run nesta fase.");
    if (/\bwrangler\b[^\n]*\bversions\s+(upload|deploy)\b/.test(c)) block("upload/deploy de versões do Worker.");
    if (/\bwrangler\b[^\n]*\bd1\b[^\n]*--remote\b/.test(c)) block("comando D1 remoto (--remote).");
    if (/\bwrangler\b[^\n]*\bsecret\b/.test(c)) block("alteração de secrets do Worker.");
    if (/\bwrangler\b[^\n]*\bdelete\b/.test(c)) block("exclusão de recursos Cloudflare.");
    if (/\bgit\b[^\n]*\bpush\b/.test(c)) block("git push.");
    if (/\bgit\b[^\n]*\bmerge\b/.test(c)) block("git merge.");
    if (/\bgit\b[^\n]*\b(checkout|switch)\b\s+(-[a-z]+\s+)*main\b/.test(c)) block("troca para a branch main (trabalho somente em feat/zero3-timer).");
    if (/\bgit\b[^\n]*\breset\b[^\n]*--hard\b/.test(c) || /\bgit\b[^\n]*\bclean\b[^\n]*-[a-z]*f/.test(c)) block("comando git destrutivo.");
    if (/\bgit\b[^\n]*\bbranch\b[^\n]*\s-(d|D)\b/.test(c)) block("exclusão de branch.");
  }

  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    const file = String(ti.file_path ?? ti.notebook_path ?? "").replace(/\\/g, "/");
    if (/\/wrangler\.jsonc$/.test(file)) block("edição do wrangler.jsonc de PRODUÇÃO (use wrangler.test.jsonc).");
    if (/\/\.replit$/.test(file)) block("edição do .replit.");
    if (/\/\.dev\.vars$|\/\.env(\.|$)/.test(file)) block("edição de arquivos de credenciais (.env/.dev.vars).");
  }

  if (tool === "Read") {
    const file = String(ti.file_path ?? "").replace(/\\/g, "/");
    if (/\/\.dev\.vars$|\/\.env(\.[a-z]+)?$/.test(file) && !/\.example$/.test(file)) block("leitura de arquivo de credenciais.");
  }
  process.exit(0);
});
