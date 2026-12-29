# Auditoria geral — 29/12/2026

Escopo: Gestor (vendas, clientes, ocupação, scoreboard, gráficos), Timer (calendário, treinos, professores, coach, TV, configurações), Treino dos alunos (Área do profissional, app do aluno, TV do aluno) e Worker de teste. Tudo com dados fictícios locais; produção (`zero3-gestor`) não foi tocada.

## O que foi verificado
| Área | Como | Resultado |
|---|---|---|
| Tipos | `pnpm run typecheck` (todos os pacotes) | sem erros |
| Regras e motor | suíte Node (Gestor + motor do Timer) | ver CLAUDE.md (0 falhas, 1 pulado: integração A+B+C) |
| Servidor | Workers locais (D1 + Durable Object) | todos passando |
| Build | Vite produção | ok (avisos antigos de sourcemap dos componentes de UI) |
| Telas | 18 rotas do Timer/aluno/TV e 5 do Gestor em 375 px e 1280 px | sem erro no console |
| Permissões | rotas conferidas no servidor (`can()`), menu e guarda de rota | coerentes; coach comum fora da Área do profissional |
| Migrations | numeração `0001`–`0025` | sem número repetido; só aditivas |
| Segredos | busca por chaves no repositório e arquivos `.env`/SQLite versionados | nada encontrado (só o valor fictício do teste) |

## Corrigido nesta auditoria
1. **Rolagem lateral no celular** em Visão geral, Calendário, Gestão de treinos, Gestão de professores, Área do profissional e Gestor → Gráficos. Causa: grades sem `min-width: 0` (tabelas e gráficos esticavam a coluna) e o seletor de abas com 5 opções. Correção só de layout: `[&>*]:min-w-0` nas grades e rolagem interna no seletor de abas (`.z3-segmented`). Nenhum cálculo do Gestor mudou.
2. **Treino de aluno numa aula sem treino do dia** não aparecia (as etapas próprias da aula só valiam com treino publicado). Agora, etapas que vieram da biblioteca (com origem registrada) aparecem mesmo sem treino do dia; etapas soltas continuam escondidas, e rascunhos continuam fora da TV. Teste no Worker cobre os dois casos.
3. **Troca de horário na TV** bloqueava aula com etapas próprias como se estivesse "sem treino". Corrigido.

4. **PDF do Gestor saía como "print" da tela no celular** (Scoreboard, Gráficos, Check-in, Painel completo). Agora o PDF é uma ficha própria montada com os mesmos números das tabelas da tela (`src/lib/pdf-report.ts` + `collectDashboardReport` em `dashboard-pdf-tools.tsx`): capa preta com a logo, período, filtros, resumo em indicadores (os mesmos cartões do topo de cada tela), gráficos de barras desenhados com os dados, tabelas com subtotais e numeração de páginas. Na impressão só a ficha sai (o app inteiro fica escondido), então é igual no celular e no computador.
5. **Senha padrão do aluno (`1234567890`)**: agora é provisória. Ao criar o acesso, o aluno fica marcado (`must_change_password`, migration 0025, aditiva) e o app pede uma senha nova antes de mostrar os treinos (`POST /api/timer/student/password`, direto no Clerk; recusa a senha padrão e senhas curtas; a senha nunca vai para o D1). A prévia da equipe não pede a troca. Teste no Worker cobre o fluxo.
6. **PDF baixado direto (rodada final, 29/12/2026):** a impressão do celular colocava margens brancas e o endereço/data do navegador em volta da ficha. Agora o app monta cada página A4 com tamanho fixo (capa preta até as bordas, faixa no topo e no rodapé com "Página X de Y", fechamento escuro no fim) e baixa o arquivo (`src/components/pdf-report-export.ts`, jsPDF + html2canvas-pro carregados só ao gerar). Tabelas grandes quebram por linhas com cabeçalho repetido e total só no fim; tabelas de até 14 linhas não quebram. Se o navegador não suportar, cai para a impressão da ficha.
7. **Ícone da tela inicial do iPhone com pontinhos claros:** o ícone era um círculo com cantos transparentes e o iOS preenche esses cantos sozinho. Agora `apple-touch-icon.png` é um quadrado preto inteiro, sem transparência, só com o símbolo 03 PRO (o iOS arredonda os cantos). Quem já tinha o atalho precisa remover e adicionar de novo para o iPhone buscar o ícone novo.
8. **Textos do PDF:** o diálogo dizia que o arquivo saía pela impressão; agora informa que o PDF é baixado direto.

## Rodada final (29/12/2026, madrugada)
Tipos sem erro; Node 335 aprovações, 0 falhas, 1 pulado; Workers 67/67; build ok. Telas do Timer (10 do menu) e do Gestor (Lançamentos, Scoreboard, Gráficos, Check-in, Clientes) em 390 px e 1280 px: sem erro no console e sem rolagem lateral.

## Recomendações (não feitas: dependem de decisão)
- **Testar em aparelho real**: TV da sala (Wi-Fi do box, modo retrato e paisagem) e celulares dos coaches. Os testes foram em navegador simulando os tamanhos.
- **Horários antigos sem grupo**: aparecem cada um como uma recorrência própria. Se quiser, dá para juntar manualmente recriando pela "Gerenciar grade".
- **Produção**: nada foi publicado em `zero3-gestor`. O site principal está na versão de 03/11/2026 e precisa, nesta ordem: backup do D1, migrations `0009`–`0025`, Durable Object `TIMER_ROOM` no `wrangler.jsonc`, `ZERO3_TIMER_MEMBER_IDS` e publicação. Passo a passo em `docs/cloudflare/PUBLICACAO-PRODUCAO-2026-12-29.md`.
- **TV**: conferida em 1920×1080 (etapa atual, aviso, relógio de Brasília, trilha de etapas e progresso sem texto cortado). Falta só o teste no aparelho da sala.
- **Sourcemaps**: os avisos do build vêm dos componentes de UI da base (`tooltip`, `select`, `label`); não afetam o app.
