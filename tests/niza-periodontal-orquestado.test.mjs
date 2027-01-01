import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {periodontalVoicePlan,validPeriodontalSnapshot} from "../lib/periodontal-snapshot.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
const args={patientId:7,fullName:"Paciente Ficticio",teeth:{36:{sites:{MV:{depth:5,margin:1,bleeding:true,suppuration:false}},mobility:"I"}},epb:{4:"3"}};
test("solo prepara examen para ficha exacta; ausencia no equivale a desconocido",()=>{
 assert.equal(periodontalVoicePlan(args,8).ready,false);
 const plan=periodontalVoicePlan(args,7);assert.equal(plan.ready,true);assert.deepEqual(plan.summary.teeth,args.teeth);
 assert.match(plan.question,/1 piezas, 1 sitios/);
 for(const site of [{depth:5,margin:1,bleeding:true},{depth:5,margin:1,suppuration:false},{depth:21,margin:1,bleeding:true,suppuration:false}]) assert.equal(validPeriodontalSnapshot({36:{sites:{MV:site}}},undefined,undefined),false);
});
test("la confirmación vale para los valores exactos y es de un solo uso",()=>{
 const question=askVoiceConfirmation("save_periodontal_exam",args,"¿Guardar examen?",100);
 const modified={...args,teeth:{36:{sites:{MV:{depth:6,margin:1,bleeding:true,suppuration:false}}}}};
 assert.equal(takeVoiceConfirmation("save_periodontal_exam",{...modified,confirmationId:question.confirmationId},101),false);
 const next=askVoiceConfirmation("save_periodontal_exam",args,"¿Guardar examen?",100);
 assert.equal(takeVoiceConfirmation("save_periodontal_exam",{...args,confirmationId:next.confirmationId},101),true);
 assert.equal(takeVoiceConfirmation("save_periodontal_exam",{...args,confirmationId:next.confirmationId},102),false);
});
test("conecta el motor único, bloquea revisión paralela y conserva ID sin paginar escrituras",()=>{
 const catalog=readFileSync(new URL("../lib/live-clinical.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/live/action/route.ts",import.meta.url),"utf8");
 const block=panel.slice(panel.indexOf('} else if (item.name === "save_periodontal_exam")'),panel.indexOf('} else if (item.name === "get_clinical_review_plan"'));
 assert.match(catalog,/liveWrites = \[[^\n]*"save_periodontal_exam"/);
 assert.match(block,/draftRef.current \|\| liveDictationBridge.isReviewOpen\(\)/);
 assert.match(block,/askVoiceConfirmation\(item.name,callArgs,plan.question\)/);
 assert.match(block,/periodontalReceipt\(response.status,await response.json\(\).catch\(\(\)=>null\),plan.summary.patientId,/);
 assert.match(block,/if\(receipt.saved && receipt.verified\)setNavigationMessage/);
 const receipt=readFileSync(new URL("../lib/niza-periodontal-receipt.ts",import.meta.url),"utf8");
 assert.match(receipt,/data\?\.saved!==true \|\| data.verified!==true/);
 assert.match(receipt,/data.patient\?\.id!==patientId/);
 assert.match(route,/if \(offset !== 0 \|\| responseOffset !== 0 \|\| responseVersion !== undefined\) return new Response/);
 assert.match(route,/examId:exam.id/);
});
