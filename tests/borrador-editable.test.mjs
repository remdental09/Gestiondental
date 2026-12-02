import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('un borrador se edita en el mismo borrador, sin crear una copia', () => {
  const panel = read('components/documentation-panel.tsx');
  assert.match(panel, /"Editar borrador"/);
  assert.doesNotMatch(panel, /Editar una copia/);
  assert.match(panel, /draftId: editingDraftId/);
  assert.match(panel, /others\.map\(item => item\.id === saved\.id \? saved : item\)/, 'reemplaza el borrador en la lista en vez de agregar otro');
  assert.match(panel, /Guardar cambios del borrador/);
  assert.match(panel, /Crear versión nueva/, 'un documento emitido sigue pidiendo versión nueva');
});

test('el servidor solo modifica borradores del mismo paciente y tipo; un documento emitido nunca', () => {
  const route = read('app/api/documentos/route.ts');
  const block = route.slice(route.indexOf('Editar un borrador'), route.indexOf('Una nueva versión puede reemplazar'));
  assert.match(block, /eq\(patientDocuments\.ownerId, user\.userId\)/);
  assert.match(block, /eq\(patientDocuments\.patientId, patientId\)/);
  assert.match(block, /eq\(patientDocuments\.kind, kind\)/);
  assert.match(block, /eq\(patientDocuments\.status, "borrador"\)/);
  assert.match(block, /\.update\(patientDocuments\)\.set\(\{ content:/);
});
