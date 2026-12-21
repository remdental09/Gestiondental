import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkProfessional, professionalForEmail, defaultAgendaProfessional, initialAgendaFilter, PROFESSIONAL_COLUMNS_DDL } from '../lib/professionals.ts';

const src = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// Datos ficticios.
const equipo = [
  { id: 1, active: true, email: 'titular@ejemplo.cl' },
  { id: 2, active: true, email: 'camila@ejemplo.cl' },
  { id: 3, active: false, email: 'antigua@ejemplo.cl' },
  { id: 4, active: true, email: '' },
];

test('el correo de quien entra lo une con su profesional activo, sin importar mayúsculas', () => {
  assert.equal(professionalForEmail(equipo, 'Camila@Ejemplo.CL '), 2);
  assert.equal(professionalForEmail(equipo, 'antigua@ejemplo.cl'), null, 'un profesional inactivo no cuenta');
  assert.equal(professionalForEmail(equipo, 'otra@ejemplo.cl'), null);
  assert.equal(professionalForEmail(equipo, ''), null, 'sin correo no se adivina');
  assert.equal(professionalForEmail(equipo, null), null);
});

test('con varios profesionales la agenda abre en el propio; con uno o sin vínculo, en todos', () => {
  assert.equal(defaultAgendaProfessional(equipo, 2), 2);
  assert.equal(defaultAgendaProfessional(equipo, null), '');
  assert.equal(defaultAgendaProfessional(equipo, 3), '', 'su profesional está inactivo');
  assert.equal(defaultAgendaProfessional([{ id: 1, active: true }], 1), '', 'con un solo profesional no hay nada que filtrar');
  assert.equal(defaultAgendaProfessional([{ id: 1, active: true }, { id: 2, active: false }], 1), '', 'un solo activo');
});

test('lo que la persona eligió la última vez gana, si todavía vale', () => {
  assert.equal(initialAgendaFilter(equipo, 2, 'all'), '', 'eligió ver todos');
  assert.equal(initialAgendaFilter(equipo, 2, '1'), 1, 'eligió otro profesional');
  assert.equal(initialAgendaFilter(equipo, 2, '3'), 2, 'ese profesional ya está inactivo: vuelve al propio');
  assert.equal(initialAgendaFilter(equipo, 2, '99'), 2, 'ya no existe');
  assert.equal(initialAgendaFilter(equipo, 2, 'basura'), 2);
  assert.equal(initialAgendaFilter(equipo, 2, null), 2, 'primera vez');
  assert.equal(initialAgendaFilter(equipo, null, null), '');
});

test('el correo del profesional se valida y no se repite', () => {
  const otros = [{ id: 1, name: 'Luis Ficticio', email: 'luis@ejemplo.cl' }];
  const ok = checkProfessional({ name: 'Camila Ficticia', email: ' Camila@Ejemplo.cl ' }, otros);
  assert.equal(ok.ok, true); assert.equal(ok.email, 'camila@ejemplo.cl');
  assert.equal(checkProfessional({ name: 'Camila Ficticia' }, otros).email, '', 'es opcional');
  assert.equal(checkProfessional({ name: 'Camila Ficticia', email: 'no-es-correo' }, otros).ok, false);
  assert.match(checkProfessional({ name: 'Camila Ficticia', email: 'LUIS@ejemplo.cl' }, otros).error, /otro profesional/);
  assert.equal(checkProfessional({ name: 'Luis Ficticio', email: 'luis@ejemplo.cl' }, otros, 1).ok, true, 'el mismo profesional puede conservar su correo');
});

test('el correo es una columna nueva y opcional: no toca lo que ya hay', () => {
  assert.ok(PROFESSIONAL_COLUMNS_DDL.some(sql => /ALTER TABLE professionals ADD COLUMN email TEXT NOT NULL DEFAULT ''/.test(sql)));
  const db = src('app/professionals-db.ts');
  assert.match(db, /SELECT id, name, specialty, rut, color, active, is_owner, email, default_box_id FROM professionals/);
  assert.match(db, /UPDATE professionals SET [^"]*email = \?/);
});

test('la agenda del día usa el profesional propio y recuerda la elección; la API entrega quién es', () => {
  const day = src('components/agenda-box-day.tsx');
  assert.match(day, /initialAgendaFilter\(data\.professionals, data\.myProfessionalId \?\? null, remembered\)/);
  assert.match(day, /chooseProFilter\(event\.target\.value/);
  assert.match(day, /localStorage\.setItem\(PRO_FILTER_KEY/);
  assert.match(day, /try \{ remembered = window\.localStorage/, 'sin almacenamiento no debe romper');
  assert.match(src('app/api/agenda-box/route.ts'), /myProfessionalId: professionalForEmail\(professionals, user\.email\)/);
  assert.match(src('components/professionals-panel.tsx'), /Correo con que entra a SpeakDent/);
  assert.match(src('app/api/profesionales/route.ts'), /email: body\.email/);
});

test('la agenda del día dice a qué profesional se está viendo y deja volver a todos', () => {
  const day = src('components/agenda-box-day.tsx');
  assert.match(day, /data-testid="professional-on-screen"/);
  assert.match(day, /Viendo a \{pro\.name\}/);
  assert.match(day, /onClick=\{\(\) => chooseProFilter\(""\)\}>Ver todos/);
  assert.match(day, /proFilter !== ""/, 'solo aparece cuando hay un profesional elegido');
});
