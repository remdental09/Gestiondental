import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitByBoxNames, planForm, formProgress, newGuide, pickBox, isSkipPhrase, cleanLabel, liveFormFunctions, spokenOption } from '../lib/live-form.ts';
import { spokenDate, spokenTime } from '../lib/spoken-datetime.ts';
import { fieldValue, liveUiNames, liveUiFunctions } from '../lib/live-ui.ts';
import { liveDocumentFunctions } from '../lib/live-document.ts';
import { NIZA_EXAMPLES, consultNizaManual } from '../lib/niza-manual.ts';

// Cajas de ejemplo (títulos reales de los formularios de SpeakDent, sin datos de pacientes).
const box = (label, value = '', extra = {}) => ({ label, value, kind: 'texto', ...extra });
const certificado = () => [box('Motivo', '', { required: true }), box('Observaciones'), box('Vigencia')];
const anamnesis = () => [box('Alergias (fármacos, látex, anestesia, alimentos)'), box('Medicamentos de uso habitual'), box('Otras enfermedades'), box('Cirugías previas'), box('Hospitalizaciones'), box('Observaciones')];
const cita = () => [box('Motivo (opcional)'), box('Fecha', '', { kind: 'fecha' }), box('Hora', '', { kind: 'hora' }), box('Duración', '30 min', { kind: 'lista', options: ['15 min', '30 min', '45 min'] })];

test('formulario por voz: corta el dictado por el título de cada caja', () => {
  assert.deepEqual(splitByBoxNames('en motivo pon dolor en el 3.6, en observaciones paciente ansioso', certificado()).parts,
    [{ label: 'Motivo', text: 'dolor en el 3.6' }, { label: 'Observaciones', text: 'paciente ansioso' }]);
  assert.deepEqual(splitByBoxNames('Motivo: control. Observaciones: sin novedades. Vigencia: 3 días', certificado()).parts.map(p => p.text), ['control', 'sin novedades', '3 días']);
  // Título largo con aclaración entre paréntesis: basta su primera palabra, con o sin plural.
  assert.deepEqual(splitByBoxNames('Alergias penicilina y en medicamentos pon losartán 50 mg', anamnesis()).parts,
    [{ label: 'Alergias (fármacos, látex, anestesia, alimentos)', text: 'penicilina' }, { label: 'Medicamentos de uso habitual', text: 'losartán 50 mg' }]);
  assert.deepEqual(splitByBoxNames('en el campo de observaciones escribe que viene acompañado y en cirugías previas apendicectomía', anamnesis()).parts.map(p => [cleanLabel(p.label), p.text]),
    [['Observaciones', 'viene acompañado'], ['Cirugías previas', 'apendicectomía']]);
  assert.deepEqual(splitByBoxNames('motivo evaluación, fecha 15 de diciembre, hora diez y media', cita()).parts.map(p => p.text), ['evaluación', '15 de diciembre', 'diez y media']);
  // Caja por caja con «y»: «… hora diez y media y duración una hora».
  assert.deepEqual(splitByBoxNames('En motivo pon control de implante, fecha 15 de diciembre, hora diez y media y duración una hora', cita()).parts.map(p => [cleanLabel(p.label), p.text]),
    [['Motivo', 'control de implante'], ['Fecha', '15 de diciembre'], ['Hora', 'diez y media'], ['Duración', 'una hora']]);
  assert.equal(spokenOption('una hora'), '1 h');
  assert.equal(spokenOption('media hora'), '30 min');
  assert.equal(spokenOption('cuarenta y cinco minutos'), '45 min');
});

test('formulario por voz: una palabra del texto que coincide con un título no corta la frase', () => {
  assert.deepEqual(splitByBoxNames('paciente refiere dolor en la noche', certificado()), { parts: [], rest: 'paciente refiere dolor en la noche' });
  assert.deepEqual(splitByBoxNames('dolor en la observación del colega', certificado()).parts, []);
});

test('formulario por voz: encuentra la caja por su nombre dicho y pregunta si hay dos parecidas', () => {
  assert.equal(pickBox('alergia', anamnesis()).match.label, 'Alergias (fármacos, látex, anestesia, alimentos)');
  assert.equal(pickBox('observación', anamnesis()).match.label, 'Observaciones');
  assert.equal(pickBox('cirugías', anamnesis()).match.label, 'Cirugías previas');
  assert.ok(pickBox('observaciones', [box('Observaciones de la sesión'), box('Observaciones del control')]).ambiguous);
  const plan = planForm([box('Observaciones de la sesión'), box('Observaciones del control')], { fields: [{ label: 'observaciones', text: 'x' }] }, newGuide('f'));
  assert.equal(plan.writes.length, 0);
  assert.match(plan.problems[0], /varias cajas/);
});

test('formulario por voz: guía caja por caja en el orden del formulario y salta las opcionales', () => {
  let boxes = certificado();
  let progress = formProgress(boxes, newGuide('cert'));
  assert.equal(progress.asked, 'Motivo');
  assert.match(progress.nextQuestion, /^Motivo: ¿qué escribo\?$/);
  let plan = planForm(boxes, { respuesta: 'reposo por exodoncia' }, progress.guide);
  assert.deepEqual(plan.writes, [{ label: 'Motivo', text: 'reposo por exodoncia' }]);
  boxes = [box('Motivo', 'reposo por exodoncia', { required: true }), box('Observaciones'), box('Vigencia')];
  progress = formProgress(boxes, plan.guide);
  assert.equal(progress.asked, 'Observaciones');
  assert.match(progress.nextQuestion, /«siguiente»/);
  plan = planForm(boxes, { respuesta: 'siguiente' }, progress.guide);
  assert.deepEqual(plan.writes, []);
  progress = formProgress(boxes, plan.guide);
  assert.equal(progress.asked, 'Vigencia');
  plan = planForm(boxes, { respuesta: 'tres días' }, progress.guide);
  boxes[2] = box('Vigencia', 'tres días');
  progress = formProgress(boxes, plan.guide);
  assert.equal(progress.done, true);
  assert.equal(progress.summary, 'Motivo: reposo por exodoncia. Observaciones: no lleva. Vigencia: tres días.');
});

test('formulario por voz: lo obligatorio no se salta', () => {
  const progress = formProgress(certificado(), newGuide('cert'));
  const plan = planForm(certificado(), { respuesta: 'siguiente' }, progress.guide);
  assert.equal(plan.writes.length, 0);
  assert.match(plan.problems[0], /obligatoria/);
  // «listo» deja de preguntar lo opcional, pero no lo obligatorio.
  assert.equal(formProgress(certificado(), newGuide('cert'), true).asked, 'Motivo');
  assert.equal(formProgress([box('Motivo', 'x', { required: true }), box('Observaciones')], newGuide('cert'), true).done, true);
});

test('formulario por voz: «no», «ninguna» o «sin alergias» se escriben (niega); solo «siguiente» deja la caja sin registrar', () => {
  for (const said of ['siguiente', 'sáltala', 'no lleva', 'déjala en blanco', 'No aplica.']) assert.equal(isSkipPhrase(said), true, said);
  for (const said of ['no', 'nada', 'Ninguna', 'sin alergias', 'sin novedades', 'niega']) assert.equal(isSkipPhrase(said), false, said);
  const anam = anamnesis();
  const asked = formProgress(anam, newGuide('a'));
  assert.deepEqual(planForm(anam, { respuesta: 'niega alergias' }, asked.guide).writes, [{ label: anam[0].label, text: 'niega alergias' }]);
  assert.deepEqual(planForm(anam, { respuesta: 'no' }, asked.guide).writes, [{ label: anam[0].label, text: 'no' }]);
});

test('formulario por voz: en una lista, «no» elige la opción «No» y la fecha se lee día-mes-año', () => {
  const boxes = [box('Embarazo', '', { kind: 'lista', options: ['Sin registrar', 'No', 'Sí'] }), box('Fecha', '2026-12-15', { kind: 'fecha' })];
  const asked = formProgress(boxes, newGuide('l'));
  assert.equal(asked.asked, 'Embarazo');
  assert.match(asked.nextQuestion, /Opciones: Sin registrar, No, Sí/);
  assert.deepEqual(planForm(boxes, { respuesta: 'no' }, asked.guide).writes, [{ label: 'Embarazo', text: 'no' }]);
  assert.match(asked.summary, /Fecha: 15-12-2026\./);
});

test('formulario por voz: dictado sin caja pregunta dónde va en vez de adivinar, y luego lo escribe', () => {
  const plan = planForm(certificado(), { respuesta: 'dolor al masticar' }, newGuide('cert'));
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.askTarget, { text: 'dolor al masticar', options: ['Motivo', 'Observaciones', 'Vigencia'] });
  const next = planForm(certificado(), { target: 'observaciones' }, plan.guide);
  assert.deepEqual(next.writes, [{ label: 'Observaciones', text: 'dolor al masticar' }]);
  assert.equal(next.guide.pending, undefined);
});

test('formulario por voz: con una sola caja da lo mismo, va ahí sin preguntar (como el dictado de evolución)', () => {
  const plan = planForm([box('Evolución')], { dictado: 'paciente asiste a control sin molestias' }, newGuide('e'));
  assert.deepEqual(plan.writes, [{ label: 'Evolución', text: 'paciente asiste a control sin molestias' }]);
  assert.equal(plan.askTarget, undefined);
});

test('formulario por voz: agregar en vez de reemplazar si lo pide', () => {
  assert.deepEqual(planForm(certificado(), { fields: [{ label: 'motivo', text: 'control' }], append: true }, newGuide('c')).writes, [{ label: 'Motivo', text: 'control', append: true }]);
});

test('fechas y horas dichas se escriben en el formato del campo', () => {
  assert.equal(spokenDate('15 de diciembre', '2026-12-09'), '2026-12-15');
  assert.equal(spokenDate('10 de enero', '2026-12-09'), '2027-01-10');
  assert.equal(spokenDate('quince de marzo de mil novecientos ochenta', '2026-12-09'), '1980-03-15');
  assert.equal(spokenDate('31 de febrero', '2026-12-09'), null);
  assert.equal(spokenTime('a las diez y media'), '10:30');
  assert.equal(spokenTime('once menos cuarto'), '10:45');
  assert.equal(spokenTime('cuatro de la tarde'), '16:00');
  assert.equal(spokenTime('16:30'), '16:30');
  assert.equal(spokenTime('nada'), null);
  assert.equal(fieldValue({ type: 'date' }, 'Fecha', '15 de diciembre de 2026'), '2026-12-15');
  assert.equal(fieldValue({ type: 'time' }, 'Hora', 'diez y cuarto'), '10:15');
  assert.equal(fieldValue({ type: 'time' }, 'Hora', 'mañana'), null);
});

test('fill_form está conectada a Niza, al manual y a sus instrucciones', () => {
  assert.ok(liveUiNames.has('fill_form'));
  assert.ok(liveUiFunctions.some(f => f.name === 'fill_form'));
  assert.equal(liveFormFunctions[0].name, 'fill_form');
  assert.match(liveFormFunctions[0].description, /guantes/);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /fill_form/);
  assert.match(session, /dictado de evolución, sigue igual/);
  const examples = NIZA_EXAMPLES.filter(item => item.topic === 'formularios');
  assert.ok(examples.length >= 6);
  for (const example of examples.filter(item => item.call?.args?.dictado)) {
    const boxes = /alergias/i.test(example.phrase) ? anamnesis() : /fecha/i.test(example.phrase) ? cita() : certificado();
    assert.ok(splitByBoxNames(example.call.args.dictado, boxes).parts.length >= 2, example.phrase);
  }
  assert.equal(consultNizaManual({ query: 'llena las cajas del formulario' }).topics[0].id, 'formularios');
});

test('receta por voz: el envío por correo no abre ventana emergente (el sí es hablado)', () => {
  const panel = readFileSync(new URL('../components/documentation-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /args\.email === true/);
  assert.match(panel, /emailDocumentPdf\(doc, true, confirmedTo, fetch\)/);
  assert.match(panel, /!confirmed && !window\.confirm\(`¿Enviar .*folio/);
  const tool = liveDocumentFunctions.find(f => f.name === 'fill_clinical_document');
  assert.ok(tool.parameters.properties.email);
  assert.match(tool.description, /email=true/);
  assert.ok(NIZA_EXAMPLES.some(item => item.call?.args?.email === true));
});

// ---- Relectura de la pantalla tras escribir (datos ficticios) ----
import { confirmFormWrites } from "../lib/live-form.ts";
test("relectura: lo escrito queda en la caja (con formato distinto) y se confirma", () => {
  const after = [{ label: "Motivo", value: "Dolor al masticar", kind: "texto" }, { label: "Teléfono", value: "+56 9 1234 5678", kind: "texto" }, { label: "Día", value: "2027-01-05", kind: "fecha" }, { label: "Vía", value: "Oral", kind: "lista" }, { label: "Notas", value: "", kind: "texto" }];
  const out = confirmFormWrites([{ label: "Motivo", value: "dolor al masticar" }, { label: "Teléfono", value: "912345678" }, { label: "Día", value: "2027-01-05" }, { label: "Vía", value: "Oral" }, { label: "Notas", value: "" }], after);
  assert.equal(out.unconfirmed.length, 0);
  assert.equal(out.confirmed.length, 5);
});
test("relectura: si la app revirtió, recortó o quitó la caja, no se confirma", () => {
  const after = [{ label: "Motivo", value: "Dolor", kind: "texto" }, { label: "Vía", value: "", kind: "lista" }];
  const out = confirmFormWrites([{ label: "Motivo", value: "Dolor al masticar" }, { label: "Vía", value: "Oral" }, { label: "Otra", value: "x" }, { label: "Vacía", value: "" }], after);
  assert.deepEqual(out.unconfirmed.map(item => item.label), ["Motivo", "Vía", "Otra", "Vacía"]);
});

test("relectura: un valor anterior que solo contiene lo dictado no se confirma", () => {
  const mk = (label, value, kind = "texto") => ({ label, value, kind });
  const out = confirmFormWrites([{ label: "Motivo", value: "dolor" }, { label: "Dosis", value: "1" }, { label: "Cantidad", value: "1.5" }, { label: "Teléfono", value: "912345678" }],
    [mk("Motivo", "Niega dolor"), mk("Dosis", "10", "numero"), mk("Cantidad", "15", "numero"), mk("Teléfono", "+56 9 8765 4321")]);
  assert.deepEqual(out.unconfirmed.map(item => item.label), ["Motivo", "Dosis", "Cantidad", "Teléfono"]);
});
