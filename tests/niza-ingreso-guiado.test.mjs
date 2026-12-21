import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NEW_PATIENT_STEPS, livePatientFunctions, newPatientGuide, parseNewPatientSkip, prepareLivePatientIntake } from '../lib/live-patient-intake.ts';

// Pedido de Luis (10-dic-2026): el ingreso de un paciente nuevo debe ir caja por caja hasta que el dentista diga «está bien».
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const empty = { name: '', rut: '', phone: '', birthDate: '', occupation: '', email: '', reason: '' };

test('el ingreso guiado pregunta una caja a la vez, en orden', () => {
  assert.deepEqual(NEW_PATIENT_STEPS.map(step => step.key), ['name', 'rut', 'phone', 'birthDate', 'gender', 'maritalStatus', 'occupation', 'nationality', 'education', 'email', 'reason']);
  let guide = newPatientGuide(empty);
  assert.equal(guide.asking, 'name');
  assert.match(guide.nextQuestion, /Nombre y apellido/);
  assert.equal(guide.canSave, false);
  guide = newPatientGuide({ ...empty, name: 'Ana Prueba' });
  assert.equal(guide.asking, 'rut');
  assert.equal(guide.canSave, true);
  assert.match(guide.message, /está bien/);
  guide = newPatientGuide({ ...empty, name: 'Ana Prueba', rut: '12.345.678-5' });
  assert.equal(guide.asking, 'phone');
  assert.deepEqual(guide.remaining, ['teléfono', 'fecha de nacimiento', 'género', 'estado civil', 'profesión u ocupación', 'nacionalidad', 'nivel educacional', 'correo electrónico', 'motivo de consulta']);
});

test('una caja saltada no se vuelve a preguntar y al final se ofrece guardar', () => {
  const draft = { ...empty, name: 'Ana Prueba', rut: '12.345.678-5' };
  assert.equal(newPatientGuide(draft, ['phone']).asking, 'birthDate');
  const done = newPatientGuide({ ...draft, phone: '+56912345678', birthDate: '1980-03-15', gender: 'Femenino', maritalStatus: 'Soltero/a', occupation: 'Profesora', nationality: 'Chileno/a', education: 'Universitaria', email: 'ana@gmail.com', reason: 'Control' });
  assert.equal(done.asking, undefined);
  assert.match(done.message, /¿Lo guardo\?/);
  assert.equal(newPatientGuide(draft, ['phone', 'birthDate', 'gender', 'maritalStatus', 'occupation', 'nationality', 'education', 'email', 'reason']).nextQuestion, undefined);
  // El nombre no se salta: sin él no hay ficha.
  assert.deepEqual(parseNewPatientSkip(['name', 'phone', 'phone', 'nada']), ['phone']);
  assert.deepEqual(parseNewPatientSkip('rut'), ['rut']);
  assert.equal(newPatientGuide(empty, ['name']).asking, 'name');
});

test('fill_new_patient_form recibe skip y Niza sabe cuándo guardar', () => {
  assert.deepEqual(prepareLivePatientIntake({ skip: ['phone'] }, '2026-12-10').skip, ['phone']);
  assert.equal(prepareLivePatientIntake({ name: 'Ana Prueba' }, '2026-12-10').skip, undefined);
  const tool = livePatientFunctions[0];
  assert.ok(tool.parameters.properties.skip);
  assert.match(tool.description, /nextQuestion/);
  assert.match(tool.parameters.properties.save.description, /está bien/);
  const session = (read('../app/api/live/session/route.ts') + read('../lib/niza-instructions.ts'));
  assert.match(session, /GUIADO caja por caja/);
  assert.match(session, /«está bien», «ok», «con eso basta»/);
});

test('la pantalla guía el ingreso y solo guarda con save=true', () => {
  const page = read('../app/page.tsx');
  assert.match(page, /newPatientGuide\(\{\.\.\.draft,\.\.\.liveProfilePatch\(profileRef\.current\)\},newPatientSkippedRef\.current,newPatientQuickRef\.current\)/);
  assert.match(page, /nextQuestion:guide\.nextQuestion/);
  assert.match(page, /inProgress:true/);
  assert.match(page, /falta el nombre y al menos un apellido/);
  assert.match(read('../lib/niza-manual.ts'), /Está bien, con eso es suficiente/);
});

test('con solo el nombre pregunta el apellido y no ofrece guardar (revisión de Codex)', () => {
  const guide = newPatientGuide({ ...empty, name: 'Ana' }, ['rut', 'phone', 'birthDate', 'gender', 'maritalStatus', 'occupation', 'nationality', 'education', 'email', 'reason']);
  assert.equal(guide.asking, 'name');
  assert.match(guide.nextQuestion, /apellido/);
  assert.equal(guide.canSave, false);
  assert.doesNotMatch(guide.message, /¿Lo guardo\?/);
  assert.equal(newPatientGuide({ ...empty, name: 'Ana Prueba' }, ['rut', 'phone', 'birthDate', 'gender', 'maritalStatus', 'occupation', 'nationality', 'education', 'email', 'reason']).nextQuestion, undefined);
  // Las cajas saltadas se limpian en la ruta común de apertura del formulario.
  assert.match(read('../app/page.tsx'), /const openNewPatientForm=\(text:string\)=>\{newPatientSkippedRef\.current=\[\];/);
});
