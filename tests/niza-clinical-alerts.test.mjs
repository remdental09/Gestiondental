import test from "node:test";
import assert from "node:assert/strict";
import {clinicalAlerts} from "../lib/niza-clinical-alerts.ts";
test("avisa discrepancias sin modificar el odontograma",()=>{
 const chart={teeth:{25:"Caries"}};
 const a=clinicalAlerts({chart,proposed:{teeth:[{tooth:25,status:"Restaurada"}]},today:"2026-12-15"});
 assert.equal(a[0].kind,"odontograma");assert.equal(chart.teeth[25],"Caries");
});
test("detecta duplicados exactos, controles y prestaciones documentadas",()=>{
 const a=clinicalAlerts({today:"2026-12-15",proposed:{body:"Se realiza restauración en pieza 2.5.",clinicalDate:"2026-12-15"},
 notes:[{id:3,clinicalDate:"2026-12-15",body:"Se realiza restauración en pieza 2.5."}],
 treatments:[{status:"pendiente",clinicalSentence:"Se realiza restauración en pieza 2.5.",treatment:"Restauración",budgetId:4}],
 controls:[{status:"pendiente",appointmentId:null,reason:"Control",dueOn:"2027-01-15"}]});
 assert.deepEqual(a.map(x=>x.kind),["tratamiento","control","duplicacion"]);
});
test("un examen requiere coincidencia y fecha posterior",()=>{
 const a=clinicalAlerts({today:"2026-12-15",orders:[{exam:"Panorámica",requestedAt:"2026-12-01"}],images:[{kind:"Panorámica",addedAt:"2026-12-10"}]});
 assert.equal(a[0].kind,"examen");
});
