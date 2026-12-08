import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');

test('«Nueva evolución» solo aparece dentro de la ficha; Inicio y Resumen ofrecen «Nuevo paciente»', () => {
  assert.ok(page.includes('{["Inicio","Resumen","Pacientes","Agenda","Ficha clínica"].includes(section)&&spaceRole!=="asistente"&&'), 'en Dashboard, Controles, etc. no hay botón');
  assert.ok(page.includes('{section==="Agenda"?"Nueva cita":section==="Ficha clínica"?"Nueva evolución":"Nuevo paciente"}'));
  assert.ok(page.includes('section==="Agenda"?openNewAppt():section!=="Ficha clínica"||!patient?openNewPatientForm(""):setModal("note")'));
});
