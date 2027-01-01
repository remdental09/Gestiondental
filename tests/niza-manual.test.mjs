import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NIZA_EXAMPLES, NIZA_TOPICS, NIZA_MANUAL_INSTRUCTION, consultNizaManual, liveManualFunctions, liveManualNames, nizaManualMarkdown, patientIntent } from '../lib/niza-manual.ts';
import { HELP_TOPICS } from '../lib/help-guide.ts';
import { liveNavigationFunctions, parseLiveNavigation, liveNavigationNames } from '../lib/live-navigation.ts';
import { liveUiFunctions, pickButton, isMutatingButton } from '../lib/live-ui.ts';
import { livePatientFunctions, prepareLivePatientIntake, spokenRut } from '../lib/live-patient-intake.ts';
import { liveScreenFunctions } from '../lib/live-screen.ts';
import { liveDocumentFunctions } from '../lib/live-document.ts';
import { liveReminderFunctions } from '../lib/live-reminders.ts';
import { liveChartFunctions } from '../lib/live-chart.ts';

// Cada ejemplo del manual es también una prueba: si alguien agrega una frase, se comprueba sola.
const clinicalRoute = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/live-evolution-guide.ts', import.meta.url), 'utf8');
const mcpRoute = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../app/mcp-agenda.ts', import.meta.url), 'utf8') + readFileSync(new URL('../app/mcp-evolutions.ts', import.meta.url), 'utf8') + readFileSync(new URL('../app/mcp-budget-treatments.ts', import.meta.url), 'utf8');
const browserTools = new Set([...liveNavigationFunctions, ...liveUiFunctions, ...livePatientFunctions, ...liveManualFunctions, ...liveScreenFunctions, ...liveDocumentFunctions, ...liveChartFunctions, ...liveReminderFunctions].map(tool => tool.name));
const knownTool = name => browserTools.has(name) || new RegExp(`["']${name}["']`).test(clinicalRoute);
// Botones visibles en la pestaña Evoluciones (tests/live-ui.test.mjs usa la misma lista).
const evolutionButtons = ['Comprimir todo', 'Expandir todo', 'Ver anuladas (2)', 'Guardar evolución', 'Odontograma'].map((label, index) => ({ label, index }));

test('manual de Niza: cada ejemplo apunta a un tema que existe y a una función que Niza tiene', () => {
  const topics = new Set(NIZA_TOPICS.map(topic => topic.id));
  for (const example of NIZA_EXAMPLES) {
    assert.ok(topics.has(example.topic), `${example.phrase} → tema ${example.topic}`);
    if (example.call) assert.ok(knownTool(example.call.name), `${example.phrase} → ${example.call.name} no está entre las funciones de Niza`);
  }
  assert.ok(mcpRoute.includes('find_patient'));
});

test('manual de Niza: la frase de cada ejemplo trae su propio tema y su ejemplo', () => {
  for (const example of NIZA_EXAMPLES) {
    const answer = consultNizaManual({ query: example.phrase });
    assert.ok(answer.topics.some(topic => topic.id === example.topic), `${example.phrase} → trajo ${answer.topics.map(t => t.id).join(', ')}`);
    assert.ok(answer.examples.some(item => item.phrase === example.phrase), example.phrase);
  }
});

test('manual: los mensajes reportados recuperan el ejemplo de presupuesto o de sesión correspondiente', () => {
  for (const [query, phrase] of [
    ['Hay un formulario o borrador conservado. Termínalo o descártalo antes de abrir otro', 'formulario o borrador conservado'],
    ['El borrador sigue preparado. Guarda solo cuando el profesional lo ordene.', 'guarda solo cuando el profesional lo ordene'],
    ['El borrador sigue preparado. Para guardarlo, pide «guárdalo» o confirma la pregunta de guardado.', 'pide guárdalo o confirma la pregunta'],
    ['Todavía no llegó completa la orden de voz. El borrador sigue intacto; vuelve a pedir guardarlo.', 'no llegó completa la orden de voz'],
    ['Prestación 1: falta el nombre de la prestación.', 'falta el nombre de la prestación'],
    ['Esta ficha tiene varios borradores sin guardar', 'varios borradores sin guardar'],
    ['invalid_value', 'invalid_value'],
  ]) {
    const answer = consultNizaManual({query});
    assert.ok(answer.examples.some(example => example.phrase.includes(phrase)), query);
    assert.ok(JSON.stringify(answer).length < 4000, query);
  }
});

test('manual de Niza: distingue paciente ya ingresado de paciente nuevo', () => {
  for (const example of NIZA_EXAMPLES.filter(item => item.patient)) assert.equal(patientIntent(example.phrase), example.patient, example.phrase);
  for (const said of ['Nuevo paciente', 'Ingresa a María Soto', 'Regístrala a ella como paciente nueva', 'Créale la ficha a Pedro Rojas', 'nuevo ingreso'])
    assert.equal(patientIntent(said), 'nuevo', said);
  for (const said of ['Ingresa a la agenda', 'Ingresa a la ficha de Juan Pérez', 'Abre a Juan Pérez', 'Agrégale el teléfono a Ana Prueba', '¿Está ingresada Ana Prueba?', 'Voy a atender a Pérez'])
    assert.equal(patientIntent(said), 'existente', said);
  assert.equal(patientIntent('Gracias, Niza'), null);
});

test('manual de Niza: los RUT dictados de los ejemplos se convierten sin corregir cifras', () => {
  for (const example of NIZA_EXAMPLES.filter(item => item.call?.name === 'fill_new_patient_form' && item.call.args?.name)) {
    const intake = prepareLivePatientIntake(example.call.args, '2026-12-09');
    assert.deepEqual(intake.problems, [], example.phrase);
    // El pasaporte se arma letra por letra y no se valida como RUT; los RUT, sin corregir cifras.
    if (example.call.args.documentType === 'pasaporte') { assert.equal(intake.fields.rut, 'PC123456', example.phrase); assert.equal(intake.fields.docType, 'pasaporte'); assert.equal(intake.fields.documentCountry, 'Perú'); }
    else assert.equal(intake.fields.rut, '12.345.678-5', example.phrase);
  }
  // La forma en que el profesional dicta su RUT («8.111.466 raya 8») también se entiende.
  assert.deepEqual(spokenRut('8.111.466 raya 8'), { status: 'ok', rut: '8.111.466-8' });
});

test('manual de Niza: las órdenes de pantalla de los ejemplos son válidas', () => {
  for (const example of NIZA_EXAMPLES.filter(item => item.call && liveNavigationNames.has(item.call.name) && item.call.args)) {
    assert.ok(parseLiveNavigation(example.call.name, example.call.args), example.phrase);
  }
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 1, tab: 'odontograma', tooth: '14' }).tooth, 26);
  assert.equal(parseLiveNavigation('open_patient_record', { patientId: 1, tab: 'odontograma', tooth: '2.6' }).tooth, 26);
  for (const example of NIZA_EXAMPLES.filter(item => item.call?.name === 'press_button')) {
    const picked = pickButton(example.call.args.label, evolutionButtons);
    assert.ok(picked.match, example.phrase);
    assert.equal(isMutatingButton(picked.match.label), false, `${example.phrase}: no debe pedir confirmación`);
  }
});

test('manual de Niza: la pantalla abierta trae su tema aunque la frase sea vaga', () => {
  assert.equal(consultNizaManual({ query: '', screen: 'Agenda' }).topics[0].id, 'agenda');
  assert.equal(consultNizaManual({ query: 'ábrela', screen: 'Imagenología' }).topics[0].id, 'imagenes');
  const answer = consultNizaManual({ query: 'comprime todo', screen: 'Evoluciones' });
  assert.equal(answer.screen, 'Evoluciones');
  assert.equal(answer.topics[0].id, 'evoluciones');
});

test('manual de Niza: respuesta corta y sin inventar si no lo cubre', () => {
  for (const example of NIZA_EXAMPLES) assert.ok(JSON.stringify(consultNizaManual({ query: example.phrase, screen: 'Evoluciones' })).length < 4000, example.phrase);
  const none = consultNizaManual({ query: 'zzz qwerty' });
  assert.deepEqual(none.topics, []);
  assert.match(none.note, /pregunta/);
});

test('manual de Niza: los temas de «Ayuda» citados existen', () => {
  const ids = new Set(HELP_TOPICS.map(topic => topic.id));
  for (const topic of NIZA_TOPICS) for (const id of topic.help ?? []) assert.ok(ids.has(id), `${topic.id} → ${id}`);
});

test('manual de Niza: está conectado a la voz sin inflar cada sesión', () => {
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(session, /NIZA_MANUAL_INSTRUCTION/);
  assert.match(clinicalRoute, /liveManualFunctions/);
  assert.ok(liveManualNames.has('consult_speakdent_manual'));
  assert.match(panel, /consultNizaManual\(/);
  assert.match(panel, /placeRef\.current/);
  assert.match(NIZA_MANUAL_INSTRUCTION, /consult_speakdent_manual/);
  // Las instrucciones base no llevan los ejemplos: esos se consultan.
  assert.ok(NIZA_MANUAL_INSTRUCTION.length < 1500);
  for (const example of NIZA_EXAMPLES) assert.ok(!session.includes(example.action), example.phrase);
});

test('manual de Niza: docs/NIZA-MANUAL.md está al día con lib/niza-manual.ts', () => {
  const doc = readFileSync(new URL('../docs/NIZA-MANUAL.md', import.meta.url), 'utf8');
  assert.equal(doc, nizaManualMarkdown(), 'Regenera con: node --experimental-strip-types scripts/niza-manual-md.mjs');
});
