import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {applyLiveDocument, liveDocumentReady, liveDocumentSummary, liveDocumentFunctions} from "../lib/live-document.ts";
import {cleanClinicalDocumentContent,parseMedications} from "../lib/clinical-documents.ts";
import {screenRx} from "../lib/pharmacology-issuance.ts";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("documento incompleto conserva los datos dictados y no se presenta como completo",()=>{
 const cert=applyLiveDocument("certificado",{}, {motivo:"Control de rutina"},[]);
 assert.equal(cert.content.motivo,"Control de rutina");
 assert.equal(liveDocumentReady("certificado",cert.content,cert.skipped),false);
 assert.match(liveDocumentSummary("certificado",cert.content,"Paciente ficticio"),/Control de rutina/);
 assert.ok(liveDocumentFunctions[0].parameters.properties.allowIncompleteDraft);
});
test("guardar borrador incompleto exige solicitud explícita, revisión exacta y contenido; no emite",()=>{
 const ui=read("components/documentation-panel.tsx");
 assert.match(ui,/!ready && args.allowIncompleteDraft !== true/);
 assert.match(ui,/Number\(args.expectedRevision\) !== voice.revision/);
 assert.match(ui,/!ready && !info.canSaveDraft/);
 assert.match(ui,/if \(opening && args.save === true\)/);
 assert.match(ui,/key !== voice.key/);
 assert.match(ui,/flushSync\(\(\) =>/);
 assert.match(ui,/saved: true, incompleteDraft: true/);
 assert.match(ui,/No se emitió ni se envió/);
 const emit=read("app/api/documentos/emitir/route.ts");
 assert.match(emit,/prescription && \(!decision \|\| doc.createdBy !== actor\)/);
 assert.match(emit,/needsRxReason\(result,decision\) && !decision.reason/);
});
test("si falla la corrección, el revisor conserva el relato literal y solo guarda la nota",()=>{
 const ui=read("components/clinical-dictation.tsx");
 assert.match(ui,/literalFallback \? transcript.trim\(\) : evolutionBody.trim\(\)/);
 assert.match(ui,/literalFallback \? "Evolución dictada"/);
 assert.match(ui,/data-testid="dictation-save-literal"/);
 assert.match(ui,/if \(literalFallback\) \{[^]*?noteOnly:true/);
 assert.match(ui,/motorFailed:true,handedToFicha:true/);
 assert.match(ui,/if \(latest.noteOnly\) await saveNoteWithWarnings/);
 assert.match(ui,/exactReviewNote\(saved.note/);
 assert.match(ui,/patientBlocked/);
 assert.match(ui,/outcome.aiError \|\| literalFallback/);
 assert.match(ui,/const proposal = literalFallback \? undefined : outcome\?\.proposal/);
 assert.match(ui,/este es el texto que se guardará/);
 assert.match(ui,/if \(literalFallback\) \{ setPatientConfirmed\(false\); voiceRevisionRef.current.clear\(\);/);
});
test("Niza continúa con borradores y no confunde avisos con autorización de emisión",()=>{
 const route=(read("app/api/live/session/route.ts") + read("lib/niza-instructions.ts"));
 assert.match(route,/veto arbitrario/);
 assert.match(route,/allowIncompleteDraft=true/);
 assert.match(route,/confirmación farmacológica del profesional/);
 assert.match(route,/mismo reviewId/);
});

test("borrador de receta sin unidad conserva posología, frecuencia y duración en la limpieza real; no se emite",()=>{
 const patient="Paciente ficticio";
 const draft=applyLiveDocument("receta",{}, {medications:[{nombre:"Producto ficticio",posologia:"2",cada:"12",cadaUnidad:"hora",duracion:"3",duracionUnidad:"día",via:"oral",indicaciones:"Texto de prueba"}]},[]);
 assert.equal(liveDocumentReady("receta",draft.content,draft.skipped),false);
 const summary=liveDocumentSummary("receta",draft.content,patient);
 assert.match(summary,/Cantidad por toma: 2 \(unidad pendiente\)/);assert.match(summary,/Intervalo: 12 hora/);assert.match(summary,/Duración: 3 día/);
 const cleaned=cleanClinicalDocumentContent("receta",draft.content);
 const [row]=parseMedications(cleaned.medicamentos);
 assert.equal(row.posologia,"2");assert.equal(row.unidad,"");assert.equal(row.cada,"12");assert.equal(row.cadaUnidad,"hora");assert.equal(row.duracion,"3");assert.equal(row.duracionUnidad,"día");assert.equal(row.via,"oral");assert.equal(row.indicaciones,"Texto de prueba");assert.equal(row.dosis,"");assert.equal(row.cantidad,"");
 assert.deepEqual(cleanClinicalDocumentContent("receta",cleaned),cleaned);
 const snapshot={id:1,owner_id:"fiction",patient_id:1,kind:"receta",content:JSON.stringify(cleaned),created_by:"fiction",status:"borrador",birth_date:"",allergies:"",history:"",patient_updated_at:"",anamnesis_data:null,anamnesis_updated_at:null};
 assert.throws(()=>screenRx(snapshot,"2026-12-12"),/Completa/);
 // Incluso con texto previo no se trata un borrador estructurado incompleto como una receta antigua.
 const withOldText={...row,dosis:"Texto ficticio previo"};
 assert.throws(()=>screenRx({...snapshot,content:JSON.stringify({...cleaned,medicamentos:JSON.stringify([withOldText])})},"2026-12-12"),/Completa/);
 const resumed=applyLiveDocument("receta",cleaned,{medications:[{numero:1,unidad:"comprimido"}]},[]);
 assert.equal(liveDocumentReady("receta",resumed.content,resumed.skipped),true);
 const [completed]=parseMedications(cleanClinicalDocumentContent("receta",resumed.content).medicamentos);
 assert.equal(completed.cada,"12");assert.equal(completed.duracion,"3");
 const legacy={nombre:"Producto ficticio",dosis:"Pauta anterior",via:"oral",cantidad:"Texto de prueba"};
 assert.deepEqual(parseMedications(JSON.stringify([legacy])),[legacy]);
});
