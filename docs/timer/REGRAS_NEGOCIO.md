# Zero3 PRO Timer — Regras de negócio

## Programação
- Datas e horários em America/Sao_Paulo. Datas civis `YYYY-MM-DD`.
- Programação nasce como **rascunho**; só aparece para TV e coaches quando **publicada** e com divulgação liberada (`publishAt` ≤ agora).
- Copiar dia, copiar blocos e duplicar semana sempre criam **rascunhos** com novos ids de bloco.
- Versões RX / Scaled / Iniciante por bloco; notas privadas para professores (nunca na TV).

## Aula × programação
- A programação diária é o treinamento base; cada horário é uma **instância de aula** com execução própria.
- Adaptar uma aula grava `override_json` **só nela**. "Aplicar à programação do dia" é ação separada, com confirmação e permissão `program.edit`.
- Aula em andamento (`live`) não aceita edição silenciosa: mudanças ao vivo passam pela Central de Comando e afetam apenas a sessão.
- Ao iniciar, o conteúdo é congelado (snapshot) — alterações futuras na programação não mudam a aula em execução.

## Sessão e cronômetro
- Preparação padrão 10 s (editável por aula/bloco), contagem grande, avisos dos últimos segundos, "GO"; não soma ao tempo esportivo salvo configuração.
- Formatos: AMRAP, For Time (cap opcional), Rounds For Time, EMOM/E2MOM/EnMOM (movimentos alternados), Tabata (20/10×8 padrão), Intervalos (sequências), Strength (séries, descanso, execução opcional), Countdown, Stopwatch, MIX (vários blocos).
- Transição entre blocos: manual (aguarda o coach) ou automática.
- Rounds do AMRAP são marcados pelo coach; nunca inferidos.
- Uma sala tem uma sessão por vez. Trocar exige finalizar ou confirmar substituição; coach só substitui a própria sessão; Head Coach/Admin podem assumir.
- A TV não troca a aula ativa por causa do horário; não inicia aula sozinha; muda a programação exibida na virada do dia.

## Biblioteca
- Opcional. Nada é salvo automaticamente: só "Salvar como modelo" ou "Favoritar".
- Proposta de retenção (pendente de aprovação): programações 12 meses; registros de sessão 90 dias; códigos de pareamento até expirar/usar.

## Música
- Independente do cronômetro. Sem Spotify para uso comercial; somente provedor licenciado futuro. Prévia usa dados fictícios marcados.
