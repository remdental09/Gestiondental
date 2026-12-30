import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {observeDocumentRequest,kinds} from "../lib/niza-operation-voice.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {readFilters,stats} from "../lib/niza-operation-report.ts";
import {recordOperations,operationReport} from "../app/niza-operations-db.ts";
import {prepareLivePatientIntake} from "../lib/live-patient-intake.ts";
import {runDirectDocument} from "../lib/live-document-direct.ts";
import {verifyDocumentWrite} from "../lib/live-document-verify.ts";
import {verifyWrite} from "../lib/live-write-verify.ts";

function harness(){
  const events=[];
  const monitor=new ClinicalMonitor(event=>events.push(event));
  const begin=(name,args={},mode="hands")=>monitor.begin(name,mode,performance.now(),()=>[],undefined,args);
  const finish=(value,args={},name="fill_clinical_document",mode)=>{
    begin(name,args,mode).finish(value);
    assert.equal(validOperation(events.at(-1)),true);
    return events.at(-1);
  };
  return {events,begin,finish};
}

test("ingreso real del parser, conserva solo el campo de la aclaración",()=>{
  const {events,finish}=harness();
  const intake=prepareLivePatientIntake({rut:"x",phone:"1",email:"x"},"2026-12-23");
  const event=finish({...intake,form:{name:"PRIVADO"},created:false,inProgress:true},{},"fill_new_patient_form");
  assert.equal(event.result,"correction");
  assert.deepEqual(event.points.map(p=>p.stage),["intake_id","intake_phone","intake_email"]);
  assert.doesNotMatch(JSON.stringify(events),/PRIVADO|heard|"form":|nextQuestion|@|RUN|Teléfono/);
});

test("duplicado, actualización interrumpida y cierre releído son resultados diferentes",async()=>{
  const {finish,events}=harness();
  const intake=v=>finish(v,{},"fill_new_patient_form").result;
  assert.equal(intake({alreadyRegistered:true,created:false,matches:[{name:"PRIVADO"}]}),"existing");
  assert.equal(intake({saved:false,created:true,error:"PRIVADO",inProgress:true}),"failed");
  assert.equal(intake({inProgress:true,saved:true,created:true,verified:true}),"continued");
  assert.equal(intake({created:true,saved:true,verified:true}),"unverified");
  const result=JSON.stringify({created:true,patientId:488841,name:"PRIVADO"});
  for(const [read,want] of [[null,"unverified"],[{found:false},"mismatch"],[{patient:{id:488841,name:"PRIVADO"}},"verified"]]){
    const output=await verifyWrite("fill_new_patient_form",{},result,async()=>read);
    assert.equal(intake(output),want);
  }
  assert.doesNotMatch(JSON.stringify(events),/PRIVADO|488841/);
});

test("una emisión correcta no acredita el envío, y un envío no acredita la recepción",async()=>{
  for(const [header,code,want,signal] of [["pdf",502,"mail_failed","pdf"],["recipient_changed",502,"mail_failed","recipient_changed"],
     ["mail_auth",502,"mail_failed","mail_auth"],["mail_rejected",502,"mail_failed","mail_rejected"],["provider",502,"mail_unknown","provider"],[null,200,"mail_unknown","provider"],["mail_ack",200,"mail_sent","none"]]){
    const {begin,events}=harness();
    const patient={id:881199,name:"PRIVADO",email:"synthetic@example.invalid"};
    const doc={id:222111,patientId:patient.id,kind:"certificado",title:"PRIVADO",status:"borrador",createdAt:"2026-12-23",content:'{"motivo":"PRIVADO"}'};
    const args={kind:doc.kind,patientId:patient.id,documentId:doc.id,email:true};
    let emitted=0,posts=0;
    const request=async(url,init)=>{
      if(url.startsWith("/api/documentos?"))return Response.json({documents:[doc]});
      if(url.startsWith("/api/documentos/enviar?"))return Response.json({preview:{patientName:patient.name,to:patient.email,from:patient.email}});
      if(url==="/api/documentos/emitir"){
        emitted++;Object.assign(doc,{status:"emitido",verifyToken:"PRIVADO"});return Response.json({document:doc});
      }
      assert.equal(url,"/api/documentos/enviar");assert.equal(init.method,"POST");posts++;
      return Response.json(code===200?{to:patient.email}:{error:"PRIVADO"},{status:code,headers:header?{"X-Niza-Step":header}:{}});
    };
    const run=async params=>{
      const call=begin("fill_clinical_document",params);
      const result=await runDirectDocument(params,patient,{request:observeDocumentRequest(call.step.bind(call),request)});
      call.finish(await verifyDocumentWrite(params,JSON.stringify(result),patient.id,async()=>({documents:[doc]})));
      return result;
    };
    const ask=await run(args);
    assert.equal(ask.needsVoiceConfirmation,true);
    assert.equal(events[0].result,"waiting");assert.equal(posts+emitted,0);
    await run({...args,confirmationId:ask.confirmationId});
    assert.equal(emitted,1);assert.equal(posts,1);
    assert.equal(events[1].result,want);assert.equal(events[1].signal,signal);
    assert.equal(events[1].points.some(p=>p.stage==="issued_check"),true);
    assert.equal(events[1].points.some(p=>p.stage==="mail_ack"),header==="mail_ack");
    assert.ok(events.every(e=>validOperation(e)));
    assert.doesNotMatch(JSON.stringify(events),/PRIVADO|example|881199|222111|confirmationId|patientId|verifyToken|motivo/);
  }
});

test("sin red en envío, nunca repetir ni convertir en aceptado",async()=>{
  const {begin,events}=harness();let n=0;
  const m=begin("fill_clinical_document",{kind:"orden",email:true});
  const request=observeDocumentRequest(m.step.bind(m),async()=>{n++;throw Error("PRIVADO");});
  await assert.rejects(request("/api/documentos/enviar",{method:"POST"}));
  m.finish({emitted:true,verified:true,emailed:false,done:false});
  assert.equal(n,1);assert.equal(events[0].result,"mail_unknown");
  assert.doesNotMatch(JSON.stringify(events),/PRIVADO/);
});

test("firma, salida local, comprobante anterior, emisión y borrador",()=>{
  const {finish}=harness();
  assert.equal(finish({emitted:true,emailed:true,signatureRequested:true,signed:false,verified:true},{kind:"consentimiento",email:true}).result,"signature_sent");
  assert.equal(finish({printRequested:true,done:true,emitted:true},{print:true}).result,"printing");
  assert.equal(finish({downloadRequested:true,done:true,emitted:true},{downloadPdf:true}).result,"download");
  assert.notEqual(finish({sent:true,replayed:false,previouslyVerified:false},{},"send_budget_email").result,"mail_sent");
  assert.equal(finish({receiptVerified:true,replayed:true,sent:false},{},"send_budget_email").result,"mail_previous");
  assert.equal(finish({sent:true,receiptVerified:true,replayed:true,previouslyVerified:false},{},"send_budget_email").result,"mail_previous");
  assert.equal(finish({sent:true,receiptVerified:true,replayed:false,previouslyVerified:false},{},"send_budget_email").result,"mail_sent");
  assert.equal(finish({sent:true},{},"send_budget_email").result,"mail_unknown");
  assert.equal(finish({verified:true,emitted:true},{emit:true}).result,"verified");
  assert.equal(finish({saved:false,ready:true,revision:2},{save:true}).result,"blocked");
  assert.equal(finish({saved:true,verified:true,incompleteDraft:true},{save:true}).result,"verified");
  assert.equal(finish({emitted:true,verified:false,verificationFailed:true},{emit:true}).result,"mismatch");
  for(const kind of Object.keys(kinds).filter(k=>k!=="presupuesto"))
    assert.equal(finish({ready:true},{kind}).points[0].stage,kind);
  assert.equal(finish({ready:true},{kind:"PRIVADO"}).points.length,0);
});

test("totales en SQLite por voz y etapa, sin duplicar altas o envíos al actualizar",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("drizzle/0083_niza_operations.sql","utf8"));
  const db={prepare(q){const st=sqlite.prepare(q);return {bind(...v){return {all:()=>({results:st.all(...v)})}}}},batch:a=>a.map(s=>s.all())};
  const {events,begin,finish}=harness();
  const create=begin("fill_new_patient_form");create.step("intake_create","ok");create.finish({created:true,inProgress:true,saved:true});
  finish({created:true,saved:true,verified:true,verifiedBy:"relectura"},{},"fill_new_patient_form");
  for(const mode of ["quiet","text","screen"]){
    const email=begin("fill_clinical_document",{kind:"orden",email:true},mode);
    email.step("mail_ack","ok");email.finish({emitted:true,verified:true,emailed:true});
  }
  await recordOperations(db,events);await recordOperations(db,events);
  const report=async query=>stats((await operationReport(db,readFilters(new URLSearchParams(query)))).totals);
  const a=await report("mode=voice&area=intake");
  assert.deepEqual([a.n,a.created,a.intakeVerified],[2,1,1]);
  const d=await report("mode=voice&area=documents&step=orden&action=document_email");
  assert.deepEqual([d.n,d.accepted,d.issued],[2,2,2]);
  assert.equal((await report("step=mail_ack")).accepted,3);
  for(const invalid of ["step=__proto__","action=toString","step=PRIVADO","mode=voice%27"])assert.equal(readFilters(new URLSearchParams(invalid)),null);
  sqlite.close();
});
