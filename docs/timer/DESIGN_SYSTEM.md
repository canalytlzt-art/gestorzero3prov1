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

## V7 da TV e repaginação (28/12/2026)
- **Fonte e cores do app:** Montserrat em todo o app; Barlow Condensed só nos números pequenos. Azul #04BEDF e roxo #8455EA; os tons antigos (#1a717e, #825ad7 e vizinhos) viraram os tokens `--z3-cyan-ink`, `--z3-purple*` e `--z3-cyan-line/soft` (`styles/zero3-tokens.css`). As telas usam a textura `.app-shell`/`.z3-textured` (brilho azul e roxo e grade de pontos) e o cabeçalho `.z3-brand-header` (linha em gradiente azul→roxo).
- **Gráficos:** paletas validadas com o validador da skill `dataviz`. Origens: casa #00849c, TotalPass #04bedf, Gympass #8455ea, ClassPass #f47230. Receita: vendas #049ab5, estornos #ec4647, líquido #008a17, meta #8455ea.
- **Cor de fundo da TV (V7):** muda do azul para o roxo conforme o tempo da ETAPA (`stepColorProgress` no motor).
  - No EMOM conta o bloco inteiro, sem voltar ao azul a cada rodada. No For Time conta o decorrido sobre o cap; sem cap, o fundo fica neutro.
  - A pausa congela a cor. Concluída ou aguardando o coach, fica na cor final. Etapa sem tempo, ou sem aula, fica neutra (grafite).
  - Escolha por sala no painel Coach ("Cor da TV": termina no roxo, termina no azul ou sempre cinza), em `display.colorFlow`. Alto contraste ignora a cor.
  - A troca é suave (1,2 s, sem piscar); com movimento reduzido, a cor muda sem animação.
- **Grafismo 03:** `public/brand/zero3-03-grafismo.svg`, branco a 8%, no fundo geral, **centralizado** e em tamanho médio (46% da largura em 16:9, no máximo 56% da altura; 78% da largura em retrato). Serve também de fundo das telas de espera. O painel do cronômetro fica levemente translúcido (75%) para o 03 aparecer por trás; cartões de carga continuam opacos.
- **Cronômetro em anel:** o anel roxo mostra o que falta do round ou intervalo (lilás no descanso, âmbar na pausa e nos 10 s finais).
  - Números em Montserrat ExtraBold tabular.
  - Título "ROUND 05/08 · EMOM", legenda "Tempo do round" e, embaixo, "Etapa mm:ss" com o tempo que falta da etapa.
  - O modo relógio continua sem anel.
- **Sequência de cargas:** campo opcional na etapa ("50% x2, 60% x2…", `loadSequence`, até 30 rodadas).
  - A TV mostra a grade de cartões, com a rodada atual em ciano e as anteriores apagadas.
  - Em retrato, mostra só a fileira da rodada atual.
  - Laboratório: `/demo/tv-lab?estado=cargas&rodada=5`, com `fim=1` e `cor=roxo|azul|cinza`.
