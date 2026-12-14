import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareLivePatientIntake, settleProfileMisses, autoSkippedNote } from '../lib/live-patient-intake.ts';
import { normalizeLiveProfileValue as n } from '../lib/live-patient-profile.ts';

test('entiende respuestas habladas de los datos adicionales', () => {
  for (const [key, said, option] of [
    ['gender', 'es mujer', 'Femenino'], ['gender', 'masculina', 'Masculino'], ['gender', 'varón', 'Masculino'],
    ['gender', 'prefiero no decir', 'Prefiere no decir'], ['gender', 'no binario', 'Otro'],
    ['maritalStatus', 'es soltera', 'Soltero/a'], ['maritalStatus', 'acuerdo de unión civil', 'Conviviente civil'], ['maritalStatus', 'conviviente', 'Conviviente civil'],
    ['education', 'enseñanza media completa', 'Media'], ['education', 'cuarto medio', 'Media'], ['education', 'universitario completo', 'Universitaria'],
    ['education', 'técnico profesional', 'Técnica'], ['education', 'magíster', 'Postgrado'], ['education', 'básica incompleta', 'Básica'], ['education', 'ninguno', 'Sin estudios'],
  ]) assert.equal(n(key, said), option, `${key}: ${said}`);
  assert.equal(n('education', 'superior'), null);
  assert.equal(n('education', 'no sé'), null);
  // Duda, negación o dos opciones a la vez no se vuelven un dato: se pregunta de nuevo.
  for (const [key, said] of [['maritalStatus', 'no sé si es casado'], ['maritalStatus', 'no es soltera'], ['education', 'no tiene estudios universitarios, solo enseñanza media'], ['gender', 'creo que mujer'], ['maritalStatus', 'casado o conviviente'], ['education', 'tal vez media']]) assert.equal(n(key, said), null, `${key}: ${said}`);
  assert.equal(n('education', 'no tiene estudios'), 'Sin estudios');
  assert.equal(n('gender', 'no quiere decirlo'), 'Prefiere no decir');
});

test('una opción que no calza dos veces se deja en blanco y el ingreso sigue', () => {
  const misses = {};
  const first = settleProfileMisses(prepareLivePatientIntake({ education: 'superior' }, '2026-12-12'), misses);
  assert.equal(first.intake.problems.length, 1);
  assert.deepEqual(first.autoSkipped, []);
  const second = settleProfileMisses(prepareLivePatientIntake({ education: 'superior' }, '2026-12-12'), misses);
  assert.equal(second.intake.problems.length, 0);
  assert.deepEqual(second.intake.skip, ['education']);
  assert.match(autoSkippedNote(second.autoSkipped), /nivel educacional/);
  // Un valor que sí calza borra el conteo.
  settleProfileMisses(prepareLivePatientIntake({ gender: 'xyz' }, '2026-12-12'), misses);
  settleProfileMisses(prepareLivePatientIntake({ gender: 'mujer' }, '2026-12-12'), misses);
  assert.equal(misses.gender, undefined);
  // Otros problemas (RUT, fecha) nunca se saltan solos.
  const rut = settleProfileMisses(prepareLivePatientIntake({ rut: '12.345.678-9' }, '2026-12-12'), { rut: 5 });
  assert.equal(rut.intake.problems.length, 1);
});

test('el ingreso por voz usa el conteo de intentos fallidos', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /settleProfileMisses\(spoken,newPatientMissRef.current\)/);
});
