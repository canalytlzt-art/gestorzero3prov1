import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandSelector, legacyCss, legacyDeclarations, parseCss, serializeCss } from './tv-legacy-css';

test('CSS legado: desfaz @layer na ordem declarada, regras sem camada por Ãºltimo', () => {
  const css = '@layer theme,base,utilities;.solta{color:red}@layer utilities{.u{margin:0}}@layer base{h1{font-size:2em}}@layer theme{:root{--c:#04bedf}}';
  const out = legacyCss(css);
  assert.ok(!out.includes('@layer'));
  assert.equal(out, ':root{--c:#04bedf}h1{font-size:2em}.u{margin:0}.solta{color:red}');
});

test('CSS legado: o reset do preflight nÃ£o cai por causa de um seletor novo na lista', () => {
  const out = legacyCss('@layer base{*,:after,:before,::backdrop,::file-selector-button{box-sizing:border-box;margin:0}}');
  assert.match(out, /(^|})\*\{box-sizing:border-box;margin:0}/);
  assert.match(out, /::file-selector-button\{box-sizing:border-box;margin:0}/);
});

test('CSS legado: expande :where/:is e mantÃ©m @media aninhado', () => {
  assert.deepEqual(expandSelector(':where(select:is([multiple],[size])) optgroup'), ['select[multiple] optgroup', 'select[size] optgroup']);
  assert.deepEqual(expandSelector('.a :where(.b>.c)'), ['.a .b>.c']);
  const out = legacyCss('@layer utilities{@media (min-width:40rem){:where(.space-y-2>:not(:last-child)){margin-top:.5rem}}}');
  assert.equal(out, '@media (min-width:40rem){.space-y-2>:not(:last-child){margin-top:.5rem}}');
});

test('CSS legado: translate/scale/rotate viram transform; valores iniciais --tw sempre aplicados', () => {
  assert.equal(legacyDeclarations('--tw-translate-x:-50%;translate:var(--tw-translate-x) var(--tw-translate-y)'), '--tw-translate-x:-50%;transform:translate(var(--tw-translate-x),var(--tw-translate-y))');
  assert.equal(legacyDeclarations('rotate:45deg'), 'transform:rotate(45deg)');
  assert.equal(legacyDeclarations('scale:1.1'), 'transform:scale(1.1,1.1)');
  const out = legacyCss('@layer properties{@supports ((-webkit-hyphens: none) and (not (margin-trim: inline))){*,:before{--tw-translate-x:0}}}');
  assert.equal(out, '*,:before{--tw-translate-x:0}');
});

test('CSS legado: strings, url() e @font-face/@keyframes preservados', () => {
  const css = '@font-face{font-family:M;src:url("a;b{}.woff2")}@keyframes s{to{transform:rotate(1turn)}}.x:after{content:"}{;"}';
  assert.equal(serializeCss(parseCss(css)), css);
  assert.equal(legacyCss(css), css);
});
