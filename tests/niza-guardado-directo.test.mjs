import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ReviewRevision,chartReviewState} from "../lib/live-review-revision.ts";
import {LiveDictationBridge} from "../lib/live-dictation-bridge.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
test("la autorización de una revisión no vale para texto, fecha o dientes modificados",()=>{
 const revision=new ReviewRevision(), snapshot={body:"Relato ficticio",date:"2026-12-12",teeth:[{tooth:16,face:"O"}]};
 const a=revision.issue(snapshot);assert.equal(revision.issue({...snapshot}),a);
 for(const change of [{body:"Otro relato"},{date:"2026-12-11"},{teeth:[{tooth:16,face:"M"}]}]) assert.equal(revision.matches({...snapshot,...change},a),false);
 const b=revision.issue(snapshot);const args={patientId:7,reviewId:"r",revision:b};const ask=askVoiceConfirmation("save_clinical_review",args,"¿Guardar?",100);
 assert.equal(takeVoiceConfirmation("save_clinical_review",{...args,confirmationId:ask.confirmationId},101),true);
 assert.equal(takeVoiceConfirmation("save_clinical_review",{...args,confirmationId:ask.confirmationId},102),false);
 assert.notEqual(chartReviewState({teeth:{16:"Caries"}}),chartReviewState({teeth:{16:"Corona"}}));
});
test("solo ejecuta guardado de revisión exacta, lista y una vez a la vez",async()=>{
 const b=new LiveDictationBridge();let calls=0,ready=true,release;
 const pending=new Promise(resolve=>release=resolve);
 b.register({patientId:7,isOpen:()=>true,prepare:async()=>({prepared:true,shown:true,saved:false,message:"Propuesta"}),plan:()=>({found:true,ready,reviewId:"r",revision:"v",message:"Plan"}),save:async()=>{calls++;await pending;ready=false;return {saved:true,verified:true}}});
 const req={patientId:7,reviewId:"r",revision:"v",isCurrent:()=>true};
 for(const wrong of [{patientId:8},{reviewId:"otro"},{revision:"vieja"},{isCurrent:()=>false}])assert.equal((await b.saveReview({...req,...wrong})).saved,false);
 const run=b.saveReview(req);assert.equal((await b.saveReview(req)).saved,false);release();assert.equal((await run).verified,true);
 assert.equal((await b.saveReview(req)).saved,false);assert.equal(calls,1);
});
test("usa el guardado existente, no un clic, y relee antes de escribir",()=>{
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const review=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
 assert.match(panel,/await liveDictationBridge.saveReview/);
 // Desde el 23-dic-2026 lo exige EvolutionSaveConsent: misma propuesta ofrecida, aunque cambie su número (tests/niza-una-confirmacion).
 assert.match(panel,/!saveConsent\.allows\(\{plan,revision:callArgs\.revision/);
 const revision=readFileSync(new URL("../lib/live-review-revision.ts",import.meta.url),"utf8");
 assert.match(review,/fresh=await readReviewSnapshot\(\(\)=>reload\(/);
 assert.match(review,/const problem=checkReread\(request,latest,patientId,fresh,before/);
 assert.ok(review.indexOf("fresh=await readReviewSnapshot")<review.indexOf("const problem=checkReread")&&review.indexOf("const problem=checkReread")<review.indexOf("await confirm(false,approvedIds"));
 assert.match(revision,/chartReviewState\(fresh.toothStatuses\[patientId\]\)!==before/);
 assert.match(review,/await confirm\(false,approvedIds,undefined,mobileVoiceReview\.current\?request\.isCurrent:undefined,request\.onMarks,true\)/);
 assert.match(review,/card.review\|\|card.askMaterial/);
});
