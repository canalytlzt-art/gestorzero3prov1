# Pesquisa: Zero3 PRO Timer

> Pesquisa de referência para o módulo de timer de aula de CrossFit do Zero3 Gestor.
> Data da pesquisa: 30/11/2026. Fontes oficiais sempre que possível; URLs ao lado de cada fato.
> Textos resumidos com palavras próprias. Nada aqui é recomendação para copiar a interface de terceiros.
> Itens marcados **[não confirmado]** não puderam ser verificados na fonte oficial durante a pesquisa.

## Sumário

1. Timers e ferramentas de referência
2. Terminologia oficial CrossFit e catálogo de movimentos
3. Precisão de tempo na web (relógio, abas em segundo plano, áudio, wake lock, fullscreen, TVs)
4. Cloudflare (Durable Objects, alarms, D1, previews, dev local, testes)
5. Acessibilidade
6. Música (Spotify, provedores comerciais, ECAD)
7. Projetos open source
8. Recomendações para o Zero3 PRO Timer

---

## 1. Timers e ferramentas de referência

### 1.1 SmartWOD Timer (app iOS/Android)

Fontes: https://smartwod.app/wod-timer, https://smartwod.app/custom-workout-timer

- **Formatos:** AMRAP, EMOM, TABATA, FOR TIME. Contagem inicial configurável, rounds, sets, descanso, time cap e exibição progressiva ou regressiva.
- **UX do coach:** escolhe o formato, ajusta tempos e inicia. Presets salvos recarregam em "dois toques" (custom-workout-timer). Configuração no iPhone e execução no Apple Watch.
- **TV:** "Box Timer" via TV Cast (Premium): Chromecast, Google TV ou espelhamento. A tela pode mostrar o texto do WOD, nome do box, logo e nome do coach. O celular vira controle remoto.
- **Sincronização multi-dispositivo:** as páginas não descrevem sincronização entre vários dispositivos. O modelo é um emissor (celular) projetando para uma tela.
- **Ideias notáveis:** 7 pacotes de som e 12 vozes de contagem; log de treinos com parciais por round, exportável em CSV; funciona offline e sem conta.

### 1.2 SmartWOD MIX (timer customizado)

Fonte: https://smartwod.app/custom-workout-timer

- **Formatos:** encadeia blocos AMRAP/EMOM/TABATA/FOR TIME e períodos simples de trabalho ou descanso num fluxo contínuo. Cada bloco tem rótulo próprio (ex.: "Aquecimento").
- **UX:** blocos reordenados por arrastar e duplicados com as configurações. "Rounds" repetem uma seção do fluxo sem redigitar.
- **TV:** opção de mostrar o fluxo inteiro durante a execução, com bloco ativo e próximos blocos visíveis. Também funciona com TV Cast.
- **Observação:** recurso Premium, com um treino MIX grátis como teste.
- **Lição para o Zero3:** o "programa como lista de blocos" (composição) é o modelo certo. A aula inteira (aquecimento, skill, WOD, cooldown) cabe num único programa.

### 1.3 Wodify (Kiosk+ / Coachboard)

Fontes: https://help.wodify.com/hc/en-us/articles/12277777089175-Understand-Coachboard-Functions-in-Kiosk (403 no fetch automatizado; conteúdo visto via snippets de busca), https://help.wodify.com/hc/en-us/articles/15655677102231-Using-a-Vibe-Board-for-Kiosk, https://help.wodify.com/hc/en-us/articles/30565004263447-Configure-Kiosk-Custom-Panels, https://www.softwarepundit.com/wodify

- **Foco:** o Kiosk+ substitui o antigo Coachboard. Combina check-in, exibição do treino do dia e registro de resultados numa TV/quiosque.
- **Timer:** **[não confirmado]** não encontrei documentação oficial de timer embutido no Kiosk+. O Wodify parece tratar a tela como quadro (whiteboard digital) e não como relógio.
- **TV:** painéis combináveis (Workout + Sign-In ou Results). Vibe Board (TV + whiteboard + computador) e espelhamento cabeado para mais TVs. Painéis customizados podem rodar vídeos do YouTube ou streams. Tiles de frequência cardíaca (Wodify Pulse).
- **Leaderboard:** depende do add-on Wodify Perform.
- **Modo quiosque:** trava a tela para que alunos não acessem a área administrativa.
- **Lição para o Zero3:** o diferencial de um gestor integrado é juntar **check-in + treino + timer + resultado** na mesma tela. Isso o Zero3 já pode fazer nativamente, pois tem os alunos e as aulas no D1.

### 1.4 Outras ferramentas

**KeepTheScore Gym Timer** (https://keepthescore.com/blog/posts/gym-hiit-interval-timer/)
- Timer por link: qualquer TV, tablet ou celular que abrir o mesmo link mostra o mesmo relógio, e o beep toca em todos.
- **Ideia-chave:** a contagem é ancorada num horário de término calculado no servidor. Uma TV que trava, dorme ou perde o Wi-Fi volta ao número correto em vez de acumular desvio. É exatamente o modelo "âncora + relógio" que o Zero3 deve usar.
- Limitação declarada: um countdown por vez, sem ciclo automático trabalho/descanso.

**btwb Workout TV** (https://apps.apple.com/us/app/id6761730612)
- Telas de treino, atividade (feed de resultados), leaderboard ao vivo e aula.
- Pareamento por **QR code** ou Chromecast; o celular é o controle remoto.
- Temas e layouts configuráveis. A página não menciona formatos de timer.

**PushPress WOD Timer** (https://pushpress.com/workout-timer/wod-timer)
- Timer AMRAP gratuito no navegador. Bipes nos 3 segundos finais e tom de fim.
- Placar no formato "rounds + reps" (ex.: 8 + 5). O app separado roda em Apple TV.

**Kilo GMS Whiteboard** (https://help.usekilo.com/kb/articles/use-the-whiteboard-and-log-results-during-class)
- Whiteboard na TV com timer disponível nas visões Whiteboard e Kiosk (cronômetro e contagem regressiva).

**TeamBuildr TV** (https://www.teambuildr.com/whiteboard-weight-room-tv-timing-system)
- Basta HDMI + Apple TV ou Chromecast. Um timer por tela de grupo, útil para musculação em estações.

### 1.5 Síntese comparativa

| Aspecto | SmartWOD | Wodify Kiosk+ | KeepTheScore | btwb TV | Oportunidade Zero3 |
|---|---|---|---|---|---|
| Formatos | AMRAP/EMOM/Tabata/For Time + MIX | n/d (quadro) | countdown/count-up | n/d | todos + composição por blocos |
| TV | Cast/espelhamento | PC/Vibe Board ligado à TV | link no navegador da TV | QR/Chromecast | link + código curto/QR, sem app |
| Multi-tela | 1 emissor | espelhamento | N telas, mesma âncora | 1 TV | N telas + N controles, mesma sala |
| Dados do box | logo/coach | check-in, resultados | não | resultados | alunos, check-in, PRs, agenda (D1) |

---

## 2. Terminologia oficial CrossFit e catálogo de movimentos

Fontes: https://www.crossfit.com/essentials/crossfit-terms-explained, https://games.crossfit.com/workouts/open/2020/5, https://games.crossfit.com/workouts/open/2025/3

### 2.1 Definições (resumidas)

| Termo | Definição (paráfrase) | Fonte |
|---|---|---|
| **WOD** | Workout of the Day, o treino do dia. | crossfit-terms-explained |
| **AMRAP** | Máximo de rounds e/ou repetições possível dentro de um tempo fixo. | crossfit-terms-explained |
| **EMOM** | Every Minute On the Minute: um número definido de reps no início de cada minuto; o restante do minuto é descanso. | crossfit-terms-explained |
| **Tabata** | 8 intervalos de 20 s de trabalho com 10 s de descanso (4 min). | crossfit-terms-explained |
| **Rx / Rx'd** | "As prescribed": a versão pretendida do treino. A página observa que a maioria dos atletas escala. | crossfit-terms-explained |
| **Scaled** | Não há verbete próprio. O verbete "scale or modify" descreve ajustar movimentos, cargas ou reps à necessidade do atleta, com ajuda do coach. | crossfit-terms-explained |
| **For Time** | Sem verbete na página de termos. Na prática dos workouts oficiais: completar o trabalho prescrito o mais rápido possível; o placar é o tempo total. | games.crossfit.com (Open 20.5) |
| **Time cap** | Sem verbete. Na prática: limite de tempo de um For Time. Quem não termina pontua pelo total de reps, e um tempo de tiebreak pode desempatar. | games.crossfit.com (Open 20.5, 25.3) |
| **Rounds** | Sem verbete. Repetição completa da sequência de movimentos; usado no placar AMRAP como "rounds + reps". | crossfit-terms-explained (dentro de AMRAP) |
| **Met-con** | Condicionamento metabólico. | crossfit-terms-explained |
| **Kipping** | Uso de impulso do corpo para completar o movimento. | crossfit-terms-explained |

**Implicações para o motor:**
- For Time com cap precisa de dois resultados possíveis: `tempo` (terminou) ou `reps` (capado) + `tiebreak` opcional.
- AMRAP pontua `rounds + reps`. EMOM e Tabata são estruturas de intervalo; o placar varia (reps totais, menor round no Tabata etc.).
- Variações comuns que o motor deve cobrir sem casos especiais: E2MOM/E3MOM ("every N minutes"), EMOM alternado (min 1: A, min 2: B), "rounds for time", "chipper", intervalos `trabalho:descanso` arbitrários, "death by" (reps crescentes por minuto), "buy-in/cash-out", e partner/team.

### 2.2 Catálogo inicial de movimentos (90 itens)

Nomes e abreviações de uso corrente na comunidade (dados factuais). Os 9 fundamentais e vários movimentos aparecem em https://www.crossfit.com/essentials/crossfit-terms-explained; as abreviações são as mais comuns em quadros de box. Sugestão de campos: `slug`, `nome_en`, `nome_pt` (opcional), `categoria`, `abreviacoes[]`, `unidade_padrao` (reps, cal, m, s).

**Categorias:** `LPO` (levantamento olímpico), `FORCA` (barra/halter/kettlebell), `GIN` (ginástica/peso corporal), `MONO` (monoestrutural/cardio), `CORE`, `CARGA` (strongman/carregamentos), `OUTROS`.

| # | Movimento | Categoria | Abreviações / sinônimos |
|---|---|---|---|
| 1 | Snatch | LPO | SN |
| 2 | Power Snatch | LPO | PS |
| 3 | Squat Snatch | LPO | SS, Full Snatch |
| 4 | Hang Snatch | LPO | HS |
| 5 | Hang Power Snatch | LPO | HPS |
| 6 | Muscle Snatch | LPO | MS |
| 7 | Clean | LPO | CL |
| 8 | Power Clean | LPO | PC |
| 9 | Squat Clean | LPO | SC, Full Clean |
| 10 | Hang Clean | LPO | HC |
| 11 | Hang Power Clean | LPO | HPC |
| 12 | Hang Squat Clean | LPO | HSC |
| 13 | Clean and Jerk | LPO | C&J, CJ |
| 14 | Split Jerk | LPO | SJ |
| 15 | Push Jerk | LPO | PJ |
| 16 | Shoulder-to-Overhead | LPO | STOH, S2OH |
| 17 | Ground-to-Overhead | LPO | GTOH, G2OH |
| 18 | Cluster | LPO | Squat Clean Thruster |
| 19 | Back Squat | FORCA | BS |
| 20 | Front Squat | FORCA | FS |
| 21 | Overhead Squat | FORCA | OHS |
| 22 | Deadlift | FORCA | DL |
| 23 | Sumo Deadlift | FORCA | SDL |
| 24 | Sumo Deadlift High Pull | FORCA | SDHP, SDLHP |
| 25 | Romanian Deadlift | FORCA | RDL |
| 26 | Shoulder Press | FORCA | Strict Press, SP |
| 27 | Push Press | FORCA | PP |
| 28 | Bench Press | FORCA | BP |
| 29 | Thruster | FORCA | THR |
| 30 | Front Rack Lunge | FORCA | FRL |
| 31 | Overhead Lunge | FORCA | OHL |
| 32 | Dumbbell Snatch | FORCA | DB Snatch, DBS |
| 33 | Dumbbell Clean and Jerk | FORCA | DB C&J |
| 34 | Dumbbell Thruster | FORCA | DB Thruster |
| 35 | Devil Press | FORCA | DP |
| 36 | Kettlebell Swing (russo) | FORCA | KBS, RKBS |
| 37 | Kettlebell Swing (americano) | FORCA | AKBS |
| 38 | Goblet Squat | FORCA | GS |
| 39 | Turkish Get-Up | FORCA | TGU |
| 40 | Wall-Ball Shot | FORCA | WB, Wall Ball |
| 41 | Medicine-Ball Clean | FORCA | MB Clean |
| 42 | Air Squat | GIN | AS, Squat |
| 43 | Push-Up | GIN | PU |
| 44 | Hand-Release Push-Up | GIN | HRPU |
| 45 | Pull-Up (strict) | GIN | SPU, Strict Pull-Up |
| 46 | Kipping Pull-Up | GIN | KPU |
| 47 | Butterfly Pull-Up | GIN | BFPU |
| 48 | Chest-to-Bar Pull-Up | GIN | C2B, CTB |
| 49 | Toes-to-Bar | GIN | T2B, TTB |
| 50 | Knees-to-Elbow | GIN | K2E, KTE |
| 51 | Bar Muscle-Up | GIN | BMU |
| 52 | Ring Muscle-Up | GIN | RMU, MU |
| 53 | Ring Dip | GIN | RD |
| 54 | Bar Dip | GIN | Dip |
| 55 | Handstand Push-Up | GIN | HSPU |
| 56 | Strict Handstand Push-Up | GIN | SHSPU |
| 57 | Deficit Handstand Push-Up | GIN | DHSPU |
| 58 | Handstand Walk | GIN | HSW |
| 59 | Wall Walk | GIN | WW |
| 60 | Pistol | GIN | Single-Leg Squat |
| 61 | Burpee | GIN | BRP |
| 62 | Bar-Facing Burpee | GIN | BFB |
| 63 | Burpee Over the Bar | GIN | BOB, BOTB |
| 64 | Burpee Box Jump-Over | GIN | BBJO |
| 65 | Box Jump | GIN | BJ |
| 66 | Box Jump-Over | GIN | BJO |
| 67 | Box Step-Up | GIN | BSU, Step-Up |
| 68 | Rope Climb | GIN | RC |
| 69 | Legless Rope Climb | GIN | LRC |
| 70 | Ring Row | GIN | RR |
| 71 | Lunge (walking) | GIN | WL, Walking Lunge |
| 72 | Jumping Lunge | GIN | JL |
| 73 | Double-Under | MONO | DU |
| 74 | Single-Under | MONO | SU |
| 75 | Run | MONO | Corrida |
| 76 | Row | MONO | Remo, Row (cal/m) |
| 77 | Assault/Air Bike | MONO | AB, Echo Bike, Bike (cal) |
| 78 | Bike Erg | MONO | BikeErg |
| 79 | Ski Erg | MONO | Ski, SkiErg |
| 80 | Shuttle Run | MONO | SR |
| 81 | Swim | MONO | Natação |
| 82 | GHD Sit-Up | CORE | GHD |
| 83 | Sit-Up (AbMat) | CORE | SU, AbMat |
| 84 | V-Up | CORE | VU |
| 85 | Hollow Hold | CORE | HH |
| 86 | Plank | CORE | Prancha |
| 87 | L-Sit | CORE | LS |
| 88 | Hip Extension | CORE | HE, Back Extension |
| 89 | Farmers Carry | CARGA | FC |
| 90 | Sandbag Carry / Clean | CARGA | SB |
| 91 | Sled Push / Pull | CARGA | Sled |
| 92 | Yoke Carry | CARGA | Yoke |
| 93 | Overhead Carry | CARGA | OHC |
| 94 | Rest | OUTROS | Descanso |

**Observações sobre abreviações:**
- Há **colisões**: "SU" significa Single-Under e Sit-Up; "PU" pode ser Push-Up ou Pull-Up; "MU" é ambíguo (Bar ou Ring). O catálogo deve ter abreviação **primária única** e sinônimos não únicos, e a busca deve resolver ambiguidade por contexto/categoria.
- Unidades variam por movimento: cardio usa `cal`, `m` ou `s`; carregamentos usam `m`; holds usam `s`.

---

## 3. Precisão de tempo na web

### 3.1 Relógios

- **`performance.now()`** é monotônico (nunca recua e não sofre ajuste do relógio do sistema), relativo a `performance.timeOrigin`. Para comparar contextos, use `timeOrigin + now()`. A resolução é reduzida: 5 µs com cross-origin isolation e 100 µs sem. https://developer.mozilla.org/en-US/docs/Web/API/Performance/now
- **Armadilha:** segundo o MDN, a especificação exige que o relógio continue durante suspensão do SO, mas hoje só os navegadores no Windows fazem isso; Chrome, Firefox e Safari têm bugs abertos nas outras plataformas. Uma TV ou um celular que "dorme" pode congelar `performance.now()`. **Conclusão:** nunca derive o tempo do timer só de deltas locais. Recalcule a partir do **tempo do servidor estimado** depois de qualquer `visibilitychange`, `pageshow`, `online` ou reconexão.
- **`Date.now()`** acompanha o relógio do sistema e pode saltar (NTP, ajuste manual). Em TVs o relógio local costuma estar errado em segundos ou minutos. Use-o apenas junto com um offset medido.

### 3.2 Estimativa de offset (estilo NTP)

Técnica padrão (sem fonte única oficial; é o algoritmo de Cristian/NTP simplificado):
1. O cliente envia `ping{t0}` (t0 = `performance.timeOrigin + performance.now()`).
2. O servidor (DO) responde `pong{t0, ts}` com `ts = Date.now()` do servidor.
3. O cliente recebe em `t1`. RTT = `t1 - t0`; offset = `ts - (t0 + t1)/2`.
4. Faça 5 a 8 amostras na conexão e **use a de menor RTT** (ou a mediana das 3 menores). Repita a cada 30-60 s e após reconexão. Suavize mudanças (no máximo ~50 ms por ajuste) para o display não "pular".
5. Erro esperado ≈ RTT/2 da melhor amostra; em Wi-Fi de box, tipicamente < 30 ms, imperceptível para um display em segundos.

Observação: o relógio de Workers/DOs é congelado durante a execução síncrona (mitigação de timing attacks) e só avança após I/O. Para `ts` isso basta, já que a resolução necessária é de dezenas de ms. **[confirmar na doc de Workers sobre `Date.now()`]**

### 3.3 Abas em segundo plano e frames

- **`setTimeout`/`setInterval`** (https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout):
  - Clamp de 4 ms após 5 níveis de aninhamento.
  - Firefox desktop: mínimo de 1 s em abas inativas; **Firefox Android: 15 min** e pode descarregar a aba.
  - Chrome: throttling de 1x/s quando oculto; **throttling intensivo de 1x/min** (Chrome 88+) se oculto há mais de 5 min, silencioso há mais de 30 s, sem WebRTC e com cadeia ≥ 5.
  - Páginas que tocaram som recentemente via `AudioContext` têm throttling mínimo no Chrome; o Firefox não limita abas com `AudioContext`.
- **`requestAnimationFrame`** pausa em abas ocultas e iframes ocultos e roda na taxa do display (60/120/144 Hz). Use o timestamp do callback. https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
- **Consequência:** o loop de render deve ser `rAF` → `estado = motor(programa, eventos, agoraServidor())` → desenhar **só quando o segundo exibido muda**. Nada acumula estado entre frames. Ao voltar de `hidden`, o primeiro frame já mostra o valor correto.
- **Controle no celular do coach:** o coach troca de app (música, WhatsApp). O controle não pode depender de timers locais para enviar comandos agendados. Toda a lógica temporal fica no motor puro mais as âncoras no DO.

### 3.4 Áudio (Web Audio)

- `AudioContext.currentTime` avança em blocos de 128 frames (~2,7 ms a 48 kHz), separado do relógio do sistema, e **para quando o contexto está suspenso**. https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/currentTime
- Agende bipes **à frente** com `source.start(ctx.currentTime + delta)`, onde `delta` vem do motor (próxima fronteira de fase menos agora). Reagende a cada ~1 s numa janela de 2-3 s (padrão "lookahead scheduler"). Assim o bip sai preciso mesmo com o main thread ocupado.
- **Autoplay** (https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay): áudio só é liberado após interação do usuário (sticky activation), por allowlist ou por Permissions Policy em iframe. `navigator.getAutoplayPolicy("audiocontext")` informa `allowed`, `allowed-muted` ou `disallowed`; não há evento de mudança, então consulte ao carregar. Um `AudioContext` criado antes do gesto fica `suspended` e precisa de `resume()` num handler de gesto (comportamento geral dos navegadores).
- **Implicação para a TV:** a tela de display precisa de **um toque/clique inicial** ("Toque para ativar som e tela cheia"), que também serve como gesto para fullscreen e wake lock. Em TVs com controle remoto, o "OK" do controle conta como gesto na maioria dos navegadores **[não confirmado por plataforma]**.
- Pré-decodifique os sons (`decodeAudioData`) uma vez. Bipes sintetizados com `OscillatorNode` não exigem download e funcionam offline.

### 3.5 Screen Wake Lock

Fonte: https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API
- `navigator.wakeLock.request("screen")` retorna um `WakeLockSentinel`. Exige HTTPS e a policy `screen-wake-lock` (padrão `self`).
- Pode ser rejeitado (economia de bateria, documento oculto). **É liberado automaticamente quando a página fica oculta**: escute `visibilitychange` e readquira ao voltar a `visible`.
- Baseline desde março de 2025 nos navegadores principais (Chrome/Edge/Android, Safari, Firefox).
- **TVs:**
  - **webOS (LG):** no fórum oficial, a requisição de wake lock "trava", e a equipe informa que wake lock não é spec oficial no webOS TV; desde o webOS 6.0 não há opção para desligar o protetor de tela. https://forum.webostv.developer.lge.com/t/keep-screen-on-prevent-screensaver-blackout/740
  - **Tizen (Samsung):** não achei documentação oficial de wake lock; uma pergunta no fórum ficou sem resposta. https://forum.developer.samsung.com/t/using-wakelock-on-tizentv/24593
  - **Fallback conhecido:** manter um `<video>` mudo em loop tocando (técnica tipo "NoSleep") costuma impedir o protetor de tela em navegadores sem wake lock. Testar por modelo. A alternativa mais robusta é desligar o screensaver/eco nas configurações da TV ou usar um stick Android/Google TV com Chrome.

### 3.6 Fullscreen

- `element.requestFullscreen()` exige **ativação transitória** (gesto). Use `document.fullscreenElement` e os eventos `fullscreenchange`/`fullscreenerror`; a policy `fullscreen` vale para iframes. O MDN marca a API como "limited availability", não Baseline. https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API
- **iPhone (Safari):** historicamente só elementos `<video>` entram em fullscreen. Para o celular do coach use PWA "Adicionar à tela inicial" (`display: standalone`) em vez da API. **[confirmar estado atual no iOS]**
- **Tizen TV:** suporta a API com **prefixo webkit** (Tizen 3.0+ TV). https://docs.tizen.org/application/web/guides/w3c/supplement/fullscreen
- Sempre ofereça um layout que funcione **sem** fullscreen (o navegador de TV geralmente já ocupa a tela toda ou tem modo "tela cheia" no menu).

### 3.7 Resumo de cuidados por navegador de TV

| Plataforma | Navegador | Riscos | Mitigação |
|---|---|---|---|
| Samsung Tizen | Samsung Internet for TV | fullscreen só com prefixo; wake lock incerto; versões antigas de engine | feature detection, vídeo mudo em loop, CSS sem recursos muito novos |
| LG webOS | navegador webOS | wake lock "trava"; screensaver não configurável no 6.0+ | timeout na promessa do wake lock (não aguardar sem limite), vídeo mudo em loop |
| Android TV / Google TV | Chrome (se instalado) ou navegadores de terceiros | geralmente o melhor cenário | recomendar Chromecast com Google TV ou stick Android |
| Fire TV | Silk / Firefox (descontinuado em algumas versões) | engine e políticas variam | testar; preferir stick Android/Google TV |
| PC/mini-PC + HDMI | Chrome/Edge | o melhor cenário (wake lock, fullscreen, áudio) | modo quiosque do navegador |

Regra prática: o display deve **degradar com elegância**. Sem som, mostre feedback visual forte; sem wake lock, mostre um aviso discreto; sem WebSocket, faça long-poll ou reconexão com backoff, mantendo o relógio local calculado pela última âncora.

---

## 4. Cloudflare

### 4.1 Durable Objects: WebSocket Hibernation

Fontes: https://developers.cloudflare.com/durable-objects/best-practices/websockets/, https://developers.cloudflare.com/durable-objects/api/state/

- `ctx.acceptWebSocket(ws, tags?)` (em vez de `ws.accept()`) permite hibernar. Os handlers são métodos da classe: `webSocketMessage`, `webSocketClose`, `webSocketError`.
- **Durante a hibernação não há cobrança de duração (GB-s)** e os clientes continuam conectados. Ao chegar um evento, o construtor roda de novo, então mantenha-o leve e restaure o estado do storage.
- **Estado por conexão:** `ws.serializeAttachment(v)` / `deserializeAttachment()`, com no máximo **16.384 bytes** e valor structured-clone. Bom lugar para `{role: 'display'|'coach', userId, deviceId}`.
- **Tags:** até 10 por socket, 256 caracteres cada. `ctx.getWebSockets(tag)` permite fazer broadcast só para "display" ou só para "coach".
- **Limite:** até 32.768 WebSockets hibernáveis por DO (muito acima do necessário).
- **`setWebSocketAutoResponse(req, res)`:** responde automaticamente sem acordar o DO e **sem duração cobrada** (até 2.048 caracteres cada). **Use para heartbeat da aplicação** (ex.: `"ping"`→`"pong"`). `getWebSocketAutoResponseTimestamp(ws)` dá o último heartbeat, útil para "dispositivo online há X".
- **O que impede hibernar:** requisições em andamento, `setTimeout`/`setInterval` e execução de alarm; sockets de saída abertos bloqueiam até 15 min. **Não rode um "tick" por segundo no DO.**
- **Deploys:** atualizações de código podem derrubar sockets (imediatas, ou diferidas que estouram `max_delay`). O cliente **precisa** reconectar com backoff e re-sincronizar o snapshot.
- Agrupe mensagens pequenas em menos frames.

### 4.2 Alarms

Fonte: https://developers.cloudflare.com/durable-objects/api/alarms/
- `ctx.storage.setAlarm(epochMs)`: **um alarm por objeto**; chamar de novo substitui.
- Execução **pelo menos uma vez** (pode repetir), portanto o handler deve ser **idempotente**. Exceções geram retry com backoff exponencial a partir de 2 s, até 6 tentativas. `alarmInfo.retryCount`/`isRetry`.
- A doc não especifica precisão. **Não use alarm para bipes nem para trocar de fase.** Use para tarefas de servidor: encerrar a sessão ao fim do programa + margem, gravar o resumo da aula no D1, limpar salas ociosas.

### 4.3 Preços e viabilidade no plano Free

Fonte: https://developers.cloudflare.com/durable-objects/platform/pricing/

| Recurso (Free) | Limite/dia | Observação |
|---|---|---|
| Requests de DO | 100.000 | mensagens WS **recebidas** contam 20:1; mensagens enviadas e pings de protocolo não contam |
| Duração | 13.000 GB-s | com 128 MB por objeto, ≈ 104.000 s ≈ **28,9 h de objeto ativo/dia** (soma de todas as salas) |
| SQLite rows read / written | 5 M / 100 k | storage SQLite total 5 GB |
| Backend | só **SQLite-backed** DO no Free | DO com backend KV exige plano Paid |

Reset diário às 00:00 UTC; ao estourar, as operações daquele tipo falham.

**Estimativa para o Zero3 (1 box, 8 aulas/dia, 1 h cada, 2 displays + 1 coach):**
- Mensagens recebidas: comandos do coach (~50/aula) + pings de offset (~8 na conexão + 1/min por dispositivo ≈ 60/aula/dispositivo × 3). Total ≈ 250/aula ≈ 2.000/dia, que a 20:1 dá **~100 requests/dia**. Folga enorme.
- Duração: com hibernação, o DO só acorda para comandos e pings. Mesmo no pior caso (sem hibernar, 8 h/dia = 28.800 s × 0,125 GB) fica em ≈ 3.600 GB-s, **abaixo de 13.000** (cerca de 3 boxes nesse pior caso; muito mais com hibernação). Com heartbeat via auto-response, cai para quase zero.
- **Veredito:** o plano Free comporta com folga dezenas de boxes no uso de timer, **desde que** (a) não haja tick no servidor, (b) o heartbeat use `setWebSocketAutoResponse`, e (c) a sincronização de offset seja espaçada. O gargalo real no Free tende a ser **Workers requests (100 k/dia)** e **D1 rows written (100 k/dia)** do gestor como um todo, não o timer.

### 4.4 D1 (limites relevantes)

Fontes: https://developers.cloudflare.com/d1/platform/limits/, https://developers.cloudflare.com/d1/platform/pricing/

| Limite | Free | Paid |
|---|---|---|
| Bancos por conta | 10 | 1.000.000 |
| Tamanho máx. por banco | 500 MB | 10 GB |
| Storage total | 5 GB | 1 TB |
| Queries por invocação de Worker | **50** | 1.000 |
| Rows read / written por dia | 5 M / **100 k** | (cobrado) |
| Parâmetros bound por query | 100 | 100 |
| Tamanho de statement / linha | 100 KB / 2 MB | idem |

**Implicações:**
- O D1 guarda **templates de treino, programas, catálogo de movimentos, histórico de sessões e resultados**. **Nunca** guarda o estado ao vivo, que fica no SQLite do DO.
- Grave no D1 o **resumo da sessão no fim** (1 linha + N resultados), não cada evento. Use `batch()` para inserts múltiplos (respeitando 100 parâmetros e 50 queries por invocação no Free).
- O seed do catálogo (~100 movimentos) deve sair numa migration com statements agrupados.

### 4.5 Preview URLs

Fonte: https://developers.cloudflare.com/workers/previews/
- A página atual descreve **Previews por branch**: `npx wrangler preview` (Wrangler ≥ 4.135.0) cria ou atualiza o Preview da branch sob o mesmo Worker, com uma **Preview URL** (sempre a última versão) e uma **Deployment URL** (imutável, boa para PR).
- **Durable Objects são suportados:** a Cloudflare provisiona um **namespace de DO novo por Preview**, ou seja, o estado das salas não vaza da produção.
- Limitações: service bindings de um Preview chamam Workers **deployados** (não outros Previews); rotas e Cron Triggers apontam para produção; consumers de Queue não podem apontar para Preview; Workflows usam os existentes.
- Previews são **públicos por padrão**: proteja com Cloudflare Access. `workers.dev` envia `X-Robots-Tag: noindex`. Secrets são aplicados por comando, não ficam no arquivo de config.
- **Atenção a D1:** a página não deixa explícito se o D1 do Preview é isolado. Verifique o bloco `previews` da config e aponte para um banco de staging.
- Nota histórica: versões anteriores da doc (fluxo `wrangler versions upload --preview-alias`) **não geravam preview para Workers que implementam DO**. Garanta Wrangler atualizado antes de contar com isso.

### 4.6 Desenvolvimento local

- `wrangler dev` roda o Worker no workerd/Miniflare com DO e D1 locais. Os dados ficam em `.wrangler/state` (persistência configurável com `--persist-to`). Migrations locais: `wrangler d1 migrations apply <DB> --local`.
- A hibernação de WebSocket funciona localmente desde `wrangler@3.13.2` / Miniflare `v3.20231016.0` (fonte: página de websockets acima).
- O frontend Vite pode usar o `@cloudflare/vite-plugin` para rodar o Worker junto no mesmo dev server **[verificar configuração atual do projeto]**.

### 4.7 Testes de DO com Vitest

Fontes: https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/, https://developers.cloudflare.com/changelog/post/2026-06-25-durable-object-eviction-test-helpers/, https://developers.cloudflare.com/durable-objects/examples/testing-with-durable-objects/
- Pacote: `@cloudflare/vitest-plugin` (nome atual; o anterior `@cloudflare/vitest-pool-workers` ainda aparece na doc). Os módulos `cloudflare:test` e `cloudflare:workers` só podem ser importados em testes rodando no runtime Workers.
- APIs úteis:
  - `runInDurableObject(stub, (instance, state) => ...)` chama métodos e semeia ou inspeciona o storage (somente DOs do Worker `main`).
  - `runDurableObjectAlarm(stub)` executa o alarm agendado na hora; ótimo para testar "fim de sessão grava no D1".
  - `evictDurableObject(stub, { webSockets: "hibernate" | "close" })` derruba a instância mantendo o storage. **É a forma de testar a hibernação**: verifica que attachment e estado sobrevivem e que o construtor reidrata.
  - `listDurableObjectIds`, `reset()`, `evictAllDurableObjects()` / `abortAllDurableObjects()`.
  - `exports.default.fetch()` substitui o antigo `SELF`.
- **WebSocket em teste:** a doc de test APIs não traz exemplo pronto. O padrão é `fetch` com header `Upgrade: websocket`, conferir `status === 101`, pegar `res.webSocket`, chamar `accept()` e trocar mensagens. Se faltar o header, o exemplo oficial responde 426.
- **Estratégia recomendada:** 90% dos testes no **motor puro** (Vitest comum, sem runtime, com property-based testing via fast-check), 10% de integração no DO (comandos, broadcast, evicção, alarm).

---

## 5. Acessibilidade

- **Contraste (WCAG 2.2):** SC 1.4.3 (AA) pede 4,5:1 para texto normal e **3:1 para texto grande** (≥ 18 pt, ou ≥ 14 pt em negrito, ≈ 24 px / 18,66 px). SC 1.4.6 (AAA) pede 7:1 e 4,5:1. SC 1.4.11 pede 3:1 para componentes de UI e gráficos (anel de progresso, barra). https://www.w3.org/TR/WCAG22/
  - Para a TV, mire **AAA (≥ 7:1) nos dígitos**, mesmo sendo texto grande: brilho de academia, ângulo de visão e TVs baratas reduzem o contraste real.
  - **Cor nunca é o único sinal** (SC 1.4.1): fase = cor + rótulo textual ("DESCANSO") + ícone/forma.
- **Movimento reduzido:** respeite `@media (prefers-reduced-motion: reduce)`. Troque pulsos, flashes e transições por mudanças estáticas e evite piscar acima de 3 vezes por segundo (SC 2.3.1). Na TV, um "flash" de fim de round deve ser opcional (configuração do box). https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion
- **Leitores de tela e timer:** `role="timer"` tem `aria-live="off"` implícito, ou seja, **não anuncia cada segundo**, que é o comportamento desejado. Para marcos (início, troca de fase, "10 segundos", fim), use uma região separada `aria-live="polite"` (ou `assertive` só para "fim") com texto curto. https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/timer_role
- **Alvos de toque (controle do coach):** SC 2.5.8 (AA) exige **24×24 CSS px** mínimos (ou espaçamento equivalente); SC 2.5.5 (Enhanced) usa 44×44. Para quem usa o controle com mãos suadas, de luva ou com magnésio, adote **≥ 56-64 px** nos botões primários (Start/Pause/Próximo) e separe ações destrutivas (Reset). https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- **Prevenção de erro:** "Reset" ou "Encerrar" com confirmação ou "segurar para confirmar" (SC 3.3.4 se aplica a dados; aqui é boa prática).

---

## 6. Música

### 6.1 Spotify

Fontes: https://developer.spotify.com/policy, https://support.spotify.com/pt-en/article/spotify-public-commercial-use/

- **Uso em academia:** o Spotify é limitado a uso **pessoal e não comercial**. A página de suporte proíbe tocar publicamente em estabelecimentos (bares, restaurantes, lojas, estúdios) e **recomenda o Soundtrack** para espaços comerciais. Academias entram na mesma categoria.
- **Developer Policy (pontos relevantes):**
  - III.10: produtos voltados a empresas ou ao staff de varejo são proibidos; o conteúdo é para uso pessoal e não comercial.
  - III.4: proibido webcasting não interativo (uma fonte para vários ouvintes simultâneos).
  - II.4-II.5: metadados e capas só podem ser usados **junto com o conteúdo** e não como produto separado; exigem atribuição ao Spotify com link de volta.
  - III.1-III.3 / III.6-III.7: proibido sincronizar com mídia visual, mixar áudio, alarmes, jogos, etc.
  - IV.2-IV.3: restrições a uso comercial de apps de streaming.
- **Veredito:** **não integrar Spotify** ao Zero3 PRO Timer. Nem playback na TV, nem "now playing" exibido na tela da academia. Um app B2B para academias que mostra a música tocando ao público colide com III.10 (produto para empresas) e com o uso de metadados sem o conteúdo licenciado, e a própria reprodução no box já viola os termos de usuário. Isso independe do ECAD.

### 6.2 Soundtrack (Soundtrack Your Brand)

Fontes: https://github.com/soundtrackyourbrand/soundtrack_api-example_app, https://support.spotify.com/pt-en/article/spotify-public-commercial-use/
- Serviço de música licenciada para negócios, recomendado pelo próprio Spotify.
- **API:** existe uma Soundtrack API. O app de exemplo oficial (licença MIT) usa Relay, o que indica **GraphQL**, lista contas e "sound zones" e recebe **"now playing" por WebSocket (subscriptions)**. Exige **assinatura Soundtrack + credenciais de API** solicitadas pela página de docs, e recomenda manter o token no backend. Os termos de uso da API são separados.
- **[não confirmado]** se o Soundtrack opera e licencia no Brasil, e se a licença dele substitui ou não o pagamento ao ECAD. Fontes de terceiros dizem que a API é gratuita para apps de display e controle; não confirmei na fonte oficial.
- **Implicação:** é tecnicamente viável um adaptador "now playing" via Soundtrack: o Worker guarda o token e assina a zona, e o DO repassa o título para as TVs. Mas depende de o box ter assinatura e de confirmar a disponibilidade no Brasil.

### 6.3 Brasil: ECAD e alternativas

Fontes: https://www4.ecad.org.br/blog/confira-como-pagar-direitos-autorais-e-manter-ativa-a-cadeia-produtiva-da-musica, https://www4.ecad.org.br/?p=12790, https://www4.ecad.org.br/wp-content/uploads/2024/11/CAMP-CONTADORES_MATERIAL-RICO_2024.11.13.pdf, https://www.epidemicsound.com/pt/instore/playlist-gym/
- **ECAD:** quem executa música publicamente precisa de autorização prévia do ECAD mediante licença. **Academias são citadas nominalmente.** Para uso contínuo (lojas, academias, hotéis), o licenciamento é **mensal**, cobre o repertório sem limite de faixas e é calculado sobretudo pela importância da música no negócio e pela área sonorizada.
- Artigos jurídicos indicam que a cobrança alcança música ambiente via rádio, TV e **streaming**. Ou seja, mesmo com um provedor B2B, **pergunte por escrito se a taxa do ECAD está incluída** (muitos provedores de rádio corporativa tratam disso; outros não).
- **Alternativas observadas:** Epidemic Sound (catálogo in-store com playlists para academia, por assinatura); Mubert (música gerada por IA, isenta de royalties para uso comercial, com API); rádios corporativas brasileiras (ex.: Rádio Ibiza, citada pelo ECAD em conteúdo institucional). **Não encontrei** nenhum provedor brasileiro com **API pública de "now playing"** documentada.
- **Recomendação:** música **fora do escopo do MVP**. Projete um **slot "Now Playing" plugável** (adaptador opcional) e um campo manual ("Playlist do dia: ..."). Exiba um aviso na configuração de que o box é responsável pelo licenciamento (ECAD/provedor).

---

## 7. Projetos open source

| Projeto | Stack | Licença | Última atividade | Estrelas | Avaliação |
|---|---|---|---|---|---|
| a-mabe/OpenHIIT (https://github.com/a-mabe/OpenHIIT) | Flutter/Dart | MIT | push em 17/11/2026 | ~121 | Ativo e bem feito, mas é app mobile em Dart: nada reaproveitável no stack React/Workers além de ideias de UX de intervalos. |
| markdaws/sports-timer (https://github.com/markdaws/sports-timer) | JavaScript | MIT | 20/09/2016 | 6 | Abandonado. Útil só como referência histórica. |
| andorsk/web5-tabata-timer (https://github.com/andorsk/web5-tabata-timer) | TypeScript | MIT | 13/05/2024 | 3 | Escopo pessoal (só Tabata), sem comunidade. |
| soundtrackyourbrand/soundtrack_api-example_app (https://github.com/soundtrackyourbrand/soundtrack_api-example_app) | JS (Relay/GraphQL) | MIT | n/d | n/d | Útil **apenas** como referência caso um dia integre o Soundtrack. |

**Veredito:** **não depender de nenhum.** O núcleo (motor de intervalos) tem poucas centenas de linhas, é crítico para o produto, precisa ser determinístico e testável no nosso formato de programa, e precisa rodar idêntico no navegador e no Worker. Uma dependência externa aqui traz risco de manutenção sem ganho. Licenças MIT permitiriam estudar o código, mas nenhum resolve sincronização multi-tela.

---

## 8. Recomendações para o Zero3 PRO Timer

### 8.1 Validação da arquitetura (motor puro determinístico + DO por sala + D1)

A pesquisa **confirma** a arquitetura, com estes ajustes:

1. **Motor puro = função do tempo, não do tick.** `estado = avaliar(programa, eventos[], agoraServidorMs)`, onde `eventos` = `start`, `pause`, `resume`, `skip`, `ajuste(+/-s)`, `reset`, cada um com `seq` e `tsServidor`. Sem estado acumulado, sem `setInterval` como fonte de verdade. A mesma função roda no cliente (display e controle) e no DO (validação e resumo). É o que torna seguro o retorno de background, a reconexão e a TV que dormiu (ver §3.1 e o modelo do KeepTheScore em §1.4).
2. **O DO não "conta" tempo.** Ele ordena comandos, carimba `tsServidor`, persiste no SQLite do próprio DO e faz broadcast do snapshot `{programaHash, eventos, seq}`. Isso mantém a hibernação e o plano Free (§4.1, §4.3).
3. **Sincronização de relógio explícita** (§3.2) no protocolo: `ping/pong` com timestamp do servidor na conexão e a cada 30-60 s. Heartbeat separado e barato via `setWebSocketAutoResponse`.
4. **Alarm só para tarefas de servidor** (fechar a sessão, gravar o resumo no D1, GC da sala), com handler idempotente (§4.2).
5. **D1 fora do caminho quente:** só templates, catálogo, histórico e resultados, gravados em lote no fim (§4.4).
6. **Áudio agendado pelo motor** no relógio do `AudioContext`, com lookahead (§3.4). Nunca "tocar quando o setInterval disparar".
7. **Preview por branch com namespace de DO isolado** (§4.5): valide o Wrangler ≥ 4.135 e um D1 de staging.

### 8.2 Ideias de inovação (originais)

1. **"Aula em 1 toque":** o timer nasce da **aula agendada** do gestor. Às 18h55 o controle do coach já abre com o WOD do dia publicado para aquela turma e um único botão grande "Iniciar aula". Zero configuração no momento. Meta: **≤ 2 toques** do desbloqueio do celular até o "3-2-1".
2. **Texto livre → programa:** o coach cola o WOD do jeito que escreve no quadro ("AMRAP 12: 10 T2B, 15 WB 9/6, 200m run") e o parser monta os blocos usando o catálogo de abreviações (§2.2), destacando ambiguidades (ex.: "SU") para um toque de correção.
3. **Pareamento de TV por código curto:** a TV abre `zero3.app/tv` e mostra um código de 4-6 caracteres ou QR. O coach toca "Parear TV da Sala 1" e a TV fica **presa à sala** (token de dispositivo), sem login Clerk na TV. Na próxima aula ela já está pronta.
4. **Vários controles, um relógio:** coach principal + assistente podem controlar a mesma sala, com o `seq` do DO resolvendo conflitos ("último comando válido vence" e toast "Pausado por Ana").
5. **Modo "heat"/ondas:** para aulas cheias, o mesmo programa roda em **ondas defasadas** (Onda A começa 0:00, Onda B 0:30) numa só tela, com cores por onda. O motor é o mesmo com offset de início.
6. **Placar ao vivo opcional:** alunos fazem check-in (já existe no gestor) e, ao fim, o coach toca nos nomes para registrar o resultado (rounds+reps / tempo / capado+reps). Com um toque o resultado vai ao histórico e aos PRs.
7. **Contagem de rounds por toque** no celular do coach (ou do aluno, opcional), para que o AMRAP já termine com o placar preenchido.
8. **Pré-visualização da timeline:** antes de iniciar, uma barra horizontal mostra todos os blocos com durações (aquecimento, EMOM, descanso, WOD) e o **horário de término previsto da aula**, um ótimo alerta para aulas que estouram 60 min.
9. **Ajuste ao vivo sem quebrar o determinismo:** "+30 s", "pular fase", "repetir round" viram eventos no log. O motor recalcula e a TV nunca "pula" de forma inexplicada: mostra um selo "+0:30 ajustado".
10. **Modo degradado offline:** se o Wi-Fi cair, display e controle continuam a partir da última âncora com o offset conhecido. Comandos ficam em fila local e são reenviados com `seq` esperado; se houver conflito, o snapshot do servidor vence.
11. **Perfis de som por box** (bipe curto, buzina, voz pt-BR "3, 2, 1, vai!"), sintetizados ou pré-carregados, com **regra fixa de contagem**: 3 bipes curtos + 1 longo na troca de fase e um aviso em 10 s restantes.
12. **Tela "próxima aula"** quando ociosa: contagem até a próxima turma, WOD do dia e avisos do box. A TV vira sinalização útil entre aulas (ideia vista no KeepTheScore, implementada com dados reais do gestor).
13. **Auditoria leve:** cada sessão grava no D1 programa, eventos resumidos, duração real e quem conduziu. Isso alimenta relatórios do gestor (aulas que estouram, formatos mais usados).
14. **Kit de diagnóstico da TV:** botão "Testar esta TV" que verifica som, fullscreen, wake lock, WebSocket e offset de relógio, e mostra um checklist ("Desative o protetor de tela da TV"), cobrindo as limitações de Tizen/webOS (§3.5).
15. **Modo coach-cego (mãos livres):** controle por botões físicos de um controle Bluetooth/presenter (teclas de página) mapeados para Start/Pause/Próximo, útil quando o coach está corrigindo movimento.

### 8.3 Legibilidade na TV (1080p, 5-10 m)

Heurística de sinalização (regra prática do setor, não norma WCAG): **altura de maiúscula ≈ 1 cm por 1 m** de distância para leitura **confortável** de relance em ambiente de treino (as regras mínimas de sinalização são mais permissivas, ≈ 2,5 cm por 3 m, mas o aluno está ofegante e em movimento).

Cálculo para TV de 55" 16:9 (altura útil ≈ 68,5 cm; 1080 px → ≈ 0,063 cm/px):

| Elemento | Distância-alvo | Altura de maiúscula | px de maiúscula | `font-size` aprox. (cap ≈ 0,7 em) |
|---|---|---|---|---|
| Relógio principal | até 10 m+ | ≥ 25-35 cm | ≥ 400-550 px | **~ 45-60% da altura da tela (≈ 500-750 px)** |
| Fase ("TRABALHO", "DESCANSO") e round "3/8" | 10 m | ≥ 10 cm | ≥ 160 px | ≈ 220 px |
| Movimentos do WOD | 5-8 m | 5-8 cm | 80-130 px | ≈ 110-180 px |
| Informações secundárias (próximo bloco, hora) | 5 m | ≥ 4 cm | ≥ 64 px | ≈ 90 px |

- Use **unidades relativas à viewport** (`vh`/`vmin`, `clamp()`) para TVs de 43" a 75" e para 4K com zoom de 150-200%.
- Dígitos com `font-variant-numeric: tabular-nums` (largura fixa, o número não "dança"). Fonte condensada e pesada (700-900) para os dígitos, com alto contraste e sem fina espessura.
- **No máximo 3 níveis de informação** na tela durante o trabalho: relógio, fase/round e movimentos. O resto some.
- Teste real: imprima uma captura da tela e olhe do fundo do box; ou peça a alguém para ler a 10 m.
- **Overscan:** algumas TVs cortam as bordas. Mantenha uma margem segura de ~5% nas bordas.

### 8.4 Semântica de cores (fase)

| Fase | Cor sugerida | Redundância obrigatória | Observação |
|---|---|---|---|
| Preparação / contagem inicial | **Âmbar** | rótulo "PREPARAR" + contagem 10→1 | indica "atenção, vai começar" |
| Trabalho | **Verde** | rótulo "TRABALHO"/nome do bloco | fase dominante; fundo escuro com dígitos claros ou fundo cheio |
| Descanso | **Azul** | rótulo "DESCANSO" + "próximo: ..." | evita o par vermelho/verde, o mais comum no daltonismo |
| Últimos 3-10 s / Time cap | **Vermelho** (só como acento) | bipes + barra de progresso | reservado para urgência; nunca como fase longa |
| Pausado | **Cinza** + ícone de pausa | rótulo "PAUSADO" piscando lentamente (ou estático com reduced motion) | impossível de confundir com descanso |
| Concluído | **Branco/neutro** | "FIM" + resultado/tempo final | |

- Valide cada par cor/texto com **contraste ≥ 7:1** para dígitos (§5) e ofereça **tema "alto contraste"** (preto e branco + rótulos) para TVs ruins e para daltônicos.
- Permita personalização de cores pelo box, **mantendo** rótulo e ícone. A cor da marca nunca substitui a semântica.

### 8.5 Redução de passos do coach (meta mensurável)

| Tarefa | Meta |
|---|---|
| Iniciar a aula agendada com WOD publicado | 1-2 toques |
| Iniciar um timer avulso (AMRAP/EMOM/For Time/Tabata) | ≤ 4 toques (formato → minutos → iniciar) |
| Pausar / retomar / +30 s / próximo bloco | 1 toque cada, botões ≥ 56 px |
| Parear uma TV nova | ≤ 3 passos (abrir URL na TV, digitar código, confirmar) |
| Registrar resultados da turma | ≤ 1 toque por aluno + valor |

### 8.6 Riscos e pontos a confirmar

- Wake lock e autoplay em Tizen/webOS: testar em hardware real; manter os fallbacks (§3.5, §3.7).
- Comportamento de `performance.now()` durante a suspensão de TV ou celular: sempre re-sincronizar ao retornar (§3.1).
- Isolamento de D1 em Previews e versão mínima do Wrangler (§4.5).
- Soundtrack no Brasil e relação com o ECAD (§6.2-6.3): só confirmar se houver demanda.
- Precisão de `Date.now()` dentro do Worker/DO durante a execução (§3.2).
