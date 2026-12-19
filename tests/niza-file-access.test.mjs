import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { documentContentType, documentTextPage, extractNizaDocument } from "../lib/niza-document-text.ts";
import { runNizaFileTool, NIZA_ATTACHMENT_ACCEPT } from "../lib/niza-file-tools.ts";
import { takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { permitsRadiographicReview, parseRadiographicDescription } from "../lib/live-visual.ts";

function pdf() {
  const content="BT /F1 12 Tf 20 100 Td (Informe de prueba) Tj ET";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+content.length+" >>\nstream\n"+content+"\nendstream"
  ];
  let body="%PDF-1.4\n", offsets=[0];
  for(let i=0;i<objects.length;i++){offsets.push(body.length);body+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
  const start=body.length;
  body+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF";
  return new TextEncoder().encode(body);
}
test("extrae texto PDF, Word RTF y texto, valida firmas y límites",async()=>{
  const enc=new TextEncoder();
  assert.equal(documentContentType(pdf(),"archivo"),"application/pdf");
  assert.match((await extractNizaDocument(pdf(),"informe.pdf")).text,/Informe de prueba/);
  assert.match((await extractNizaDocument(enc.encode("{\\rtf1\\ansi Informe de prueba}"),"informe.rtf")).text,/Informe de prueba/);
  assert.match((await extractNizaDocument(enc.encode("Texto de prueba"),"informe.txt")).text,/Texto de prueba/);
  for(const ext of ["doc","docx","odt","rtf"]){
    const bytes=new Uint8Array(await readFile(new URL("./fixtures/informe-ficticio."+ext,import.meta.url)));
    assert.match((await extractNizaDocument(bytes,"informe."+ext)).text,/INFORME RADIOLÓGICO/);
  }
  assert.equal(await extractNizaDocument(enc.encode("not a document"),"fake.pdf"),null);
  assert.equal(await extractNizaDocument(new Uint8Array(12*1024*1024+1),"x.txt"),null);
});
test("paginación evita mezclar versiones y comunica truncamiento",async()=>{
  const text="a".repeat(6500);
  const first=await documentTextPage(text,0);
  assert.equal(first.text.length,6000);
  const second=await documentTextPage(text,first.nextOffset,first.version);
  assert.equal(second.text.length,500);assert.equal(second.nextOffset,null);
  await assert.rejects(documentTextPage("cambio",1,first.version));
  await assert.rejects(documentTextPage(text,1));
  assert.equal((await documentTextPage("x".repeat(200001),0)).truncated,true);
});
const json=(data,status=200)=>Response.json(data,{status});
const context=(file,request)=>({file,request,conversation:{},approved:false,current:()=>true});
test("anamnesis lee la ficha solicitada sin escrituras",async()=>{
  let path,opts;
  const ctx=context(null,async(p,o)=>{path=p;opts=o;return json({anamnesis:{allergies:"sin registrar",medications:""}});});
  const result=await runNizaFileTool("read_patient_anamnesis",{patientId:42},ctx);
  assert.equal(path,"/api/anamnesis?patientId=42");assert.equal(opts.method,undefined);
  assert.equal(result.readOnly,true);assert.equal(result.anamnesis.allergies,"sin registrar");
});
test("OCR exige autorización y el mismo adjunto",async()=>{
  let calls=0;const file=new File(["%PDF-"],"a.pdf",{type:"application/pdf"});
  const ctx=context(file,async()=>{calls++;return json({ok:true,text:"Texto"});});
  const args={source:"attachment",ocr:true};
  const q=await runNizaFileTool("read_clinical_file",args,ctx);
  assert.equal(q.needsVoiceConfirmation,true);assert.equal(calls,0);
  assert.equal(takeVoiceConfirmation("read_clinical_file",{...args,confirmationId:q.confirmationId}),true);
  const result=await runNizaFileTool("read_clinical_file",{...args,confirmationId:q.confirmationId},{...ctx,approved:true,file:new File(["x"],"b.pdf")});
  assert.equal(result.ok,false);assert.equal(calls,0);
});
test("CAD/CAM sube solo el archivo confirmado y comprueba el registro",async()=>{
  const file=new File(["solid prueba"],"modelo.stl");
  const calls=[];
  const ctx=context(file,async(p,o)=>{calls.push([p,o]);return o?.method==="POST"?json({item:{id:9}}):json({items:[{id:9,patientId:4,size:file.size,format:"stl"}]});});
  const args={patientId:4,kind:"escaneo"};
  const q=await runNizaFileTool("upload_cadcam_file",args,ctx);
  assert.equal(calls.length,0);
  const approved={...args,confirmationId:q.confirmationId};
  assert.equal(takeVoiceConfirmation("upload_cadcam_file",approved),true);
  const result=await runNizaFileTool("upload_cadcam_file",approved,{...ctx,approved:true});
  assert.equal(result.verified,true);assert.equal(calls.length,2);
  assert.match(calls[0][0],/patientId=4/);assert.equal(calls[0][1].body,file);
  assert.match(NIZA_ATTACHMENT_ACCEPT,/\.stl/);
});
test("importación previsualiza, confirma y detiene lotes ambiguos o cambiados",async()=>{
  const file=new File([JSON.stringify([{name:"Paciente ficticio"}])],"lote.json");
  let calls=[];
  const ctx=context(file,async(_p,o)=>{const body=JSON.parse(o.body);calls.push(body.action);return body.action==="previewDriveRecords"?json({preview:[{sameNameMatches:0,notesToCreate:2}]}):json({result:{patientsCreated:1}});});
  const q=await runNizaFileTool("import_clinical_records",{},ctx);
  assert.equal(q.needsVoiceConfirmation,true);assert.deepEqual(calls,["previewDriveRecords"]);
  const args={confirmationId:q.confirmationId};assert.equal(takeVoiceConfirmation("import_clinical_records",args),true);
  assert.equal((await runNizaFileTool("import_clinical_records",args,{...ctx,approved:true})).ok,true);
  assert.deepEqual(calls,["previewDriveRecords","previewDriveRecords","importDriveRecords"]);
  const ambiguous=context(file,async()=>json({preview:[{sameNameMatches:1}]}));
  assert.equal((await runNizaFileTool("import_clinical_records",{},ambiguous)).ok,false);
  const backup=context(new File(['{"format":"gestion-dental-clinical-export"}'],"backup.json"),async()=>{throw Error("unexpected");});
  assert.match((await runNizaFileTool("import_clinical_records",{},backup)).message,/restauración específico/);
});
test("revisión radiográfica limita modalidad y requiere observaciones estructuradas",()=>{
  assert.equal(permitsRadiographicReview("Radiografía"),true);
  assert.equal(permitsRadiographicReview("Captura CBCT"),true);
  assert.equal(permitsRadiographicReview("Foto clínica"),false);
  assert.equal(parseRadiographicDescription('{"observations":["dato"],"limitations":[]}'),null);
  assert.deepEqual(parseRadiographicDescription('{"observations":[],"limitations":["Imagen parcial"]}'),{observations:[],limitations:["Imagen parcial"]});
});
test("voz y texto comparten herramientas y el servidor verifica rol y propietario",async()=>{
  const [catalog,chat,voice,route]=await Promise.all(["lib/live-clinical.ts","app/api/niza/chat/route.ts","app/api/live/session/route.ts","app/api/niza/document-text/route.ts"].map(p=>readFile(new URL("../"+p,import.meta.url),"utf8")));
  assert.match(catalog,/nizaFileTools/);assert.match(chat,/clinicalFunctions/);assert.match(voice,/clinicalFunctions/);
  assert.match(route,/spaceRoleOf\(user\)/);assert.match(route,/clinicalImages\.ownerId,user\.userId/);
});
