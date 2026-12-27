import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHART_OPEN_QUESTION, TOOTH_MARKS_MAX_QUESTION, LIVE_CHART_INSTRUCTION, describeToothMarks, liveChartFunctions, planToothMarks, spokenStatus, spokenSurfaces, spokenTooth, summarizeToothMarks } from '../lib/live-chart.ts';
import { NIZA_EXAMPLES, consultNizaManual } from '../lib/niza-manual.ts';

const base = { patientId: 7, fullName: 'Ana Prueba' };

test('odontograma por piezas: «pieza 1, 2, 4, 5, 7 y 8 sanas» marca las seis de una vez', () => {
  const plan = planToothMarks({ ...base, changes: [{ teeth: ['1', '2', '4', '5', '7', '8'], status: 'sanas' }] });
  assert.deepEqual(plan.questions, []);
  // Numeración chilena: 1 = FDI 1.8, 2 = 1.7, 4 = 1.5, 5 = 1.4, 7 = 1.2, 8 = 1.1.
  assert.deepEqual(plan.actions.map(a => a.args.toothFDI), [18, 17, 15, 14, 12, 11]);
  assert.ok(plan.actions.every(a => a.name === 'set_tooth_status' && a.args.status === 'Sin hallazgos' && a.args.patientId === 7 && a.args.fullName === 'Ana Prueba'));
  // Un solo resumen y una sola pregunta para todo el grupo.
  assert.equal(plan.lines.length, 1);
  const question = describeToothMarks(plan, 'Ana Prueba');
  assert.match(question, /piezas 1 \(FDI 1\.8\), 2 \(FDI 1\.7\), 4 \(FDI 1\.5\), 5 \(FDI 1\.4\), 7 \(FDI 1\.2\) y 8 \(FDI 1\.1\): sin hallazgos/);
  assert.match(question, /¿Lo guardo\?$/);
});

test('odontograma por piezas: varias piezas distintas en una frase, cada una con lo suyo', () => {
  const plan = planToothMarks({ ...base, changes: [
    { tooth: '14', surfaces: ['oclusal'], condition: 'caries', depth: 'dentina_superficial' },
    { tooth: '3.6', status: 'Corona' },
    { tooth: '19', status: 'ausente' },
    { tooth: '2.5', surfaces: 'MOD', condition: 'restored', restorationMaterial: 'Resina compuesta' },
  ] });
  assert.deepEqual(plan.questions, []);
  assert.deepEqual(plan.actions.map(a => [a.name, a.args.toothFDI, a.args.surface ?? a.args.status]), [
    ['set_tooth_surface', 26, 'O'], ['set_tooth_status', 36, 'Corona'], ['set_tooth_status', 46, 'Ausente'],
    ['set_tooth_surface', 25, 'M'], ['set_tooth_surface', 25, 'O'], ['set_tooth_surface', 25, 'D'],
  ]);
  assert.deepEqual(plan.actions[0].args.finding, { condition: 'caries', depth: 'dentina_superficial' });
  assert.deepEqual(plan.actions[3].args.finding, { condition: 'restored', restorationMaterial: 'Resina compuesta' });
});

test('odontograma por piezas: sin piezas pregunta abierto, nunca pieza por pieza', () => {
  assert.deepEqual(planToothMarks({ ...base, changes: [] }).questions, [CHART_OPEN_QUESTION]);
  assert.match(LIVE_CHART_INSTRUCTION, /Nunca recorras las piezas una por una/);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.ok(session.includes('LIVE_CHART_INSTRUCTION'), 'las instrucciones de Niza incluyen el flujo por piezas');
});

test('odontograma por piezas: lo que falta se pregunta, sin adivinar ni guardar a medias', () => {
  // Caries sin profundidad: la caries se registra por profundidad, se pregunta.
  let plan = planToothMarks({ ...base, changes: [{ tooth: '3.6', surfaces: ['oclusal'], condition: 'caries' }] });
  assert.equal(plan.actions.length, 0);
  assert.match(plan.questions[0], /profundidad/);
  // Pieza nombrada sin decir qué.
  plan = planToothMarks({ ...base, changes: [{ tooth: '14' }] });
  assert.match(plan.questions[0], /¿Qué le marco a la pieza 14 \(FDI 2\.6\)\?/);
  // Número chileno inexistente.
  plan = planToothMarks({ ...base, changes: [{ tooth: '50' }] });
  assert.match(plan.questions[0], /No entendí la pieza «50»/);
  // Exfoliado solo en temporales.
  plan = planToothMarks({ ...base, changes: [{ tooth: '1.1', status: 'Exfoliado' }] });
  assert.equal(plan.actions.length, 0);
  assert.match(plan.questions[0], /temporales/);
});

test('odontograma por piezas: piezas y caras dichas de distintas formas', () => {
  assert.equal(spokenTooth('14'), 26);
  assert.equal(spokenTooth('2.6'), 26);
  assert.equal(spokenTooth('2 punto 6'), 26);
  assert.equal(spokenTooth('pieza 30'), 36);
  assert.equal(spokenTooth('36', 'fdi'), 36);
  assert.equal(spokenTooth('99'), null);
  assert.deepEqual(spokenSurfaces(['mesial y distal']), ['M', 'D']);
  assert.deepEqual(spokenSurfaces('palatina o lingual'), ['P']);
  assert.deepEqual(spokenSurfaces('vestibular, oclusal'), ['V', 'O']);
  assert.equal(spokenSurfaces('cervical'), null);
  assert.equal(spokenStatus('sanas'), 'Sin hallazgos');
  assert.equal(spokenStatus('para extraer'), 'Indicación de exodoncia');
  assert.equal(spokenStatus('Endodoncia terminada'), 'Endodoncia terminada');
});

test('odontograma por piezas: tras guardar dice qué pieza falló y por qué', () => {
  const plan = planToothMarks({ ...base, changes: [{ teeth: ['5', '6'], status: 'Sin hallazgos' }] });
  const ok = summarizeToothMarks(plan.actions, [{ saved: true }, { saved: true }]);
  assert.equal(ok.saved, true);
  assert.equal(ok.applied, 2);
  assert.match(ok.message, /qué piezas quedaron/);
  const partial = summarizeToothMarks(plan.actions, [{ saved: true }, { saved: false, error: 'No encontré esa ficha.' }]);
  assert.equal(partial.saved, false);
  assert.deepEqual(partial.failed, [{ tooth: '6 (FDI 1.3)', message: 'No encontré esa ficha.' }]);
});

test('odontograma por piezas: Niza tiene la función y el manual la enseña', () => {
  assert.deepEqual(liveChartFunctions.map(f => f.name), ['mark_teeth']);
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  assert.ok(clinical.includes('liveChartFunctions'));
  const answer = consultNizaManual({ query: 'Pieza 1, 2, 4, 5, 7 y 8 sanas', screen: 'Odontograma' });
  assert.equal(answer.topics[0].id, 'odontograma');
  for (const example of NIZA_EXAMPLES.filter(item => item.call?.name === 'mark_teeth')) {
    const plan = planToothMarks({ patientId: 1, ...example.call.args });
    assert.deepEqual(plan.questions, [], example.phrase);
    assert.ok(plan.actions.length >= 3, example.phrase);
  }
});

test('odontograma por piezas: revisión de Codex (resumen largo, «sí» atado a la ficha, homónimos, respuestas grandes)', () => {
  // Un resumen que no cabe en la pregunta hablada no se confirma: se pide dividir en tandas.
  const many = planToothMarks({ ...base, changes: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'].map((tooth, i) => ({ tooth, surfaces: [['mesial', 'distal', 'oclusal'][i % 3]], condition: 'caries', depth: ['esmalte', 'dentina_superficial', 'dentina_profunda', 'pulpar'][i % 4] })) });
  assert.ok(describeToothMarks(many, 'Ana Prueba').length > TOOTH_MARKS_MAX_QUESTION);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /question\.length > TOOTH_MARKS_MAX_QUESTION/);
  // El «sí» se registra y se comprueba contra la ficha resuelta, no contra lo que dijo Niza.
  assert.match(panel, /liveChartNames\.has\(item\.name\) \|\| liveDocumentNames\.has\(item\.name\) \|\| recordManagementNames\.has\(item\.name\) \? false : takeVoiceConfirmation/);
  assert.match(panel, /takeVoiceConfirmation\(item\.name, chartArgs\)/);
  assert.match(panel, /askVoiceConfirmation\(item\.name, chartArgs, question\)/);
  // Homónimos: la función acepta RUT o fecha de nacimiento y los pasa al servidor.
  const props = liveChartFunctions[0].parameters.properties;
  assert.ok(props.identityRut && props.identityBirthDate);
  assert.equal(planToothMarks({ ...base, identityRut: '12.345.678-5', changes: [{ tooth: '14', status: 'Corona' }] }).actions[0].args.identityRut, '12.345.678-5');
  // Las escrituras con respuesta grande vuelven compactas (con saved), no en fragmentos.
  const action = readFileSync(new URL('../app/api/live/action/route.ts', import.meta.url), 'utf8');
  assert.match(action, /compact: true/);
});
