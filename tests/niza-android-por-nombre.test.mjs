import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as identity from '../app/patient-identity.ts';
import * as fuzzy from '../lib/patient-fuzzy.ts';
import * as choice from '../lib/mobile-patient-choice.ts';
import * as intake from '../lib/live-patient-intake.ts';
import { MobileClinicalScope } from '../lib/mobile-clinical.ts';
import { mobileClinicalSearch } from '../lib/niza-order-guide.ts';
import { patientSearchAlongside } from '../lib/niza-engines.ts';

// 25-dic-2026: «estoy intentando evolucionar un paciente con su nombre y Niza me dice que SpeakDent le pide RUT o fecha de nacimiento».
// Corre el find_patient real sobre fichas ficticias y entrega su respuesta al mismo control que usa Manos libres.
const columns = table => new Proxy({}, { get: (_, key) => ({ table, key }) });
const patients = columns('patients'), evolutions = columns('evolutions');
let rows = [];
const db = { select: fields => {
  let table, test = () => true;
  const run = () => (table === patients ? rows.map(row => ({ ownerId: 'owner', rut: '', birthDate: '', ...row })) : []).filter(test)
    .map(row => Object.fromEntries(Object.entries(fields).map(([key, column]) => [key, row[column.key]])));
  const query = { from(value) { table = value; return query; }, where(value) { test = value; return query; }, orderBy: async () => run(), limit: async n => run().slice(0, n) };
  return query;
} };
const tool = {};
const modules = {
  'drizzle-orm': { eq: (column, value) => row => row[column.key] === value, and: (...parts) => row => parts.every(part => part(row)), ne: () => () => true, inArray: () => () => true, desc: value => value },
  '@/app/patient-identity': identity, '@/lib/patient-fuzzy': fuzzy, '@/lib/mobile-patient-choice': choice, '@/lib/live-patient-intake': intake,
  '@/db': { getDb: () => db }, '@/db/schema': { patients, evolutions },
  '@/lib/report-reading': { MEDICAL_KINDS_SQL: '' },
};
const source = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8') + '\nexport { findPatient, callTool };';
const exports = {};
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
  exports, crypto, TextEncoder, Intl, Date, console,
  require: name => modules[name] ?? new Proxy({}, { get: (_, key) => /(Tools|STATUSES)$/.test(String(key)) ? [] : tool }),
});
const find = async (query, list) => { rows = list; return JSON.parse(JSON.stringify(await exports.findPatient('owner', query, true))); };
const evolve = found => {
  const scope = new MobileClinicalScope();
  scope.found(found, 1);
  return scope.resolve('structure_clinical_evolution', { transcript: 'Relato ficticio' }, 1);
};
const ana = { id: 1, name: 'Ana Prueba' }, luz = { id: 2, name: 'Luz María Demo Ficticia', birthDate: '1980-03-05' }, otro = { id: 3, name: 'Mario Ejemplo Falso' };

for (const engine of [undefined, 'clinico']) {
  test('la imagen pedida conserva la identidad en la búsqueda ' + (engine ? 'con motor' : 'directa'), async () => {
    const session = new MobileClinicalScope();
    const image = { patientId: ana.id, tab: 'imagenes', imageId: 27 };
    const lookup = async order => {
      const mobileClinical = mobileClinicalSearch(order, [], engine);
      const read = (name, args) => exports.callTool('owner', name, { ...args, mobileClinical });
      return engine ? patientSearchAlongside(ana.name, read) : read('find_patient', { query: ana.name });
    };
    rows = [ana, otro];
    for (const order of ['Muéstrame la radiografía de Ana Prueba', 'Abre la tomografía de Ana Prueba de su última cita',
      'Quiero ver las fotos de Ana Prueba de la primera cita', 'Enséñame las imágenes de la última cita de Ana Prueba']) {
      session.found(await lookup(order), 1);
      const result = session.resolve('open_patient_record', image, 1);
      assert.equal(result.directId, ana.id, order);
      assert.deepEqual(result.args, image);
      assert.ok(session.resolve('open_patient_record', { ...image, patientId: otro.id }, 1).problem);
    }
    rows = [ana, { ...ana, id: 9 }];
    const ambiguous = await lookup('Muéstrame la radiografía de Ana Prueba');
    assert.ok(ambiguous.needsClarification && ambiguous.matches.every(row => !row.id));
    session.found(ambiguous, 1);
    assert.equal(session.resolve('open_patient_record', image, 1).recordSignal, 'record_identity');
    for (const order of ['Agenda una cita para una radiografía', 'Muéstrame la agenda de radiografías',
      'No me muestres la radiografía', 'Muéstrame el presupuesto de la radiografía', 'Lee la radiografía'])
      assert.equal(mobileClinicalSearch(order, [], engine), false, order);
  });
}

test('con el nombre basta: una sola ficha se evoluciona sin RUT ni fecha de nacimiento', async () => {
  for (const [said, id] of [['Ana Prueba', 1], ['Luz Demo', 2], ['luz maría demo', 2], ['Lus Demo Ficticia', 2], ['Prueba', 1], ['Luz María Demo Ficticia', 2]]) {
    const found = await find(said, [ana, luz, otro]);
    assert.equal(found.needsClarification, false, said);
    const result = evolve(found);
    assert.equal(result.problem, undefined, said);
    assert.equal(result.args.patientId, id, said);
  }
});

test('un nombre solo parecido se pregunta por nombre, sin seleccionar la ficha', async () => {
  for (const said of ['María Ejemplo', 'Ana Luisa Prueba Rojas']) {
    const found = await find(said, [ana, otro]);
    assert.match(found.nextQuestion, /^¿Te refieres a /, said);
    assert.doesNotMatch(found.nextQuestion, /RUT|nacimiento/);
    assert.ok(evolve(found).problem, said);
    const confirmed = await find(/a (.+)\?$/.exec(found.nextQuestion)[1], [ana, otro]);
    assert.equal(evolve(confirmed).problem, undefined);
  }
});

test('varias fichas se distinguen por nombre y la respuesta elige una sola', async () => {
  const list = [{ id: 4, name: 'Ana Prueba Soto' }, { id: 5, name: 'Ana Prueba Rojas' }];
  const found = await find('Ana Prueba', list);
  assert.equal(found.nextQuestion, '¿Cuál es: Ana Prueba Soto o Ana Prueba Rojas?');
  assert.ok(evolve(found).problem);
  assert.equal(evolve(await find('Ana Prueba Rojas', list)).args.patientId, 5);
});

test('si el nombre no distingue, se ofrece la fecha guardada; el RUT queda como último recurso', async () => {
  const list = [{ id: 6, name: 'Ana Prueba', birthDate: '1980-03-05' }, { id: 7, name: 'Ana Prueba Soto', birthDate: '1992-11-20' }];
  const found = await find('Ana Prueba', list);
  assert.match(found.nextQuestion, /Ana Prueba, nacimiento 05\/03\/1980 o Ana Prueba Soto, nacimiento 20\/11\/1992/);
  assert.ok(evolve(found).problem);
  assert.equal(evolve(await find('Ana Prueba | 1980-03-05', list)).args.patientId, 6);
  const same = await find('Ana Prueba Soto', [{ id: 8, name: 'Ana Prueba Soto' }, { id: 9, name: 'Ana Prueba Soto' }]);
  assert.match(same.nextQuestion, /RUT o la fecha de nacimiento/);
  assert.ok(evolve(same).problem);
});

test('muchas fichas no se leen una por una', async () => {
  const found = await find('Ana Prueba', ['Soto', 'Rojas', 'Díaz', 'Mora'].map((last, id) => ({ id: id + 1, name: 'Ana Prueba ' + last })));
  assert.equal(found.nextQuestion, 'Hay varias fichas con ese nombre. ¿Me dices los dos apellidos?');
});

test('abrir la ficha de una cita con nombre de dos palabras deja evolucionar', () => {
  const scope = new MobileClinicalScope();
  scope.arrived(1, 1, 'Ana Prueba');
  assert.equal(scope.resolve('structure_clinical_evolution', {}, 1, 1).args.patientId, 1);
});

test('otro orden de nombres o una fecha con otro nombre no identifican la ficha: se pregunta', async () => {
  for (const [said, stored] of [['Juan Carlos Demo', 'Carlos Juan Demo'], ['María Ejemplo | 1980-03-05', 'Mario Ejemplo Falso']]) {
    const found = await find(said, [{ id: 1, name: stored, birthDate: '1980-03-05' }]);
    assert.equal(found.nextQuestion, `¿Te refieres a ${stored}?`);
    assert.ok(evolve(found).problem);
  }
});

test('las pestañas anteriores y las nuevas reciben la misma identificación sin alterar el conector general', async () => {
  rows = [ana, otro];
  const search = options => exports.callTool('owner', 'find_patient', {query: ana.name, ...options});
  const legacy = await search({androidClinical:true});
  const mobile = await search({mobileClinical:true});
  const general = await search({});
  assert.equal(legacy.androidIdentified, 'name');
  assert.equal(mobile.mobileIdentified, 'name');
  assert.deepEqual(legacy.matches, mobile.matches);
  assert.equal(general.mobileIdentified, undefined);
  assert.equal(general.androidIdentified, undefined);
  rows = [ana, {...ana,id:9}];
  for (const options of [{androidClinical:true},{mobileClinical:true}]) {
    const result = await search(options);
    assert.equal(result.needsClarification, true);
    assert.ok(result.matches.every(row => !row.id));
  }
});
