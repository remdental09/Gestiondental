import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {applyLiveDocument, liveDocumentReady, liveDocumentSummary, liveDocumentFunctions} from "../lib/live-document.ts";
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
 const route=read("app/api/live/session/route.ts");
 assert.match(route,/veto arbitrario/);
 assert.match(route,/allowIncompleteDraft=true/);
 assert.match(route,/confirmación farmacológica del profesional/);
 assert.match(route,/mismo reviewId/);
});
