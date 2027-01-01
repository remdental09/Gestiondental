import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveFailureMessage } from '../lib/live-failures.ts';
import { liveDraftOutput } from '../lib/live-draft.ts';
import { withScreenPatient, liveScreenState } from '../lib/live-screen.ts';
import { BUTTON_HOMES, findWantedButton, runLiveUi } from '../lib/live-ui.ts';
import { pickButton, splitWantedLabel } from '../lib/live-labels.ts';

// Fallos reales que Luis copió de Configuración → «Fallos recientes de Niza» (9 y 10 de diciembre de 2026).
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('fallos de Niza: los pasos normales no se registran como fallos; los fallos reales sí', () => {
  // Pregunta guiada de fill_form, vista previa del correo, borrador recién creado y pantalla al final: no son fallos.
  assert.equal(liveFailureMessage(JSON.stringify({ done: false, inProgress: true, message: 'RUN / RUT: ¿qué escribo?' })), null);
  assert.equal(liveFailureMessage(JSON.stringify({ pressed: true, done: false, inProgress: true, message: 'Vista previa: …' })), null);
  assert.equal(liveFailureMessage(JSON.stringify(liveDraftOutput(false))), null);
  assert.equal(liveFailureMessage(JSON.stringify({ done: false, atEdge: 'final', message: 'Ya está al final' })), null);
  // Estos sí son fallos.
  assert.ok(liveFailureMessage(JSON.stringify({ pressed: false, message: 'No veo un botón «X».' })));
  assert.ok(liveFailureMessage(JSON.stringify(liveDraftOutput(true))));
  assert.ok(liveFailureMessage(JSON.stringify({ done: false, problems: ['x'], message: 'No entendí la fecha' })));
});

test('append_clinical_evolution distingue borrador nuevo de uno que ya estaba', () => {
  const created = liveDraftOutput(false);
  assert.equal(created.created, true);
  assert.match(created.message, /Dejé el borrador en pantalla/);
  const kept = liveDraftOutput(true);
  assert.equal(kept.created, false);
  assert.match(kept.message, /get_current_evolution_draft/);
  const panel=read('../components/gpt-live-panel.tsx');
  assert.match(panel, /routeEvolutionCall\(incomingItem\)/);
  assert.match(panel, /if \(draftRef.current\) \{\s*output = JSON.stringify\(\{prepared:false,message:"Ya hay un borrador visible/);
});

test('list_patient_images sin patientId usa la ficha abierta (antes «Ficha inválida»)', () => {
  const screen = { section: 'Ficha clínica', tab: 'Imagenología', patient: 'Ana Prueba', patientId: 42 };
  assert.deepEqual(withScreenPatient('list_patient_images', {}, screen), { args: { patientId: 42 }, fromScreen: true });
  // Si Niza pasa una ficha, se respeta; fuera de la ficha o en otras funciones no se inventa nada.
  assert.deepEqual(withScreenPatient('list_patient_images', { patientId: 7 }, screen).args, { patientId: 7 });
  assert.equal(withScreenPatient('list_patient_images', {}, { section: 'Agenda' }).fromScreen, false);
  assert.equal(withScreenPatient('create_appointment', {}, screen).fromScreen, false);
  assert.equal(liveScreenState(screen, { pendingFields: [], alerts: [] }).patientId, 42);
  assert.match(read('../app/page.tsx'), /patient:patient\.name,patientId:patient\.id/);
  assert.match(read('../components/gpt-live-panel.tsx'), /withScreenPatient\(item\.name, parsedArgs, screenRef\.current\)/);
});

test('press_button entiende el botón tal como lo listó la app y no pregunta entre dos «Cerrar» iguales', () => {
  assert.deepEqual(splitWantedLabel('Cerrar (Anamnesis médico-odontológica)'), { label: 'Cerrar', context: 'Anamnesis médico-odontológica' });
  assert.deepEqual(splitWantedLabel('Cerrar (2)'), { label: 'Cerrar', position: 2 });
  assert.equal(splitWantedLabel('Cerrar'), null);
  const ventana = {};
  const anamnesis = [
    { label: 'Cerrar', context: 'Anamnesis médico-odontológica', index: 0, dialog: ventana },
    { label: 'Cerrar', context: 'Anamnesis médico-odontológica', index: 1, dialog: ventana },
    { label: 'Guardar anamnesis', context: 'Anamnesis médico-odontológica', index: 2, dialog: ventana },
  ];
  // Fuera de una ventana (dos formularios en Controles, cada uno con su «Cancelar») se sigue preguntando cuál.
  assert.ok(pickButton('Cancelar', [{ label: 'Cancelar', index: 0 }, { label: 'Cancelar', index: 1 }]).ambiguous);
  assert.ok(pickButton('Cerrar', [{ label: 'Cerrar', context: 'A', index: 0, dialog: {} }, { label: 'Cerrar', context: 'A', index: 1, dialog: {} }]).ambiguous);
  assert.equal(pickButton('Cerrar', anamnesis).match.index, 0);
  assert.equal(findWantedButton('Cerrar (Anamnesis médico-odontológica)', anamnesis).match.index, 0);
  // Dos «Editar» de registros distintos siguen siendo ambiguos: ahí sí se pregunta.
  const edits = [{ label: 'Editar', context: 'Primer registro', index: 0 }, { label: 'Editar', context: 'Segundo registro', index: 1 }];
  assert.ok(pickButton('Editar', edits).ambiguous);
  assert.equal(findWantedButton('Editar (Segundo registro)', edits).match.index, 1);
  assert.equal(findWantedButton('Editar (2)', [{ label: 'Editar', index: 0 }, { label: 'Editar', index: 1 }]).match.index, 1);
  // Un nombre real con paréntesis se sigue encontrando tal cual.
  assert.equal(findWantedButton('Ver anuladas (2)', [{ label: 'Ver anuladas (2)', index: 0 }]).match.index, 0);
});

test('press_button dice dónde está «Editar datos» o «Enviar confirmación» cuando no está en la pantalla', async () => {
  assert.ok(BUTTON_HOMES.some(home => home.test.test('editar datos')));
  assert.ok(BUTTON_HOMES.some(home => home.test.test('enviar confirmacion')));
  const doc = { getElementById: () => null, querySelectorAll: () => [] };
  const keys = ['document', 'getComputedStyle', 'window', 'HTMLAnchorElement', 'MouseEvent'];
  const restore = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, { document: doc, getComputedStyle: () => ({ visibility: 'visible' }), window: {}, HTMLAnchorElement: class {}, MouseEvent: class {} });
  try {
    const missing = await runLiveUi('press_button', { label: 'Enviar confirmación' });
    assert.equal(missing.pressed, false);
    assert.match(missing.message, /Próximas citas/);
    assert.match(missing.message, /No repitas el mismo press_button/);
    assert.match((await runLiveUi('press_button', { label: 'Editar datos' })).message, /arriba de la ficha/);
  } finally {
    for (const [key, descriptor] of Object.entries(restore)) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  }
  // Con una ventana abierta avisa cuál es y si el botón está detrás.
  const ui = read('../lib/live-ui.ts');
  assert.match(ui, /está detrás de la ventana/);
  assert.match(ui, /missingButtonMessage\(wanted, dialog\)/);
});

test('fill_form: la caja se nombra sin el aviso que va debajo y la vista previa del correo es un paso, no un fallo', () => {
  const ui = read('../lib/live-ui.ts');
  assert.match(ui, /Pendiente de completar/);
  assert.match(ui, /!problems\.length && !progress\.done \? \{ inProgress: true \}/);
  assert.match(ui, /done: false, inProgress: true, message: `Vista previa/);
});

test('scroll_screen prueba otro panel antes de rendirse y dice en qué extremo quedó', () => {
  const ui = read('../lib/live-ui.ts');
  assert.match(ui, /scrollablePanels\(\)/);
  assert.match(ui, /atEdge: edge/);
  assert.match(ui, /Díselo al profesional/);
});

test('get_appointment_availability con una hora pasada dice la hora de Chile y hoy muestra el resto del día', () => {
  const route = read('../app/mcp/route.ts');
  assert.match(route, /Ahora en Chile es \$\{now\.day\} a las \$\{now\.time\}/);
  assert.match(route, /name === "create_appointment" \|\| day !== now\.day/);
  assert.match(route, /note: pastTimeNote/);
});
