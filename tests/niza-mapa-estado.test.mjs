import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS, SPEAKDENT_MAP_INSTRUCTION, resolvePatientTab, resolveSection } from '../lib/speakdent-map.ts';
import { buildAppUrl, parseAppUrl } from '../lib/app-url.ts';
import { liveNavigationFunctions, liveNavigationProblem, parseLiveNavigation } from '../lib/live-navigation.ts';
import { describeScreen, liveScreenFunctions, liveScreenNames, liveScreenState } from '../lib/live-screen.ts';
import { MAX_FAILURES, clearLiveFailures, liveFailureMessage, liveFailuresReport, readLiveFailures, recordLiveFailure, scrubFailureText } from '../lib/live-failures.ts';

const memory = () => { const data = new Map(); return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }; };

test('mapa: cada pantalla tiene nombre único y para qué sirve', () => {
  for (const list of [SPEAKDENT_SECTIONS, SPEAKDENT_PATIENT_TABS]) {
    assert.equal(new Set(list.map(item => item.id)).size, list.length);
    for (const item of list) assert.ok(item.purpose.length > 5, item.id);
  }
  // Un alias no puede apuntar a dos pantallas distintas del mismo tipo.
  for (const list of [SPEAKDENT_SECTIONS, SPEAKDENT_PATIENT_TABS]) {
    const seen = new Map();
    for (const item of list) for (const alias of item.aliases) {
      assert.ok(!seen.has(alias) || seen.get(alias) === item.id, `${alias} → ${seen.get(alias)} y ${item.id}`);
      seen.set(alias, item.id);
    }
  }
  for (const item of SPEAKDENT_SECTIONS) assert.ok(SPEAKDENT_MAP_INSTRUCTION.includes(item.id), item.id);
});

test('mapa: el menú y las pestañas de la app son exactamente los del mapa, en el mismo orden', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const navLine = page.match(/const nav=\(\[(.*?)\]\)\.filter/)[1];
  assert.deepEqual([...navLine.matchAll(/\{name:"([^"]+)",icon:/g)].map(m => m[1]), SPEAKDENT_SECTIONS.map(item => item.id), 'Actualiza lib/speakdent-map.ts junto con el menú');
  const tabs = [...page.matchAll(/\{value:"([a-z]+)",label:"([^"]+)",style:/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(tabs, SPEAKDENT_PATIENT_TABS.map(item => [item.id, item.label]), 'Actualiza lib/speakdent-map.ts junto con las pestañas');
});

test('mapa: la ruta de cada pantalla es la que usa la barra del navegador (lib/app-url.ts)', () => {
  for (const item of SPEAKDENT_SECTIONS) {
    const url = buildAppUrl({ section: item.id, patientId: 0, tab: 'evoluciones' });
    assert.equal(url, item.slug ? `/?seccion=${item.slug}` : '/', item.id);
    if (item.slug) assert.equal(parseAppUrl(url.slice(1)).section, item.id);
  }
  for (const item of SPEAKDENT_PATIENT_TABS) {
    const url = buildAppUrl({ section: 'Ficha clínica', patientId: 7, tab: item.id });
    if (item.slug) assert.equal(url, item.slug === 'evolucion' ? '/?paciente=7' : `/?paciente=7&seccion=${item.slug}`, item.id);
    else assert.equal(url, '/?paciente=7', `${item.id} no tiene ruta propia`);
  }
});

test('mapa: entiende el nombre sin tildes, en minúscula o con otro nombre, y rechaza lo inventado', () => {
  assert.equal(resolveSection('configuracion'), 'Configuración');
  assert.equal(resolveSection('Ajustes'), 'Configuración');
  assert.equal(resolveSection('examenes y pases'), 'Exámenes y pases');
  assert.equal(resolveSection('Exámenes, pases y dispositivos médicos'), 'Exámenes y pases', 'el nombre visible lleva a la misma sección');
  assert.equal(resolveSection('Borrar todo'), null);
  assert.equal(resolvePatientTab('Imagenología'), 'imagenes');
  assert.equal(resolvePatientTab('radiografías'), 'imagenes');
  assert.equal(resolvePatientTab('CAD/CAM'), 'cadcam');
  assert.equal(resolvePatientTab('secretos'), null);
  assert.deepEqual(parseLiveNavigation('open_section', { section: 'agenda' }), { kind: 'section', section: 'Agenda' });
  assert.deepEqual(parseLiveNavigation('open_patient_record', { patientId: 4, tab: 'Odontograma' }), { kind: 'patient', patientId: 4, tab: 'odontograma' });
});

test('mapa: el para qué de cada destino va en la función, no en el prompt', () => {
  const section = liveNavigationFunctions.find(f => f.name === 'open_section');
  const record = liveNavigationFunctions.find(f => f.name === 'open_patient_record');
  assert.match(section.parameters.properties.section.description, /Agenda: citas por día/);
  assert.match(record.parameters.properties.tab.description, /periodontograma \(Periodontograma\)/);
  assert.ok(!SPEAKDENT_MAP_INSTRUCTION.includes('citas por día'));
});

test('destino rechazado: Niza recibe el motivo y la lista válida para corregirse sola', () => {
  const wrong = liveNavigationProblem('open_section', { section: 'Radiografías del paciente' });
  assert.match(wrong.message, /no es una sección/);
  assert.ok(wrong.validDestinations.includes('Agenda'));
  const isTab = liveNavigationProblem('open_section', { section: 'odontograma' });
  assert.match(isTab.message, /pestaña de la ficha/);
  assert.ok(isTab.validDestinations.some(item => item.startsWith('odontograma')));
  assert.match(liveNavigationProblem('open_patient_record', { tab: 'odontograma' }).message, /find_patient/);
  assert.match(liveNavigationProblem('open_patient_record', { patientId: 3, tab: 'Agenda' }).message, /open_section/);
  assert.match(liveNavigationProblem('open_patient_record', { patientId: 3, tab: 'evoluciones', tooth: '99' }).message, /tooth/);
});

test('estado de pantalla: sección, pestaña, ficha y lo que falta', () => {
  const state = liveScreenState({ section: 'Ficha clínica', tab: 'Odontograma', patient: 'Ana Prueba' }, { dialog: 'Nuevo paciente', pendingFields: ['Apellido'], alerts: ['Falta el apellido'] });
  assert.deepEqual(state, { section: 'Ficha clínica', tab: 'Odontograma', patient: 'Ana Prueba', dialog: 'Nuevo paciente', pendingFields: ['Apellido'], alerts: ['Falta el apellido'] });
  assert.equal(liveScreenState(undefined, { pendingFields: [], alerts: [] }).section, 'desconocida');
  assert.equal(describeScreen({ section: 'Ficha clínica', tab: 'Odontograma', patient: 'Ana Prueba' }), 'Ficha clínica › Odontograma');
  assert.ok(liveScreenNames.has('get_screen_state'));
  assert.deepEqual(liveScreenFunctions.map(f => f.name), ['get_screen_state']);
});

test('estado de pantalla: está conectado al panel, a las funciones y a la página', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(clinical, /liveScreenFunctions/);
  assert.match(panel, /liveScreenNames\.has\(item\.name\)/);
  assert.match(panel, /state: screenState\(\)/);
  assert.match(panel, /liveNavigationProblem\(item\.name, navArgs\)/);
  assert.match(panel, /recordLiveFailure\(/);
  assert.match(page, /const liveScreen=/);
});

test('fallos: detecta lo que no se logró y no cuenta lo que el profesional canceló', () => {
  assert.equal(liveFailureMessage(JSON.stringify({ shown: true, message: 'Mostrando Agenda.' })), null);
  assert.equal(liveFailureMessage(JSON.stringify({ shown: false, message: 'No existe.' })), 'No existe.');
  assert.equal(liveFailureMessage(JSON.stringify({ pressed: false, cancelled: true, message: 'No autorizó.' })), null);
  assert.equal(liveFailureMessage('El profesional canceló el cambio.'), null);
  assert.equal(liveFailureMessage(JSON.stringify({ found: false })), null);
  assert.match(liveFailureMessage('No se pudo verificar el resultado.'), /verificar/);
  assert.equal(liveFailureMessage(JSON.stringify({ error: 'Sin acceso' })), 'Sin acceso');
});

test('fallos: el motivo queda sin nombres, RUT, teléfonos ni correos', () => {
  const out = scrubFailureText('Abrí la ficha de Juan Pérez, pero esas evoluciones no están en ella. RUT 12.345.678-5, fono +56 9 1234 5678, ana@correo.cl', ['Juan Pérez']);
  assert.doesNotMatch(out, /Juan|Pérez|12\.345|5678|ana@/);
  assert.match(out, /evoluciones no están/);
  // Los controles de la app se conservan para entender el fallo; un nombre entre comillas, no.
  assert.match(scrubFailureText('No veo un botón «Comprimir todo» en esta pantalla.'), /«Comprimir todo»/);
  assert.doesNotMatch(scrubFailureText('No veo un control «Ficha de María Soto».'), /María|Soto/);
  assert.doesNotMatch(scrubFailureText('Mostrando el odontograma de Rosa Muñoz.'), /Rosa|Muñoz/);
  assert.doesNotMatch(scrubFailureText('Pedro Rojas no tiene ficha cargada.'), /Pedro|Rojas/);
  assert.match(scrubFailureText('Mostrando Agenda.'), /^Mostrando Agenda\.$/);
  assert.match(scrubFailureText('«Radiografías» no es una sección de SpeakDent. Elige una de la lista.'), /no es una sección de SpeakDent/);
});

test('fallos: se guardan en el navegador, con tope, y se copian listos para volverse ejemplos', () => {
  const storage = memory();
  for (let i = 0; i < MAX_FAILURES + 5; i++) recordLiveFailure({ tool: 'open_section', screen: 'Inicio', message: 'No existe.', at: new Date(Date.UTC(2026, 11, 9, 15, i)) }, storage);
  const list = readLiveFailures(storage);
  assert.equal(list.length, MAX_FAILURES);
  assert.deepEqual(Object.keys(list[0]).sort(), ['at', 'reason', 'screen', 'tool']);
  const saved = recordLiveFailure({ tool: 'press_button', screen: 'Ficha clínica › Evoluciones', message: 'Mostrando la ficha de Ana Prueba.', names: ['Ana Prueba'] }, storage).at(-1);
  assert.doesNotMatch(JSON.stringify(saved), /Ana|Prueba/);
  assert.match(liveFailuresReport([saved]), /press_button · Ficha clínica › Evoluciones/);
  clearLiveFailures(storage);
  assert.deepEqual(readLiveFailures(storage), []);
  assert.match(liveFailuresReport([]), /Sin fallos/);
});
