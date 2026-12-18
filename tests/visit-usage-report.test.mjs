import test from "node:test";
import assert from "node:assert/strict";
import {usageReport} from "../lib/visit-usage-report.ts";
const row=(source,task,result,total,seconds=3,previous="inicio")=>({source,task,result,total,seconds,previous});
test("separa fuentes y agrupa tiempos, secuencias y señales sin duplicar tareas",()=>{
 const r=usageReport([
 row("api","pagos","aceptado",4),row("api","pagos","error",2,10),
 row("menu","pagos","abrir",9),row("voz","pagos","repetida",2),
 row("voz","pagos","pregunta",1),row("formulario","pagos","dos",3),
 row("formulario","pagos","salida",1),row("turnos","pagos","tres",2),
 row("habla","pagos","verificado",2,10),row("api","correccion","aceptado",1),
 row("api","cita","aceptado",2,1,"pagos"),row("api","cita","aceptado",-10)
 ]);
 assert.equal(r.tasks.find(t=>t.key==="pagos").total,6);
 assert.equal(r.tasks.find(t=>t.key==="pagos").accepted,4);
 assert.equal(r.repeated,2);assert.equal(r.questions,3);assert.equal(r.exits,1);assert.equal(r.corrections,1);
 assert.equal(r.formsByTask[0].total,4);assert.equal(r.turnsByTask[0].bands[0].key,"tres");
 assert.equal(r.speechByTask[0].duration.find(d=>d.seconds===10).total,2);
 assert.deepEqual(r.sequences,[{source:"api",previous:"pagos",task:"cita",total:2}]);
});
test("sin datos no inventa mediciones",()=>{assert.equal(usageReport([]).hasData,false);});
