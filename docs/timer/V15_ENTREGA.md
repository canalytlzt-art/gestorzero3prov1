# Zero3 PRO Timer — V1.5: entrega

Branch `feat/zero3-timer`, alterações locais **não commitadas**. Nada foi aplicado em produção (sem migração remota, deploy, push ou merge).

## 1. O que mudou, por área

**Calendário**
- Dia vermelho-claro com o selo «Aula sem treino» quando há aulas válidas e nenhum treino padrão publicado. Um opcional sozinho não resolve, e um dia sem aulas fica neutro.
- O painel do dia mostra o aviso com o atalho "Criar treino" (ou "Abrir treino padrão" se ele ainda for rascunho).
- Programação do dia com os rótulos «Padrão» e «Opcional». Ações:
  - criar ou "Adicionar opcional";
  - "Copiar": nunca sobrescreve; se o destino já tem padrão, a cópia entra como Opcional e o aviso diz isso;
  - "Definir como principal";
  - "Remover", com confirmação; remover o padrão não promove outro treino.
- "Horários do dia":
  - adicionar horário avulso só nesta data;
  - ⚙ por horário: escolher entre "Só neste dia" e "Grade: deste dia em diante / toda a recorrência"; o alcance aparece antes de confirmar;
  - "Excluir só neste dia" é separado de "Excluir da grade".
- "Vincular a todas as aulas do dia" preserva as exceções deliberadas.

**Gestão de Treino**
- Descrição por etapa: Curta ou Completa (várias linhas). A versão Completa aparece inteira para o coach e é ajustada na TV (até 2 colunas, sem cobrir o cronômetro).
- A preparação passa a se chamar "Largada" (padrão 10 s, ajustável por etapa). Descanso não tem largada automática.
- "Informações ao profissional", gerais e por etapa: texto, links (inclusive vídeo) e imagens/prints comprimidos no navegador. Nunca vão para a TV.
- "Editar etapas" abre preenchido. Ao salvar aparece **«Salvar para quais horários?»**:
  - o horário aberto vem marcado e os outros horários da data são opcionais, com a sala indicada;
  - aulas no ar, realizadas, canceladas ou de outro professor (para o coach) ficam bloqueadas.
- O horário alterado mostra «Alterado pelo profissional [nome]», com o usuário autenticado.
- Continuam como estavam: "Definir como principal", "Salvar como modelo" e "Vincular treino" (que copia sem alterar o modelo).

**Professores**
- Grade recorrente: "Encerrar" virou **"Excluir"**, e foi adicionado "Editar" (a partir da próxima ocorrência, com o alcance visível).
- Próximas aulas: "Excluir só neste dia" é separado de "Excluir da grade".
- "Encerrar aula" ao vivo e "Férias e substituições" não mudaram.

**Painel do Coach (Central de Comando)**
- Seletor de sala, lembrado no aparelho.
- Três abas: **Aulas do dia**, **Cronômetro Rápido** e **Observações de aula**.
- Pré-seleção: a aula pedida, a que está no ar, a atual ou a próxima. Selecionar não carrega nada.
- Controle da TV da sala:
  - mostra o que está no ar (ou "Tela Livre") e todos os horários do dia;
  - lista o padrão e os opcionais, com "Ativar só nesta aula" e "Voltar ao padrão";
  - "Carregar [hora] na TV" (com confirmação se for substituir uma sessão no ar);
  - "Carregar próximo horário" e "Voltar à Tela Livre";
  - "Editar etapas".
- Ao vivo:
  - nome, tipo e tempo da etapa;
  - relógio geral (contínuo, referência de 60:00);
  - Iniciar, Pausar, Continuar, Editar tempo, **Voltar etapa** e **Avançar etapa** (com memória de etapa);
  - o quadro final é mantido até o coach agir;
  - descrição completa e informações ao profissional da etapa atual, com imagens;
  - "Encerrar aula" e "Tela Livre".
- Avisos: aviso cadastrado ou aviso rápido com "Exibir na TV", só nesta sala e sem mexer no cronômetro.
- Observações: autor e data/hora; outros professores complementam.
- Registro de auditoria da aula (automático) mostrado à parte.

**TV**
- Fora do horário de aula fica em **Tela Livre**; o treino do próximo horário não é puxado para a tela.
- Aviso rápido do coach aparece em faixa, com prioridade.
- Descrição completa ajustada à tela.

**Cronômetro Rápido**
- Menu simples: Contagem simples, AMRAP, For Time, EMOM, Rounds, "Só 60 minutos" e "Configurar etapas" (mesmo planejador da Gestão de Treino).
- Com aula no ar: o coach é avisado, a aula é pausada e guardada no ponto exato.
- Ao terminar: "Retomar a aula daqui" (volta pausada) ou "Tela Livre". O próximo horário nunca é iniciado sozinho.

**Servidor**
- Rotas novas:
  - `POST /timer/classes/apply-override`;
  - `GET/POST /timer/classes/:id/notes`;
  - `GET /timer/audit?classId=|date=`.
- Permissões checadas no servidor:
  - editar etapas: `class.edit_any` ou a própria aula com `class.edit_own`;
  - observações: `session.control` ou `class.edit_own`; a TV não tem acesso;
  - auditoria do dia: `class.assign`;
  - auditoria por aula: `session.control` ou `class.assign`.
- Auditoria automática: troca de etapas, edição e cancelamento de aula, alteração e exclusão na grade, ativação de treino, aviso na TV, edição e ajuste ao vivo, Cronômetro Rápido, retomar e descartar aula guardada.
- **Correção de vazamento:** `/timer/display/today` usava o treino do dia sem filtrar dados privados quando a aula ainda não existia. Agora usa só o padrão publicado, em versão pública.
- Limite de anexos: 413 `timer_attachments_too_large`.

## 2. Arquivos

- **Novos**
  - `scripts/d1/migrations/0011_timer_v15_coach_ops.sql`
  - `src/features/timer/components/{edit-steps,quick-timer-panel,staff-info}.tsx`
  - `src/features/timer/live/use-coach-room.ts`
  - `src/worker/timer/timer-v15.workers.test.ts`
  - este documento
- **Alterados**
  - `lib/timer-engine/src/{model,timeline,clock,room,engine.test}.ts`
  - `src/worker/timer/{store,routes,room-do}.ts`
  - `src/features/timer/backend/{types,http-backend,demo-backend,demo-seed}.ts`
  - `src/features/timer/components/{block-editor,notice-overlay,tv-stage}.tsx`
  - `src/features/timer/pages/{calendar,class-page,command-center,professors,program-editor,quick-timer,tv-page}.tsx`
  - `src/styles/zero3-tokens.css`
  - `docs/timer/DECISOES.md`

Gestor, Lançamentos, Scoreboard, gráficos, Suporte, Configurações e Férias e substituições: sem alteração de lógica.

## 3. Migração 0011 (aditiva) — implantação e reversão

O que ela faz: 3 colunas opcionais em `timer_class_instances` (`override_by`, `override_by_name`, `override_at`) e 2 tabelas novas (`timer_class_notes`, `timer_audit_log`) com índices. Nada é removido nem reescrito, e registros antigos continuam válidos.

**Implantação (somente com sua aprovação)**
1. Backup: `wrangler d1 export <DB> --remote --output backup-antes-0011.sql`.
2. Teste: `wrangler d1 migrations apply DB --remote --config artifacts/zero3-pro-vendas/wrangler.test.jsonc` e validar no ambiente de teste.
3. Produção (etapa futura, com aprovação): aplicar a mesma migração e publicar o Worker.

**Reversão**
- Código: voltar o Worker para a versão anterior. Ela ignora as colunas e tabelas novas.
- Dados: nada a desfazer. Se quiser remover, use `DROP TABLE timer_class_notes; DROP TABLE timer_audit_log;`; as colunas novas podem ficar (são nulas e ignoradas).

## 4. Testes executados (locais, dados fictícios)

| Suíte | Resultado |
|---|---|
| Typecheck das libs (`tsc --build`) e do app (`tsc --noEmit`) | sem erros |
| Testes node (`npm test`, inclui o motor com 6 testes novos da V1.5) | 197 aprovados, 1 ignorado, **4 falhas pré-existentes**: testes de exportação de vendas e ocupação que chamam `python3`, ausente nesta máquina; não relacionados |
| Workers (`vitest`, D1 local + workerd) | **30/30**. Os testes novos cobrem: salvar em 2 de 3 horários sem mexer no padrão nem no modelo; autor e auditoria; aula ao vivo e de outro professor recusadas; anexos e links inválidos; observações; TV sem dados privados |
| Build de produção (Vite) | ok; sem código de demonstração no `dist` |

**Verificado na prévia (navegador)**
- **Calendário:** dias «Aula sem treino» em vermelho-claro; domingo neutro; cópia sem sobrescrever.
- **Coach, controle das etapas:**
  - ao carregar, nada vai ao ar sozinho;
  - largada de 5 s respeitada;
  - Avançar e Voltar com memória: voltou pausado em 0:01 e em 4:56, e "Continuar" retomou sem nova largada;
  - relógio geral contínuo.
- **Coach, Cronômetro Rápido:** com aula no ar, a aula ficou guardada; ao terminar, o último quadro ficou mantido; "Retomar" voltou pausado em 7:53.
- **TV:**
  - Sala 2 em Tela Livre enquanto a Sala 1 está ao vivo (isolamento);
  - aviso rápido na TV da Sala 1 sem mexer no cronômetro;
  - console sem erros.
- **Edição e notas:**
  - «Salvar para quais horários?»: 07:00 aberto e marcado, 06:00 (no ar) bloqueado; salvo em 07:00 e 08:00 sem afetar 06:00 nem 12:00, com o autor exibido;
  - observação registrada com autor e horário;
  - auditoria exibida.
- **Celular:** 375 px sem rolagem horizontal.

**Não verificado visualmente:** a descrição Completa renderizada na TV durante uma aula (coberto só por typecheck) e o envio de imagem anexada pelo navegador.

## 5. Como abrir o ambiente de teste
- Prévia local: `node scripts/dev/timer-demo.mjs 5173` e abrir `http://127.0.0.1:5173/timer/comando`.
- TV por sala: `http://127.0.0.1:5173/tv?sala=room-demo-box` ou `?sala=room-demo-sala2`.
- O perfil (admin, head coach ou coach) é trocado na faixa da demonstração. Os dados são fictícios e ficam no navegador.

## 6. Checklist curto do coach
1. Abra **Coach** e confira a sala no topo.
2. **Aulas do dia** já vem com o horário atual ou o próximo marcado. Para usar um opcional, toque em "Ativar só nesta aula".
3. **Carregar** deixa a aula pronta na TV; o cronômetro só começa em **Iniciar**.
4. Troque de etapa com **Avançar** ou **Voltar etapa**. Voltar retoma pausado de onde parou; **Continuar** segue sem nova largada.
5. No fim de uma etapa a TV segura o quadro: confirme a próxima quando quiser.
6. **Aviso na TV:** escolha um cadastrado ou digite um rápido e toque em "Exibir na TV".
7. **Cronômetro Rápido** durante a aula guarda a aula. Ao terminar, use "Retomar a aula daqui" ou "Tela Livre".
8. Depois da aula: **Encerrar aula**, e em seguida **Carregar próximo horário** ou **Tela Livre**.
9. **Observações de aula** são para a equipe; nunca vão para a TV.

## 7. Fora do escopo nesta entrega
- Armazenamento de anexos em R2 (as imagens ficam embutidas e limitadas; veja Q3).
- Alertas sonoros novos e Spotify.
- Tela de auditoria geral por dia para a gestão: a rota `GET /timer/audit?date=` existe, mas falta a tela.
- Migração ou deploy em produção.

## 8. Questões de produto em aberto
- **Q1:** "Aula sem treino" também deve marcar datas **passadas**? Hoje marca qualquer data com aulas e sem padrão publicado.
- **Q2:** Um treino padrão com **divulgação agendada** (publicado, mas ainda não visível) conta como "tem treino"? Hoje conta.
- **Q3:** Os anexos devem ir para um armazenamento dedicado (R2), com mais tamanho e quantidade? Hoje: até 4 imagens comprimidas por etapa e 1,2 milhão de caracteres por treino.
- **Q4:** O relógio geral passou de 60:00: só referência (como está) ou algum alerta? Nenhuma política nova foi criada.
- **Q5:** Coaches devem poder adicionar horário avulso? Hoje só quem tem `class.assign` (Head Coach e Admin).
