import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedTranscriptionKeywords, transcribeDentalAudio } from '../lib/dictation/openai-transcription.ts';
import { transcriptionKeywords, parseTranscriptionVocabulary, dentalDictionary, dentalDictionaryHints, DENTAL_SPEECH_HINTS } from '../lib/dictation/dental-lexicon.ts';
import { IMPLANT_BRANDS } from '../lib/dictation/implant-brands.ts';
import { inventedTerms, buildReport } from '../scripts/stt-bench-lib.mjs';

const audio = () => new Blob([new Uint8Array(500)], { type: 'audio/webm' });
const fold = (v) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

test('glosario amplio: el transcriptor recibe los términos que faltaban (Luis, dic-2026)', () => {
  const keywords = transcriptionKeywords('amplio');
  for (const term of ['vidrio ionómero', 'edéntulo', 'edentulismo', 'desdentamiento', 'desdentado parcial', 'brecha edéntula', 'disilicato de litio', 'hilo retractor', 'Biodentine', 'Bio-Oss', 'ProTaper Gold', 'tornillo de cobertura', 'amoxicilina', 'MTA']) {
    assert.ok(keywords.includes(term), term);
  }
});

test('glosario amplio: pistas curadas primero, sin repetidos, sin siglas cortas ni caracteres prohibidos', () => {
  const amplio = transcriptionKeywords('amplio');
  const base = transcriptionKeywords('base');
  assert.ok(amplio.length > base.length * 2, `amplio ${amplio.length} vs base ${base.length}`);
  assert.deepEqual(amplio.slice(0, base.length), base);
  assert.equal(new Set(amplio.map(fold)).size, amplio.length);
  for (const term of amplio) {
    assert.doesNotMatch(term, /[<>\r\n]/, term);
    assert.ok(term.length >= 4 || /^[A-ZÁÉÍÓÚÑ]{3}$/.test(term), term);
  }
  for (const short of ['SIN', 'DIO', 'GC', 'ET', 'TSV']) assert.equal(amplio.includes(short), false, short);
});

test('vocabulario base conserva las pistas curadas de antes', () => {
  assert.deepEqual(transcriptionKeywords('base'), [...new Map(DENTAL_SPEECH_HINTS.map((h) => [fold(h.phrase), h.phrase])).values()].filter((t) => t.length >= 4 || /^[A-ZÁÉÍÓÚÑ]{3}$/.test(t)));
  assert.equal(parseTranscriptionVocabulary('base'), 'base');
  assert.equal(parseTranscriptionVocabulary(undefined), 'amplio');
  assert.equal(parseTranscriptionVocabulary('otro'), 'amplio');
});

test('el transcriptor envía el glosario amplio y explica las formas habladas', async () => {
  let form;
  const result = await transcribeDentalAudio(audio(), 'secret', { fetcher: async (_url, init) => { form = init.body; return Response.json({ text: 'Obturación con vidrio ionómero.' }); } });
  assert.equal(result.vocabulary, 'amplio');
  const keywords = form.getAll('keywords[]');
  assert.ok(keywords.includes('edéntulo'));
  assert.ok(keywords.includes('Neoss'));
  assert.match(form.get('prompt'), /«vidrionómero[^»]*» = «vidrio ionómero»/);
  assert.match(form.get('prompt'), /desdentamiento, edéntulo/);
});

test('el dictado envía el glosario de verdad: pistas dentro del límite y lo que no cabe, en el contexto', async () => {
  let form;
  await transcribeDentalAudio(audio(), 'secret', { fetcher: async (_url, init) => { form = init.body; return Response.json({ text: 'Vidrio ionómero.' }); } });
  const sent = form.getAll('keywords[]').map(fold);
  for (const term of ['vidrio ionómero', 'composite', 'perno muñón', 'Biodentine', 'amoxicilina', 'periimplantitis', 'desdentamiento', 'Straumann', 'Neodent'])
    assert.ok(sent.includes(fold(term)), term);
  assert.ok([...form.keys()].length < 990, 'OpenAI rechaza formularios de ~1.000 partes');
  const prompt = fold(form.get('prompt'));
  for (const term of transcriptionKeywords('amplio')) assert.ok(sent.includes(fold(term)) || prompt.includes(fold(term)), term);
});

test('si el proveedor rechaza la lista amplia, reintenta una vez con las pistas base', async () => {
  const forms = [];
  const result = await transcribeDentalAudio(audio(), 'secret', { fetcher: async (_url, init) => {
    forms.push(init.body);
    return forms.length === 1 ? Response.json({ error: { code: 'array_above_max_length', param: 'keywords' } }, { status: 400 }) : Response.json({ text: 'Destartraje.' });
  } });
  assert.equal(forms.length, 2);
  assert.equal(result.vocabulary, 'base');
  assert.deepEqual(forms[1].getAll('keywords[]'), boundedTranscriptionKeywords(transcriptionKeywords('base'), [], 64));
  assert.ok(forms[1].getAll('keywords[]').length < forms[0].getAll('keywords[]').length);
});

test('con vocabulario base un 400 sin parámetro se reintenta una sola vez sin contexto', async () => {
  let calls = 0;
  await assert.rejects(transcribeDentalAudio(audio(), 'secret', { vocabulary: 'base', fetcher: async (_url, init) => {
    calls++;
    if (calls === 2) assert.deepEqual([...init.body.keys()].sort(), ['file', 'model', 'response_format']);
    return new Response('', { status: 400 });
  } }), /no aceptó/);
  assert.equal(calls, 2);
});

test('el diccionario de la redacción incluye el glosario nuevo y la regla de formas habladas', () => {
  const all = Object.values(dentalDictionary()).flat().map(fold);
  for (const term of ['edentulo', 'desdentamiento', 'disilicato de litio', 'biodentine']) assert.ok(all.includes(term), term);
  assert.match(dentalDictionaryHints(), /vidrionómero/);
  assert.match(dentalDictionaryHints(), /edéntulo\/edéntula/);
});

test('marcas de implantes: catálogo ampliado con más regiones', () => {
  const names = IMPLANT_BRANDS.map((b) => b.brand);
  assert.ok(IMPLANT_BRANDS.length >= 95, String(IMPLANT_BRANDS.length));
  for (const brand of ['Neoss', 'Ziacom', 'Dentaurum', 'Hi-Tec Implants', 'Blue Sky Bio', 'Implance', 'Rosterdent']) assert.ok(names.includes(brand), brand);
  for (const region of ['Turquía', 'Argentina', 'Países Bajos']) assert.ok(IMPLANT_BRANDS.some((b) => b.region === region), region);
});

test('banco: cuenta términos que el motor escribió sin que se dijeran', () => {
  const vocab = ['vidrio ionómero', 'hidróxido de calcio', 'Biodentine', 'MTA', 'ionómero'];
  assert.deepEqual(inventedTerms(vocab, 'Se obtura con resina.', 'Se obtura con vidrio ionómero.'), ['vidrio ionomero']);
  assert.deepEqual(inventedTerms(vocab, 'Se obtura con vidrio ionómero.', 'Se obtura con vidrio ionómero.'), []);
  const report = buildReport([{ id: 'x', especialidad: 'operatoria', texto: 'Se obtura con resina.', terminos: [] }], { m: { x: 'Se obtura con Biodentine.' } }, { vocabulary: vocab });
  assert.equal(report.rows[0].invented, 1);
  assert.match(report.markdown, /escribió sin que se dijeran:\n- biodentine \(1\)/);
});

test('newtons (fuerza) no se convierten en Ncm (torque) si no se dictó centímetro', async () => {
  const { spokenFormsPrompt, SPOKEN_FORMS } = await import('../lib/dictation/clinical-glossary.ts');
  const ncm = SPOKEN_FORMS.find(([, written]) => written.startsWith('Ncm'));
  assert.doesNotMatch(ncm[0], /(^|\/ )newtons( \/|$)/);
  assert.match(spokenFormsPrompt(), /«Newtons» solos \(fuerza\) no son «Ncm» \(torque\)/);
});

test('«cone beam» en inglés: dictado y Niza lo reconocen y lo escriben igual (Luis, 17-dic-2026)', async () => {
  const { NIZA_VOCABULARY_INSTRUCTION } = await import('../lib/dictation/clinical-glossary.ts');
  const { nizaInstructions } = await import('../lib/niza-instructions.ts');
  const keywords = transcriptionKeywords('amplio');
  for (const term of ['cone beam', 'tomografía cone beam', 'CBCT']) assert.ok(keywords.includes(term), term);
  let form;
  await transcribeDentalAudio(audio(), 'secret', { fetcher: async (_url, init) => { form = init.body; return Response.json({ text: 'Se toma cone beam.' }); } });
  assert.ok(form.getAll('keywords[]').includes('cone beam'));
  assert.match(form.get('prompt'), /«con bim[^»]*» = «cone beam»/);
  assert.match(dentalDictionaryHints(), /cone beam/);
  for (const engine of ['directo', 'clinico', 'gestion', 'todos']) assert.ok(nizaInstructions(engine, { engines: true }, '').includes(NIZA_VOCABULARY_INSTRUCTION), engine);
});
