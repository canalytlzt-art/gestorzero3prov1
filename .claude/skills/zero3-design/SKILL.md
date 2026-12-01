---
name: zero3-design
description: Use ao criar ou alterar qualquer interface do Gestor Zero3 PRO ou do Timer (cores, tipografia, componentes, modo TV, responsividade, contraste, acessibilidade). Define a identidade visual oficial e os tokens a usar.
---

# Design System Zero3 PRO

Fonte: `artifacts/zero3-pro-vendas/src/styles/zero3-tokens.css` e `docs/timer/DESIGN_SYSTEM.md`.

## Paleta
Ciano `#09BCD6` (destaque/preenchimento) · Branco · Grafite `#15171D` · Roxo complementar `#8050E5` (secundário) · neutros frios.
Roxo + verde-limão **não** são mais o padrão.

## Regras
- Use tokens `var(--z3-*)` e classes `z3-btn`, `z3-surface`, `z3-chip`, `z3-input`, `z3-digits`, `z3-eyebrow`. Não introduza novos hex fixos.
- Texto sobre ciano = grafite (nunca branco). Texto ciano em fundo claro = `--z3-cyan-ink`.
- Cor nunca é o único sinal: fases do cronômetro sempre com rótulo (`PhaseBadge`).
- Alvos de toque ≥ 44 px (Central de Comando: 52–64 px). Ações destrutivas com `ConfirmButton`.
- Temas: claro (padrão), `data-z3-theme="dark"`, `data-z3-theme="contrast"` (alto contraste).
- Modo TV: 16:9, tamanhos em `vh/vw`, dígitos `--z3-font-digits` com `tabular-nums`, sem menus do Gestor, animações discretas e `prefers-reduced-motion`.
- **Logo:** usar somente o arquivo existente (`public/logo.svg`) sem redesenhar, recolorir ou deformar. A versão oficial nova está pendente (marcada `data-logo-status="provisoria"`).

## Verificação visual
Prévia `node scripts/dev/timer-demo.mjs`; conferir 1440×900, 1920×1080 (TV), 390×844 (celular) e tablet; sem rolagem horizontal; contraste AA (texto grande na TV ≥ 7:1).
