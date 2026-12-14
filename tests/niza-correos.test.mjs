import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emailConfirmHint, emailFromInput, isValidEmailAddress, readEmailAloud, spokenEmail, spokenEmailDetails } from '../lib/spoken-email.ts';
import { fieldValue } from '../lib/live-ui.ts';
import { describeLiveWrite } from '../lib/live-voice-confirm.ts';

// Pedido de Luis (10-dic-2026): Niza dejaba «Victoria Retamal Sepúlveda arroba gmail» escrito en la caja del correo.
// Nombres inventados; ninguno es un paciente real.
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('correos dictados de Gmail, Hotmail, Outlook y Yahoo se arman bien', () => {
  const cases = {
    'victoria punto retamal arroba gmail punto com': 'victoria.retamal@gmail.com',
    'Ana Prueba arroba gmail': 'anaprueba@gmail.com',
    'ana punto perez arroba hotmail punto com': 'ana.perez@hotmail.com',
    'ana punto perez arroba jotmail': 'ana.perez@hotmail.com',
    'juan guion bajo perez arroba outlook punto cl': 'juan_perez@outlook.cl',
    'juan arroba aut look': 'juan@outlook.com',
    'pedro arroba yahoo punto es': 'pedro@yahoo.es',
    'pedro arroba ya ju': 'pedro@yahoo.com',
    'ana arroba g mail punto con': 'ana@gmail.com',
    'jota pe ere arroba gmail punto com': 'jpr@gmail.com',
    'maria guion soto 1980 arroba hotmail punto com': 'maria-soto1980@hotmail.com',
    'ana punto prueba arroba ejemplo punto cl': 'ana.prueba@ejemplo.cl',
    'luis.prueba@gmail.com': 'luis.prueba@gmail.com',
    'Ana Prueba @ Gmail . com': 'anaprueba@gmail.com',
  };
  for (const [said, email] of Object.entries(cases)) assert.deepEqual(spokenEmail(said), { email }, said);
  // Si no dijo la terminación del proveedor, la app agrega «.com» y lo deja dicho para leerlo de vuelta.
  assert.deepEqual(spokenEmailDetails('ana arroba gmail'), { email: 'ana@gmail.com', assumedEnding: '.com' });
});

test('si no se entiende, no se inventa: se pide deletrear', () => {
  for (const said of ['sin correo', 'ana arroba', 'arroba gmail', 'ana arroba algo'])
    assert.ok('problem' in spokenEmail(said), said);
});

test('las cajas de correo nunca quedan con «arroba» escrito', () => {
  assert.equal(fieldValue({ type: 'email' }, 'Correo electrónico', 'Ana Prueba arroba gmail'), 'anaprueba@gmail.com');
  assert.equal(fieldValue({ type: 'text' }, 'Correo electrónico', 'ana punto prueba arroba hotmail punto com'), 'ana.prueba@hotmail.com');
  assert.equal(fieldValue({ type: 'email' }, 'Correo electrónico', 'no sé'), null);
  assert.equal(fieldValue({ type: 'email' }, 'Correo electrónico', ''), '');
  // Otras cajas siguen igual.
  assert.equal(fieldValue({ type: 'text' }, 'Observaciones', 'ana arroba gmail'), 'ana arroba gmail');
});

test('Niza lee el correo de vuelta antes de guardarlo', () => {
  assert.equal(readEmailAloud('victoria.retamal@gmail.com'), 'victoria punto retamal arroba gmail punto com');
  assert.match(emailConfirmHint('ana@gmail.com'), /ana arroba gmail punto com/);
  assert.match(describeLiveWrite('update_patient_contact', { patientId: 1, email: 'ana punto prueba arroba jotmail' }), /ana punto prueba arroba hotmail punto com/);
  assert.equal(emailFromInput('Ana@Ejemplo.cl'), 'ana@ejemplo.cl');
  assert.equal(emailFromInput('ana arroba gmail'), 'ana@gmail.com');
  assert.match(read('../app/mcp/route.ts'), /email = emailFromInput\(string\(args\.email, 254\)\)/);
  assert.match(read('../app/mcp/route.ts'), /hasEmail \? emailFromInput\(string\(args\.email, 254\)\)/);
  assert.match((read('../app/api/live/session/route.ts') + read('../lib/niza-instructions.ts')), /Nunca dejes la palabra «arroba» escrita en la caja/);
  assert.match(read('../lib/live-computer.ts'), /emailConfirmHint\(converted\)/);
});

test('correos sin tildes, en minúscula y con las reglas de formato (pedido de Luis)', () => {
  assert.deepEqual(spokenEmail('José Muñoz arroba Gmail punto com'), { email: 'josemunoz@gmail.com' });
  assert.equal(emailFromInput('  María.Núñez@Hotmail.COM '), 'maria.nunez@hotmail.com');
  for (const ok of ['ana@gmail.com', 'ana.perez+citas@outlook.cl', 'a_b-c@mi-clinica.cl', 'x1@yahoo.es']) assert.equal(isValidEmailAddress(ok), true, ok);
  for (const bad of ['Ana@gmail.com', 'ana..perez@gmail.com', '.ana@gmail.com', 'ana.@gmail.com', 'ana@gmail', 'ana@-gmail.com', 'ana@gmail-.com', 'ana@gmail.c', 'ana@@gmail.com', 'ána@gmail.com', 'ana perez@gmail.com', 'a'.repeat(65) + '@gmail.com'])
    assert.equal(isValidEmailAddress(bad), false, bad);
});

test('al guardar la ficha (formulario o Niza) el correo queda en minúscula y sin tildes', () => {
  const clinical = read('../app/api/clinical/route.ts');
  assert.match(clinical, /email = emailFromInput\(string\(input\.email, 254\)\)/);
  assert.match(clinical, /emailFromInput\(string\(input\.email, 254\)\) : patient\.email/);
});
