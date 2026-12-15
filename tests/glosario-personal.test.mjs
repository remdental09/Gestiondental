import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { extractLearnablePairs, applyPersonalGlossary, learnableReason, ACTIVATE_AT } from '../lib/dictation/personal-glossary.ts';
import { ensureGlossaryTables, learnPairs, activeTerms, listTerms, setGlossaryEnabled, forgetAll, forgetTerm, sharedCorrections } from '../lib/dictation/personal-glossary-store.ts';
import { withPersonalKeywords, transcribeDentalAudio } from '../lib/dictation/openai-transcription.ts';
import { proposeFromTranscript } from '../lib/dictation/proposal.ts';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

/** D1 mínima sobre SQLite en memoria (mismo SQL que producción). */
function d1() {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    all: async () => ({ results: sqlite.prepare(sql).all(...values).map((row) => ({ ...row })) }),
    first: async () => { const row = sqlite.prepare(sql).get(...values); return row ? { ...row } : null; },
    run: async () => sqlite.prepare(sql).run(...values),
  });
  return { prepare: (sql) => statement(sql), sqlite };
}

test('aprende el error de oído que el usuario corrigió a mano', () => {
  assert.deepEqual(extractLearnablePairs('Se obtura con vidrio y nómero la pieza 3.6', 'Se obtura con vidrio ionómero la pieza 3.6'), [{ heard: 'y nómero', written: 'ionómero' }]);
  assert.deepEqual(extractLearnablePairs('anestesia con artí caína, dos tubos', 'anestesia con articaína, dos tubos'), [{ heard: 'artí caína', written: 'articaína' }]);
  assert.deepEqual(extractLearnablePairs('implante estrauman de 4,1', 'implante Straumann de 4,1'), [{ heard: 'estrauman', written: 'Straumann' }]);
});

test('nunca aprende datos del paciente ni cambios clínicos', () => {
  const none = (before, after, exclude) => assert.deepEqual(extractLearnablePairs(before, after, exclude), [], `${before} → ${after}`);
  none('caries mesial en 2.4', 'caries distal en 2.4'); // cambio clínico, no de oído
  none('amalgama en 1.6', 'resina en 1.6'); // término válido por otro
  none('control con la señora Pérez', 'control con la señora González'); // nombres propios
  none('paciente perez refiere dolor', 'paciente peres refiere dolor', ['Juana', 'Perez']); // nombre del paciente en pantalla
  none('pago de veinte mil', 'pago de treinta mil'); // montos
  none('pieza 3.6', 'pieza 4.6'); // cifras
  none('correo juan@x.cl', 'correo juana@x.cl');
  none('Su hija mariela acompaña al paciente', 'Su hija mariana acompaña al paciente'); // nombre en minúscula (Codex)
  none('vive en calle lastarria', 'vive en calle las tarria');
  none('Se obtura con vidrio y nómero la pieza 3.6', 'Paciente acude a control de ortodoncia sin molestias'); // otro dictado, no una corrección
  assert.equal(learnableReason({ heard: 'mesial', written: 'mesio' }), 'no es vocabulario odontológico conocido');
  assert.equal(learnableReason({ heard: 'mesial', written: 'distal' }), 'cambia el sentido clínico');
  assert.ok(learnableReason({ heard: 'a b c d', written: 'abcd' }));
});

test('aplica lo aprendido y lo deja visible como «tu glosario»', async () => {
  const applied = applyPersonalGlossary('Vidrio y nomero en 3.6 y luego vidrio y nómero.', [{ heard: 'vidrio y nómero', written: 'vidrio ionómero' }]);
  assert.equal(applied.text, 'Vidrio ionómero en 3.6 y luego vidrio ionómero.');
  assert.equal(applied.corrections.length, 2);
  assert.ok(applied.corrections.every((c) => c.origin === 'aprendido' && c.applied));
  const outcome = await proposeFromTranscript({ transcript: 'Se obtura pieza 3.6 oclusal con vidrio y nómero.' }, null, () => {}, { personalTerms: [{ heard: 'vidrio y nómero', written: 'vidrio ionómero' }] });
  assert.match(outcome.proposal.corrected.text, /vidrio ionómero/i);
  assert.ok(outcome.proposal.corrected.corrections.some((c) => c.origin === 'aprendido'));
  assert.match(read('components/clinical-dictation.tsx'), /item\.origin === "aprendido" \? "tu glosario"/);
});

test('cada usuario tiene su glosario: se activa a la segunda corrección y solo para él', async () => {
  const db = d1();
  await ensureGlossaryTables(db);
  const pair = { heard: 'vidrio y nómero', written: 'vidrio ionómero' };
  assert.deepEqual((await learnPairs(db, 'dentista-a', [pair])).activated, []);
  assert.deepEqual(await activeTerms(db, 'dentista-a'), []);
  assert.equal(ACTIVATE_AT, 2);
  assert.deepEqual((await learnPairs(db, 'dentista-a', [pair])).activated, [pair]);
  assert.deepEqual(await activeTerms(db, 'dentista-a'), [pair]);
  assert.deepEqual(await activeTerms(db, 'asistente-b'), [], 'lo que aprende uno no cambia el dictado de otro');
  // El servidor vuelve a filtrar: un nombre propio enviado a mano no se guarda.
  assert.equal((await learnPairs(db, 'dentista-a', [{ heard: 'peres', written: 'Pérez' }])).learned, 0);
  // Apagar: no se aplica lo aprendido.
  await setGlossaryEnabled(db, 'dentista-a', false);
  assert.deepEqual(await activeTerms(db, 'dentista-a'), []);
  await setGlossaryEnabled(db, 'dentista-a', true);
  // Borrar uno y olvidar todo.
  const [term] = await listTerms(db, 'dentista-a');
  await forgetTerm(db, 'asistente-b', term.id);
  assert.equal((await listTerms(db, 'dentista-a')).length, 1, 'nadie borra lo de otro');
  await forgetTerm(db, 'dentista-a', term.id);
  assert.equal((await listTerms(db, 'dentista-a')).length, 0);
  await learnPairs(db, 'dentista-a', [pair]);
  await forgetAll(db, 'dentista-a');
  assert.equal((await listTerms(db, 'dentista-a')).length, 0);
});

test('aporte al sistema general: cuenta cuántas cuentas corrigieron igual, sin decir cuáles', async () => {
  const db = d1();
  await ensureGlossaryTables(db);
  const pair = { heard: 'des dentado', written: 'desdentado' };
  for (const owner of ['clinica-1', 'clinica-2', 'clinica-3']) { await learnPairs(db, owner, [pair]); await learnPairs(db, owner, [pair]); }
  await learnPairs(db, 'clinica-1', [{ heard: 'artí caína', written: 'articaína' }]);
  const shared = await sharedCorrections(db);
  assert.deepEqual(shared, [{ heard: 'des dentado', written: 'desdentado', usuarios: 3, veces: 6 }]);
  assert.ok(!JSON.stringify(shared).includes('clinica-'), 'sin identificar cuentas');
  assert.match(read('app/api/mejora/route.ts'), /sharedCorrections/);
});

test('el transcriptor recibe primero las palabras del usuario', async () => {
  assert.deepEqual(withPersonalKeywords(['mesial', 'distal'], ['vidrio ionómero', 'Mesial']).slice(0, 3), ['vidrio ionómero', 'mesial', 'distal']);
  let sent;
  await transcribeDentalAudio(new Blob([new Uint8Array(500)], { type: 'audio/webm' }), 'k', { personalKeywords: ['palabrapropia'], fetcher: async (_url, init) => { sent = init.body.getAll('keywords[]'); return Response.json({ text: 'hola' }); } });
  assert.equal(sent[0], 'palabrapropia');
});

test('el glosario es por cuenta personal y se puede ver, borrar y apagar en Mi perfil', () => {
  const route = read('app/api/dictation/glosario/route.ts');
  assert.match(route, /owner: personalIdOf\(user\)/);
  assert.match(read('app/api/dictation/structure/route.ts'), /activeTerms\([^)]*personalIdOf\(user\)\)/);
  const perfil = read('components/profile-dialog.tsx');
  assert.ok(perfil.includes('{ id: "perfil-glosario"') && perfil.includes('id="perfil-glosario"') && perfil.includes('<PersonalGlossaryPanel/>'));
  const panel = read('components/personal-glossary-panel.tsx');
  for (const testid of ['personal-glossary-enabled', 'personal-glossary-forget-all']) assert.ok(panel.includes(testid));
  assert.match(read('lib/dictation/personal-glossary-client.ts'), /extractLearnablePairs\(shown, final, exclude\)/);
  assert.match(read('components/clinical-dictation.tsx'), /teachPersonalGlossary\(shown, workingText, patientName, glossaryScope\.current\)/);
  assert.match(read('drizzle/0069_personal_glossary.sql'), /CREATE TABLE IF NOT EXISTS personal_glossary /);
});

test('la misma corrección cuenta una vez por dictado, pero sí en el dictado siguiente', async () => {
  const posts = [];
  globalThis.fetch = async (_url, init) => { posts.push(JSON.parse(init.body)); return Response.json({}); };
  const { teachPersonalGlossary } = await import('../lib/dictation/personal-glossary-client.ts');
  const before = 'Se obtura con vidrio y nómero la pieza 3.6', after = 'Se obtura con vidrio ionómero la pieza 3.6';
  teachPersonalGlossary(before, after, '', 'dictado-1');
  teachPersonalGlossary(before, after, '', 'dictado-1');
  teachPersonalGlossary(before, after, '', 'dictado-2');
  assert.equal(posts.length, 2);
});
