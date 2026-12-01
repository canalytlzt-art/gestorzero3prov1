#!/usr/bin/env node
/**
 * Migração visual Zero3 PRO (roxo/lima → ciano/grafite/roxo complementar).
 *
 * Reescreve SOMENTE literais de cor (#rrggbb e triplets HSL de tokens) — nunca lógica.
 * Regras determinísticas (ver docs/timer/DESIGN_SYSTEM.md):
 *  - neutros (saturação < 22%)            → neutros frios grafite (matiz 222°), mesma luminosidade;
 *  - roxos da marca (matiz 235°–305°)      → ciano/teal da marca (matiz 188°); tons médios/escuros
 *                                            escurecidos para manter contraste AA com texto branco;
 *  - lima/verdes (matiz 55°–115°)          → roxo complementar (matiz 259°, #8050E5);
 *  - demais (vermelhos de erro, laranjas)  → inalterados.
 *
 * Uso: node scripts/design/recolor-legacy-palette.mjs [--write] <arquivos...>
 * Sem --write apenas relata o que mudaria.
 */
import { readFileSync, writeFileSync } from "node:fs";

const write = process.argv.includes("--write");
/** Passo 2 (isolado): apenas brancos/beges quentes de fundo → branco frio. Não reaplica o passo 1. */
const warmWhitesOnly = process.argv.includes("--warm-whites");
const files = process.argv.slice(2).filter((arg) => arg !== "--write" && arg !== "--warm-whites");

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s, l };
}

function hslToHex({ h, s, l }) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function mapWarmWhite({ h, s, l }) {
  if (l >= 0.9 && h >= 15 && h <= 65 && s > 0) return { h: 220, s: Math.min(s, 0.25), l };
  return null;
}

export function mapHsl(hsl) {
  if (warmWhitesOnly) return mapWarmWhite(hsl);
  const { h, s, l } = hsl;
  if (s < 0.22) {
    // Neutros quentes/arroxeados → grafite frio.
    return { h: 222, s: Math.min(s, 0.1), l };
  }
  if (h >= 235 && h <= 305) {
    // Roxo da marca → ciano/teal. Tons claros (fundos) preservam a luminosidade.
    if (l >= 0.8) return { h: 188, s: clamp(s * 1.1, 0.35, 0.75), l };
    const l2 = clamp(0.2 + ((l - 0.2) / 0.6) * 0.18, 0.18, 0.38);
    return { h: 188, s: clamp(s * 1.6, 0.6, 0.92), l: l2 };
  }
  if (h >= 55 && h <= 115) {
    // Lima → roxo complementar.
    return { h: 259, s: clamp(s, 0.55, 0.78), l: clamp(l, 0.25, 0.97) };
  }
  return null;
}

let total = 0;
for (const file of files) {
  const source = readFileSync(file, "utf8");
  let count = 0;
  let next = source.replace(/#[0-9a-fA-F]{6}\b/g, (hex) => {
    const mapped = mapHsl(hexToHsl(hex));
    if (!mapped) return hex;
    const out = hslToHex(mapped);
    if (out.toLowerCase() === hex.toLowerCase()) return hex;
    count += 1;
    return hex === hex.toUpperCase() ? out.toUpperCase() : out;
  });
  // Triplets HSL de tokens CSS: "--x: 263 46% 48%;"
  if (file.endsWith(".css")) {
    next = next.replace(/(--[a-z0-9-]+:\s*)(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)% (\d+(?:\.\d+)?)%/g, (all, prefix, h, s, l) => {
      const mapped = mapHsl({ h: Number(h), s: Number(s) / 100, l: Number(l) / 100 });
      if (!mapped) return all;
      count += 1;
      return `${prefix}${Math.round(mapped.h)} ${Math.round(mapped.s * 100)}% ${Math.round(mapped.l * 100)}%`;
    });
  }
  total += count;
  if (count) console.log(`${write ? "updated" : "would update"} ${count.toString().padStart(4)}  ${file}`);
  if (write && next !== source) writeFileSync(file, next);
}
console.log(`${write ? "Total alterado" : "Total previsto"}: ${total}`);
