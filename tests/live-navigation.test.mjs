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
  assert.match(page, /<GptLivePanel browserDeveloper=\{isDeveloper\} key=\{budgetCreationScope\} taskScope=\{budgetCreationScope\} recordsReady=\{recordsReady\} floating=\{section!=="Configuración"\} place=\{[^}]+\} screen=\{liveScreen\} onNavigate=\{liveNavigate\} onNewPatient=\{liveNewPatient\} onOpenDocuments=\{liveOpenDocuments\} onDocumentPatient=\{liveDocumentPatient\} onBudgetAction=\{liveBudgetAction\} onClinicalTarget=\{clinicalTarget\} onSpecialty=\{liveSpecialty\} desktopDock=\{nizaDesktopDock\}\/>/);
  assert.doesNotMatch(page, /<GptLivePanel\/>/);
});

test('voz: pedir evoluciones concretas o todas abre la pestaña Evoluciones desplegada', () => {
  assert.deepEqual(parseLiveNavigation('open_patient_record', { patientId: 5, tab: 'odontograma', evolutionIds: [10, '11'] }), { kind: 'patient', patientId: 5, tab: 'evoluciones', evolutionIds: [10, 11] });
  assert.deepEqual(parseLiveNavigation('open_patient_record', { patientId: 5, expandAll: true }), { kind: 'patient', patientId: 5, tab: 'evoluciones', expandAll: true });
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 5, evolutionIds: ['x'] }), null);
});

test('voz: solo abre una imagen por su ID en la pestaña de imágenes', () => {
  assert.deepEqual(parseLiveNavigation('open_patient_record', { patientId: 5, tab: 'imagenes', imageId: 42 }), { kind: 'patient', patientId: 5, tab: 'imagenes', imageId: 42 });
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 5, tab: 'odontograma', imageId: 42 }), null);
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 5, tab: 'imagenes', imageId: 0 }), null);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /imageForVoice\(ownImages,target\.imageId\)/);
  assert.match(page, /voiceFocus=\{voiceImageFocus\?\.patientId===selectedId/);
  const live = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(live, /pregunta «¿Cuál abro\?»/);
  assert.match(live, /open_patient_record tab imagenes e imageId/);
});

test('la voz puede listar todas las evoluciones y leer una completa', async () => {
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  assert.match(clinical, /"list_patient_evolutions", "get_evolution"/);
  const mcp = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8');
  assert.match(mcp, /name === "list_patient_evolutions"/);
  assert.match(mcp, /name === "get_evolution"/);
  const history = readFileSync(new URL('../components/evolution-history.tsx', import.meta.url), 'utf8');
  assert.match(history, /data-evolution-id=\{note\.id\}/);
});

test('voz: abre el sábado 12 de diciembre en día o semana y desplaza la agenda', () => {
  assert.deepEqual(parseLiveNavigation('open_agenda_date', { day: '2026-12-12', view: 'day' }), { kind: 'agenda', day: '2026-12-12', view: 'day' });
  assert.deepEqual(parseLiveNavigation('open_agenda_date', { day: '2026-12-12', view: 'week' }), { kind: 'agenda', day: '2026-12-12', view: 'week' });
  assert.equal(parseLiveNavigation('open_agenda_date', { day: '2026-02-30', view: 'week' }), null);
  assert.deepEqual(parseLiveNavigation('shift_agenda', { direction: 'next', unit: 'week' }), { kind: 'agenda_shift', direction: 'next', unit: 'week' });
  assert.equal(parseLiveNavigation('shift_agenda', { direction: 'later', unit: 'day' }), null);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /requestedDay=\{voiceAgendaDay\} onDayChange=\{day=>/);
});
