import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GMAIL_REPORT_PILOT_AVAILABLE, gmailReportQuery, planReportMail, scanReportMail } from "../lib/gmail-report-pilot.ts";
import { demoGmailReportDetection } from "../lib/gmail-report-pilot-demo.ts";
const ws = { owner:"test-a", patients:[{id:1,name:"Paciente Demo Uno",rut:"12.345.678-5"},{id:2,name:"Paciente Demo Dos",rut:"11.111.111-1"}], knownSenders:["centro@example.test"]};
const file = (name="radiografia.pdf",id="f",extra={})=>({id,name,size:1024,...extra});
const msg = (extra={})=>({owner:ws.owner,id:"1",from:"centro@example.test",subject:"Radiografía de Paciente Demo Uno",attachments:[file()],...extra});

test("piloto desactivado y no solicita OAuth ni lee correos reales",()=>{
  assert.equal(GMAIL_REPORT_PILOT_AVAILABLE,false);
  const ui=readFileSync(new URL("../components/gmail-report-pilot.tsx",import.meta.url),"utf8");
  assert.doesNotMatch(ui,/fetch\(|googleapis|window\.location|localStorage/);
});
test("consulta de Gmail por términos generales y remitentes exactos, sin nombres de pacientes ni búsquedas históricas",()=>{
  const query=gmailReportQuery(1798500000,["centro@example.test","malicioso@example.test) OR in:anywhere"]);
  assert.match(query,/after:1798500000/);
  assert.match(query,/from:centro@example\.test/);
  assert.doesNotMatch(query,/Paciente|12.345|malicioso|anywhere/);
  assert.throws(()=>gmailReportQuery(0));
});
test("informes de centro y médicos son candidatos con sugerencia, jamás asignación",()=>{
  const result=planReportMail(msg(),ws);
  assert.equal(result.status,"candidate");
  assert.deepEqual(result.candidates,[{messageId:"1",attachmentId:"f",reason:"clinico",possiblePatientId:1,suggestedInbox:"imagen",requiresReview:true}]);
  assert.equal(planReportMail(msg({from:"medico@example.test",subject:"Pase médico",attachments:[file("pase-medico.pdf")]}),ws).status,"candidate");
});
test("paciente en correo personal sin indicio médico no se importa",()=>{
  const ambiguous=planReportMail(msg({from:"amigo@example.test",subject:"Paciente Demo Uno",attachments:[file("foto.jpg")]}),ws);
  assert.equal(ambiguous.status,"review");
  assert.equal(ambiguous.candidates.length,0);
  assert.equal(planReportMail(msg({from:"amigo@example.test",subject:"Paciente Demo Uno, contrato",attachments:[file("contrato.pdf")]}),ws).status,"ignore");
});
test("remitente con texto suplantado no cuenta como remitente autorizado",()=>{
  assert.equal(planReportMail(msg({from:"centro@example.test <impostor@example.test>",subject:"Mensaje",attachments:[file("documento.pdf")]}),ws).status,"ignore");
});
test("homónimos y RUT contradictorio permanecen pendientes",()=>{
  assert.equal(planReportMail(msg({subject:"Radiografía de Paciente Demo Uno 11.111.111-1"}),ws).candidates[0].possiblePatientId,null);
  assert.equal(planReportMail(msg(),{...ws,patients:[...ws.patients,{id:3,name:"Paciente Demo Uno"}]}).candidates[0].possiblePatientId,null);
});
test("no mezcla espacios ni repite adjuntos",()=>{
  const duplicate=scanReportMail([msg(),msg({owner:"test-b"}),msg()],ws);
  assert.equal(duplicate.candidates.length,1);
  assert.equal(duplicate.decisions[1].reason,"cuenta_distinta");
  assert.equal(scanReportMail([msg()],ws,new Set([JSON.stringify(["test-a","1","f"])] )).candidates.length,0);
});
test("enlace de portal sin adjunto requiere revisión, no se abre",()=>{
  assert.equal(planReportMail(msg({attachments:[],hasPortalLink:true}),ws).status,"portal");
});
test("firmas, adjuntos demasiado grandes y facturas no son informes",()=>{
  const result=planReportMail(msg({attachments:[file("logo.png","logo",{inline:true}),file("radiografia.pdf","huge",{size:11*1024*1024}),file("factura.pdf","bill")]}),ws);
  assert.equal(result.status,"ignore");
});
test("varios archivos no se importan indiscriminadamente",()=>{
  assert.equal(planReportMail(msg({attachments:[file("doc1.pdf","one"),file("doc2.pdf","two")]}),ws).status,"review");
  assert.deepEqual(planReportMail(msg({attachments:[file("radiografia.pdf","r"),file("factura.pdf","f"),file("otro.pdf","o")]}),ws).candidates.map(c=>c.attachmentId),["r"]);
});
test("ejemplo completo con dos documentos y aislamiento de cuenta",()=>{
  const result=demoGmailReportDetection();
  assert.equal(result.candidates.length,2);
  assert.deepEqual(result.candidates.map(c=>c.suggestedInbox),["imagen","medico"]);
  assert.equal(result.decisions.filter(d=>d.status==="ignore").length,3);
  assert.equal(result.decisions.filter(d=>d.status==="portal").length,1);
});
