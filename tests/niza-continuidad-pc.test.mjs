import test from "node:test";
import assert from "node:assert/strict";
import {draftViewRoute} from "../lib/niza-budget-coordinator.ts";
import {resumesWork} from "../lib/live-order-resume.ts";
import {pendingClinicalSpeech} from "../lib/niza-review-gates.ts";

test("Vista directa del borrador activo conserva identidad y descarta destinos incompatibles",()=>{
 for(const name of ["show_budget_draft","get_budget_draft"]){
  const route=(text,args={},patient=1)=>draftViewRoute(name,JSON.stringify(args),text,patient,1,"a");
  const order="Muéstrame el borrador";
  assert.deepEqual(JSON.parse(route(order).arguments),{patientId:1,draftId:"a"});
  for(const args of [{patientId:2},{draftId:"b"},{newDraft:true},{query:"otro"}])assert.equal(route(order,args),undefined);
  assert.equal(route(order,{},2),undefined);
  assert.equal(route("No lo muestres"),undefined);
  assert.equal(route("Muéstrame el borrador y guárdalo"),undefined);
 }
});
test("Órdenes explícitas reanudan sin soltar una pausa condicional",()=>{
 for(const phrase of ["Ármame un presupuesto","Continúa y prepara el presupuesto","Vuelve a abrir el borrador"])assert.ok(resumesWork(phrase),phrase);
 for(const phrase of ["Espera","No prepares el presupuesto","Quizás después","Si puedes haz un presupuesto"])assert.ok(!resumesWork(phrase),phrase);
});
test("El cierre de voz no borra una contradicción y el parcial estable no impide revisar",()=>{
 for(const tool of ["mark_teeth","save_clinical_review"]){
  assert.ok(pendingClinicalSpeech(tool,false,false,false,false));
  assert.ok(!pendingClinicalSpeech(tool,false,false,true,false));
  assert.ok(pendingClinicalSpeech(tool,true,false,true,true));
  assert.ok(pendingClinicalSpeech(tool,true,true,true,false));
  assert.ok(!pendingClinicalSpeech(tool,true,false,false,false));
 }
 assert.ok(!pendingClinicalSpeech("look_at_screen",false,true,false,false));
});

import {checkedAnnouncement} from "../lib/niza-receipts.ts";
test("Una evolución no acredita una marca y una marca parcial no se anuncia como verificada",()=>{
 const reply=(name,v)=>JSON.parse(checkedAnnouncement(name,JSON.stringify({patientId:1,saved:true,verified:true,...v}),{patientId:1}));
 assert.match(reply("save_clinical_review",{}).announcement,/únicamente la evolución/);
 assert.match(reply("mark_teeth",{applied:1,total:1}).announcement,/únicamente la marca/);
 assert.match(reply("mark_teeth",{applied:1,failed:[]}).announcement,/únicamente la marca/);
 for(const v of [{applied:1,failed:[{}]},{applied:1,failed:[],verified:false},{applied:0,total:0},{applied:0},{total:1},{applied:1,total:2},{patientId:2},{uncertain:true},{verified:false}])
   assert.match(reply("mark_teeth",v).announcement,/No anuncies/);
});
