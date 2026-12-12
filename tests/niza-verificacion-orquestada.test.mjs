import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {completeReviewReceipt,exactReviewNote,reviewStatusOutput} from "../lib/live-review-receipt.ts";
import {LiveDictationBridge} from "../lib/live-dictation-bridge.ts";
import {operationPhase} from "../lib/live-orchestrator.ts";
const expected={id:27,title:"Control",body:"Relato ficticio",clinicalDate:"2026-12-12"};
const record={...expected,patientId:7,status:"vigente"};
test("la relectura exige ID, paciente, fecha, título y texto; no acepta una nota anulada",()=>{
 assert.equal(exactReviewNote(expected,"2026-12-12",7,[record]),27);
 for(const change of [{id:28},{patientId:8},{clinicalDate:"2026-12-11"},{title:"Otro"},{body:"Otro"},{status:"anulada"}]) assert.equal(exactReviewNote(expected,"2026-12-12",7,[{...record,...change}]),undefined);
 assert.equal(exactReviewNote({...expected,id:undefined},"2026-12-12",7,[record]),undefined);
});
test("solo relectura completa es éxito verificado; un parcial no invita a guardar otra vez",()=>{
 const success=completeReviewReceipt("r",27,true,0);
 assert.equal(operationPhase(reviewStatusOutput(success)),"verified_success");
 for(const result of [completeReviewReceipt("r",27,false,0),completeReviewReceipt("r",27,true,2)]) {assert.equal(result.stage,"partial");assert.equal(result.saved,true);assert.equal(result.verified,false);assert.equal(operationPhase(reviewStatusOutput(result)),"partial");}
 const uncertain=completeReviewReceipt("r",undefined,true,0);
 assert.equal(uncertain.saved,false);assert.equal(operationPhase(reviewStatusOutput(uncertain)),"failed");
});
test("comprobante ligado a ficha y revisión exactas, incluso si se cerró la hoja",()=>{
 const bridge=new LiveDictationBridge();let receipt={reviewId:"r",stage:"saving",saved:false,verified:false,message:"Guardando"};
 const off=bridge.register({patientId:7,isOpen:()=>false,prepare:async()=>({prepared:true,shown:true,saved:false,message:"Propuesta"}),receipt:()=>receipt});
 assert.equal(bridge.isSaving(7),true);assert.equal(bridge.isSaving(8),false);
 assert.equal(bridge.readReview(8,"r").found,false);assert.equal(bridge.readReview(7,"otro").found,false);
 assert.equal(bridge.readReview(7,"r").inProgress,true);
 receipt=completeReviewReceipt("r",27,true,0);assert.equal(bridge.readReview(7,"r").verified,true);
 off();assert.equal(bridge.readReview(7,"r").found,false);
});
test("el revisor usa la relectura existente y el panel devuelve el comprobante, sin segundo motor",()=>{
 const review=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(review,/exactReviewNote\(savedNote,expectedReviewDate,patientId,finalRead.notes\)/);
 assert.match(review,/completeReviewReceipt\(voiceReceiptRef.current.reviewId,exactId,check.ok/);
 assert.match(review,/receipt:\(\)=>voiceReceiptRef.current/);
 assert.match(panel,/liveDictationBridge.readReview\(patientId,args.reviewId\)/);
 assert.match(panel,/liveDictationBridge.isSaving\(screenRef.current\?\.patientId\)/);
});
