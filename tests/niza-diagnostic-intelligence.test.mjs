import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {intelligentDiagnostics} from "../lib/live-diagnostic-intelligence.ts";
const row=(id,status)=>({id,label:id,status,detail:"texto arbitrario no utilizado"});
test("prioriza contradicciones y recomienda no repetir escrituras",()=>{
 const findings=intelligentDiagnostics([row("db","error"),row("calendar","untested")],[{group:"agenda",outcome:"conflict",ms:100}]);
 assert.equal(findings[0].priority,"critical");
 const conflict=findings.find(x=>x.id==="conflict-agenda");
 assert.match(conflict.recommendation,/No repetir ni revertir/);
 assert.equal(conflict.certainty,"observed");
 assert.equal(findings.find(x=>x.id==="pending-calendar").certainty,"pending");
});
test("un fallo compartido es hipótesis, no causa demostrada",()=>{
 const findings=intelligentDiagnostics([row("db","error")],[{group:"dictation",outcome:"failed",ms:300}]);
 const f=findings.find(x=>x.id==="failure-dictation");
 assert.equal(f.certainty,"hypothesis");
 assert.match(f.cause,/no una relación causal demostrada/);
});
test("no convierte esperas en lentitud ni una lectura correcta en incidente",()=>{
 const samples=Array.from({length:3},()=>({group:"agenda",outcome:"waiting",ms:20000}));
 assert.deepEqual(intelligentDiagnostics([],samples),[]);
 const slow=Array.from({length:3},()=>({group:"agenda",outcome:"observed",ms:11000}));
 assert.equal(intelligentDiagnostics([],slow)[0].id,"latency-agenda");
 assert.deepEqual(intelligentDiagnostics([], [{group:"records",outcome:"observed",ms:100}]),[]);
});
test("no reproduce contenido libre de comprobaciones ni ejecuta acciones",()=>{
 const result=intelligentDiagnostics([{...row("db","error"),detail:"texto clínico ficticio"}],[]);
 assert.doesNotMatch(JSON.stringify(result),/texto clínico ficticio/);
 const source=readFileSync(new URL("../lib/live-diagnostic-intelligence.ts",import.meta.url),"utf8");
 assert.doesNotMatch(source,/fetch\(|localStorage|\.prepare\(/);
 const ui=readFileSync(new URL("../components/niza-diagnostics.tsx",import.meta.url),"utf8");
 assert.match(ui,/technical\?intelligentDiagnostics\(rows,samples\):\[\]/);
});
