import test from "node:test";
import assert from "node:assert/strict";
import {mobileClinicalSearch} from "../lib/niza-order-guide.ts";
import {MobileClinicalScope} from "../lib/mobile-clinical.ts";
import {compatibleRecovery} from "../lib/niza-transcript-recovery.ts";
import {IntentMonitor} from "../lib/niza-intent.ts";
import {isolatedDocuments} from "../lib/live-document-direct.ts";
import {verifyDocumentWrite} from "../lib/live-document-verify.ts";
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";
import {pendingPrescription,resetDirectDocument,runDirectDocument} from "../lib/live-document-direct.ts";
import {AdaptiveReasoning} from "../lib/live-adaptive-reasoning.ts";
import {VoiceTurns} from "../lib/niza-voice-turns.ts";

test("receta con búsqueda de ficha conserva la verificación móvil y excluye una cita",()=>{
  for(const order of ["Mándale una receta, búscate la ficha de Prueba Uno","Busca a Prueba Uno para una receta","Necesito recetarle a Prueba Uno"])
    assert.equal(mobileClinicalSearch(order,[]),true,order);
  for(const order of ["Agenda una cita para receta","Cambia la cita para retirar la receta","Presupuesto para receta"])
    assert.equal(mobileClinicalSearch(order,[]),false,order);
  const m=new MobileClinicalScope();
  const one={matches:[{id:12,name:"Prueba Uno"}],matchCount:1,mobileIdentified:"name"};
  m.found(one,9);
  assert.equal(m.resolve("open_patient_record",{},9).args.patientId,12);
  assert.ok(m.resolve("open_patient_record",{patientId:13},9).problem);
  assert.ok(m.resolve("open_patient_record",{fullName:"Otro Nombre"},9).problem);
  assert.ok(m.resolve("open_patient_record",{},10).problem);
  m.found({...one,matchCount:2},10);
  assert.ok(m.resolve("open_patient_record",{},10).problem);
  m.found(one,10,true);
  assert.ok(m.resolve("open_patient_record",{},10).problem);
});
test("respaldo de voz admite cortes seguros y equivalencias de canal sin inventar permisos",()=>{
  assert.ok(compatibleRecovery("prepara una recet","Prepara una receta"));
  assert.ok(compatibleRecovery("envíala por email","Envíala por correo electrónico"));
  for(const [part,full] of [["envíala","no la envíes"],["correo","envíala por correo"],["por correo","envíala por correo a otra persona"],["por correo","no la envíes por correo"],["oral","hola"],["receta 5","receta 50"],["por correo","¿envíala por correo?"]])
    assert.equal(compatibleRecovery(part,full),false);
});
function report({next="por correo",success=true,ack=true,kind="receta",tool="document_email",first="Envíala",count=1,elapsed=1700}={}){
  const events=[],m=new IntentMonitor((op,id)=>{if(id)events.push(op)});
  m.voiceSession("hands");
  const now=Date.now;
  try{
    m.preview(1,"hands",first);
    Date.now=()=>now()+elapsed;
    m.preview(2,"hands",next);
    for(let i=0;i<count;i++){
      const finish=m.call(tool,performance.now(),{kind},2);
      finish({tool,result:success?"mail_sent":"mail_failed",signal:"none",flow:"test",
        points:[...(ack?["mail_ack"]:[]),"post_read","issued_check","effect"].map(stage=>({stage,code:"ok",ms:0}))});
    }
    m.reply("Receta enviada.",false,2);m.stop("closed");
    return events;
  }finally{Date.now=now;}
}
test("acuse de una receta dividida entre turnos se acredita exactamente una vez",()=>{
  for(const next of ["por correo","Correo.", "al correo electrónico"]){
    const events=report({next});
    assert.equal(events.filter(x=>x.result==="intent_met").length,1);
    assert.equal(events.filter(x=>x.result==="omitted").length,0);
    assert.equal(events.flatMap(x=>x.points).filter(p=>p.stage.endsWith("_document_email")).length,1);
    assert.equal(events.find(x=>x.result==="intent_met").flow,"test");
  }
});
test("no transferir acuses con negativa, cambio, acción distinta, duplicado o sin verificación",()=>{
  for(const opt of [{next:"no"},{next:"a otra persona"},{next:"por correo a otra dirección"},{next:"¿correo?"},{kind:"orden"},{success:false},{ack:false},{tool:"send_budget_email"},{count:2},{count:0},{elapsed:6000}]){
    assert.ok(!report(opt).some(x=>x.result==="intent_met"),JSON.stringify(opt));
  }
});
test("borrador directo con relectura independiente y sin segundo POST",async()=>{
  let reads=0,writes=0;
  const patient={id:12,name:"Prueba Uno",email:"test@example.invalid"};
  const execute=isolatedDocuments(async(url,init)=>{
    assert.equal(url,"/api/documentos");assert.equal(init.method,"POST");writes++;
    const body=JSON.parse(init.body);
    const document={...body,id:23,status:"borrador",content:JSON.stringify(body.content)};
    const fromDb=new Headers(init.headers).get("x-niza-receta")==="1"?{readback:{...document}}:{};
    return Response.json({document,...fromDb});
  });
  const draft=await execute({kind:"receta",prescripcion:"Contenido ficticio sin validez clínica"},patient);
  const args={kind:"receta",save:true,expectedRevision:draft.revision};
  const result=await execute(args,patient);
  const verified=JSON.parse(await verifyDocumentWrite(args,JSON.stringify(result),12,async()=>{reads++;throw Error("No se esperaba otro viaje")},result.contentSent));
  assert.equal(verified.verified,true);
  assert.equal(reads,0);
  assert.equal(writes,1);
  assert.ok(!("readback" in verified));
});


test("el contexto clínico se limita al borrador y al canal de voz vigentes",async()=>{
  const channel={},patient={id:41,name:"Persona Ficticia",email:""};
  resetDirectDocument();
  try{
    await runDirectDocument({kind:"receta",prescripcion:"Texto de simulación"},patient,
      {conversation:channel,request:async()=>{throw Error("sin acceso externo")}});
    assert.equal(pendingPrescription(channel),true);
    assert.equal(pendingPrescription({}),false);
    const reasoning=new AdaptiveReasoning(()=>{}, "medium",true);
    assert.equal(reasoning.mustRetry("fill_clinical_document","low"),true);
    resetDirectDocument();
    assert.equal(pendingPrescription(channel),false);
  }finally{resetDirectDocument();}
});

test("una relectura discordante o ausente nunca acredita al INSERT por sí mismo",async()=>{
  for(const variant of ["other","kind","id","missing","content","revoked","null"]){
    const patient={id:41,name:"Prueba",email:""};
    let posts=0;
    const run=isolatedDocuments(async(_,init)=>{
      posts++;
      const body=JSON.parse(init.body);
      const doc={id:7,patientId:41,kind:"receta",content:JSON.stringify(body.content),status:"borrador"};
      const data={other:{patientId:19},kind:{kind:"orden"},id:{id:8},content:{content:"{}"},revoked:{status:"anulado"}};
      return Response.json({document:doc,readback:variant==="missing"?undefined:variant==="null"?null:{...doc,...data[variant]}});
    });
    const draft=await run({kind:"receta",prescripcion:"Texto de simulación"},patient);
    const args={kind:"receta",expectedRevision:draft.revision,save:true};
    const result=await run(args,patient);
    assert.notEqual(result.verified,true,variant);
    assert.equal(result.saved,true);
    assert.equal(posts,1);
    assert.ok(!("readback" in result));
    if(variant==="missing"){
      let reads=0;
      const out=await verifyDocumentWrite(args,JSON.stringify(result),41,async()=>{
        reads++;return {documents:[{id:7,patientId:41,kind:"receta",status:"borrador",content:JSON.stringify(result.contentSent)}]};
      },result.contentSent);
      assert.equal(JSON.parse(out).verified,true);assert.equal(reads,1);
    }else assert.equal(result.verificationFailed,true);
  }
});

for(const platform of ["pc","android","ios"]){
  test(platform+" · respuesta rápida después de la voz remota solo admite revisión",async()=>{
    for(const mode of ["draft","changed","closed","overlap","tooSoon","question","ordinary"]){
      let now=0,scope="fixture",stamp=null,fragments=0,accepted=0,open=mode!=="ordinary";
      const r=new TranscriptRecovery({android:platform==="android",stamp:()=>stamp,now:()=>now,valid:()=>true,scope:()=>scope,
        prescriptionDraft:()=>open,question:()=>mode==="question"?"question":undefined,newVoice(){},suspendAuthority(){},observe(){},
        accept(){accepted++;return true},fragment(){fragments++},transcribe:async()=>"Texto de prueba"});
      const frame=(voice,isolated=true)=>{now+=50;r.frame(new Int16Array(800),voice,isolated)};
      frame(mode==="overlap",false);frame(false);if(mode!=="tooSoon")frame(false);
      for(let j=0;j<6;j++)frame(true);
      stamp={turn:1,scope,partial:"Texto"};r.partial(stamp,true);
      if(mode==="changed")scope="elsewhere";
      if(mode==="closed")open=false;
      for(let j=0;j<28;j++)frame(false);
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(fragments,mode==="draft"?1:0,mode);
      assert.equal(accepted,0,mode);
      r.interrupt();
    }
  });
}

test("una ficha contradictoria detiene la entrega antes de consultar o emitir",async()=>{
  const patient={id:12,name:"Persona Ficticia",email:"test@example.invalid"};
  let calls=0;
  const run=isolatedDocuments(async()=>{calls++;throw Error("Sin acceso externo")});
  for(const flags of [{email:true},{emit:true},{save:true},{downloadPdf:true}]){
    const result=await run({kind:"receta",patientId:21,documentId:1,...flags},patient);
    assert.equal(result.reason,"patient_mismatch");
  }
  assert.equal(calls,0);
});

test("el observador de voz conserva una orden y su único acuse al cambiar de segmento",()=>{
  const events=[],m=new IntentMonitor((op,id)=>{if(id)events.push(op)});
  const v=new VoiceTurns(m);m.voiceSession("hands");
  for(const [key,delta] of [["a","Envíala"],["b","por correo"]]){
    v.event({type:"session.input_transcript.delta",item_id:key,delta},"hands",true);
  }
  v.event({type:"response.created",response:{id:"reply"}},"hands");
  const turn=v.bind({response_id:"reply",item:{call_id:"action"}},"hands");
  const finish=m.call("document_email",performance.now(),{kind:"receta",email:true},turn);
  finish({tool:"document_email",signal:"none",flow:"fixture",result:"mail_sent",
    points:["mail_ack","post_read","issued_check","effect"].map(stage=>({stage,code:"ok",ms:0}))});
  v.reply({response_id:"reply"},"Receta enviada.");
  v.stop();m.stop("closed");
  assert.deepEqual(events.map(r=>r.result),["intent_met","intent_unclear"]);
  assert.ok(events[0].points.some(p=>p.stage==="order_once"&&p.code==="ok"));
  assert.doesNotMatch(JSON.stringify(events),/Envíala|por correo|Receta enviada/);
});

test("D1 local · guardar y releer una receta por voz mantiene el aislamiento por ficha y espacio", async () => {
  const {withClinicalD1}=await import("./helpers/clinical-d1.mjs");
  await withClinicalD1(async ({db})=>{
    const route=await import("../app/api/documentos/route.ts");
    const origin="https://test.invalid", url=origin+"/api/documentos";
    const headers={origin,"X-Niza-Receta":"1","Content-Type":"application/json"};
    const patient={id:1,name:"Prueba Uno",email:""};
    const urls=[];
    const run=isolatedDocuments(async(path,init)=>{
      urls.push(path);
      return route.POST(new Request(origin+path,{...init,headers:{...init.headers,origin}}));
    });
    const draft=await run({kind:"receta",prescripcion:"Texto de simulación"},patient);
    const saved=await run({kind:"receta",save:true,expectedRevision:draft.revision},patient);
    assert.equal(saved.verified,true);
    assert.deepEqual(urls,["/api/documentos"]);
    const id=saved.documentId;
    const get=(patientId,kind="receta",check=true)=>route.GET(new Request(
      url+"?patientId="+patientId+"&kind="+kind+"&id="+id+(check?"&comprobar=1":""),{headers}));
    const selected=await (await get(1,"receta",false)).json();
    assert.equal(selected.documents[0].id,id);
    assert.ok("registration" in selected.documents[0]);
    assert.ok(!("stampMark" in selected.documents[0]));
    for(const check of [true,false]){
      assert.deepEqual((await (await get(2,"receta",check)).json()).documents,[]);
      assert.deepEqual((await (await get(1,"receta_magistral",check)).json()).documents,[]);
      assert.equal((await get(3,"receta",check)).status,404);
    }
    const {documents}=await (await get(1)).json();
    assert.equal(documents[0].status,"borrador");
    assert.equal(documents[0].patientId,1);
    assert.equal(documents[0].id,id);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM patient_documents WHERE patient_id=1").first()).n,1);
    globalThis.__ficha.user=null;
    assert.equal((await get(1)).status,401);
  });
});
