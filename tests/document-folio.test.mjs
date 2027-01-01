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

test('certificados, órdenes y consentimientos también se distinguen por su resumen', () => {
  const c=describeDocumentFolio(doc(20,{kind:'certificado',title:'Certificado médico',content:JSON.stringify({motivo:'Reposo  por exodoncia',vigencia:'2 días'})}));
  assert.equal(c.folio,'00020');
  assert.equal(c.summary,'Reposo por exodoncia · vigencia 2 días');
  assert.equal(describeDocumentFolio(doc(21,{kind:'orden',content:JSON.stringify({examenes:'Radiografía panorámica',diagnostico:'Caries'})})).summary,'Radiografía panorámica · diagnóstico Caries');
  assert.equal(describeDocumentFolio(doc(22,{kind:'consentimiento',content:JSON.stringify({procedimiento:'Exodoncia pieza 38'})})).summary,'Exodoncia pieza 38');
  assert.equal(describeDocumentFolio(doc(23,{kind:'certificado',content:'{}'})).summary,'');
});

import { readFileSync } from 'node:fs';
import { askVoiceConfirmation, takeVoiceConfirmation } from '../lib/live-voice-confirm.ts';
test('confirmación de envío: solo una vez y ligada al folio, ficha, destinatario y contenido', () => {
  const scope={kind:'receta',email:true,documentId:12,patientId:10,recipient:'prueba@example.invalid',content:'ficticio',status:'emitido'};
  for(const changes of [{documentId:14},{patientId:11},{recipient:'otro@example.invalid'},{content:'modificado'}]) {
    const c=askVoiceConfirmation('fill_clinical_document',scope,'¿Enviar folio 00012?');
    assert.equal(takeVoiceConfirmation('fill_clinical_document',{...scope,...changes,confirmationId:c.confirmationId}),false);
  }
  const c=askVoiceConfirmation('fill_clinical_document',scope,'¿Enviar folio 00012?');
  const approved={...scope,confirmationId:c.confirmationId};
  assert.equal(takeVoiceConfirmation('fill_clinical_document',approved),true);
  assert.equal(takeVoiceConfirmation('fill_clinical_document',approved),false);
  const live=readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url),'utf8');
  assert.match(live,/liveChartNames\.has\(item\.name\) \|\| liveDocumentNames\.has\(item\.name\) \|\| recordManagementNames\.has\(item\.name\) \? false : takeVoiceConfirmation/);
  const panel=readFileSync(new URL('../components/documentation-panel.tsx', import.meta.url),'utf8');
  assert.match(panel,/emailDocumentPdf\(doc, true, confirmedTo, fetch\)/);
  assert.match(panel,/expectedTo: previewData\.preview\.to/);
});
