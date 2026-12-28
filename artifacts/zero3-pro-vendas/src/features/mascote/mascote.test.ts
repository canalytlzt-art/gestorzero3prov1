import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { Mascote, type Estado } from './index';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('./movimento.css', import.meta.url), 'utf8');

const duracoes = {
  aquecimento: '1.6s',
  contagem: '250ms',
  esforco: '1.2s',
  descanso: '2s',
  'ultimo-round': '450ms',
  concluido: '800ms',
  pr: '700ms',
  ranking: '450ms',
  meta: '600ms',
  lotado: '400ms',
  erro: '300ms',
  vazio: '550ms',
  carregando: '900ms',
  pausa: '180ms',
};
for (const estado of Object.keys(duracoes) as Estado[]) {
  test(estado, () => {
    const markup = renderToStaticMarkup(createElement(Mascote, { estado }));
    if (estado === 'carregando') expect(markup).toBe('');
    else {
      expect(markup).toContain('z3-m-' + estado);
      expect(markup).toContain('class="visor"');
      expect(markup).not.toContain('#');
    }
    expect(
      css
        .split('}')
        .some(
          (rule) =>
            rule.includes('.z3-m-' + estado + ' ') &&
            rule.includes('animation:') &&
            rule.includes(duracoes[estado]),
        ),
    ).toBe(true);
  });
}
test('o número acompanha o relógio mesmo sem movimento', () => {
  for (const segundo of [3, 2, 1] as const) {
    const markup = renderToStaticMarkup(
      createElement(Mascote, { estado: 'contagem', segundo }),
    );
    expect(markup.split('>' + segundo + '</text>')).toHaveLength(3);
  }
});
test('só ativa movimento com no-preference', () => {
  const media = css.match(
    /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/,
  );
  expect(media).toBeTruthy();
  expect(css.replace(media![0], '')).not.toMatch(/animation\s*:/);
});

import { MascoteTimer } from './timer';
import type { ClockPosition } from '@workspace/timer-engine';
test('o relógio seleciona aquecimento, contagem e pausa manual', () => {
  const frame = (remainingMs: number, phase = 'preparing') =>
    renderToStaticMarkup(
      createElement(MascoteTimer, {
        pos: { phase, remainingMs, segment: { kind: 'prep' } } as ClockPosition,
      }),
    );
  expect(frame(3001)).toContain('z3-m-aquecimento');
  expect(frame(3000)).toContain('>3</text>');
  expect(frame(1999)).toContain('>2</text>');
  expect(frame(1)).toContain('>1</text>');
  expect(frame(1, 'paused')).toContain('z3-m-pausa');
});

test('TV: o 03 fica sempre visível (também sem aula) e some com aviso, avatar, campanha ou alerta', async () => {
  const { mascoteTvVisivel } = await import('./timer');
  const pos = { phase: 'running' } as never;
  const base = { pos, alerta: false, aviso: false, avatar: false, campanha: false };
  expect(mascoteTvVisivel(base)).toBe(true);
  expect(mascoteTvVisivel({ ...base, pos: null })).toBe(true);
  for (const k of ['alerta', 'aviso', 'avatar', 'campanha'] as const)
    expect(mascoteTvVisivel({ ...base, [k]: true })).toBe(false);
});
