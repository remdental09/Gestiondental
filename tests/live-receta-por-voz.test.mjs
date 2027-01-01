import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOCUMENT_FLOW, applyLiveDocument, digitsFromWords, editableRows, liveDocumentFunctions, liveDocumentNames, liveDocumentNext, liveDocumentReady, liveDocumentSummary, liveDocumentSavePrompt, parseSpokenMedication } from '../lib/live-document.ts';
import { NIZA_EXAMPLES } from '../lib/niza-manual.ts';

// Receta y certificado guiados por Niza, 100 % por voz (el dentista tiene guantes). Datos inventados.

test('receta por voz: entiende la pauta dictada en lenguaje natural', () => {
  assert.deepEqual(parseSpokenMedication('Amoxicilina 500 mg, una cápsula cada ocho horas por siete días vía oral'),
    { cada: '8', cadaUnidad: 'hora', duracion: '7', duracionUnidad: 'día', posologia: '1', unidad: 'cápsula', via: 'oral', nombre: 'Amoxicilina 500 mg' });
  assert.deepEqual(parseSpokenMedication('amoxicilina 500 cada 8 horas por 7 días'),
    { cada: '8', cadaUnidad: 'hora', duracion: '7', duracionUnidad: 'día', nombre: 'Amoxicilina 500' });
  const ibu = parseSpokenMedication('ibuprofeno 400 mg un comprimido cada 8 horas si hay dolor por 3 días');
  assert.equal(ibu.nombre, 'Ibuprofeno 400 mg');
  assert.equal(ibu.indicaciones, 'Solo si hay dolor');
  assert.equal(ibu.posologia, '1');
  const para = parseSpokenMedication('paracetamol quinientos miligramos medio comprimido cada seis horas');
  assert.equal(para.nombre, 'Paracetamol 500 mg');
  assert.equal(para.posologia, '0.5');
  assert.equal(para.cada, '6');
  const clx = parseSpokenMedication('clorhexidina 0,12% dos veces al día por 10 días');
  assert.equal(clx.nombre, 'Clorhexidina 0,12%');
  assert.equal(clx.cada, '12');
  assert.equal(digitsFromWords('cada doce horas por catorce días'), 'cada 12 horas por 14 dias');
});

test('receta por voz: pregunta solo lo que falta, en orden, medicamento por medicamento', () => {
  let change = applyLiveDocument('receta', {}, {}, []);
  assert.deepEqual(liveDocumentNext('receta', change.content, []), { field: 'nombre', medication: 1, question: '¿Qué medicamento y en qué concentración?' });
  change = applyLiveDocument('receta', change.content, { medications: [{ dictado: 'amoxicilina 500 cada 8 horas por 7 días' }] }, []);
  assert.equal(liveDocumentNext('receta', change.content, []).field, 'dosis');
  change = applyLiveDocument('receta', change.content, { medications: [{ numero: 1, posologia: '1', unidad: 'cápsula' }] }, []);
  assert.equal(liveDocumentNext('receta', change.content, []).field, 'via');
  change = applyLiveDocument('receta', change.content, { medications: [{ numero: 1, via: 'Oral' }] }, []);
  assert.equal(liveDocumentNext('receta', change.content, []), null);
  assert.ok(liveDocumentReady('receta', change.content, []));
  const [row] = editableRows(change.content.medicamentos);
  assert.equal(row.via, 'oral');
  assert.equal(row.cantidad, '21 cápsulas');
  assert.equal(row.dosis, '1 cápsula cada 8 horas por 7 días (21 cáps.)');
});

test('receta por voz: varios medicamentos, corregir y quitar uno', () => {
  let change = applyLiveDocument('receta', {}, { medications: [
    { dictado: 'amoxicilina 500 mg una cápsula cada 8 horas por 7 días vía oral' },
    { dictado: 'ibuprofeno 400 mg' },
  ] }, []);
  assert.equal(editableRows(change.content.medicamentos).length, 2);
  const next = liveDocumentNext('receta', change.content, []);
  assert.equal(next.medication, 2);
  assert.match(next.question, /Medicamento 2 \(Ibuprofeno 400 mg\)/);
  change = applyLiveDocument('receta', change.content, { medications: [{ numero: 1, dictado: 'cada 12 horas' }] }, []);
  assert.equal(editableRows(change.content.medicamentos)[0].cada, '12');
  change = applyLiveDocument('receta', change.content, { removeMedication: 2 }, []);
  assert.equal(editableRows(change.content.medicamentos).length, 1);
  const missing = applyLiveDocument('receta', change.content, { medications: [{ numero: 5, via: 'oral' }] }, []);
  assert.match(missing.problems[0], /No hay medicamento 5/);
});

test('receta por voz: la fila vacía del formulario no cuenta y la posología por defecto no se da por dicha', () => {
  const blankForm = JSON.stringify([{ nombre: '', dosis: '', via: '', cantidad: '', posologia: '1', unidad: 'comprimido', cada: '', cadaUnidad: 'hora', duracion: '', duracionUnidad: 'día', indicaciones: '' }]);
  const change = applyLiveDocument('receta', { medicamentos: blankForm }, { medications: [{ dictado: 'ketoprofeno 100 mg' }] }, []);
  const rows = editableRows(change.content.medicamentos);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].posologia, '');
  assert.equal(liveDocumentNext('receta', change.content, []).field, 'dosis');
});

test('certificado por voz: motivo, luego observaciones y luego vigencia (pedido de Luis)', () => {
  let state = applyLiveDocument('certificado', {}, {}, []);
  assert.equal(liveDocumentNext('certificado', state.content, state.skipped).field, 'motivo');
  state = applyLiveDocument('certificado', state.content, { motivo: 'Atención odontológica de urgencia' }, state.skipped);
  assert.equal(liveDocumentNext('certificado', state.content, state.skipped).field, 'observaciones');
  state = applyLiveDocument('certificado', state.content, { observaciones: 'sin observaciones' }, state.skipped);
  assert.equal(state.content.observaciones, '');
  assert.equal(liveDocumentNext('certificado', state.content, state.skipped).field, 'vigencia');
  state = applyLiveDocument('certificado', state.content, { vigencia: 'Reposo hasta el 11 de diciembre' }, state.skipped);
  assert.equal(liveDocumentNext('certificado', state.content, state.skipped), null);
  assert.ok(liveDocumentReady('certificado', state.content, state.skipped));
  assert.equal(liveDocumentSummary('certificado', state.content, 'Ana Prueba'),
    'Certificado para Ana Prueba. Motivo: Atención odontológica de urgencia. Sin observaciones. Vigencia: Reposo hasta el 11 de diciembre.');
  const skipped = applyLiveDocument('certificado', { motivo: 'Control' }, { skip: ['observaciones', 'vigencia'] }, []);
  assert.ok(liveDocumentReady('certificado', skipped.content, skipped.skipped));
});

test('receta por voz: la lectura completa trae cada medicamento con su pauta, vía y cantidad', () => {
  const change = applyLiveDocument('receta', {}, { medications: [{ dictado: 'amoxicilina 500 mg una cápsula cada 8 horas por 7 días vía oral después de las comidas' }], instrucciones: 'Volver a control en una semana' }, []);
  assert.equal(liveDocumentSummary('receta', change.content, 'Juan Pérez'),
    'Receta para Juan Pérez, 1 medicamento. 1: Amoxicilina 500 mg, 1 cápsula cada 8 horas por 7 días. Vía: oral. Tomar después de las comidas. Cantidad a dispensar: 21 cápsulas. Instrucciones: Volver a control en una semana.');
});

test('receta por voz: la herramienta existe, guarda solo con revisión y abre la vista de impresión sin tocar', () => {
  assert.ok(liveDocumentNames.has('fill_clinical_document'));
  const [tool] = liveDocumentFunctions;
  assert.deepEqual(tool.parameters.properties.kind.enum, ['receta', 'receta_magistral', 'orden', 'certificado', 'consentimiento']);
  assert.match(tool.description, /guantes/);
  assert.match(tool.description, /summary COMPLETO/);
  assert.ok(tool.parameters.properties.expectedRevision);
  const panel = readFileSync(new URL('../components/documentation-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /Number\(args\.expectedRevision\) !== voice\.revision/);
  assert.match(panel, /visibleMedicalAlerts\(\)/);
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  assert.match(clinical, /liveDocumentFunctions/);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /onOpenDocuments=\{liveOpenDocuments\}/);
  assert.ok(NIZA_EXAMPLES.filter(example => example.call?.name === 'fill_clinical_document').length >= 5);
});

test('«lo mismo» para los demás documentos: orden, receta magistral y consentimiento se guían igual', () => {
  let order = applyLiveDocument('orden', {}, {}, []);
  assert.equal(liveDocumentNext('orden', order.content, order.skipped).field, 'diagnostico');
  order = applyLiveDocument('orden', order.content, { diagnostico: 'sin diagnóstico', examenes: 'Radiografía panorámica' }, order.skipped);
  assert.equal(liveDocumentNext('orden', order.content, order.skipped).field, 'observaciones');
  order = applyLiveDocument('orden', order.content, { skip: ['observaciones'] }, order.skipped);
  assert.ok(liveDocumentReady('orden', order.content, order.skipped));
  assert.equal(liveDocumentSummary('orden', order.content), 'Orden médica. Sin diagnóstico o justificación. Exámenes: Radiografía panorámica. Sin observaciones.');

  // Lo obligatorio no se salta: sin exámenes no hay orden.
  const empty = applyLiveDocument('orden', {}, { examenes: 'no', skip: ['examenes'] }, []);
  assert.match(empty.problems[0], /obligatorio/);
  assert.equal(liveDocumentNext('orden', empty.content, empty.skipped).field, 'diagnostico');
  assert.ok(!liveDocumentReady('orden', { diagnostico: 'Control' }, ['observaciones']));

  const magistral = applyLiveDocument('receta_magistral', {}, { prescripcion: 'Fluoruro de sodio 0,05% 500 ml' }, []);
  assert.equal(liveDocumentNext('receta_magistral', magistral.content, magistral.skipped).field, 'instrucciones');

  const consent = applyLiveDocument('consentimiento', {}, { procedimiento: 'Exodoncia' }, []);
  assert.deepEqual(DOCUMENT_FLOW.consentimiento.map(step => step.key), ['procedimiento', 'descripcion', 'riesgos', 'alternativas', 'declaracion']);
  assert.equal(liveDocumentNext('consentimiento', consent.content, consent.skipped).field, 'descripcion');
});

// Delimitar el ejecutor por su registro, sin incluir los controles manuales del JSX.
function documentVoiceSource() {
  const panel = readFileSync(new URL('../components/documentation-panel.tsx', import.meta.url), 'utf8');
  const start = panel.indexOf('const runVoice:');
  const end = panel.indexOf('runVoiceRef.current = runVoice;', start);
  assert.ok(start >= 0 && end > start, 'falta el ejecutor de documentos por voz o su registro');
  return panel.slice(start, end);
}

test('emitir con QR e imprimir también por voz: pide el sí hablado y no usa cuadros de confirmación', () => {
  const [tool] = liveDocumentFunctions;
  for (const key of ['emit', 'print', 'documentId']) assert.ok(tool.parameters.properties[key], key);
  assert.match(tool.description, /emit=true/);
  const voice = documentVoiceSource();
  assert.match(voice, /\/api\/documentos\/emitir/);
  assert.match(voice, /printNode\(/);
  assert.ok(!/window\.confirm/.test(voice), 'la voz no debe abrir cuadros de confirmación');
  assert.match(voice, /requiresHabilitacionQr\(doc\.kind\) && !canIssueReceta/);
  assert.match(voice, /Ese folio no está disponible/);
});

test('emitir o enviar por voz reconoce una receta guardada antes o desde la pantalla, no solo la guardada en esa llamada', () => {
  const voice = documentVoiceSource();
  assert.match(voice, /selectDocumentByFolio\(known, patient\.id, docKind/);
  assert.match(voice, /params\.set\("id", String\(args\.documentId\)\)/);
  assert.match(voice, /anulado o reemplazado/);
});

test("receta completa: confirma brevemente sin repetir folio ni prescripción; conserva el resumen para revisión",()=>{
 assert.equal(liveDocumentSavePrompt("receta",true),"Receta completa. ¿La guardo?");
 assert.equal(liveDocumentSavePrompt("receta_magistral",true),"Receta completa. ¿La guardo?");
 assert.match(liveDocumentSavePrompt("receta",false),/incompleta/);
 assert.match(liveDocumentSavePrompt("certificado",true),/summary completo/);
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 assert.match(panel,/liveDocumentSavePrompt\(docKind, ready\)/);
 assert.match(panel,/sent.sent && briefPrescription\(doc.kind\) \? "Receta enviada\."/);
});

test('vía dicha de cualquier forma (Luis, 17-dic-2026: «no encontraba la vía de administrar»)', async () => {
  const { spokenVia } = await import('../lib/live-document.ts');
  const cases = { 'oral': 'oral', 'vía oral': 'oral', 'por boca': 'oral', 'tomado': 'oral', 'la vía es oral': 'oral', 'es oral nomás': 'oral',
    'tópico': 'tópica', 'local': 'tópica', 'en gel': 'tópica', 'tópica en la encía': 'tópica',
    'enjuague': 'enjuague bucal', 'colutorio': 'enjuague bucal', 'buches': 'enjuague bucal',
    'bajo la lengua': 'sublingual', 'intramuscular': 'intramuscular', 'subcutáneo': 'subcutánea', 'intravenoso': 'intravenosa' };
  for (const [said, via] of Object.entries(cases)) assert.equal(spokenVia(said, true), via, said);
  // «Inyectable» no dice cuál vía: no se elige una (revisión Codex, PR 995).
  assert.equal(spokenVia('inyectable', true), '');
  // Un medicamento completo no es una respuesta de vía.
  assert.equal(spokenVia('amoxicilina 500 mg vía oral', true), '');
  assert.equal(parseSpokenMedication('lidocaína gel tópico').via, 'tópica');
});

test('la respuesta a «¿por qué vía?» completa el medicamento y nunca le cambia el nombre', () => {
  const base = applyLiveDocument('receta', {}, { medications: [{ dictado: 'amoxicilina 500 mg 1 cápsula cada 8 horas por 7 días' }] }, []).content;
  assert.equal(liveDocumentNext('receta', base, []).field, 'via');
  for (const answer of [{ numero: 1, dictado: 'por boca' }, { dictado: 'oral' }, { dictado: 'por boca' }, { numero: 1, via: 'vía oral' }, { numero: 1, dictado: 'la vía es oral' }]) {
    const change = applyLiveDocument('receta', base, { medications: [answer] }, []);
    const rows = editableRows(change.content.medicamentos);
    assert.equal(rows.length, 1, JSON.stringify(answer));
    assert.equal(rows[0].nombre, 'Amoxicilina 500 mg', JSON.stringify(answer));
    assert.equal(rows[0].via, 'oral', JSON.stringify(answer));
    assert.equal(liveDocumentNext('receta', change.content, []), null, JSON.stringify(answer));
  }
  // Lo que no se entiende no pisa el nombre: pide repetir la pregunta.
  const unclear = applyLiveDocument('receta', base, { medications: [{ numero: 1, dictado: 'mmm' }] }, []);
  assert.equal(editableRows(unclear.content.medicamentos)[0].nombre, 'Amoxicilina 500 mg');
  assert.match(unclear.problems[0], /¿Por qué vía\?/);
  // «Inyectable» pide precisar la vía, ya sea dictado o explícito.
  for (const answer of [{ numero: 1, dictado: 'inyectable' }, { dictado: 'inyectable' }, { numero: 1, via: 'inyectable' }]) {
    const vague = applyLiveDocument('receta', base, { medications: [answer] }, []);
    assert.equal(editableRows(vague.content.medicamentos)[0].via, '', JSON.stringify(answer));
    assert.equal(editableRows(vague.content.medicamentos)[0].nombre, 'Amoxicilina 500 mg');
    assert.match(vague.problems.join(' '), /intramuscular, intravenosa o subcutánea/, JSON.stringify(answer));
  }
  // Cambiar el nombre sigue siendo posible, de forma explícita.
  const renamed = applyLiveDocument('receta', base, { medications: [{ numero: 1, nombre: 'Amoxicilina 875 mg' }] }, []);
  assert.equal(editableRows(renamed.content.medicamentos)[0].nombre, 'Amoxicilina 875 mg');
  // Otro medicamento dictado completo sigue siendo uno nuevo.
  const second = applyLiveDocument('receta', base, { medications: [{ dictado: 'ibuprofeno 400 mg vía oral' }] }, []);
  assert.equal(editableRows(second.content.medicamentos).length, 2);
});
