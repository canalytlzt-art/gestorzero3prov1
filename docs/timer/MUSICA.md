# Música na TV — análise e arquitetura

Pesquisa completa com fontes: `docs/timer/PESQUISA.md` (seção 6).

## Conclusões
- **Spotify:** termos de uso restringem o serviço a uso pessoal e não comercial; a Developer Policy proíbe produtos comerciais/para empresas e exibição de metadados desacoplada. **Não usar** para tocar ou exibir "tocando agora" na academia.
- **Licenciamento no Brasil:** execução pública em academias é cobrada pelo ECAD, independentemente do provedor.
- **Provedores comerciais** (ex.: Soundtrack): oferecem API (GraphQL/assinaturas) para "now playing", mas exigem contrato e credenciais. Disponibilidade no Brasil não confirmada.

## Implementado nesta versão
- `MusicProvider` abstrato (`src/features/timer/music/music-provider.ts`) com estados conectado/desconectado/tocando/pausado/erro.
- `noMusicProvider` (produção) e `demoMusicProvider` (prévia, dados fictícios marcados na tela).
- Painel opcional na TV (`display.showMusic`), totalmente independente do cronômetro: erros do provedor não afetam a aula.

## Contrato para um provedor futuro
`subscribe(callback)` deve emitir `MusicSnapshot { providerId, providerLabel, state, track?, artist?, progress?, device?, demo }`. Credenciais ficam no Worker (secret), nunca no navegador da TV; a TV recebe apenas o snapshot via estado da sala ou endpoint próprio.
