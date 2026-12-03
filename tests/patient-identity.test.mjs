import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestStoredNameMatches, hasFourNameParts, hasMinimumPatientName, minimumNameRequiredMessage, pendingPatientData, storedNameMatchScore } from '../app/patient-identity.ts';

test('reconoce el nombre completo (nombre y dos apellidos) sin inferirlo', () => {
  assert.equal(hasFourNameParts('Paciente Demo'), false);
  assert.equal(hasFourNameParts('Paciente Ficticia Demo'), true);
  assert.equal(hasFourNameParts('Paciente Prueba Ficticia Demo'), true);
  assert.equal(hasFourNameParts('  Ana   María Pérez de la Cruz  '), true);
  assert.equal(hasFourNameParts('Ana 123 Pérez Rojas'), false);
});

test('acepta como mejor coincidencia una ficha cuyo nombre guardado tiene menos componentes', () => {
  assert.equal(storedNameMatchScore('Paciente Prueba Ficticia Demo', 'Paciente Ficticia Demo'), 3);
  assert.equal(storedNameMatchScore('Paciente Prueba Ficticia Demo', 'Paciente Prueba Ficticia Demo'), 4);
  assert.equal(storedNameMatchScore('Paciente Prueba Ficticia Demo', 'Paciente Rojas'), 0);
  const matches = bestStoredNameMatches('Paciente Prueba Ficticia Demo', [
    { id: 1, name: 'Paciente Ficticia Demo' },
    { id: 2, name: 'Paciente Prueba Ficticia Demo' },
    { id: 3, name: 'Paciente Rojas' },
  ]);
  assert.deepEqual(matches.map(patient => patient.id), [2]);
});

test('el ingreso solo exige nombre y un apellido; segundo apellido y fecha de nacimiento se advierten', () => {
  assert.equal(hasMinimumPatientName('Paciente'), false);
  assert.equal(hasMinimumPatientName('Paciente 123'), false);
  assert.equal(hasMinimumPatientName('Paciente Demo'), true);
  assert.match(minimumNameRequiredMessage(), /un apellido/i);
  assert.deepEqual(pendingPatientData('Paciente Demo', ''), ['segundo apellido', 'fecha de nacimiento']);
  assert.deepEqual(pendingPatientData('Paciente Ficticia Demo', '1990-01-01'), []);
});

test('el formulario y el servidor no bloquean por datos pendientes, y «Editar datos» permite completar la fecha', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /missingFields\.push\("Fecha de nacimiento"\)|Fecha de nacimiento \*/);
  assert.match(page, /data-testid="patient-pending-data"/);
  assert.match(page, /data-testid="patient-birth-edit"/);
  const route = readFileSync(new URL('../app/api/clinical/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(route, /fecha de nacimiento es obligatoria/i);
  assert.match(route, /if \(!hasMinimumPatientName\(name\)\)/);
});
