import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { completeNoteOnlyReceipt, reviewStatusOutput } from "../lib/live-review-receipt.ts";
import { ReviewRevision } from "../lib/live-review-revision.ts";
import { diagnosticSample } from "../lib/live-diagnostics.ts";
import { NizaTrace } from "../lib/live-diagnostic-trace.ts";
import { incidentFromTrace } from "../lib/live-diagnostic-history.ts";

test("guardar exclusivamente nota y constancia es éxito del alcance autorizado, no fallo parcial",()=>{
 const receipt=completeNoteOnlyReceipt("synthetic",19);
 assert.equal(receipt.saved,true);
 assert.equal(receipt.verified,true);
 assert.equal(receipt.noteOnly,true);
 assert.equal(receipt.evolutionId,19);
 const output=JSON.stringify(reviewStatusOutput(receipt));
 const sample=diagnosticSample("save_clinical_review",output,50);
 assert.equal(sample.outcome,"verified");
 assert.equal(incidentFromTrace(new NizaTrace("save_clinical_review",0).finish(output),sample),null);
});

test("sin ID confirmado no se informa éxito",()=>{
 const receipt=completeNoteOnlyReceipt("synthetic",undefined);
 assert.equal(receipt.saved,false);
 assert.equal(receipt.verified,false);
 assert.equal(receipt.stage,"uncertain");
});

test("edición o cambio de advertencias invalida la confirmación exacta",()=>{
 const revisions=new ReviewRevision();
 const original={body:"Texto ficticio",warnings:[],noteOnly:false};
 const first=revisions.issue(original);
 assert.equal(revisions.issue(original),first);
 assert.notEqual(revisions.issue({...original,warnings:["Aviso ficticio"],noteOnly:true}),first);
 revisions.clear();
 assert.notEqual(revisions.issue(original),first);
});

test("espera de corrección no genera incidente técnico",()=>{
 const output=JSON.stringify({found:true,ready:false,inProgress:true});
 const sample=diagnosticSample("get_clinical_review_plan",output,100);
 assert.equal(sample.outcome,"waiting");
 assert.equal(incidentFromTrace(new NizaTrace("get_clinical_review_plan",0).finish(output),sample),null);
});

test("la ruta de solo nota no llama a escritores de campos estructurados",()=>{
 const source=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
 const block=source.split("const saveNoteWithWarnings = async")[1].split("const voicePlanRef")[0];
 assert.match(block,/action:"addNote"/);
 assert.doesNotMatch(block,/Constancia de revisión profesional/,"la evolución se guarda tal cual, sin lista de avisos pegada");
 assert.match(block,/const body = amend \? mergeIntoSession\(amend.body, reviewedBody\) : reviewedBody;/);
 assert.match(block,/exactReviewNote/);
 assert.match(block,/noteOnlyAttempt.current/);
 assert.doesNotMatch(block,/action:"(?:updatePatient|savePerio|setEvolutionDiagnoses|addAppointment|addPayment)"/);
 assert.match(source,/data-testid="dictation-save-with-warnings"/);
 assert.match(source,/data-testid="dictation-structure"/);
 assert.match(source,/data-testid="dictation-confirm"/);
});
