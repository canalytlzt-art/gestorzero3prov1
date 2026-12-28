# B — XLSX e identidade do Gestor | 23/12/2026

Branch `canalytlzt-art/feat-portable-xlsx-export`, base `f98cb1b`. Validação local em Windows com Node 26.15.0 e pnpm 10.26.1.

## Alterações

- `b8f6ce9 test(xlsx): valide ZIP e Open XML no Node sem Python` — `pnpm-lock.yaml`, `artifacts/zero3-pro-vendas/package.json` e `src/lib/xlsx-openxml-test-utils.ts` do app. Apenas o verificador de testes chamava Python. O leitor usa adm-zip, CRC32 do Node e @xmldom/xmldom, independentes do SheetJS usado na exportação. Confere todas as entradas, relações, nomes e ordem das abas, células, textos compartilhados, inline e diretos, e rejeita fórmulas. Os casos de teste originais ficaram intactos.
- `2802901 fix(gestor): alinhe idioma, metadados e ícones à marca Zero3 PRO` — no app, `index.html`, `public/favicon.svg` e `public/favicon-{16,32,48,180,192,512}.png`. Recorte do O ciano de `public/brand/zero3pro-logo-azul-roxo.png`, com vetorização para SVG. Idioma pt-BR, título Zero3 PRO Gestor, descrição e cartões sociais consistentes. Removido o pedido de Inter. As pré-conexões atendem às famílias em src/index.css.

## Verificado

| Verificação | Base informada | Resultado |
| --- | --- | --- |
| npm run test | 258 passaram, 4 falharam, 1 pulado | 262 passaram, 0 falharam, 1 pulado |
| sales-workbook e occupancy-report | 4 falhas | 9/9 |
| tsx --test nos sete arquivos do motor e timer-access | 108/108 | 108/108 |
| vitest run --config vitest.config.ts | 44/44 | 44/44 |
| pnpm run typecheck e npm run build do app | — | Ambos concluídos |

Instalação offline com lockfile congelado confirmada após baixar as dependências. O teste já pulado trata das seis planilhas originais de importação. Na primeira execução do Worker, a persistência das rotas em D1 local excedeu 5 s. As repetições com dois processos e com a configuração padrão passaram sem alterar limites. Houve aviso de retorno numérico no Worker. O build levou 12,57 s, com avisos de sourcemaps em tooltip, select e label e pacotes acima de 500 kB.

### Prévia com dados fictícios

Chrome headless em perfil temporário, `node scripts/dev/timer-demo.mjs 5237`, SQLite em memória. Downloads pelos botões da interface em / e /ocupacao. Reabertura com SheetJS e validação independente do OOXML, sem fórmulas.

| Arquivo | Abas | Células | Amostra |
| --- | --- | ---: | --- |
| vendas.xlsx | Lançamentos, Resumo por plano | 549 | Cliente Demo 164, Diária Drop-in, R$ 60 em 23/12/2026 |
| ocupacao.xlsx | Lançamentos, Resumo modalidade-mês, Comparação por horário | 1495 | CrossFit, 22/12/2026 às 18h, 13/18 e 72,222222% |

Evidências locais temporárias em `C:\Users\USER\AppData\Local\Temp\kelp-tools\` — vendas.png, ocupacao.png e os dois XLSX da tabela. O navegador confirmou título, idioma e decodificação do SVG. Em /tv com fragmento inválido, o script limpou o fragmento e manteve no-referrer e noindex, nofollow. Revisão de src/main.tsx, src/App.tsx e referências de metadados não encontrou dependência de Clerk ou roteamento nas tags editadas. A inicialização da TV, a raiz React e o script de entrada ficaram intactos.

## Limites e pendências

Prévia com autenticação simulada. Sem verificação de Clerk real, Cloudflare remoto, TV física ou Excel desktop. A causa do timeout inicial permanece indeterminada. Nenhuma alteração de produção ou de regras de negócio.
