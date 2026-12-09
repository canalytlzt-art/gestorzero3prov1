# TV por link fixo de sala: relatório de homologação

Ambiente: teste (`gestorzero3prov1`, D1 `zero3-pro-gestao-db-teste`, binding `TIMER_ROOM → TimerRoom`), branch `feat/zero3-timer`.
Produção não foi alterada. Nenhuma URL completa nem token aparece neste relatório.

## 1. Fluxo anterior (linha de base em 347e34d)
- A TV abria `/tv` e mostrava um código de 6 caracteres (`POST /timer/pairing/start`, cookie `z3_pair`).
- O admin digitava o código em Salas e dispositivos, o que criava `timer_devices` com o hash do token.
- A TV fazia polling de `/timer/pairing/status` e recebia o cookie HttpOnly `z3_device` (Path `/api/timer`, SameSite=Strict, Secure em HTTPS).
- `resolveDevice` gerava o ator `display` da sala do dispositivo.
- **Risco do fluxo anterior:** o parâmetro `?sala=` era ignorado quando havia dispositivo. Uma TV pareada na sala B, ao abrir o endereço da sala A, mostrava B sem aviso.
- Linha de base: workers 39/39, node 258 + 4 falhas conhecidas (XLSX/python3), typecheck limpo.

## 2. Fluxo novo
- **Link e chave:**
  - O link tem o formato `/tv?sala=<ID permanente>#tv=<versão>.<HMAC>`.
  - O HMAC-SHA256 é calculado sobre `link|sala|versão`, com chave só no servidor: `ZERO3_TV_LINK_KEY` ou, na falta dela, HKDF de `CLERK_SECRET_KEY`.
  - O D1 guarda só a versão e o estado (`timer_display_links`); por isso o admin recopia sempre o mesmo link.
- **Na abertura da TV:**
  - Um script no `index.html`, executado antes de qualquer outro, tira o token do fragmento, guarda-o em memória e limpa a barra de endereço.
  - A TV troca o token por sessão via `POST /api/timer/display/link-session`.
  - O cookie de sessão é HttpOnly, Secure e SameSite=Strict, com um nome por sala (`z3_tvl_<hash da sala>`), assinado e válido por 180 dias. Duas salas no mesmo navegador não se sobrescrevem.
  - Recarregar a página usa a sessão. Abrir o favorito do link original troca o token de novo.
  - Se um link novo for colado numa aba já aberta (só o `#` muda), a página recarrega.
- **Ator e projeção:**
  - O ator da sessão é `display` (`link:<versão>:<tela>`), com a mesma projeção pública no HTTP e no WebSocket e o mesmo `TimerRoom` por ID de sala. Comandos, admin e outras salas ficam fora.
  - Com `?sala=` presente, a sessão por link da sala tem precedência.
  - Um pareamento legado de outra sala **nunca** é usado: a requisição segue para login, não para a sala errada.
  - Sem `?sala=`, o fluxo legado continua igual.
- **Desativar e rotacionar:**
  - **Desativar:** o servidor responde 403 `display_link_disabled` e o DO fecha os WebSockets das TVs por link com o código 4410. A TV mostra "Tela desativada" e retira o conteúdo. A sessão do Coach não é pausada.
  - **Reativar** mantém o mesmo link.
  - **Gerar novo link** aumenta a versão: o link e as sessões anteriores passam a responder 403 `display_link_invalid` e as TVs abertas são desconectadas.
- **Cabeçalhos e auditoria:**
  - `/tv` e as respostas de acesso levam `Referrer-Policy: no-referrer`, `Cache-Control: no-store` e `X-Robots-Tag: noindex`; o `robots.txt` tem `Disallow: /tv`.
  - A auditoria (`display_link.enable|disable|rotate`) é feita sem token.
- **Avisos:**
  - Avisos com alvo em um dispositivo pareado continuam individuais e não aparecem nas TVs por link.
  - O alvo por sala segue valendo.
  - A deduplicação de "exibido" vale por tela (`link:<id>`).
- **Administrativo → Salas → Tela da TV** (`rooms.manage`, validado no servidor):
  - ações Copiar link, Abrir prévia (`noopener,noreferrer`), Desativar/Ativar e Gerar novo link (com confirmação);
  - o token aparece mascarado na tela.
- O pareamento por código foi mantido e marcado como legado.

## 3. Arquivos
- `scripts/d1/migrations/0016_timer_display_links.sql`: aditiva. Cria a linha das salas existentes, sem recriar salas, horários, dispositivos ou sessões.
- `src/worker/timer/display-links.ts`: token, sessão e revogação.
- `src/worker/timer/routes.ts`: troca de token, resolução por sala e rotas de admin.
- `src/worker/timer/room-do.ts`: `/revoke-links`.
- Frontend:
  - `index.html`, `public/_headers`, `public/robots.txt`;
  - `pages/tv-page.tsx` (telas de bloqueio) e `pages/manage.tsx` (painel);
  - backends HTTP e demo, `live/use-room.ts` (para de reconectar no código 4410).

## 4. Matriz
| Item | Resultado | Evidência |
|---|---|---|
| Ambiente de teste conferido (Worker, D1, DO) | PASSOU | `cf:test:dry-run`: check-test-env ok, `TIMER_ROOM` e `DB` de teste |
| Typecheck do workspace | PASSOU | sem erros |
| Workers (D1 + DO locais) | PASSOU | 44/44 (39 da base + 5 novos) |
| Node / motor | PASSOU | 258 + 4 falhas pré-existentes (python3) |
| Link criado com a sala; sala antiga ganha link sem ser recriada; sem duplicata | PASSOU | teste de workers |
| Renomear a sala não muda o link | PASSOU | teste de workers |
| Perfil sem `rooms.manage` não lê nem altera o link | PASSOU | coach recebe 403 |
| Token adulterado, de outra sala ou de sala inexistente: "Link inválido" | PASSOU | testes + prévia |
| Duas salas no mesmo navegador | PASSOU | dois cookies por sala, cada sala vê a sua |
| Pareamento legado de B abrindo o link de A mostra A, nunca B | PASSOU | teste de workers |
| Desativar bloqueia já, com a TV conectada (WS fechado com 4410) | PASSOU | teste de workers com WebSocket aberto |
| Desativar não pausa a sala; reativar mantém o link | PASSOU | teste de workers |
| Novo link invalida o anterior e as sessões | PASSOU | teste de workers |
| Comando pela TV | PASSOU | sem rota pública (404 / segue para login) |
| Projeção pública no WS | PASSOU | estado do WS sem campos internos |
| Aviso com alvo individual não vira geral; "exibido" uma vez | PASSOU | teste de workers |
| Fragmento limpo da barra; `no-referrer` e `noindex` | PASSOU | prévia local |
| Auditoria sem token | PASSOU | teste de workers |
| Bela Vista e outra sala no ambiente publicado, navegador limpo | NÃO TESTADO | precisa do deploy de teste e do admin logado |
| TV real, Admin fechado, abertura no meio do AMRAP, recarga, queda de rede, suspensão/retomada, virada do dia | NÃO TESTADO | precisa de TV física; o mecanismo (snapshot, revisão e relógio do servidor) é o mesmo da TV pareada |
| Aviso de 6 s chegando 20 s atrasado | NÃO TESTADO nesta entrega | regra coberta pelos testes do motor de avisos (janela de 10 min, deduplicação) |
| Rollback sem apagar o D1 | NÃO TESTADO em ambiente | basta reverter o código: a tabela fica inerte e o pareamento legado segue funcionando |

## 5. Observações
- O modo quiosque, o desligamento e a suspensão da TV dependem do aparelho. O link não impede a TV de desligar; ao acordar, a página reconecta e mostra o ponto atual.
- Se `ZERO3_TV_LINK_KEY` for definido depois, todos os links mudam (novo segredo). Hoje vale a derivação do `CLERK_SECRET_KEY` de teste.
- Próximo passo proposto: homologar em **uma** TV antes de ampliar. Produção só com autorização separada.
