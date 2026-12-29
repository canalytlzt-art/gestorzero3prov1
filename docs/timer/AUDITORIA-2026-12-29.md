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
| Migrations | numeração `0001`–`0024` | sem número repetido; só aditivas |
| Segredos | busca por chaves no repositório e arquivos `.env`/SQLite versionados | nada encontrado (só o valor fictício do teste) |

## Corrigido nesta auditoria
1. **Rolagem lateral no celular** em Visão geral, Calendário, Gestão de treinos, Gestão de professores, Área do profissional e Gestor → Gráficos. Causa: grades sem `min-width: 0` (tabelas e gráficos esticavam a coluna) e o seletor de abas com 5 opções. Correção só de layout: `[&>*]:min-w-0` nas grades e rolagem interna no seletor de abas (`.z3-segmented`). Nenhum cálculo do Gestor mudou.
2. **Treino de aluno numa aula sem treino do dia** não aparecia (as etapas próprias da aula só valiam com treino publicado). Agora, etapas que vieram da biblioteca (com origem registrada) aparecem mesmo sem treino do dia; etapas soltas continuam escondidas, e rascunhos continuam fora da TV. Teste no Worker cobre os dois casos.
3. **Troca de horário na TV** bloqueava aula com etapas próprias como se estivesse "sem treino". Corrigido.

## Recomendações (não feitas: dependem de decisão)
- **Senha padrão do aluno (`1234567890`)**: é prática e foi pedida, mas é previsível. Recomendo trocar no primeiro acesso ou gerar uma senha por aluno.
- **Testar em aparelho real**: TV da sala (Wi-Fi do box, modo retrato e paisagem) e celulares dos coaches. Os testes foram em navegador simulando os tamanhos.
- **Horários antigos sem grupo**: aparecem cada um como uma recorrência própria. Se quiser, dá para juntar manualmente recriando pela "Gerenciar grade".
- **Produção**: nada foi publicado em `zero3-gestor`. Antes de levar, rodar as migrations `0009`–`0024` no D1 de produção com autorização específica e conferir backup.
- **Sourcemaps**: os avisos do build vêm dos componentes de UI da base (`tooltip`, `select`, `label`); não afetam o app.
