import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {patternWindows,recurrentPatterns,PATTERN_LIMIT} from "../lib/live-diagnostic-patterns.ts";
const row=(patch={})=>({group:"agenda",stage:"post_read",code:"failed",recent:4,previous:2,days:3,capped:0,...patch});
test("ventanas de siete días completos sin solapamiento ni día actual",()=>{
 assert.deepEqual(patternWindows("2026-12-12"),{recentFrom:"2026-12-05",recentTo:"2026-12-11",previousFrom:"2026-11-28",previousTo:"2026-12-04"});
 assert.equal(patternWindows("2027-01-01").recentTo,"2026-12-31");
});
test("recurrencia en varios días y ráfaga en uno son categorías distintas",()=>{
 const p=recurrentPatterns([row(),row({stage:"http",code:"http_5xx",recent:6,days:1,previous:0}),row({group:"chart",recent:2,days:2}),row({group:"images",recent:3,days:1})]);
 assert.equal(p.total,2);
 assert.equal(p.patterns.find(x=>x.stage==="post_read").kind,"recurrent");
 assert.equal(p.patterns.find(x=>x.stage==="http").kind,"burst");
 assert.equal(p.patterns.find(x=>x.stage==="http").trend,"new");
});
test("contradicciones priorizadas y sin reintentos de escrituras",()=>{
 const p=recurrentPatterns([row({recent:30,days:4}),row({code:"conflict",recent:3,days:2,previous:5})]);
 assert.equal(p.patterns[0].priority,"critical");
 assert.equal(p.patterns[0].trend,"decreased");
 assert.match(p.patterns[0].recommendation,/No repetir escrituras/);
});
test("datos inválidos excluidos, límite explícito y saturación preservada",()=>{
 const p=recurrentPatterns([row({recent:-1}),row({days:8}),row({code:"texto libre"}),row({recent:10000,capped:1}),...Array.from({length:25},()=>row({group:"chart"}))]);
 assert.equal(p.total,26);
 assert.equal(p.patterns.length,PATTERN_LIMIT);
 assert.equal(p.patterns[0].capped,1);
});
test("agregación completa en servidor y autorización de lectura",()=>{
 const db=readFileSync(new URL("../app/niza-history-db.ts",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/live/diagnostic-history/route.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/niza-diagnostic-history.tsx",import.meta.url),"utf8");
 assert.match(db,/GROUP BY motor,stage,code/);
 assert.match(db,/recurrentPatterns\(results\)/);
 assert.match(route,/isDeveloperEmail\(user.email/);
 assert.match(route,/listDiagnosticPatterns\(\)/);
 assert.match(ui,/niza-recurring-patterns/);
});
