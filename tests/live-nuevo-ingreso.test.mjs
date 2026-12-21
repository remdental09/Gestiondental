import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanSpokenName, livePatientFunctions, livePatientNames, livePatientPending, prepareLivePatientIntake, spokenBirthDate, spokenEmail, spokenPhone, spokenRut } from '../lib/live-patient-intake.ts';
import { fieldValue } from '../lib/live-ui.ts';

// Datos inventados. 12.345.678-5 y 11.111.111-1 son RUT de ejemplo con dígito verificador correcto.
const today = '2026-12-09';

test('nuevo ingreso por voz: el RUT dictado con puntos y «raya» llega formateado', () => {
  for (const said of ['12.345.678 raya 5', '12.345.678-5', '12345678-5', '12 345 678 guion 5', 'rut 12.345.678 raya 5', 'RUT 12.345.678 dígito verificador 5', 'root 12.345.678 raya 5', 'el root es 12.345.678 raya 5', '12.345.678 – 5'])
    assert.deepEqual(spokenRut(said), { status: 'ok', rut: '12.345.678-5' }, said);
  assert.deepEqual(spokenRut('root 12.345.678 raya 4'), { status: 'invalid', heard: '12.345.678-4' }, 'corrige el rótulo oído, no el dígito verificador');
});

test('nuevo ingreso por voz: el RUT dicho en palabras, por cifras o con «punto» se convierte', () => {
  assert.deepEqual(spokenRut('doce millones trescientos cuarenta y cinco mil seiscientos setenta y ocho guion cinco'), { status: 'ok', rut: '12.345.678-5' });
  assert.deepEqual(spokenRut('once millones ciento once mil ciento once raya uno'), { status: 'ok', rut: '11.111.111-1' });
  assert.deepEqual(spokenRut('doce punto trescientos cuarenta y cinco punto seiscientos setenta y ocho raya cinco'), { status: 'ok', rut: '12.345.678-5' });
  assert.deepEqual(spokenRut('uno dos tres cuatro cinco seis siete ocho guion cinco'), { status: 'ok', rut: '12.345.678-5' });
});

test('nuevo ingreso por voz: un dígito verificador que no calza no se corrige: se pregunta', () => {
  assert.deepEqual(spokenRut('12.345.678 raya 4'), { status: 'invalid', heard: '12.345.678-4' });
  assert.deepEqual(spokenRut('12.345.678 guion ka'), { status: 'invalid', heard: '12.345.678-K' });
  assert.deepEqual(spokenRut('12.345.678'), { status: 'missing_dv', heard: '12.345.678' });
  assert.deepEqual(spokenRut('doce millones trescientos cuarenta y cinco mil seiscientos setenta y ocho'), { status: 'missing_dv', heard: '12.345.678' });
  assert.deepEqual(spokenRut('123456785'), { status: 'ok', rut: '12.345.678-5' });
  assert.deepEqual(spokenRut('12 345 678 5'), { status: 'ok', rut: '12.345.678-5' });
  assert.deepEqual(spokenRut('12,345,678-5.'), { status: 'ok', rut: '12.345.678-5' });
  assert.deepEqual(spokenRut('123456784'), { status: 'confirm', candidate: '12.345.678-4' });
  assert.deepEqual(spokenRut('no me acuerdo'), { status: 'unclear' });
  const intake = prepareLivePatientIntake({ name: 'Ana Prueba Ficticia', rut: '12.345.678 raya 4' }, today);
  assert.equal(intake.fields.rut, undefined);
  assert.equal(intake.problems[0].field, 'RUN / RUT');
  assert.match(intake.problems[0].message, /no lo cambies/);
});

test('nuevo ingreso por voz: fecha, teléfono y correo dictados quedan en el formato del formulario', () => {
  assert.deepEqual(spokenBirthDate('15/03/1980', today), { date: '1980-03-15' });
  assert.deepEqual(spokenBirthDate('quince de marzo de mil novecientos ochenta', today), { date: '1980-03-15' });
  assert.ok('problem' in spokenBirthDate('15/03/80', today));
  assert.ok('problem' in spokenBirthDate('31/02/1990', today));
  assert.ok('problem' in spokenBirthDate('01/01/2030', today));
  assert.deepEqual(spokenPhone('9 1234 5678'), { phone: '+56912345678' });
  assert.deepEqual(spokenPhone('nueve uno dos tres cuatro cinco seis siete ocho'), { phone: '+56912345678' });
  assert.deepEqual(spokenPhone('+56 9 1234 5678'), { phone: '+56912345678' });
  // Dictado en pares y decenas: antes los números en palabras se perdían y el celular quedaba con 8 cifras.
  assert.deepEqual(spokenPhone('nueve doce treinta y cuatro cincuenta y seis setenta y ocho'), { phone: '+56912345678' });
  assert.deepEqual(spokenPhone('nueve ochenta y siete sesenta y cinco cuarenta y tres veintiuno'), { phone: '+56987654321' });
  assert.deepEqual(spokenPhone('9 cero cinco doce treinta y cuatro cincuenta y seis'), { phone: '+56905123456' });
  assert.deepEqual(spokenPhone('más cincuenta y seis nueve uno dos tres cuatro cinco seis siete ocho'), { phone: '+56912345678' });
  assert.ok('problem' in spokenPhone('1234 5678'));
  assert.deepEqual(spokenEmail('ana punto prueba arroba ejemplo punto cl'), { email: 'ana.prueba@ejemplo.cl' });
});

test('nuevo ingreso por voz: basta con nombre y apellido; lo demás queda pendiente sin bloquear', () => {
  const basic = prepareLivePatientIntake({ name: 'ana prueba', save: true }, today);
  assert.deepEqual(basic, { fields: { name: 'Ana Prueba' }, problems: [], inferredGender: 'Femenino' });
  assert.deepEqual(livePatientPending({ name: 'Ana Prueba', rut: '', birthDate: '', phone: '' }), ['segundo apellido', 'RUT o pasaporte', 'fecha de nacimiento', 'teléfono']);
  const full = prepareLivePatientIntake({ name: 'Ana Prueba Ficticia', rut: '12.345.678 raya 5', birthDate: '15/03/1980', phone: '9 1234 5678' }, today);
  assert.deepEqual(full, { fields: { name: 'Ana Prueba Ficticia', rut: '12.345.678-5', docType: 'rut', birthDate: '1980-03-15', phone: '+56912345678' }, problems: [], inferredGender: 'Femenino' });
  assert.deepEqual(livePatientPending({ name: 'Ana Prueba Ficticia', rut: '12.345.678-5', birthDate: '1980-03-15', phone: '+56912345678' }), []);
  const onlyFirst = prepareLivePatientIntake({ name: 'Ana' }, today);
  assert.equal(onlyFirst.fields.name, undefined);
  assert.match(onlyFirst.problems[0].message, /apellido/);
  assert.equal(cleanSpokenName('María José de la Fuente'), 'María José de la Fuente');
  assert.equal(cleanSpokenName('maría josé de la fuente'), 'María José De La Fuente');
});

test('nuevo ingreso por voz: documento extranjero se acepta sin exigir dígito verificador', () => {
  assert.deepEqual(prepareLivePatientIntake({ name: 'Ana Prueba', rut: 'AB 123456', documentType: 'extranjero' }, today).fields, { name: 'Ana Prueba', rut: 'AB123456', docType: 'extranjero' });
});

test('fill_field: la fecha va en AAAA-MM-DD y el RUT dictado se formatea', () => {
  assert.equal(fieldValue({ type: 'date' }, 'Fecha de nacimiento', '15/03/1980'), '1980-03-15');
  assert.equal(fieldValue({ type: 'date' }, 'Fecha de nacimiento', '1980-03-15'), '1980-03-15');
  assert.equal(fieldValue({ type: 'date' }, 'Fecha de nacimiento', 'ayer'), null);
  assert.equal(fieldValue({ type: 'text' }, 'RUN / RUT', '12.345.678 raya 5'), '12.345.678-5');
  assert.equal(fieldValue({ type: 'text' }, 'RUN / RUT', 'root 12.345.678 raya 5'), '12.345.678-5');
  assert.equal(fieldValue({ type: 'text' }, 'Motivo de consulta', '12.345.678 raya 5'), '12.345.678 raya 5');
});

test('nuevo ingreso por voz: la herramienta está declarada, conectada y explicada a Niza', () => {
  assert.deepEqual([...livePatientNames], livePatientFunctions.map(f => f.name));
  assert.equal(livePatientFunctions[0].parameters.required, undefined, 'ningún dato es obligatorio en la llamada');
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /livePatientNames\.has\(item\.name\)/);
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  assert.match(clinical, /livePatientFunctions/);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /fill_new_patient_form/);
  assert.match(session, /Basta con nombre y un apellido/);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /onNewPatient=\{liveNewPatient\}/);
});

test('nuevo ingreso por voz: reconoce a un paciente que ya tiene ficha (mismo RUT o mismo nombre)', async () => {
  const { registeredMatches } = await import('../lib/live-patient-intake.ts');
  const patients = [
    { id: 1, name: 'Ana Prueba Ficticia', rut: '123456785', birthDate: '1980-03-15' },
    { id: 2, name: 'Bruno Ensayo', rut: '', birthDate: '' },
  ];
  assert.deepEqual(registeredMatches({ name: 'Otra Persona', rut: '12.345.678-5', docType: 'rut' }, patients).byRut.map(p => p.id), [1]);
  assert.deepEqual(registeredMatches({ name: 'ana prueba' }, patients).byName.map(p => p.id), [1], 'nombre más corto que el guardado');
  assert.deepEqual(registeredMatches({ name: 'Bruno Ensayo Simulado' }, patients).byName.map(p => p.id), [2], 'nombre más largo que el guardado');
  assert.deepEqual(registeredMatches({ name: 'Carla Nueva' }, patients), { byRut: [], byName: [] });
  assert.equal(prepareLivePatientIntake({ name: 'Ana Prueba', differentPerson: true }, today).differentPerson, true);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /alreadyRegistered:true/);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  // La regla de paciente existente o nuevo va en cada sesión desde el manual de Niza (lib/niza-manual.ts).
  assert.match(session, /NIZA_MANUAL_INSTRUCTION/);
  const { NIZA_MANUAL_INSTRUCTION } = await import('../lib/niza-manual.ts');
  assert.match(NIZA_MANUAL_INSTRUCTION, /Paciente existente o nuevo/);
  assert.match(session, /Suena fluida y natural/);
});

test('find_patient y las demás funciones de ficha entienden el RUT dictado', () => {
  const mcp = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8');
  assert.match(mcp, /const query = spokenRutText\(/);
  assert.match(mcp, /rutRaw = documentArg\(args\.rut/);
});


test('RUN/RUT: variantes de habla chilena, separadores repetidos y dígito ausente', () => {
  for (const said of [
    'RUN/RUT 12.345.678-5',
    'el número de RUN es 12.345.678 guion dígito verificador cinco',
    'RUT 12.345.678 - verificador cinco',
    'doce trescientos cuarenta y cinco seiscientos setenta y ocho cinco',
    'doce punto trescientos cuarenta y cinco punto seiscientos setenta y ocho guion cinco',
    'uno dos tres cuatro cinco seis siete ocho cinco',
  ]) {
    assert.deepEqual(spokenRut(said), { status: 'ok', rut: '12.345.678-5' }, said);
    assert.equal(prepareLivePatientIntake({ rut: said }, today).fields.rut, '12.345.678-5', said);
  }
  assert.deepEqual(spokenRut('doce trescientos cuarenta y cinco seiscientos setenta y ocho'), { status: 'missing_dv', heard: '12.345.678' });
  assert.deepEqual(spokenRut('RUN 12.345.678 guion dígito verificador cuatro'), { status: 'invalid', heard: '12.345.678-4' });
  assert.equal(prepareLivePatientIntake({ rut: '12.345.678 guion dígito verificador cuatro' }, today).fields.rut, undefined);
  assert.deepEqual(spokenRut('uno dos tres cuatro cinco seis siete ocho cuatro'), { status: 'invalid', heard: '12.345.678-4' });
  assert.deepEqual(spokenRut('1 2 3 4 5 6 7 0 guion letra ka'), { status: 'ok', rut: '12.345.670-K' });
});
