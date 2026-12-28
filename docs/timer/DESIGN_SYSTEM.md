# Design System Zero3 PRO (2026)

Tokens: `artifacts/zero3-pro-vendas/src/styles/zero3-tokens.css` (importado em `index.css`).

| Token | Valor | Uso |
|---|---|---|
| `--z3-cyan` | **#04BEDF** (oficial, medido na logo) | destaque, preenchimento de ação primária (texto grafite) |
| `--z3-cyan-ink` | #056F83 | texto ciano sobre fundo claro (≈5.7:1) |
| `--z3-graphite` | #15171D | texto principal, botões escuros, fundo da TV |
| `--z3-purple` | **#8455EA** (oficial) | seleção: navegação ativa, abas, foco, chips, filtros, toggles, Skill/Técnica, descanso |
| `--z3-bg`/`--z3-surface` | #F3F5F8 / #FFFFFF | superfícies frias; cabeçalhos e TV em grafite sólido |
| Fases | prep amarelo, trabalho ciano, descanso roxo, pausa laranja, fim verde | sempre com rótulo |

Tipografia: **Montserrat** (fonte da marca, títulos e texto, desde 28/12/2026) e Barlow Condensed (dígitos do cronômetro, `tabular-nums`, legíveis de longe na TV). A Neutra Display Titling da pasta oficial não é usada no app (fonte comercial, sem licença web confirmada).
Componentes: `z3-btn` (primary/dark/ghost/danger, ≥44 px), `z3-surface`, `z3-chip`, `z3-input`, `z3-eyebrow`, `z3-digits`; React: `PhaseBadge`, `ConnectionPill`, `ConfirmButton`, `EmptyState`, `TvStage`.
Temas: claro, `data-z3-theme="dark"`, `data-z3-theme="contrast"`. `prefers-reduced-motion` respeitado.

## Migração do Gestor
- Script determinístico `scripts/design/recolor-legacy-palette.mjs` reescreveu **somente literais de cor** (1.983 + 140 ocorrências em 14 arquivos): roxos → ciano/teal (escurecidos para manter contraste com texto branco), lima → roxo complementar, neutros quentes → grafite frio, brancos bege → branco frio. Vermelhos de erro intactos. Nenhuma lógica alterada; `src/lib` não tinha cores.
- Pendências: migrar os literais legados para `var(--z3-*)` aos poucos; validação visual dos módulos legados com login real (a prévia não renderiza telas que exigem Clerk/API).

## Logo oficial (V1.2)
- `public/brand/zero3pro-logo-azul-roxo.png` (fundos claros) e `public/brand/zero3pro-logo-branco-azul.png` (fundos escuros), recortados dos PNGs oficiais (Adobe Illustrator, 2026-11-25) por `scripts/design/crop-logo.mjs` — só remove margem transparente, sem reamostrar/recolorir.
- Uso exclusivo via `BrandLogo` (`src/components/brand-logo.tsx`): Gestor (cabeçalho grafite, landing, login, PDFs), TV (cabeçalho, espera, finalização, pareamento), Central de Comando e demonstração.
- `public/logo.svg` (identidade antiga) não é mais usado. O EPS oficial não foi convertido (sem Ghostscript/Inkscape locais).

## V1.4
- **Menu principal:** grupos expansíveis Gestor e Timer (`MainNav`); item ativo em roxo (`z3-nav-dark[aria-current]`). Submenu de Configurações em abas `z3-tab`.
- **Selos de treino:** Principal (ciano suave) · Alternativo (roxo suave) · Ativado (`z3-chip[data-selected]`) · status de publicação (`StatusChip`).
- **Ficha do treino:** diálogo estilo tablet, cabeçalho grafite, conteúdo em `--z3-bg`.
- **Avisos na TV:** `NoticeOverlay` (tela cheia, faixa inferior, painel lateral, modal) com animações `z3-notice-*` e alternativa para `prefers-reduced-motion`.
