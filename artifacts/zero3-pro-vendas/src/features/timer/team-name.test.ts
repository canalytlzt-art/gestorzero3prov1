import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTimeOfTitle, teamName } from './team-name';

test('TV: nome da turma vem da descrição do horário', () => {
  assert.equal(teamName('Winx', '06:00'), 'Turma Winx');
  assert.equal(teamName('  turma winx ', '06:00'), 'turma winx');
  assert.equal(teamName('Turma das 6h 🔥', '06:00'), 'Turma das 6h 🔥');
  assert.equal(teamName('Turmalina', '06:00'), 'Turma Turmalina');
});

test('TV: sem descrição, o nome sai do horário da aula', () => {
  assert.equal(teamName(null, '06:00'), 'Turma das 6');
  assert.equal(teamName('', '07:30'), 'Turma das 7h30');
  assert.equal(teamName(undefined, '18:00'), 'Turma das 18');
  assert.equal(teamName(null, '01:00'), 'Turma da 1');
  assert.equal(teamName(null, '00:00'), 'Turma da meia-noite');
  assert.equal(teamName(null, null), null);
  assert.equal(teamName(null, '6h'), null);
});

test('TV: horário do título da sessão', () => {
  assert.equal(startTimeOfTitle('06:00 · CrossFit'), '06:00');
  assert.equal(startTimeOfTitle('Cronômetro rápido'), null);
});
