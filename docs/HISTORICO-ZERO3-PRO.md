# Zero3 PRO Gestor: histórico central

Reunido em 28/12/2026 a partir do git (todas as branches), das conversas do Claude Code e das notas do Orca.
Este arquivo resume o projeto; os detalhes de cada entrega estão nos relatórios de `docs/`.

## Onde está cada coisa
| O quê | Onde |
|---|---|
| Pasta oficial no computador | `Desktop\Zero3 PRO\Zero3 Gestor PRO\` (veja o `LEIA-ME.md` da pasta) |
| Código (este repositório) | `Zero3 Gestor PRO\zero3-gestor\`, branch `feat/zero3-timer` |
| Repositório de teste (GitHub) | `canalytlzt-art/gestorzero3prov1`: o remote `teste` neste clone e o `origin` nos clones do Orca |
| Repositório de produção (GitHub) | `canalytlzt-art/zero3-gestor`, branch `main`: só leitura; o push está bloqueado neste clone |
| Site de teste | https://gestorzero3prov1.canalytlzt.workers.dev (Worker `gestorzero3prov1`, D1 `zero3-pro-gestao-db-teste`) |
| Produção | Worker `zero3-gestor` (outro repositório). **Nada do Timer foi publicado em produção.** |
| Backup completo | `Zero3 Gestor PRO\backups\2026-12-28\gestorzero3prov1-todas-as-branches.bundle` (todas as branches, de teste e de produção) |
| Arquivo do Orca (scripts, logs, índice das tarefas) | `Zero3 Gestor PRO\backups\2026-12-28\orca\` |
| Cópias de trabalho do Orca | `C:\Users\USER\orca\projects\gestorzero3prov1` e `C:\Users\USER\orca\workspaces\gestorzero3prov1\*` |

**Publicação:** um push em `feat/zero3-timer` publica sozinho no site de teste (Workers Builds) e aplica as migrations no D1 de teste. As outras branches não mudam o site.

## Linha do tempo
| Data | Entrega |
|---|---|
| 30/11 | **Timer V1**: motor, Worker + Durable Object, interface, TV e identidade nova |
| 01/12 | **V1.2 Professional**: logos oficiais e planejamento da aula. Prévia local completa com dados fictícios. **V1.4**: integração operacional, Biblioteca, professores e avisos |
| 07/12 | **V1.5**: operação do Coach, calendário e cronômetro rápido. **Ambiente de teste isolado** na Cloudflare (Worker e D1 próprios, Clerk Development, cópia segura do Gestor para o D1 de teste). Acesso por Clerk User ID (`ZERO3_ALLOWED_USER_IDS`); coach e head coach por vínculo aprovado |
| 08/12 | **Cadastro pelo Clerk com aprovação**; sala como categoria; montagem do treino por etapas; **TV em duas colunas**; "só Iniciar dispara o tempo"; AMRAP de 10:00 exibido corretamente |
| 08/12 | **V1.6**: EMOM em sequência, Tabata e For Time; presença por ocorrência, ocupação e observações; **briefing diário em PDF**; campanhas de imagem e YouTube na TV |
| 08/12 | **Nova abertura pública** do Gestor e resumo do mês na home |
| 08/12 | **Avisos da TV com Gabriel e Guilherme**: motor, rotas, flag, painel e overlay. **Tela da TV por link fixo de sala** (sem código, revogável). **Bonecos animados** (entram rolando, acenam, apontam, sentam no aviso, comemoram) |
| 23/12 | Trabalho no Orca, em 5 branches (ver abaixo): mascote **03 "Corte ciano"** (14 poses animadas, nas metas, no check-in, no Scoreboard e no cabeçalho da TV); **TV sem sobreposição** a 1920×1080 e em retrato; laboratório de layout da TV; teste de sincronização Coach×PC×TV; **exportação XLSX sem Python**; idioma, metadados e ícones da marca; AUDITORIA-1 |
| 28/12 | **Alunos e app do aluno** (cadastro por e-mail, grupos, treino do dia, calendário, "Não fez" no Gestor); mascote nas metas e sempre na TV; **PDFs em retrato com diálogo de opções**; mês do Scoreboard lembrado por 3 h; **identidade do Drive** (avatar azul-roxo como ícone, logo primário); **treino em modo tablet** com comentários por etapa e **biblioteca de vídeos**. Ver `docs/AUDITORIA-2026-12-28.md` |
| 28/12 (noite) | **Auditoria geral** (`docs/AUDITORIA-GERAL-2026-12-28.md`): TV compatível com navegadores de TV antigos, conexão vigiada com plano B por HTTP, autorrecuperação 24 h e entrada leve da TV; calendário do aluno com cores; réplicas e sobras removidas; lista completa de pedidos e decisões pendentes |

## Branches e situação (28/12/2026)
| Branch | Situação |
|---|---|
| `feat/zero3-timer` | Principal. É o que está no site de teste. **Em 28/12 recebeu a integração de 23/12** (merge sem conflitos; todos os testes passaram) |
| `canalytlzt-art/integracao-operacao-20261223` | Junta todo o trabalho de 23/12 (27 commits, inclui as 4 abaixo). Enviada ao GitHub e juntada à `feat/zero3-timer` em 28/12 |
| `canalytlzt-art/feat-mascote-previa-local`, `feat-portable-xlsx-export`, `feat-timer-avatares-corte`, `feat-timer-tv-1080` | Partes da integração, enviadas ao GitHub em 28/12 |
| `canalytlzt-art/chore-prepare-cloudflare-push`, `docs-inventario-identidade-visual`, `feat-timer-integracao-mascote` | Sem trabalho próprio (iguais à `feat/zero3-timer`) |

## Pendências e decisões em aberto
**Lista atual e completa: `docs/AUDITORIA-GERAL-2026-12-28.md` (seções 3 a 6).** Os itens abaixo são o registro anterior.

1. **Integração de 23/12:** juntada em 28/12 e publicada no teste. Conferir na TV real o mascote 03 no cabeçalho e o layout 1080. Numa tela 4:3, o aviso com avatares cobre parte da lista de etapas enquanto aparece (6 s).
2. **Avisos com avatares:** estão publicados no teste, mas o módulo está **desligado** (Administrativo → Avisos institucionais e TV → ativar).
3. **TV por link:** falta testar numa TV real e com a sala Bela Vista no site de teste.
4. **Produção:** nada do Timer foi publicado. Publicar exige autorização separada, inclusive a de imagem e marca dos avatares.
5. **Auditoria de 28/12** (`docs/AUDITORIA-2026-12-28.md`): fonte Montserrat aplicada; falta o pattern em SVG, links reais dos vídeos, alunos reais no teste e conferência com login.
6. Nota do Orca (23/12): a criação visual dos bonecos passou para o ChatGPT (espaço "Zero3 PRO Gestor ChatGPT").

## Relatórios detalhados
`docs/timer/` (arquitetura, regras, decisões, testes, design system, deploy de teste) · `docs/timer/avatares/RELATORIO.md` · `docs/timer/tv-link/RELATORIO.md` · na branch de integração: `docs/operacao/AUDITORIA-1` e os relatórios do mascote e da Tarefa A.
