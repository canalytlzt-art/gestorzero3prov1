# Auditoria — 28/12/2026

Escopo: retomada dos processos interrompidos, identidade visual da pasta oficial do Drive e levantamento do que ainda falta (informação, decisão ou acesso) para encaixar no Zero3 PRO.

## 1. Processos interrompidos (todos retomados e publicados no teste)
| Pedido | Situação | Commit |
|---|---|---|
| Alunos: cadastro por e-mail, grupos, envio de treino, app do aluno, calendário, "Não fez" no Gestor | Feito | 501a35a |
| Metas com mascote, mascote sempre visível na TV | Feito | 37f2d2f |
| PDFs em retrato, marca mais presente, diálogo de opções (nomes, só valores, grupos e %, período 1/3/6 meses) | Feito | 37f2d2f |
| Mês do Scoreboard lembrado por conta (volta ao mês atual 3 h depois da última troca) | Feito | 37f2d2f |
| Identidade da pasta do Drive (avatar azul-roxo, logo primário) | Feito | 9aef163 |
| Treino em modo tablet, comentários gerais e por etapa (etiqueta azul) | Feito | f64c8e4 |
| Biblioteca de vídeos (SNATCH → link), link roxo-claro, vídeo por cima com Voltar | Feito | f64c8e4 |

Testes: workers 50/50; node 271 aprovados, 0 falhas, 1 pulado (integração A+B+C, como antes); typecheck limpo.

## 2. Identidade visual (pasta "Final" do Drive)
- Paleta medida pixel a pixel nos PNGs oficiais: **azul #04BEDF** e **roxo #8455EA**, as mesmas dos tokens do app (`src/styles/zero3-tokens.css`). Nenhuma troca de cor foi necessária.
- A paleta antiga do brandbook (nov/2024) **não é usada**, por decisão do responsável: a marca segue azul e roxo.
- Aplicado: favicons e ícone Apple a partir do **avatar ícone azul-roxo**; **logo primário** (ZERO3 com PRO abaixo) no login, cadastro, carregamento, tela do Clerk, pareamento e fim de treino na TV; selo do avatar disponível (`BrandAvatar`).
- Originais baixados (só PNG azul/roxo) em `Zero3 Gestor PRO\backups\drive-identidade-2026\`. Scripts reprodutíveis: `scripts/design/crop-logo.mjs` e `resize-icon.mjs` (sem recolorir).

## 3. O que falta (precisa de informação, decisão ou acesso do responsável)
| # | Item | Por quê | O que é preciso |
|---|---|---|---|
| 1 | **Fontes da marca** | A pasta Fontes traz **Montserrat** (gratuita) e **Neutra Display Titling** (comercial). O app usa Manrope, DM Sans e Barlow Condensed | Decidir se o app passa a usar Montserrat (posso trocar). Para a Neutra, confirmar a licença de uso web |
| 2 | **Pattern "army-background"** | Só existe em `.ai` e `.pdf` (vetor), sem PNG ou SVG | Pedir ao designer uma exportação em SVG ou PNG, se quiser o pattern nos fundos |
| 3 | **Links reais dos vídeos** | A biblioteca do teste tem só exemplos | Os coaches cadastram na aba Alunos → Vídeos |
| 4 | **Alunos reais no teste** | Dados reais só com aprovação específica | Autorizar a lista (nome e e-mail) ou cadastrar direto no site de teste |
| 5 | **Conferência visual com login** | Home, Scoreboard, PDFs e app do aluno no site de teste exigem login no Clerk, que não posso fazer | Entrar e conferir. O app do aluno precisa de uma conta com e-mail **verificado** cadastrado como aluno |
| 6 | **Segredo do webhook do Clerk** | O cadastro pendente funciona pela primeira sessão; o webhook depende do segredo | Configurar o segredo no Worker de teste (pedido explícito) |
| 7 | **Retenção de dados** | Proposta ainda sem aprovação (programações 12 meses, sessões 90 dias) | Aprovar ou ajustar |
| 8 | **Produção** | Nada do Timer foi publicado no `zero3-gestor` | Autorização separada, incluindo direito de imagem e marca dos avatares |
| 9 | **Música na TV** | Uso público em academia exige ECAD; Spotify não serve para uso comercial | Definir o provedor licenciado (fora do escopo atual) |

## 4. Limitações conhecidas (candidatas a próxima etapa)
- Comentários não podem ser editados nem apagados (sem moderação); há limite de 300 por treino e 500 caracteres.
- O aluno só marca o treino no próprio dia; depois fica "Não fez" (regra pedida).
- Vídeos: YouTube (inclusive Shorts) e Vimeo abrem dentro do app; outros links abrem no navegador.
- Sem notificações para o aluno (decisão: nada de "flood").
