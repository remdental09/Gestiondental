import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIVE_PATIENT_TABS, LIVE_SECTIONS, liveNavigationFunctions, liveNavigationNames, parseLiveNavigation } from '../lib/live-navigation.ts';

test('voz: abre una sección conocida y rechaza una inventada', () => {
  assert.deepEqual(parseLiveNavigation('open_section', { section: 'Agenda' }), { kind: 'section', section: 'Agenda' });
  assert.equal(parseLiveNavigation('open_section', { section: 'Borrar todo' }), null);
  assert.equal(parseLiveNavigation('open_section', null), null);
});

test('voz: abre la ficha en la pestaña pedida, o en evoluciones si no se dice', () => {
  assert.deepEqual(parseLiveNavigation('open_patient_record', { patientId: 12, tab: 'odontograma' }), { kind: 'patient', patientId: 12, tab: 'odontograma' });
  assert.deepEqual(parseLiveNavigation('open_patient_record', { patientId: '7' }), { kind: 'patient', patientId: 7, tab: 'evoluciones' });
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 0 }), null);
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 3, tab: 'secretos' }), null);
  assert.equal(parseLiveNavigation('otra_funcion', { patientId: 3 }), null);
});

test('las funciones de navegación coinciden con las secciones y pestañas de la app', () => {
  assert.deepEqual([...liveNavigationNames].sort(), liveNavigationFunctions.map(f => f.name).sort());
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  for (const section of LIVE_SECTIONS) assert.ok(page.includes(`{name:"${section}"`), `falta la sección ${section} en el menú`);
  for (const tab of LIVE_PATIENT_TABS) assert.ok(page.includes(`{value:"${tab}"`), `falta la pestaña ${tab} en la ficha`);
});

test('el asistente de voz queda montado fuera de Configuración para poder navegar', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /<GptLivePanel floating=\{section!=="Configuración"\} onNavigate=\{liveNavigate\}\/>/);
  assert.doesNotMatch(page, /<GptLivePanel\/>/);
});
