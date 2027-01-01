import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {downloadClinicalPdf} from "../lib/print-node.ts";
import {routeLiveContext} from "../lib/live-context-route.ts";
test("descarga PDF auténtico del folio exacto, no HTML o errores",async()=>{
 let delivered=0;
 const request=async(url,init)=>{assert.equal(url,"/api/documentos/pdf?id=7");assert.equal(init.credentials,"same-origin");return new Response("%PDF-1.7\nfixture",{headers:{"content-type":"application/pdf"}});};
 await downloadClinicalPdf(7,"receta",request,(blob,name)=>{assert.equal(name,"receta-00007.pdf");assert.ok(blob.size>5);delivered++;});
 for(const response of [new Response("html",{headers:{"content-type":"text/html"}}),new Response("fake",{headers:{"content-type":"application/pdf"}}),new Response('{"error":"no"}',{status:403})]){
  await assert.rejects(downloadClinicalPdf(7,"receta",async()=>response,()=>delivered++));
 }
 assert.equal(delivered,1);
});
test("ruta de impresión abre la ficha identificada (aunque haya otra abierta) y no descarta borradores",async()=>{
 let view={section:"Agenda"},calls=0,blocked=false;
 const bridge={screen:()=>view,active:()=>true,blocked:()=>blocked,navigate:target=>{calls++;assert.equal(target.patientId,7);view={section:"Ficha clínica",patientId:7};return {shown:true};},wait:async()=>{}};
 const args={kind:"receta",patientId:7,documentId:9,print:true,emit:true};
 assert.equal(await routeLiveContext("fill_clinical_document",args,bridge),null);assert.equal(calls,1);
 // Con otra ficha abierta abre la del paciente identificado (20-dic-2026, sin inhibiciones); un formulario sin guardar se conserva.
 view={section:"Ficha clínica",patientId:8};assert.equal(await routeLiveContext("fill_clinical_document",args,bridge),null);assert.equal(calls,2);
 view={section:"Agenda"};blocked=true;assert.ok(await routeLiveContext("fill_clinical_document",args,bridge));
 assert.equal(calls,2);
});
test("la voz comprueba identidad del documento renderizado y solo informa impresión solicitada",()=>{
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 assert.match(panel,/current\?\.dataset\.documentId===String\(doc.id\)&&current.dataset.patientId===String\(patient.id\)/);
 assert.match(panel,/if\(!node\)return/);
 assert.match(panel,/printRequested:true/);
 assert.match(panel,/downloadRequested:true/);
});
