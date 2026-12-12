import test from 'node:test';
import assert from 'node:assert/strict';
import { documentFolio, selectDocumentByFolio, describeDocumentFolio } from '../lib/document-folio.ts';
import { documentEmail } from '../lib/appointment-mail.ts';
const doc = (id, extra = {}) => ({ id, patientId: 10, kind: 'receta', status: 'emitido', title: 'Receta médica', content: JSON.stringify({medicamentos:JSON.stringify([{nombre:'Medicamento ficticio'}])}), createdAt: '2026-12-10T00:00:00Z', ...extra });
test('folio estable sin truncamiento y selección por folio con ceros', () => {
  assert.equal(documentFolio(12), '00012');
  assert.equal(documentFolio(123456), '123456');
  assert.equal(selectDocumentByFolio([doc(12),doc(14)],10,'receta','00012').selected.id,12);
});
test('varias recetas no seleccionan automáticamente ninguna', () => {
  const r=selectDocumentByFolio([doc(12),doc(14)],10,'receta');
  assert.equal(r.selected,null);
  assert.deepEqual(r.candidates.map(d=>d.id),[12,14]);
});
test('rechaza otro paciente, otro tipo, anulada, reemplazada y folio inválido sin fallback', () => {
  const rows=[doc(12),doc(14,{patientId:20}),doc(15,{kind:'certificado'}),doc(16,{status:'anulado'}),doc(17,{status:'reemplazado'})];
  for(const id of [14,15,16,17,99,'12x',null]) assert.equal(selectDocumentByFolio(rows,10,'receta',id).selected,null);
  assert.equal(selectDocumentByFolio(rows,10,'receta').selected.id,12);
});
test('listado muestra folio y medicamento; asunto identifica el mismo folio', () => {
  const described=describeDocumentFolio(doc(12));
  assert.equal(described.folio,'00012');
  assert.equal(described.summary,'Medicamento ficticio');
  assert.match(documentEmail({patientName:'Persona Ficticia',kind:'receta',folio:'00012'}).subject,/Folio 00012/);
});
