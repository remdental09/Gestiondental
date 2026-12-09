import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyPatientMatches, phoneticKey, tokenScore } from '../lib/patient-fuzzy.ts';

const patients = [
  { id: 1, name: 'Juan Carlos Pérez González' },
  { id: 2, name: 'María José Soto Vega' },
  { id: 3, name: 'Juana Pérez Rojas' },
  { id: 4, name: 'Guillermo Vásquez Ibáñez' },
  { id: 5, name: 'Yolanda Zúñiga Peña' },
];
const ids = (term) => fuzzyPatientMatches(term, patients).matches.map(p => p.id);

test('encuentra con nombre y un apellido aunque la ficha tenga nombres del medio', () => {
  assert.equal(ids('Juan Perez')[0], 1);
  assert.deepEqual(ids('maria soto'), [2]);
});

test('encuentra solo por apellido o solo por nombre', () => {
  assert.deepEqual(ids('Soto'), [2]);
  assert.deepEqual(ids('Perez').sort(), [1, 3]);
});

test('tolera letras que suenan igual y errores de una letra al oír el nombre', () => {
  assert.equal(phoneticKey('vasquez'), phoneticKey('basques'));
  assert.deepEqual(ids('Gilermo Basques'), [4]);
  assert.deepEqual(ids('Yolanda Zuniga'), [5]);
  assert.ok(tokenScore('peres', 'perez') > 0);
});

test('un nombre que no existe no inventa coincidencias, pero sugiere parecidos', () => {
  const none = fuzzyPatientMatches('Roberto Mendoza', patients);
  assert.deepEqual(none.matches, []);
  assert.deepEqual(none.partial, []);
  const some = fuzzyPatientMatches('Juan Mendoza', patients);
  assert.deepEqual(some.matches, []);
  assert.equal(some.partial[0].id, 1);
});

test('ordena primero la ficha más parecida', () => {
  const found = fuzzyPatientMatches('Juana Perez', patients).matches.map(p => p.id);
  assert.equal(found[0], 3);
});
