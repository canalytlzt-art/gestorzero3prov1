# Design System Zero3 PRO (2026)

Tokens: `artifacts/zero3-pro-vendas/src/styles/zero3-tokens.css` (importado em `index.css`).

| Token | Valor | Uso |
|---|---|---|
| `--z3-cyan` | #09BCD6 | destaque, preenchimento de ação primária (texto grafite) |
| `--z3-cyan-ink` | #066F80 | texto ciano sobre fundo claro (≈5.9:1) |
| `--z3-graphite` | #15171D | texto principal, botões escuros, fundo da TV |
| `--z3-purple` | #8050E5 | complementar: descanso, RX/Scaled, gráficos |
| `--z3-bg`/`--z3-surface` | #F4F6F9 / #FFFFFF | superfícies frias |
| Fases | prep amarelo, trabalho ciano, descanso roxo, pausa laranja, fim verde | sempre com rótulo |

Tipografia: Manrope (títulos), DM Sans (texto), Barlow Condensed (dígitos do cronômetro, `tabular-nums`).
Componentes: `z3-btn` (primary/dark/ghost/danger, ≥44 px), `z3-surface`, `z3-chip`, `z3-input`, `z3-eyebrow`, `z3-digits`; React: `PhaseBadge`, `ConnectionPill`, `ConfirmButton`, `EmptyState`, `TvStage`.
Temas: claro, `data-z3-theme="dark"`, `data-z3-theme="contrast"`. `prefers-reduced-motion` respeitado.

## Migração do Gestor
- Script determinístico `scripts/design/recolor-legacy-palette.mjs` reescreveu **somente literais de cor** (1.983 + 140 ocorrências em 14 arquivos): roxos → ciano/teal (escurecidos para manter contraste com texto branco), lima → roxo complementar, neutros quentes → grafite frio, brancos bege → branco frio. Vermelhos de erro intactos. Nenhuma lógica alterada; `src/lib` não tinha cores.
- Pendências: migrar os literais legados para `var(--z3-*)` aos poucos; validação visual dos módulos legados com login real (a prévia não renderiza telas que exigem Clerk/API).

## Logo
Arquivo original `public/logo.svg` mantido sem alterações (cores antigas embutidas). O repositório `zero3-pro-store` (pasta `public/brand`) não estava acessível sem autenticação. **Pendente: arquivo oficial da nova logo.** Usos marcados com `data-logo-status="provisoria"`.
