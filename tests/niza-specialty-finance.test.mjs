import test from "node:test";
import assert from "node:assert/strict";
import { specialtyDraft, cadcamDraft, productDraft } from "../lib/live-specialty-write.ts";
import { NizaSpecialtyActions } from "../lib/live-specialty-actions.ts";
import { emptyEndo, newCase, normalizeEndo } from "../lib/endodontics.ts";
import { emptyOrtho } from "../lib/orthodontics.ts";
import { engineTools } from "../lib/niza-engines.ts";

const today="2026-12-18", newid=()=>"new-id";
test("endodoncia mantiene casos y agrega y corrige sesiones de la pieza correcta",()=>{
  const base={...emptyEndo(),cases:[newCase("case-1",36,today),newCase("case-2",46,today)]};
  const draft=specialtyDraft("endodoncia",base,false,{operation:"add_session",recordId:"case-1",changes:{date:today,steps:["Anestesia"],notes:"Prueba"}},today,newid);
  const cases=draft.data.cases;
  assert.equal(cases[0].sessions.length,1);
  assert.equal(cases[1].sessions.length,0);
  const edited=specialtyDraft("endodoncia",draft.data,false,{operation:"update_session",recordId:"case-1",childId:"new-id",changes:{notes:"Corregido"}},today,newid);
  assert.equal(edited.data.cases[0].sessions[0].notes,"Corregido");
  assert.equal(base.cases[0].sessions.length,0);
  assert.throws(()=>specialtyDraft("endodoncia",base,false,{operation:"add_session",recordId:"unknown",changes:{date:today}},today,newid));
});
test("ortodoncia conserva plan y controla fechas e identidades",()=>{
  const plan=emptyOrtho();
  const draft=specialtyDraft("ortodoncia",plan,false,{operation:"add_control",changes:{date:today,notes:"Control"}},today,newid);
  assert.equal(draft.data.controls[0].notes,"Control");
  assert.throws(()=>specialtyDraft("ortodoncia",plan,false,{operation:"add_control",changes:{date:"2027-01-01"}},today,newid));
  const deleted=specialtyDraft("ortodoncia",draft.data,false,{operation:"delete_control",recordId:"new-id"},today,newid);
  assert.equal(deleted.data.controls.length,0);
});
test("CAD/CAM y productos conservan metadatos previos",()=>{
  assert.equal(cadcamDraft("diseno",{job:"Corona",status:"En diseño"},{status:"Aprobado"}).job,"Corona");
  assert.equal(productDraft({category:"implante",brand:"Marca",lot:"L1",placedOn:today},{lot:"L2"},today).brand,"Marca");
  assert.throws(()=>cadcamDraft("escaneo",{}, {ownerId:"otro"}));
});
test("herramientas cargadas en sus motores",()=>{
  const tools=[{name:"manage_specialty_record"},{name:"manage_patient_finance"}];
  assert.deepEqual(engineTools(tools,"clinico").map(x=>x.name),["manage_specialty_record"]);
  assert.deepEqual(engineTools(tools,"gestion").map(x=>x.name),["manage_patient_finance"]);
});
test("preparar no guarda, aplicar exige confirmación y relee el documento",async()=>{
  let data={...emptyEndo(),cases:[newCase("case-1",36,today)]},writes=0;
  const fake=async(path,opts={})=>{
    if(opts.method==="PUT"){
      const b=JSON.parse(opts.body);
      assert.deepEqual(b.expectedSnapshot,{data,finished:false});
      data=b.data;writes++;return Response.json({data});
    }
    return Response.json({patientId:7,data,finished:false});
  };
  const actions=new NizaSpecialtyActions(fake,newid);
  const p=await actions.run("manage_specialty_record",{patientId:7,specialty:"endodoncia",action:"prepare",operation:"add_session",recordId:"case-1",changes:{date:today,steps:["Anestesia"]}},()=>true);
  assert.equal(writes,0);
  const args={patientId:7,specialty:"endodoncia",action:"apply",reviewId:p.reviewId};
  assert.ok((await actions.run("manage_specialty_record",args,()=>true)).question);
  assert.equal(writes,0);
  assert.equal((await actions.run("manage_specialty_record",args,()=>true,true)).verified,true);
  assert.equal(writes,1);
  assert.ok((await actions.run("manage_specialty_record",args,()=>true,true)).error);
  assert.equal(normalizeEndo(data).cases[0].sessions.length,1);
});
test("plan de cuotas requiere saldo y conserva la revisión del presupuesto",async()=>{
  let saved;
  const fake=async(path,opts={})=>{
    if(path.includes("payment-adjustments"))return Response.json({patient:{name:"Prueba"},payments:[],budgets:[{id:8,balance:1000,schedule:null,isAlternative:false}]});
    if(path==="/api/clinical"){saved=JSON.parse(opts.body);return Response.json({paymentSchedule:{id:"s"}})}
    throw Error(path);
  };
  const actions=new NizaSpecialtyActions(fake,newid);
  const p=await actions.run("manage_patient_finance",{patientId:7,action:"prepare",operation:"plan_installments",budgetId:8,changes:{installmentCount:2,frequency:"monthly",firstDueOn:"2099-01-01"}},()=>true);
  assert.ok(p.reviewId);
  assert.equal(saved,undefined);
  const result=await actions.run("manage_patient_finance",{patientId:7,action:"apply",reviewId:p.reviewId},()=>false,true);
  assert.ok(result.error);assert.equal(saved,undefined);
});

test("correcciones de pagos exigen revisión y verifican el resultado",async()=>{
  let committed=false;
  const fake=async(path,opts={})=>{
    if(path.includes("?patientId="))return Response.json({patient:{name:"Prueba"},payments:[{id:9,amount:1000}],budgets:[]});
    const body=JSON.parse(opts.body);
    if(body.commit){assert.equal(body.revision,"revision");committed=true;return Response.json({verified:true});}
    return Response.json({revision:"revision",summary:{before:{amount:1000},after:{amount:900}}});
  };
  const a=new NizaSpecialtyActions(fake,newid);
  const p=await a.run("manage_patient_finance",{patientId:7,action:"prepare",operation:"edit_payment",paymentId:9,reason:"Error de digitación",changes:{amount:900}},()=>true);
  assert.ok(p.reviewId);assert.equal(committed,false);
  const args={patientId:7,action:"apply",reviewId:p.reviewId};
  assert.ok((await a.run("manage_patient_finance",args,()=>true)).question);
  assert.equal((await a.run("manage_patient_finance",args,()=>true,true)).verified,true);
  assert.equal(committed,true);
});

test("enlace de cobro conserva destinatario y proveedor revisados",async()=>{
  let sent;
  const fake=async(path,opts={})=>{
    if(path.includes("?patientId="))return Response.json({patient:{name:"Prueba",email:"prueba@example.test"},payments:[],budgets:[]});
    if(opts.method==="POST"){sent=JSON.parse(opts.body);return Response.json({ok:true,to:sent.expectedRecipient});}
    return Response.json({mercadoPagoUrl:"https://www.mercadopago.cl/checkout/v1/redirect?pref_id=123",transbankUrl:""});
  };
  const a=new NizaSpecialtyActions(fake,newid);
  const p=await a.run("manage_patient_finance",{patientId:7,action:"prepare",operation:"send_link",changes:{provider:"mercadopago",amount:1000}},()=>true);
  assert.ok(p.reviewId,p.error);
  assert.equal(sent,undefined);
  assert.equal((await a.run("manage_patient_finance",{patientId:7,action:"apply",reviewId:p.reviewId},()=>true,true)).sent,true);
  assert.equal(sent.expectedRecipient,"prueba@example.test");
  assert.ok(sent.expectedPaymentUrl.startsWith("https://"));
});

test("un producto modificado tras la revisión no se sobrescribe",async()=>{
  let writes=0, brand="Primera";
  const fake=async(path,opts={})=>{
    if(opts.method!=="GET"){writes++;return Response.json({});}
    return Response.json({products:[{id:3,category:"implante",brand,placedOn:today}]});
  };
  const a=new NizaSpecialtyActions(fake,newid);
  const p=await a.run("manage_specialty_record",{patientId:7,specialty:"productos",action:"prepare",operation:"update",recordId:"3",changes:{brand:"Segunda"}},()=>true);
  assert.ok(p.reviewId,p.error);brand="Otra";
  const result=await a.run("manage_specialty_record",{patientId:7,action:"apply",reviewId:p.reviewId},()=>true,true);
  assert.equal(writes,0);assert.equal(result.verified,false);
});

test("rechaza valores clínicos que el catálogo descartaría",()=>{
  const base={...emptyEndo(),cases:[newCase("case-1",36,today)]};
  assert.throws(()=>specialtyDraft("endodoncia",base,false,{operation:"update",recordId:"case-1",changes:{pulpal:"Diagnóstico inventado"}},today,newid));
  assert.throws(()=>specialtyDraft("endodoncia",base,false,{operation:"add_session",recordId:"case-1",changes:{date:today,steps:["Paso inexistente"]}},today,newid));
  assert.throws(()=>specialtyDraft("ortodoncia",emptyOrtho(),false,{operation:"add_control",changes:{date:today,hygiene:"Inventada"}},today,newid));
});

test("convierte solo la pieza dictada de un producto y preserva la guardada",()=>{
  const current={category:"implante",tooth:"3.6",placedOn:today};
  assert.equal(productDraft(current,{tooth:"12"},today).tooth,"2.4");
  assert.equal(productDraft(current,{tooth:"12"},today,"fdi").tooth,"1.2");
  assert.equal(productDraft(current,{lot:"L2"},today).tooth,"3.6");
  assert.equal(productDraft(current,{tooth:""},today).tooth,"");
  assert.throws(()=>productDraft(current,{tooth:"99"},today));
});

import {financeManageTool} from "../lib/live-specialty-actions.ts";
const tool="manage_patient_finance";
const payment={id:9,budgetId:8,amount:1000,method:"efectivo",paidOn:today,concept:""};
const prepare={patientId:7,action:"prepare",operation:"void_payment",paymentId:9,budgetId:8,reason:"Registro duplicado"};
function fixture({changed=false,stale=false,denied=false}={}){
  let writes=0;
  const fake=async(path,opts={})=>{
    if(denied)return Response.json({error:"Acceso no permitido."},{status:403});
    if(path.includes("?patientId="))return Response.json({patient:{id:7,name:"Prueba"},payments:writes&&!stale?[]:[payment],budgets:[]});
    const body=JSON.parse(opts.body);
    assert.equal(body.action,"void");
    if(!body.commit)return Response.json({revision:"r",summary:{action:"void",paymentId:9,before:{...payment,amount:changed?2000:1000},after:null,reason:body.reason}});
    assert.equal(body.confirmed,true);
    assert.equal(body.revision,"r");
    writes++;
    return Response.json({saved:true,verified:true,adjustmentId:"audit",paymentId:9,action:"void"});
  };
  const service=new NizaSpecialtyActions(fake,newid);
  return {writes:()=>writes,run:(args,ok=false,active=true)=>service.run(tool,args,()=>active,ok)};
}
test("anular en voz o chat exige confirmación única y relectura de cartola",async()=>{
  assert.ok(financeManageTool.parameters.properties.operation.enum.includes("void_payment"));
  const f=fixture(),p=await f.run(prepare);
  const apply={patientId:7,action:"apply",reviewId:p.reviewId};
  assert.match((await f.run(apply)).question,/Prueba.*1000.*Registro duplicado/);
  assert.equal(f.writes(),0);
  const results=await Promise.all([f.run(apply,true),f.run(apply,true)]);
  assert.equal(results.filter(r=>r.verified).length,1);
  assert.ok((await f.run(apply,true)).error);
  assert.equal(f.writes(),1);
});
test("anulación no usa una revisión de otra ficha, otro pago o un importe cambiado",async()=>{
  for(const args of [{paymentId:10},{patientId:8},{reason:"Otro"},{reviewId:"otra"}]){
    const f=fixture(),p=await f.run(prepare);
    assert.ok((await f.run({patientId:7,reviewId:p.reviewId,action:"apply",...args},true)).error);
    assert.equal(f.writes(),0);
  }
  for(const change of [{reason:""},{budgetId:2},{paymentId:1},{changes:{amount:50}}])assert.ok((await fixture().run({...prepare,...change})).error);
  for(const mode of [{changed:true},{denied:true}])assert.ok((await fixture(mode).run(prepare)).error);
});
test("anulación sin comprobación no anuncia éxito ni repite la escritura",async()=>{
  const f=fixture({stale:true}),p=await f.run(prepare);
  const apply={patientId:7,reviewId:p.reviewId,action:"apply"};
  assert.ok((await f.run(apply,true)).uncertain);
  await f.run(prepare);
  assert.ok((await f.run(apply,true)).uncertain);
  assert.equal(f.writes(),1);
});
test("el mismo motivo con otra puntuación conserva la revisión de la anulación",async()=>{
  for(const extra of [{reason:"registro duplicado."},{reason:"REGISTRO  DUPLICADO",changes:{}},{operation:"void_payment",paymentId:9,budgetId:8}]){
    const f=fixture(),p=await f.run(prepare),apply={patientId:7,action:"apply",reviewId:p.reviewId,...extra};
    assert.ok((await f.run(apply)).question,JSON.stringify(extra));
    assert.equal((await f.run(apply,true)).verified,true);
    assert.equal(f.writes(),1);
  }
  const f=fixture(),p=await f.run(prepare);
  assert.ok((await f.run({patientId:7,action:"apply",reviewId:p.reviewId,changes:{amount:1}},true)).error);
  assert.equal(f.writes(),0);
});
