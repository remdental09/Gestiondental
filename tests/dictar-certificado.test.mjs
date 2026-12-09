import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeDocumentDictation, localDocumentFromText, filledKeys, isDictatableDocumentKind, canRewriteDocument, writtenDocumentText, mergeRewrite } from '../lib/document-dictation.ts';
import { structureDocumentDictation } from '../lib/dictation/openai-document.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('el certificado se normaliza a sus tres campos, limpios y dentro de su límite', () => {
  const out = normalizeDocumentDictation('certificado', { motivo: '  Cirugía   de implantes \n', observaciones: 'a\r\n\r\n\r\n\r\nb', vigencia: 'x'.repeat(500), otro: 'se descarta' });
  assert.deepEqual(Object.keys(out), ['motivo', 'observaciones', 'vigencia']);
  assert.equal(out.motivo, 'Cirugía de implantes');
  assert.equal(out.observaciones, 'a\n\nb');
  assert.equal(out.vigencia.length, 300);
  assert.deepEqual(normalizeDocumentDictation('certificado', null), { motivo: '', observaciones: '', vigencia: '' });
});

test('sin IA, lo dictado queda como motivo y solo se avisan los campos con texto', () => {
  const out = localDocumentFromText('certificado', 'certificado por cirugía de implantes');
  assert.equal(out.motivo, 'certificado por cirugía de implantes');
  assert.deepEqual(filledKeys(out), ['motivo']);
});

test('el certificado y la receta médica se pueden dictar, no los demás documentos', () => {
  assert.ok(isDictatableDocumentKind('certificado'));
  assert.ok(isDictatableDocumentKind('receta'));
  for (const kind of ['orden', 'consentimiento', 'receta_magistral', undefined]) assert.equal(isDictatableDocumentKind(kind), false);
});

test('la receta se llena con medicamentos estructurados y cantidad calculada, sin datos clínicos inventados', async () => {
  let request;
  const fetcher = async (_url, init) => {
    request = JSON.parse(init.body);
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      medicamentos: [{ nombre: 'Amoxicilina 500 mg', dosis: '', via: 'oral', cantidad: '', posologia: '1', unidad: 'cápsula', cada: '8', cadaUnidad: 'hora', duracion: '7', duracionUnidad: 'día' }],
      prescripcion: '', instrucciones: 'Después de las comidas', diagnostico: 'no se incluye',
    }) } }] });
  };
  const out = await structureDocumentDictation('receta', 'Amoxicilina 500 mg, una cápsula cada ocho horas por siete días, vía oral. Después de las comidas.', 'k', { fetcher });
  const medications = JSON.parse(out.medicamentos);
  assert.equal(medications.length, 1);
  assert.equal(medications[0].nombre, 'Amoxicilina 500 mg');
  assert.equal(medications[0].via, 'oral');
  assert.equal(medications[0].cantidad, '21 cápsulas');
  assert.match(medications[0].dosis, /cada 8 horas por 7 días/);
  assert.equal(out.prescripcion, '');
  assert.equal(out.instrucciones, 'Después de las comidas');
  assert.deepEqual(Object.keys(out), ['medicamentos', 'prescripcion', 'instrucciones']);
  assert.match(request.messages[0].content, /no inventes ni completes nombre, concentración, presentación, dosis/);
  assert.match(request.messages[0].content, /dejar vacía/);
  assert.match(request.messages[1].content, /Amoxicilina 500 mg/);
});

test('sin respuesta de IA, el texto de receta queda en prescripción libre para revisión', () => {
  assert.deepEqual(localDocumentFromText('receta', 'Ibuprofeno indicado por el profesional'), {
    medicamentos: '', prescripcion: 'Ibuprofeno indicado por el profesional', instrucciones: '',
  });
});

test('la IA recibe el dictado con reglas de no inventar y devuelve solo los campos del certificado', async () => {
  let request;
  const fetcher = async (_url, init) => { request = JSON.parse(init.body); return Response.json({ choices: [{ message: { content: JSON.stringify({ motivo: 'Cirugía de implantes dentales', observaciones: '', vigencia: 'Reposo por 2 días', diagnostico: 'inventado' }) } }] }); };
  const out = await structureDocumentDictation('certificado', 'certificado por cirugía de implantes, reposo dos días', 'k', { fetcher });
  assert.deepEqual(out, { motivo: 'Cirugía de implantes dentales', observaciones: '', vigencia: 'Reposo por 2 días' });
  const system = request.messages[0].content;
  assert.match(system, /no inventes/i);
  assert.match(system, /deduce el tema central/);
  assert.match(system, /recursos humanos[\s\S]*aseguradora/);
  assert.match(system, /Se certifica que/);
  assert.match(system, /no autoriza a agregar hechos/);
  assert.match(system, /cirujano dentista/);
  assert.match(request.messages[1].content, /reposo dos días/);
});

test('una respuesta inválida de la IA es un error (el endpoint cae al orden local)', async () => {
  await assert.rejects(structureDocumentDictation('certificado', 'x y z', 'k', { fetcher: async () => Response.json({ choices: [{ message: { content: 'no es json' } }] }) }));
});

test('los botones de dictado de receta y certificado están en sus formularios y no usan el dictado de evoluciones', () => {
  const panel = read('components/documentation-panel.tsx');
  assert.match(panel, /<DictateDocumentButton kind=\{kind\} label=\{`Dictar \$\{CLINICAL_DOCUMENT_LABEL\[kind\]\.toLowerCase\(\)\}`\}/);
  assert.match(panel, /isDictatableDocumentKind\(kind\)/);
  const button = read('components/document-dictation.tsx');
  assert.match(button, /\/api\/documentos\/dictado/);
  assert.doesNotMatch(button, /\/api\/dictation\/structure/, 'no usa el dictado de evoluciones');
  assert.match(button, /kind === "receta"[\s\S]*La IA los ordena en las cajas/);
  const route = read('app/api/documentos/dictado/route.ts');
  assert.match(route, /aiLimitResponse/);
  assert.match(route, /origin/);
  assert.match(route, /dictado quedó en prescripción libre/);
});

test('lo escrito se envía con el nombre de cada campo y la fecha sola no habilita «Mejorar redacción»', () => {
  assert.equal(canRewriteDocument({ vigencia: 'Reposo 1 día' }), false);
  assert.equal(canRewriteDocument({ observaciones: 'control' }), true);
  assert.equal(writtenDocumentText('certificado', { motivo: ' ', observaciones: ' control ', vigencia: '1 día' }), 'Observaciones: control\nFecha o vigencia: 1 día');
});

test('la redacción de la IA no borra un campo escrito que devolvió vacío', () => {
  const written = { motivo: '', observaciones: 'control', vigencia: 'Reposo 1 día' };
  assert.deepEqual(mergeRewrite('certificado', written, { motivo: 'Control', observaciones: 'Se certifica que…', vigencia: '' }), { motivo: 'Control', observaciones: 'Se certifica que…', vigencia: 'Reposo 1 día' });
});

test('con texto escrito la IA recibe la instrucción de conservar todos los hechos', async () => {
  let request;
  const fetcher = async (_url, init) => { request = JSON.parse(init.body); return Response.json({ choices: [{ message: { content: '{"motivo":"Control"}' } }] }); };
  await structureDocumentDictation('certificado', 'Observaciones: control', 'k', { fetcher, written: true });
  assert.match(request.messages[0].content, /ESCRIBIÓ[\s\S]*no omitas ninguno/);
  assert.match(request.messages[1].content, /^Texto escrito por el profesional/);
});

test('«Mejorar redacción con IA» es opcional, se puede deshacer y si falla no toca el texto', () => {
  const panel = read('components/documentation-panel.tsx');
  assert.match(panel, /<RewriteDocumentButton key=\{`\$\{patient\.id\}-/);
  const button = read('components/document-dictation.tsx');
  assert.match(button, /Mejorar redacción con IA/);
  assert.match(button, /Volver a mi texto/);
  const route = read('app/api/documentos/dictado/route.ts');
  assert.match(route, /La IA no respondió\. Tu texto no se cambió/);
});
