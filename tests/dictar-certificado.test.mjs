import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeDocumentDictation, localDocumentFromText, filledKeys, isDictatableDocumentKind } from '../lib/document-dictation.ts';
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

test('solo el certificado se puede dictar por ahora', () => {
  assert.ok(isDictatableDocumentKind('certificado'));
  for (const kind of ['receta', 'orden', 'consentimiento', 'receta_magistral', undefined]) assert.equal(isDictatableDocumentKind(kind), false);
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

test('el botón «Dictar certificado médico» está en el formulario del certificado y es un dictado aparte', () => {
  const panel = read('components/documentation-panel.tsx');
  assert.match(panel, /<DictateDocumentButton kind=\{kind\} label=\{`Dictar \$\{CLINICAL_DOCUMENT_LABEL\[kind\]\.toLowerCase\(\)\}`\}/);
  const button = read('components/document-dictation.tsx');
  assert.match(button, /\/api\/documentos\/dictado/);
  assert.doesNotMatch(button, /\/api\/dictation\/structure/, 'no usa el dictado de evoluciones');
  const route = read('app/api/documentos/dictado/route.ts');
  assert.match(route, /aiLimitResponse/);
  assert.match(route, /origin/);
});
