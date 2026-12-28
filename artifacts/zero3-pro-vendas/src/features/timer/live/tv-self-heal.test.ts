import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIN_RELOAD_GAP_MS, OFFLINE_RELOAD_MS, decideTvReload, mainScriptOf, type TvHealState } from './tv-self-heal';

// 28/12/2026 15:00 em Brasília (UTC-3).
const AFTERNOON = Date.UTC(2026, 11, 28, 18, 0, 0);
const NIGHT = Date.UTC(2026, 11, 29, 7, 10, 0); // 04:10 de 29/12 em Brasília
const base = (over: Partial<TvHealState> = {}): TvHealState => ({
  now: AFTERNOON, startedAt: AFTERNOON - 3600_000, disconnectedSince: null, networkUp: true,
  sessionBusy: false, newBuild: false, lastNightly: null, lastReloadAt: null, ...over,
});

test('TV: conectada e sem novidade não recarrega', () => {
  assert.equal(decideTvReload(base()), null);
});

test('TV: presa sem conexão por mais de 5 min com rede → recarrega; sem rede, mantém a contagem local', () => {
  assert.equal(decideTvReload(base({ disconnectedSince: AFTERNOON - OFFLINE_RELOAD_MS + 1000 })), null);
  assert.equal(decideTvReload(base({ disconnectedSince: AFTERNOON - OFFLINE_RELOAD_MS - 1000 })), 'offline');
  assert.equal(decideTvReload(base({ disconnectedSince: AFTERNOON - OFFLINE_RELOAD_MS * 3, networkUp: false })), null);
  // Mesmo com treino rodando: sem conexão a TV já não recebe comandos.
  assert.equal(decideTvReload(base({ disconnectedSince: AFTERNOON - OFFLINE_RELOAD_MS * 2, sessionBusy: true })), 'offline');
});

test('TV: publicação nova só recarrega sem treino rodando', () => {
  assert.equal(decideTvReload(base({ newBuild: true, sessionBusy: true })), null);
  assert.equal(decideTvReload(base({ newBuild: true })), 'build');
});

test('TV: recarga noturna 04:00–04:30, uma vez por noite, só com mais de 6 h no ar', () => {
  assert.equal(decideTvReload(base({ now: NIGHT, startedAt: NIGHT - 7 * 3600_000 })), 'nightly');
  assert.equal(decideTvReload(base({ now: NIGHT, startedAt: NIGHT - 2 * 3600_000 })), null);
  assert.equal(decideTvReload(base({ now: NIGHT, startedAt: NIGHT - 7 * 3600_000, lastNightly: '2026-12-29' })), null);
  assert.equal(decideTvReload(base({ now: NIGHT, startedAt: NIGHT - 7 * 3600_000, sessionBusy: true })), null);
});

test('TV: nunca recarrega duas vezes em menos de 10 min', () => {
  assert.equal(decideTvReload(base({ newBuild: true, lastReloadAt: AFTERNOON - MIN_RELOAD_GAP_MS + 1000 })), null);
  assert.equal(decideTvReload(base({ newBuild: true, lastReloadAt: AFTERNOON - MIN_RELOAD_GAP_MS - 1000 })), 'build');
});

test('TV: identifica o script principal do build no index.html', () => {
  assert.equal(mainScriptOf('<script type="module" crossorigin src="/assets/index-Ab12.js"></script>'), '/assets/index-Ab12.js');
  assert.equal(mainScriptOf('<script type="module" src="/src/main.tsx"></script>'), null);
});
