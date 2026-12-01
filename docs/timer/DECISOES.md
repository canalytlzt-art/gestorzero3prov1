# Registro de decisões (ADR) — Zero3 PRO Timer

Status: **A** = aprovada pelo usuário (todas aprovadas em 2026-11-30).

| # | Decisão | Motivo | Reversível? | Status |
|---|---|---|---|---|
| 01 | Timer só no Worker (Express/Postgres sem Timer) | DO/WebSocket só existem em Workers; evita duplicar backend | Sim | A |
| 02 | Uma sala inicial; modelo e DO já por sala | Pedido do usuário; custo marginal zero para várias | Sim | A |
| 03 | Papel de coach separado da allowlist | Coaches sem acesso a vendas/financeiro | Sim | A |
| 04 | TV fixa pareada + controle pelo celular do coach | Escolha do usuário; TV sem sessão administrativa | Sim | A |
| 05 | Grade semanal + ajustes por aula | Escolha do usuário | Sim | A |
| 06 | Motor puro em `lib/timer-engine` usado por DO, testes e demo | Precisão testável e uma única regra | Sim | A |
| 07 | Estado ao vivo em Durable Object SQLite com WebSocket Hibernation, sem alarms/tick | Plano Free suportado; hibernação reduz custo (doc oficial) | Sim | A |
| 08 | API do Timer tipada com Zod compartilhado (fora do OpenAPI/Orval) | Protocolo WS e REST compartilham schemas do motor; Orval pode ser adicionado depois | Sim | A |
| 09 | Perfis do Timer em `timer_members` por e-mail verificado Clerk | Sem segunda autenticação; admin continua na allowlist | Sim | A |
| 10 | Token da TV em cookie HttpOnly SameSite=Strict (hash no D1), código de 6 caracteres de uso único | Evita token em URL/JS; revogável | Sim | A |
| 11 | DO declarado só em `wrangler.test.jsonc`; produção responde 503 nas rotas ao vivo | Não modificar produção nesta etapa | Sim | A |
| 12 | Nova identidade: tokens `--z3-*` + recoloração determinística dos módulos legados (`scripts/design/recolor-legacy-palette.mjs`) | 2.290 cores fixas em 40 arquivos; troca só de literais, sem lógica | Sim (git) | A |
| 13 | Logo atual mantida como provisória (arquivo original intocado) | `zero3-pro-store` inacessível sem login | Sim | A |
| 14 | Prévia local por backend de demonstração (`VITE_ZERO3_DEMO=1`), excluído do build de produção | Clerk real e D1 remoto indisponíveis/proibidos | Sim | A |
| 15 | Sons sintetizados originais (Web Audio), TV como dispositivo principal de áudio | Licença e eco/duplicação | Sim | A |
| 16 | Spotify fora do escopo; `MusicProvider` abstrato | Política do Spotify proíbe uso comercial e "now playing" público | Sim | A |
| 17 | Ajustes de ambiente Windows: `tsx` declarado no app; overrides deixam de excluir binários win32-x64 | Sem isso testes/build não rodam no Windows; Linux inalterado | Sim | A |
| 18 | `expectSegment` em avançar/retornar etapa | Evita pular o WOD quando o toque chega após o fim da preparação | Sim | A |
| 19 | Fuso fixo UTC−03:00 para agendamento de divulgação | Brasil sem horário de verão desde 2019 | Sim | A |
| 21 | Logos oficiais (PNG recortado sem alteração) via `BrandLogo`; paleta do arquivo oficial #04BEDF/#8455EA | Fidelidade à marca; EPS sem conversor local | Sim | P |
| 22 | Roxo como cor de seleção/foco; ciano para operação e cronômetro; cabeçalhos e TV em grafite sólido, sem gradientes | Hierarquia pedida na V1.2 | Sim | P |
| 23 | Planejamento: `classDurationMin` (60), `plannedSec`, `warnBeforeSec`, transição `confirm`, `clock.hold` (adiar) — campos aditivos com padrões para dados antigos | Duração total, horários previstos e intervenção do coach | Sim | P |
| 24 | Categorias personalizadas em `timer_settings.categories`, editáveis por Head Coach | Não limitar às categorias fixas | Sim | P |
| 20 | Limite no pareamento público: 20 códigos pendentes no total, 5 por origem (hash do IP) | Rota sem login não pode encher o D1 nem facilitar varredura de códigos | Sim | P |
