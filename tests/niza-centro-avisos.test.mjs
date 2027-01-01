import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {classify} from "../lib/niza-operations.ts";
import {outcome} from "../lib/niza-verification.ts";
import {consultVademecum} from "../lib/vademecum.ts";

function goals(text){
  const events=[],m=new ClinicalMonitor(e=>events.push(e));
  m.intent.heard(1,"hands",text);
  m.intent.reply("De acuerdo",true);
  m.stop("closed");
  return events.filter(e=>e.tool==="intent_review").flatMap(e=>e.points.map(p=>p.stage)).filter(s=>s.startsWith("want_"));
}
function run(tool,value){
  const events=[],m=new ClinicalMonitor(e=>events.push(e));
  m.begin(tool,"hands",performance.now(),()=>[]).finish(value);
  m.stop("closed");
  return events.filter(e=>e.tool===tool).at(-1);
}

test("pedir una evolución nueva no se confunde con buscar evoluciones por fecha",()=>{
  for(const text of [
    "Quiero hacer una evolución de Ana Prueba que hoy le hice una resina",
    "Necesito que hagas la evolución de hoy de Ana Prueba",
    "Hagamos la evolución de Ana Prueba de hoy",
    "Quiero evolucionar a Ana Prueba",
    "Evoluciona a Ana Prueba",
  ])assert.deepEqual(goals(text),["want_evolution"],text);
});

test("buscar evoluciones por fecha se sigue reconociendo",()=>{
  for(const text of ["Busca las evoluciones de ayer","¿Qué evoluciones hay de hoy?","Dime cuáles evoluciones registré esta semana",
    "Revisa la evolución que hay que registrar hoy"])
    assert.deepEqual(goals(text),["want_history"],text);
});

test("un fármaco ausente no es un fallo, pero un vademécum caído sí",async()=>{
  const missing=run("consult_vademecum",{found:false,message:"No tengo ese fármaco."});
  assert.equal(missing.result,"empty");
  assert.equal(outcome(missing),"confirmed");
  const down=await consultVademecum({farmaco:"prueba"},async()=>{throw new Error("sin red");});
  assert.equal(run("consult_vademecum",down).result,"failed");
  assert.equal(classify("consult_vademecum",{found:false,message:"x"},[{stage:"http",code:"http_5xx",ms:1}]),"failed");
});

test("bloqueos de agenda y última cita se reconocen como lecturas",()=>{
  for(const [tool,value,result] of [
    ["list_agenda_blocks",{blocks:[{day:"2026-01-02"}],total:1},"read"],
    ["list_agenda_blocks",{blocks:[],total:0},"empty"],
    ["list_patient_evolutions",{patientId:1,clinicalDate:"2026-01-02",evolutionIds:[]},"read"],
    ["list_patient_evolutions",{patientId:1,evolutionIds:[]},"empty"],
  ]){
    const row=run(tool,value);
    assert.equal(row.result,result,tool);
    assert.equal(outcome(row),"confirmed",tool);
  }
  assert.equal(run("list_agenda_blocks",{error:"Rango inválido"}).result,"failed");
  assert.equal(run("list_agenda_blocks",{blocks:[]}).result,"unknown");
});
