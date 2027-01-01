import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evolveSteps, evolveProblem, evolveSummary, evolveNote, evolveBlocker } from '../lib/tooth-evolve.ts';
import { teethOfNote, procedureSessions } from '../lib/tooth-evolution-milestones.ts';
import { implantNotInChart, chartLosses, implantMarkDate } from '../lib/implants.ts';
import { toothTreatments } from '../lib/tooth-treatments.ts';
import { revertEvolution } from '../lib/odontogram-timeline.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const today = '2026-11-22';

test('obturación: un guardado por cara, con material, etapa y fecha elegida', () => {
  const steps = evolveSteps(34, { kind: 'obturacion', surfaces: ['O', 'D'], material: 'Cavit' }, '2026-11-10', 'Cavit hasta la rehabilitación');
  assert.equal(steps.length, 2);
  assert.deepEqual(steps.map(s => s.surface), ['O', 'D']);
  assert.equal(steps[0].action, 'setToothSurface');
  assert.equal(steps[0].clinicalDate, '2026-11-10');
  assert.equal(steps[0].finding.condition, 'restored');
  assert.equal(steps[0].finding.restorationStage, 'provisional');
  assert.match(steps[0].historyTitle, /^Obturación en Oclusal/);
  assert.equal(steps[0].historyDetail, 'Cavit hasta la rehabilitación');
  assert.equal(evolveSteps(34, { kind: 'obturacion', surfaces: ['O'], material: 'Resina compuesta' }, today, '')[0].finding.restorationStage, 'definitive');
});

test('corona: estado Corona y luego el material, sobre diente natural', () => {
  const steps = evolveSteps(34, { kind: 'corona', material: 'Zirconio' }, today, '');
  assert.deepEqual(steps.map(s => s.action), ['setToothStatus', 'setCrownDetails']);
  assert.equal(steps[0].status, 'Corona');
  assert.equal(steps[1].foundation, 'tooth');
  assert.ok(steps.every(s => s.clinicalDate === today));
});

test('implante: con corona agrega el material sobre implante; sin corona, un solo paso', () => {
  assert.equal(evolveSteps(34, { kind: 'implante', status: 'Implante' }, today, '').length, 1);
  const withCrown = evolveSteps(34, { kind: 'implante', status: 'Implante', crownMaterial: 'Disilicato' }, today, '');
  assert.equal(withCrown[1].foundation, 'implant');
});

test('extracción: pieza ausente y causa solo si se conoce', () => {
  assert.deepEqual(evolveSteps(34, { kind: 'extraccion', reason: 'unknown' }, today, '').map(s => s.action), ['setToothStatus']);
  const withReason = evolveSteps(34, { kind: 'extraccion', reason: 'caries' }, today, '');
  assert.deepEqual(withReason.map(s => s.action), ['setToothStatus', 'setToothMissingReason']);
  assert.equal(withReason[0].status, 'Ausente');
});

test('lesión y nota', () => {
  assert.equal(evolveSteps(34, { kind: 'lesion', status: 'Granuloma apical' }, today, '')[0].status, 'Granuloma apical');
  const note = evolveSteps(34, { kind: 'nota' }, today, '  Control sin dolor  ');
  assert.deepEqual([note[0].action, note[0].text], ['addToothNote', 'Control sin dolor']);
});

test('validación del formulario', () => {
  assert.equal(evolveProblem({ kind: 'corona', material: 'Zirconio' }, '', today, today), null);
  assert.match(evolveProblem({ kind: 'corona', material: 'Zirconio' }, '', '2026-12-01', today), /futura/);
  assert.match(evolveProblem({ kind: 'corona', material: 'Zirconio' }, '', '', today), /fecha/);
  assert.match(evolveProblem({ kind: 'obturacion', surfaces: [], material: 'Resina compuesta' }, '', today, today), /cara/);
  assert.match(evolveProblem({ kind: 'nota' }, '  ', today, today), /Escribe/);
  assert.match(evolveSummary(34, { kind: 'corona', material: 'Zirconio' }, '2026-11-10'), /10-11-2026/);
});

test('servidor y pantalla: fecha manual validada, nota de pieza y botón en la película', () => {
  const route = src('app/api/clinical/route.ts');
  assert.match(route, /action === "addToothNote"/);
  assert.match(route, /Revisa la fecha: no puede ser futura/);
  assert.match(route, /manualTitle \|\| fallbackTitle/);
  assert.match(src('components/odontogram.tsx'), /<ToothEvolve key=\{`evolve-\$\{selected\}`\}/);
  assert.match(src('components/odontogram.tsx'), /onEvolveTooth\?:/);
  assert.match(src('app/page.tsx'), /onEvolveTooth=\{chartDate\?undefined:evolveTooth\}/);
  const ui = src('components/tooth-evolve.tsx');
  for (const id of ['evolve-open', 'evolve-dialog', 'evolve-kind', 'evolve-date', 'evolve-note', 'evolve-save']) assert.ok(ui.includes(id), id);
  assert.match(src('components/tooth-story.tsx'), /actions\?: ReactNode/);
});

test('la evolución de la ficha nombra la pieza y lo hecho, y queda en el historial de esa pieza', () => {
  const note = evolveNote(12, { kind: 'obturacion', surfaces: ['V', 'M'], material: 'Resina compuesta' }, 'Sin dolor, control en 1.5 mm');
  assert.equal(note.title, 'Pieza FDI 1.2 · Obturación');
  assert.match(note.body, /^Procedimientos realizados\n- FDI 1\.2: obturación en Vestibular, Mesial \(Resina compuesta\)\./);
  assert.match(note.body, /Observaciones\nSin dolor/);
  assert.deepEqual(teethOfNote(note), [12]);
  assert.equal(procedureSessions(note.body).length, 1);
  const lesion = evolveNote(12, { kind: 'lesion', status: 'Granuloma apical' }, '');
  assert.equal(procedureSessions(lesion.body).length, 0);
  assert.equal(evolveNote(12, { kind: 'nota' }, ' Control ').body, 'Control');
});

test('lo que la pieza no admite se rechaza antes de crear la evolución', () => {
  const filling = { kind: 'obturacion', surfaces: ['O'], material: 'Resina compuesta' };
  assert.match(evolveBlocker('Implante', filling), /superficies/);
  assert.match(evolveBlocker('Ausente', filling), /superficies/);
  assert.equal(evolveBlocker('Corona', filling), null);
  assert.match(evolveBlocker('Ausente', { kind: 'lesion', status: 'Granuloma apical' }), /No se registró/);
  assert.equal(evolveBlocker(undefined, { kind: 'corona', material: 'Zirconio' }), null);
});

test('«Evolucionar pieza» crea la evolución y liga a ella los cambios del odontograma', () => {
  const page = src('app/page.tsx'), route = src('app/api/clinical/route.ts');
  const save = src('lib/quick-evolution-retry.ts');
  assert.match(page, /evolveRequests\.current\.save\(form,operation/);
  assert.match(save, /target\.kind === "zone" \? evolveZoneNote\(target\.zone, input, note\) : evolveNote\(tooth, input, note, status\)/);
  assert.match(save, /action: "addNote", patientId, title, body, clinicalDate: date,\s+requestId, chartHandled: true, expectedBudgetScope: scope/);
  assert.match(save, /reportQuickSave\(operation, proof\)/);
  assert.match(save, /sourceEvolutionId: noteId, sourceActionId: `evolve:\$\{index\}`/);
  assert.match(route, /input\.chartHandled !== true/);
});

test('implante registrado que el odontograma no muestra: se propone, con su fecha de instalación', () => {
  const base = { tooth: '1.2', history: [], phase: '', placedOn: '' };
  assert.equal(implantNotInChart(base, {}), null);
  assert.equal(implantNotInChart({ ...base, phase: 'plan', history: [{ phase: 'plan', date: today }] }, {}), null);
  assert.deepEqual(implantNotInChart({ ...base, phase: 'cirugia', history: [{ phase: 'cirugia', date: today }], placedOn: today }, {}), { tooth: 12, date: today });
  assert.equal(implantNotInChart({ ...base, placedOn: today }, { 12: 'Implante' }), null);
  assert.match(src('app/page.tsx'), /onMarkInChart=\{markImplantInChart\}/);
  assert.match(src('components/implantology.tsx'), /implant-chart-mark/);
});

test('corona sobre una pieza con implante no reemplaza el implante; no se registra corona en una ausente', () => {
  const crown = { kind: 'corona', material: 'Zirconio' };
  const steps = evolveSteps(12, crown, today, '', 'Implante');
  assert.deepEqual(steps.map(s => [s.action, s.foundation]), [['setCrownDetails', 'implant']]);
  assert.match(evolveNote(12, crown, '', 'Implante').body, /corona sobre implante de Zirconio/);
  assert.match(evolveBlocker('Ausente', crown), /no se puede registrar una corona/);
  assert.match(evolveNote(12, { kind: 'extraccion', reason: 'unknown' }, '', 'Implante').body, /explantación/);
});

test('una corona colocada o una corona sobre implante no quedan como tratamiento a medias', () => {
  const states = (input, status) => toothTreatments(procedureSessions(evolveNote(12, input, '', status).body, today), [])[12].map(t => t.status);
  assert.deepEqual(states({ kind: 'corona', material: 'Zirconio' }), ['realizado']);
  assert.deepEqual(states({ kind: 'corona', material: 'Disilicato' }, 'Implante'), ['realizado']);
  assert.deepEqual(states({ kind: 'implante', status: 'Implante', crownMaterial: 'Zirconio' }), ['realizado']);
});

test('anular una nota no cambia el estado de la pieza, y el hito se va', () => {
  const state = status => ({ status, surfaces: {}, missingReason: null, crown: null });
  const event = (id, before, after, extra) => ({ id, tooth: 24, eventType: 'status', source: 'manual', before: state(before), after: state(after), ...extra });
  const chart = { teeth: { 24: 'Corona' }, surfaces: {}, missingReason: {}, history: [
    event('a', 'Sin hallazgos', 'Ausente', { recordedAt: '2026-11-22T10:00:00Z' }),
    event('b', 'Ausente', 'Corona', { recordedAt: '2026-11-22T11:00:00Z', clinicalDate: '2026-01-10' }),
    event('c', 'Corona', 'Corona', { recordedAt: '2026-11-22T12:00:00Z', source: 'evolution', sourceEvolutionId: 7 }),
  ] };
  const result = revertEvolution(chart, 7);
  assert.equal(result.chart.teeth[24], 'Corona');
  assert.equal(result.chart.history.length, 2);
});

test('implante: se enumera lo que se reemplaza y no se fecha por debajo de un cambio posterior', () => {
  const chart = { teeth: { 12: 'Corona' }, crowns: { 12: { material: 'Zirconio' } }, surfaces: { 12: { M: {} } }, history: [{ tooth: 12, clinicalDate: '2026-11-01', recordedAt: '2026-11-01T10:00:00Z' }] };
  assert.equal(chartLosses(chart, 12).length, 3);
  assert.deepEqual(implantMarkDate(chart, 12, '2026-11-10', today), { clinicalDate: '2026-11-10' });
  assert.match(implantMarkDate(chart, 12, '2026-10-01', today).historyDetail, /01-10-2026/);
  assert.match(implantMarkDate({}, 12, '2019-05-02', today).historyDetail, /02-05-2019/);
  assert.match(src('app/page.tsx'), /created&&implantKnown&&product\.category==="implante"/);
});

test('corona de resina u otro material colocada queda realizada, sin cerrar una provisoria dictada', () => {
  const corona = (body) => toothTreatments(procedureSessions(body, today), [])[12].find(t => t.family === 'corona').status;
  for (const material of ['Resina', 'Otro']) assert.equal(corona(evolveNote(12, { kind: 'corona', material }, '').body), 'realizado', material);
  assert.match(evolveNote(12, { kind: 'corona', material: 'Otro' }, '').body, /corona de otro material colocada/);
  // Notas ya guardadas con el texto anterior.
  assert.equal(corona('Procedimientos realizados\n- FDI 1.2: corona de Otro colocada.'), 'realizado');
  for (const line of ['corona provisoria de resina colocada', 'provisorio: corona de resina colocada', 'corona de resina colocada en forma provisoria'])
    assert.equal(corona(`Procedimientos realizados\n- FDI 1.2: ${line}.`), 'en curso', line);
});

test('endodoncia tiene su opción: se anota como procedimiento y no como lesión', () => {
  const done = { kind: 'endodoncia', status: 'Endodoncia terminada' };
  const note = evolveNote(12, done, '');
  assert.equal(note.title, 'Pieza FDI 1.2 · Endodoncia');
  assert.equal(note.body, 'Procedimientos realizados\n- FDI 1.2: endodoncia terminada.');
  assert.deepEqual(evolveSteps(12, done, today, ''), [{ action: 'setToothStatus', tooth: 12, status: 'Endodoncia terminada', clinicalDate: today, historyTitle: 'Endodoncia terminada' }]);
  const states = (...statuses) => toothTreatments(statuses.flatMap((status, i) => procedureSessions(evolveNote(12, { kind: 'endodoncia', status }, '').body, `2026-11-1${i}`)), [])[12].map(t => [t.family, t.status]);
  assert.deepEqual(states('Endodoncia en proceso'), [['endodoncia', 'en curso']]);
  assert.deepEqual(states('Endodoncia en proceso', 'Endodoncia terminada'), [['endodoncia', 'realizado']]);
  assert.ok(evolveBlocker('Implante', done));
  assert.equal(evolveBlocker('Corona', done), evolveBlocker('Corona', { kind: 'lesion', status: 'Endodoncia terminada' }));
  assert.doesNotMatch(src('components/tooth-evolve.tsx'), /optgroup label="Endodoncia"/);
});

test('la corona registrada en «Evolucionar pieza» no vuelve a pedir confirmación', () => {
  assert.match(src('app/api/clinical/route.ts'), /startsWith\("evolve:"\) \? "manual" : historyMeta\.source/);
});

test('una corona marcada provisoria no se da por terminada, sobre diente ni sobre implante', () => {
  const states = (input, status) => toothTreatments(procedureSessions(evolveNote(12, input, 'Falta la definitiva', status).body, today), [])[12].map(t => t.status);
  for (const material of ['Resina', 'Otro', 'Zirconio']) {
    assert.deepEqual(states({ kind: 'corona', material, provisional: true }), ['en curso'], material);
    assert.deepEqual(states({ kind: 'corona', material, provisional: true }, 'Implante'), ['en curso'], material);
    assert.deepEqual(states({ kind: 'implante', status: 'Implante', crownMaterial: material, provisional: true }), ['en curso'], material);
  }
  const input = { kind: 'corona', material: 'Resina', provisional: true };
  assert.match(evolveSummary(12, input, today), /corona provisoria de Resina/);
  assert.equal(evolveSteps(12, input, today, '')[0].historyTitle, 'Corona provisoria colocada');
  assert.match(src('components/tooth-evolve.tsx'), /provisional \?\? \/provisori\/i\.test\(note\)/);
});
