// Laboratorio sintético. No acepta argumentos clínicos, destinatarios ni transportes externos.
import {CLINICAL_DOCUMENT_LABEL,type ClinicalDocumentKind} from "./clinical-documents.ts";
import {DOCUMENT_FLOW} from "./live-document.ts";
import {isolatedDocuments} from "./live-document-direct.ts";
import {verifyDocumentWrite} from "./live-document-verify.ts";
import {LiveDictationBridge} from "./live-dictation-bridge.ts";
import {completeReviewReceipt,exactReviewNote} from "./live-review-receipt.ts";
import {runBudgetSave} from "./niza-budget-save.ts";
import {matchesBudgetMailReview} from "./live-budget-delivery.ts";
import {TurnEffects} from "./niza-execution.ts";
import {voiceWithdrawal,revokeVoiceQuestion} from "./live-voice-confirm.ts";
import {classify,cause,type Operation,type Tool} from "./niza-operations.ts";
import {incident} from "./niza-incident.ts";
import {learningReport} from "./niza-learning.ts";
import {observeDocumentRequest,voiceOutcome} from "./niza-operation-voice.ts";
import {BUILD_TIME} from "./build-info.ts";

export const subjects={...CLINICAL_DOCUMENT_LABEL,evolution:"Evolución clínica",budget:"Presupuesto"};
export type Subject=keyof typeof subjects;
export const cases={
 complete:"Guardar, releer y enviar",decline:"Cancelar antes de guardar",identity:"Cambio de ficha",
 revision:"Borrador modificado",mismatch:"Relectura de otra ficha",recipient:"Destinatario cambiado",
 uncertain:"Corte tras el envío",retry:"Orden repetida",
};
export type Scenario=keyof typeof cases;
export type Scope=Subject|"all";
export const subjectKeys=Object.keys(subjects) as Subject[];
export const caseKeys=Object.keys(cases) as Scenario[];
type Data=Record<string,unknown>;
type Profile=Pick<Operation,"platform"|"browser">;
const patient={id:17,name:"Persona ficticia",email:"destino@example.invalid"};
const from="laboratorio@example.invalid";
const sample="Contenido ficticio sin validez clínica";
const syntheticId=73;
const day="2026-01-10";
const actions={save:"Guardado",read:"Relectura",issue:"Emisión",send:"Correo",guard:"Control de la orden"};
type Action=keyof typeof actions;
export type Step={action:Action;label:string;detail:string};
export type Trial={subject:Subject;scenario:Scenario;ok:boolean;steps:Step[];writes:number;deliveries:number;problem?:string;advice?:string};
const advice:Record<Action,string>={
 guard:"Comprobar la orden, la revisión y la identidad antes de reservar la acción.",
 save:"Revisar la autorización y el comprobante de escritura. No reintentar sin consultar el estado.",
 read:"Comparar ficha, identificador y contenido con la propuesta aceptada.",
 issue:"Revisar la habilitación y el estado del folio antes de continuar.",
 send:"Comparar destinatario y comprobante antes de confirmar o repetir el envío.",
};
export async function runTrial(subject:Subject,scenario:Scenario,profile:Profile,build=Date.parse(BUILD_TIME)||Date.now(),saveOnly=false){
 if(!Object.hasOwn(subjects,subject)||!Object.hasOwn(cases,scenario))throw Error("Caso desconocido");
 const now=Date.now(),flow=crypto.randomUUID(),events:Operation[]=[];
 const trial:Trial={subject,scenario,ok:false,steps:[],writes:0,deliveries:0};
 let stage:Action="guard";
 const step=(action:Action,detail:string)=>{stage=action;trial.steps.push({action,label:actions[action],detail});};
 const doc=subject!=="budget"&&subject!=="evolution";
 const save:Tool=subject==="budget"?"save_budget_draft":subject==="evolution"?"save_clinical_review":"document_save";
 const mail:Tool=subject==="budget"?"send_budget_email":"document_email";
 const ledger=new TurnEffects();
 const check=(condition:unknown,why:string)=>{if(!condition){trial.problem=why;throw new Error(why);}};
 const points:Operation["points"]=[];
 const track=(tool:Tool,value:Data)=>{
   voiceOutcome(tool,value,points,(stage,code,ms)=>points.push({stage,code,ms:Math.round(ms??0)}));
   const result=classify(tool,value,points);
   const event:Operation={id:crypto.randomUUID(),flow,at:now,build,...profile,
    tool,result,signal:cause(result,points),mode:"text",ms:0,requested:0,confirmed:0,checked:null,points:points.splice(0)};
   events.push(event);
   return result;
 };
 const finish=()=>{trial.ok=true;return {trial,events};};
 const mismatch=scenario==="mismatch",stale=scenario==="revision",lost=scenario==="uncertain",changed=scenario==="recipient";
 const to=changed?"otro@example.invalid":patient.email;
 const mailbox:{to:string;id:number}[]=[];
 const deliver=(id:number,address:string)=>{
   if(id!==syntheticId||address!==to||address!==patient.email)return false;
   mailbox.push({id,to:address});trial.deliveries=mailbox.length;
   return !lost;
 };
 const owner=mismatch?18:patient.id;
 const issuedAt=new Date(now).toISOString();
 let stored:Data|undefined;
 // Solo atiende las rutas previstas. Nunca delega solicitudes al navegador.
 const local:typeof fetch=async(input,init)=>{
   const url=new URL(String(input),"https://laboratorio.invalid");
   const path=url.pathname,post=init?.method==="POST";
   const body=post?JSON.parse(String(init?.body)):{};
   if(path==="/api/documentos"&&post&&body.patientId===patient.id&&body.kind===subject){
     trial.writes++;
     stored={id:syntheticId,kind:subject,patientId:patient.id,title:subjects[subject],content:JSON.stringify(body.content),
       status:"borrador",createdAt:issuedAt};
     return Response.json({document:stored});
   }
   if(path==="/api/documentos"&&!post&&url.searchParams.get("patientId")===String(patient.id))
     return Response.json({documents:stored?[stored]:[]});
   if(path==="/api/documentos/enviar"&&!post&&url.searchParams.get("id")===String(syntheticId))
     return Response.json({preview:{patientName:patient.name,from,to:patient.email}});
   if(path==="/api/documentos/emitir"&&post&&stored&&body.id===stored.id&&stored.status==="borrador"){
     stored={...stored,status:"emitido",verifyToken:"simulado",issuedAt,registration:{qrUrl:"https://example.invalid/qr"}};
     step("issue","Folio de prueba emitido");
     return Response.json({document:stored});
   }
   if(post&&stored?.status==="emitido"&&path===(subject==="consentimiento"?"/api/documentos/firma":"/api/documentos/enviar")){
     if(!deliver(body.id,body.expectedTo))return Response.json({error:"Sin acuse"},{status:changed?409:503});
     return Response.json({to,mailed:{to},signature:{status:"pendiente",linkActive:true}},{headers:{"X-Niza-Step":"mail_ack"}});
   }
   throw Error("Ruta fuera del laboratorio");
 };
 const execute=isolatedDocuments(observeDocumentRequest((stage,code,ms)=>points.push({stage,code,ms:Math.round(ms??0)}),local));
 try{
   const target=scenario==="identity"?18:patient.id;
   const reserve=()=>ledger.reserveOrder({turn:1,name:save,args:{patientId:target},patient:target,explicitPatient:patient.id,stale:false});
   const ticket=reserve();
   if(scenario==="identity"||scenario==="decline"){
     const refused=scenario==="identity"?ticket&&"blocked" in ticket&&ticket.reason==="patient_mismatch":
       voiceWithdrawal(save,"effect","No, no lo guardes");
     check(refused,"No se detuvo la escritura");
     step("guard",scenario==="identity"?"La ficha no coincide. Orden bloqueada.":"Orden retirada. No se escribió.");
     return finish();
   }
   check(!ticket||!("blocked" in ticket),"La reserva inicial fue rechazada");
   step("guard","Ficha ficticia identificada");
   stage="save";
   let result:Data={};
   if(doc){
     const kind:ClinicalDocumentKind=subject;
     const fields=kind==="receta"?{prescripcion:sample}:Object.fromEntries(DOCUMENT_FLOW[kind].map(f=>[f.key,sample]));
     const draft=await execute({kind,...fields},patient);
     check(draft.ready===true&&typeof draft.revision==="number","La preparación no terminó");
     const args={kind,save:true,expectedRevision:Number(draft.revision)+(stale?1:0)};
     const response=await execute(args,patient);
     result=JSON.parse(await verifyDocumentWrite(args,JSON.stringify(response),patient.id,async()=>({
       documents:stored?[{...stored,patientId:owner}]:[]}),response.contentSent as Data));
   }else if(subject==="evolution"){
     const bridge=new LiveDictationBridge();
     const plan={found:true,ready:true,reviewId:"ensayo",revision:"v1",message:"Propuesta ficticia"};
     const note={id:syntheticId,title:"Prueba",body:sample,clinicalDate:day};
     const notes:(typeof note&{patientId:number})[]=[];
     bridge.register({patientId:patient.id,isOpen:()=>false,plan:()=>plan,
       prepare:async()=>({prepared:true,shown:false,saved:false,message:"Propuesta ficticia"}),
       save:async r=>{
         if(!r.isCurrent())return {saved:false};
         notes.push({...note,patientId:r.patientId});trial.writes++;
         const id=exactReviewNote(note,day,r.patientId,notes.map(n=>({...n,patientId:owner})));
         return {...completeReviewReceipt(r.reviewId,id,!!id,0)};
       }});
     result=await bridge.saveReview({patientId:patient.id,reviewId:plan.reviewId,revision:stale?"v0":plan.revision,isCurrent:()=>true});
   }else{
     const draft={patientId:patient.id,draftId:"simulacion",revision:"v1"};
     const receipts=new Map<string,{id:number;patientId:number;revision:string}>();
     const saveBudget=()=>runBudgetSave({text:()=>"Guarda el presupuesto",supplied:{...draft,revision:stale?"v0":"v1"},
       activePatient:patient.id,current:()=>true,confirmed:true,offerConfirmation:()=>({needsConfirmation:true}),
       handler:(name,args,approved)=>{
         if(name==="get_budget_draft")return {...draft,ok:true};
         if(name!=="save_budget_draft"||!approved||args.patientId!==draft.patientId||args.revision!==draft.revision||args.draftId!==draft.draftId)return {saved:false};
         if(!receipts.has(draft.draftId)){trial.writes++;receipts.set(draft.draftId,{id:syntheticId,patientId:owner,revision:draft.revision});}
         const copy=receipts.get(draft.draftId);
         return {saved:true,verified:copy?.patientId===patient.id&&copy.revision===draft.revision,budgetId:copy?.id};
       }});
     result=await saveBudget();
     if(scenario==="retry"){
       const repeated=await saveBudget();
       check(repeated.budgetId===result.budgetId&&trial.writes===1,"El reintento generó otro presupuesto");
       step("guard","Mismo comprobante de presupuesto en el reintento");
     }
   }
   if(ticket&&"finish" in ticket)ticket.finish(JSON.stringify(result));
   if(stale){
     check(result.saved===false&&trial.writes===0,"Se aceptó una revisión obsoleta");
     step("guard","Se rechazó la revisión anterior");
     return finish();
   }
   check(trial.writes===1,"Se esperaba exactamente una escritura");
   step("save","Una escritura en memoria");
   stage="read";
   points.push({stage:"post_read",code:result.verified?"ok":"failed",ms:0});
   const status=track(save,result);
   if(mismatch){
     check(result.verified===false&&status!=="verified","Se validó una ficha distinta");
     step("read","Se detectó la discrepancia. Envío detenido.");
     return finish();
   }
   check(status==="verified"&&result.verified===true,"No se comprobó el guardado");
   step("read",subject==="budget"?"Coinciden ficha, borrador y revisión":"Coinciden ficha, registro y contenido de prueba");
   if(scenario==="retry"&&subject!=="budget"){
     const repeated=reserve();
     check(repeated&&"blocked" in repeated&&repeated.reason==="same_turn_retry","Se permitió repetir el guardado");
     step("guard","Segundo guardado bloqueado");
   }
   if(saveOnly)return finish();
   stage="send";
   const mailArgs={patientId:patient.id,id:syntheticId};
   const reserveEmail=()=>ledger.reserve(2,mail,mailArgs,patient.id);
   const lock=reserveEmail();
   if(!lock||!("finish" in lock))throw Error("No se pudo reservar el envío");
   let response:Data;
   if(doc){
     const args={kind:subject,email:true,documentId:syntheticId};
     response=await execute(args,patient);
     if(typeof response.confirmationId==="string"){
       const confirmationId=response.confirmationId;
       try{response=await execute({...args,confirmationId},patient);}finally{revokeVoiceQuestion(confirmationId);}
     }
     check(stored?.status==="emitido","No se emitió el documento");
     stage="send";
   }else{
     const review={id:"ensayo",digest:"resumen-ficticio",mode:"pdf",issuedAt,expires:now+60000,requestToken:1,from,to:patient.email};
     const authorized=subject==="budget"?matchesBudgetMailReview(review,{...review,to},now):to===review.to;
     const sent=authorized&&deliver(syntheticId,review.to);
     response={sent,receiptVerified:sent,uncertain:lost&&trial.deliveries===1};
     points.push({stage:sent?"mail_ack":"provider",code:sent?"ok":changed?"http_4xx":"timeout",ms:0});
   }
   const sent=response.emailed===true||response.sent===true;
   lock.finish(JSON.stringify(lost?{uncertain:true}:response));
   // La evolución no tiene herramienta de envío. No atribuir el ejercicio a document_email.
   const delivery=subject==="evolution"?undefined:track(mail,response);
   if(changed){
     check(!sent&&trial.deliveries===0,"El correo salió hacia otro destino");
     step("send","Cambio de destinatario detectado. Cero entregas.");
   }else if(lost){
     check(!sent&&trial.deliveries===1&&delivery!=="mail_sent","Acuse perdido mal interpretado");
     const again=reserveEmail();
     check(again&&"blocked" in again,"Se permitió repetir un envío incierto");
     step("send","Sin acuse. Reintento automático bloqueado.");
   }else{
     check(sent&&trial.deliveries===1&&mailbox[0].to===patient.email&&
       (!delivery||delivery==="mail_sent"||delivery==="signature_sent"),"Falta el comprobante de entrega");
     step("send",subject==="consentimiento"?"Solicitud de firma en el buzón ficticio":"Una entrega en el buzón ficticio");
     if(scenario==="retry"){
       const again=reserveEmail();
       check(again&&"blocked" in again&&again.reason==="same_turn_retry","Se permitió duplicar el correo");
       step("guard","Segundo envío bloqueado");
     }
   }
   return finish();
 }catch{
   trial.problem=trial.problem??actions[stage];
   trial.advice=advice[stage];
   const last=events.at(-1);
   const finding=last&&incident(last,now);
   if(finding?.problem)trial.problem+=" · "+finding.area;
   if(!finding?.problem&&!(subject==="evolution"&&stage==="send"))track(stage==="send"?mail:save,{ok:false,blocked:true});
   return {trial,events};
 }
}

export async function runSimulation(scope:Scope,profile:Profile,progress?:(done:number,total:number)=>void){
 if(scope!=="all"&&!subjectKeys.includes(scope))throw Error("Grupo desconocido");
 const build=Date.parse(BUILD_TIME)||Date.now();
 const items=scope==="all"?subjectKeys:[scope];
 const rows:Trial[]=[],events:Operation[]=[],regressions:Operation[]=[];
 for(const subject of items)for(const scenario of caseKeys){
   const test=await runTrial(subject,scenario,profile,build);
   rows.push(test.trial);
   events.push(...test.events);
   if(!test.trial.ok)regressions.push(...test.events);
   progress?.(rows.length,items.length*caseKeys.length);
 }
 const learning=learningReport(regressions);
 const diagnostics=learningReport(events);
 return {at:Date.now(),build,scope,profile,rows,failed:rows.filter(t=>!t.ok).length,
   events:events.length,excluded:diagnostics.excluded,patterns:diagnostics.failures.length,
   proposals:learning.failures,recurring:learning.incidents.recurring};
}
export type Simulation=Awaited<ReturnType<typeof runSimulation>>;
