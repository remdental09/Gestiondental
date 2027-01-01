import {test} from "node:test";
import assert from "node:assert/strict";
import {action,cleanGuides,latestReplay,readRuns,replayGuide,strategy} from "../lib/niza-demonstration.ts";

// Proyecciones de los hitos de regresión, sin atribuir valores, tiempos o
// aprobaciones de prueba a una sesión clínica.
const run=(actor,...codes)=>({actor,at:1000,partial:false,steps:codes.map((code,i)=>({code,ms:i*100}))});
const attempt=(...codes)=>run("Niza",...codes);
const approved=(...codes)=>cleanGuides([{id:"a".repeat(64),enabled:true,approvedAt:1,steps:strategy(run("Profesional",...codes))}])[0];
const start="Ficha · presupuestos",show=action("Mostrar borrador"),open="Ventana de presupuesto abierta",close="Ventana de presupuesto cerrada";
const route=approved(start,show,open,"Valor modificado","Cerrar",close);

test("0f07084b · revalidar los pasos sin ocultar el primer reintento fallido",()=>{
 const ok=attempt(start,"Borrador en pausa",show,open,"Borrador fuera de pausa","Campo editado","Valor modificado","Desplazamiento","Señal de Niza","Cerrar",close,"Borrador en pausa");
 const again=attempt(start,show,"Borrador en pausa",show,open,"Cerrar",close);
 const wrong=attempt("Agenda",show,open);
 const before=JSON.stringify([route,ok,again]);
 const passed=replayGuide(route,ok);
 assert.equal(passed.matched,2);
 assert.equal(passed.expected,undefined);
 const failed=latestReplay(route,readRuns(JSON.stringify([wrong,again,ok])));
 assert.equal(failed.matched,0);
 assert.equal(failed.expected,open);
 assert.equal(failed.observed.code,"Borrador en pausa");
 assert.equal(JSON.stringify([route,ok,again]),before);
 assert.deepEqual(strategy(ok),[]);
});

test("dbc24fe8 · un clic sin cierre, una reapertura y una demora no acreditan coincidencia",()=>{
 const missing=attempt(start,show,open,"Cerrar");
 assert.equal(replayGuide(route,missing).expected,close);
 assert.equal(replayGuide(route,missing).matched,1);
 const returned=attempt(start,show,open,"Cerrar",close,open);
 assert.equal(replayGuide(route,returned).observed.code,open);
 const late=attempt(start,show,open,"Cerrar",close);
 late.steps.at(-1).ms=5301;
 assert.equal(replayGuide(route,late).expected,close);
 assert.equal(replayGuide(route,attempt(start,show,open,"Guardar",close)).expected,"Cerrar");
});

test("4d635668 · el cierre periodontal exige su propia ventana y no acredita el fin del examen",()=>{
 const from="Ficha · periodontograma",opened="Ventana periodontal abierta",closed="Ventana periodontal cerrada";
 const guide=approved(from,opened,"Cerrar",closed);
 assert.equal(replayGuide(guide,attempt(from,opened,"Cerrar",closed)).matched,1);
 assert.equal(replayGuide(guide,attempt(from,opened,"Cerrar")).expected,closed);
 assert.equal(replayGuide(guide,attempt(from,"Ventana abierta","Cerrar",closed)),undefined);
 assert.deepEqual(strategy(run("Profesional","Inicio",opened,"Cerrar",closed)),[]);
});

test("La comprobación no revive guías desactivadas ni acepta datos parciales o no tipificados",()=>{
 const a=attempt(start,show,open,"Cerrar",close);
 for(const other of [{...a,partial:true},{...a,actor:"Profesional"},{...a,actor:"Skydive"},attempt(start,"Guardar",open)]){
  assert.equal(replayGuide(route,other),undefined);
 }
 assert.equal(replayGuide({...route,enabled:false},a),undefined);
 assert.equal(replayGuide({...route,steps:[{...route.steps[0],control:"Guardar"}]},a),undefined);
 assert.deepEqual(readRuns(JSON.stringify([attempt(start,"Texto libre")])),[]);
});
