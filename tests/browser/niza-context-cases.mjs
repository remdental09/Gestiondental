// Casos aislados con datos sintéticos. No se conectan a D1, al correo ni al micrófono.
import {routeLiveContext} from "../../lib/live-context-route.ts";
import {parseLiveNavigation as nav} from "../../lib/live-navigation.ts";
import {verifyWrite} from "../../lib/live-write-verify.ts";
import {verifyDocumentWrite} from "../../lib/live-document-verify.ts";
import {matchesBudgetMailReview} from "../../lib/live-budget-delivery.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../../lib/live-voice-confirm.ts";
import {verifyVoiceImage} from "../../lib/live-image-verification.ts";

const cases=[];
const add=(area,label,run)=>cases.push({area,label,run});
const record=(args)=>nav("open_patient_record",{patientId:7,...args});
const context=async (name,options={},args={})=>{
 let screen={section:options.start??"Agenda",patientId:options.patient},calls=0,ticks=0,target;
 const error=await routeLiveContext(name,{patientId:7,...args},{
  screen:()=>screen,active:()=>options.off!==true&&(!options.interrupt||!ticks),
  blocked:()=>!!options.busy,navigate:t=>{calls++;target=t;return {shown:!options.deny,message:"Denegado"}},
  wait:async()=>{if(++ticks===(options.delay??1))screen={section:"Ficha clínica",patientId:options.to??7}}
 });
 return {error,calls,ticks,target};
};
for(const id of [0,-1,1.1,null,"",Number.MAX_SAFE_INTEGER+1])add("Identificación","descartar ID "+String(id),()=>record({patientId:id})===null);
for(const [label,opt,ok] of [["desde inicio",{start:"Inicio"},true],["ficha de otro paciente",{patient:8},true],["sin permiso",{deny:true},false],["cambia mientras carga",{to:9},false]])
 add("Identificación",label,async()=>{const r=await context("prepare_budget_payment",opt);return (!r.error)===ok&&(!opt.patient||r.calls===1)});

const slot={patientId:7,day:"2027-01-04",time:"10:00",minutes:30};
for(const name of ["create_appointment","move_app_appointment"]){
 for(const [label,change] of [["correcta",{}],["otro paciente",{patient_id:8}],["otra fecha",{day:"2027-02-02"}],["otra hora",{time:"11:00"}],["duración",{minutes:60}],["no consta",null]]){
  add("Agenda",name+" "+label,async()=>{
   const appointment={id:5,patient_id:7,...slot,...change};
   const raw=JSON.stringify({created:true,changed:true,appointment});
   const out=JSON.parse(await verifyWrite(name,{...slot,appointmentId:5},raw,async()=>({appointments:change?[{...slot,appointmentId:5}]:[]})));
   return out.verified===(label==="correcta");
  });
 }
}
for(const [day,view,ok] of [["2027-02-29","day",false],["2028-02-29","day",true],["2027-01-04","week",true]])add("Agenda",day,()=>!!nav("open_agenda_date",{day,view})===ok);

for(const [label,opts,ok] of [["inicio",{start:"Inicio"},true],["agenda",{},true],["caja",{start:"Caja"},true],["ficha actual",{patient:7},true],["otro paciente",{patient:9},true],["interrupción",{interrupt:true},false],["carga lenta",{delay:35},true],["tiempo agotado",{delay:41},false],["borrador",{busy:true},false],["sesión finalizada",{off:true},false]])
 add("Evoluciones",label,async()=>{const r=await context("structure_clinical_evolution",opts);return !r.error===ok&&r.calls<=1&&(!ok||opts.patient===7||r.target.tab==="evoluciones")});
for(const [label,args,ok] of [["historial",{expandAll:true},true],["dos registros",{evolutionIds:[7,8]},true],["ID inválido",{evolutionIds:[0]},false],["imagen y texto",{expandAll:true,imageId:9,tab:"imagenes"},false],["pieza y texto",{tooth:3,tab:"odontograma",expandAll:true},false]])
 add("Evoluciones",label,()=>!!record(args)===ok);
for(const tab of ["odontograma","periodontograma"])for(const [tooth,expected] of [[1,18],[8,11],[9,21],[16,28],["2.6",26],["4,7",47],["9.9",null]])
 add("Odontograma y periodonto",tab+" "+tooth,()=>(record({tab,tooth})?.tooth??null)===expected);
add("Odontograma y periodonto","pieza sin pestaña clínica",()=>!record({tooth:3}));

for(const kind of ["receta","certificado","consentimiento"])for(const [label,change] of [["válido",{}],["paciente distinto",{patientId:8}],["folio distinto",{id:10}]]){
 add("Documentos",kind+" "+label,async()=>{
  const doc={id:9,patientId:7,status:"emitido",verifyToken:"sintético",kind,content:'{"nota":"prueba"}',...change};
  const out=await verifyDocumentWrite({kind},'{"emitted":true,"documentId":9}',7,async()=>({documents:[doc]}));
  return JSON.parse(out).verified===(label==="válido");
 });
}
// 20-dic-2026, sin inhibiciones: la orden de emitir desde Agenda abre la ficha identificada (la emisión sigue con su propia revisión).
add("Documentos","emitir desde Agenda abre la ficha",async()=>{const r=await context("fill_clinical_document",{},{emit:true});return !r.error&&r.calls===1&&r.target.patientId===7});
const proof={id:"A",digest:"abc",mode:"total",issuedAt:"hoy",to:"a@example.invalid",from:"b@example.invalid",expires:200,requestToken:1};
for(const key of ["id","digest","mode","issuedAt","to","from","requestToken"])add("Finanzas","rechazar cambio de "+key,()=>!matchesBudgetMailReview(proof,{...proof,[key]:"otro"},100));
add("Finanzas","rechazar vencido",()=>!matchesBudgetMailReview(proof,proof,200));
add("Finanzas","aceptar vigente",()=>matchesBudgetMailReview(proof,proof,100));
for(const key of ["patientId","budgetId","amount","method","reviewId","igual"]){
 add("Finanzas","abono "+key,()=>{
  const args={patientId:7,budgetId:9,amount:5000,method:"efectivo",reviewId:"R"};
  const {confirmationId}=askVoiceConfirmation("register_budget_payment",args,"¿Registrar?");
  const attempt={...args,confirmationId,...(key==="igual"?{}:{[key]:"otro"})};
  return takeVoiceConfirmation("register_budget_payment",attempt)===(key==="igual")&&!takeVoiceConfirmation("register_budget_payment",attempt);
 });
}
for(const [label,id,img,loaded] of [["cargada",9,{complete:true,naturalWidth:200},true],["otro archivo",8,{},false],["PDF",9,null,null],["dañada",9,{complete:true,naturalWidth:0},false],["pendiente",9,{complete:false},false]]){
 add("Imágenes",label,async()=>(await verifyVoiceImage("patient",9,{querySelectorAll:()=>[{getAttribute:()=>String(id),querySelector:()=>img}]},async()=>{})).contentLoaded===loaded);
}
for(const name of ["list_patient_budgets","prepare_budget_email","prepare_budget_payment","structure_document_dictation","structure_patient_anamnesis"]){
 for(const [label,opt,ok] of [["espera",{delay:3},true],["borrador",{busy:true},false],["cambio de sesión",{interrupt:true},false]])
 add("Recuperación",name+" "+label,async()=>{const r=await context(name,opt);
  if(name==="list_patient_budgets"||name==="prepare_budget_email")return !r.error&&r.calls===0&&r.ticks===0;
  return (!r.error)===ok&&r.calls===(opt.busy?0:1)&&(!ok||r.ticks===3);
 });
}
export {cases};
