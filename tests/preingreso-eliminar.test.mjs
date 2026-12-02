import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clinicalActionDenied } from '../lib/role-policy.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('cada preingreso pendiente tiene su basurero con confirmación', () => {
  const page = read('app/page.tsx');
  assert.match(page, /data-testid="patient-intake-discard"/);
  assert.match(page, /Eliminar el preingreso de \$\{intake\.name\}/);
  assert.match(page, /window\.confirm\(`¿Eliminar el preingreso de/);
  assert.match(page, /action:"discardPatientIntake"/);
  assert.match(page, /id="patient-intake-select"/, 'el foco desde «Preingresos recibidos» sigue funcionando');
});

test('el servidor solo elimina preingresos pendientes del propio espacio, nunca uno ya convertido en ficha', () => {
  const route = read('app/api/clinical/route.ts');
  const block = route.slice(route.indexOf('action === "discardPatientIntake"'), route.indexOf('action === "createPatient"'));
  assert.match(block, /eq\(patientIntakeLinks\.ownerId, ownerId\)/);
  assert.match(block, /isNull\(patientIntakeLinks\.patientId\)/);
  assert.match(block, /isNotNull\(patientIntakeLinks\.submittedName\)/);
  assert.match(block, /\.delete\(patientIntakeLinks\)/);
});

test('recepción y asistente no pueden eliminar preingresos', () => {
  assert.ok(clinicalActionDenied('asistente', 'discardPatientIntake'));
  assert.ok(clinicalActionDenied('recepcion', 'discardPatientIntake'));
  assert.equal(clinicalActionDenied('titular', 'discardPatientIntake'), null);
});
