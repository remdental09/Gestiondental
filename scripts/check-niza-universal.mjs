import {tools,areas} from "../lib/niza-operations.ts";
import {executionPolicy,InterruptedEffects,TurnEffects} from "../lib/niza-execution.ts";
import {chatOrder,closeDispatch,dispatchPlan} from "../lib/niza-dispatch.ts";
import {NizaClinicOperations} from "../lib/live-clinic-operations.ts";
import {VoiceConfirmationTurns,writtenProposal,repeatProposal} from "../lib/niza-coordination.ts";
import {mobileVoiceQuestions,takeVoiceConfirmation,voiceActionKey} from "../lib/live-voice-confirm.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {declinesAction,voiceWithdrawal} from "../lib/live-voice-confirm.ts";

// Equivalente en Node y en los tres perfiles web, sin permisos, red ni datos reales.
export function checkUniversalCycle(){
  const must=(ok,note)=>{if(!ok)throw new Error(note)};
  let writes=0,drafts=0,reads=0,observations=0,navigation=0;
  for(const [name,[area]] of Object.entries(tools)){
    must(Object.hasOwn(areas,area),name);
    const args={patientId:7},p=executionPolicy(name,args),plan=dispatchPlan(name,args);
    must(p.tool===name&&p.kind===plan.policy.kind,name+" clasificación");
    if(p.kind==="observation"){observations++;continue;}
    const extra={...args,confirmationId:"otra"};
    const chat=chatOrder(name,extra,false);
    must(chatOrder(name,extra,true)===extra&&extra.confirmationId==="otra",name+" pregunta vigente");
    if(p.kind==="navigation"||p.kind==="read")must(!("confirmationId" in chat)&&chat.patientId===7,name+" ID sobrante");
    else must(chat===extra,name+" conservar validación de permiso");
    if(p.kind==="read"){reads++;must(!plan.resumeNeedsOrder||name.includes("budget"),name+" lectura");continue;}
    if(p.kind==="navigation"){navigation++;continue;}
    if(p.kind==="draft")drafts++;else writes++;
    must(!p.retryRead&&plan.resumeNeedsOrder&&plan.awaitBackup,name+" reanudación");
    must(declinesAction(name,"detente")||voiceWithdrawal(name,p.kind,"detente"),name+" interrupción");
    const r=new ReviewReply();
    r.offered("a",4,"¿Confirmas la propuesta?",name);
    must(!!r.problem("a"),name+" silencio");
    r.hear(5,"Sí");
    must(!r.problem("a"),name+" aceptación");
    const order={name,args},first=new InterruptedEffects(),ledger=new TurnEffects(first);
    const pending=ledger.reserve(1,name,args,7);
    const cross=JSON.parse(closeDispatch('{"patientId":8,"saved":true,"verified":true}',7,pending,order));
    must(cross.uncertain&&!cross.saved,name+" ficha ajena");
    if(p.reservation==="session"){
      must(ledger.reserve(1,name,args,7)?.blocked,name+" repetición");
      const resumed=new TurnEffects(first);
      if(p.kind==="effect")must(resumed.reserve(2,name,args,7)?.blocked,name+" reconexión");
      must(resumed.reserve(2,name,{...args,correction:"B"},7)?.finish,name+" edición explícita");
    }
  }
  return {tools:Object.keys(tools).length,writes,drafts,reads,observations,navigation};
}

// El mismo recorrido de alta con una corrección intermedia en texto y voz.
// El transporte es privado de esta prueba. No se abre la base de la clínica.
export async function checkTariffCycle(){
 const tool="manage_clinic_operations";
 let writes=0;
 for(const mode of ["text","voice"]){
   let turn=1,items=[];
   const active=()=>true;
   const ops=new NizaClinicOperations(async(path,opts)=>{
     if(path!=="/api/aranceles/custom")throw Error("destino no simulado");
     if(opts.method==="GET")return Response.json({items});
     const request=JSON.parse(opts.body);
     if(opts.method!=="POST"||request.items.length!==1||items.length||request.items[0].price!==23000)
       throw Error("lote incorrecto o repetido");
     items=[{id:4,specialty:request.specialty,...request.items[0]}];
     writes++;
     return Response.json({items,created:1,skipped:0,ids:[4]});
   });
   const order={action:"prepare",operation:"tariff_custom_create",fields:{specialty:"operatoria",items:[{name:"Prueba",price:20000}]}};
   const initial=await ops.run(order,active);
   if(!initial.reviewId)throw Error("falta la propuesta");
   const correction={...order,reviewId:initial.reviewId,fields:{items:[{name:"Prueba",price:23000}]}};
   const plan=await ops.run(correction,active);
   if(!plan.reviewId||plan.reviewId===initial.reviewId||!(await ops.run({action:"apply",reviewId:initial.reviewId},active,true)).error)
     throw Error("no sustituyó la propuesta");
   const args={action:"apply",reviewId:plan.reviewId};
   const c=new VoiceConfirmationTurns(mobileVoiceQuestions(()=>turn),()=>turn,()=>1);
   const {confirmationId:id}=c.ask(tool,args,plan.question);
   c.askedFor(id,tool,correction,7);
   const offer={id,name:tool,args,turn,scope:1,patient:7,question:plan.question,origin:voiceActionKey(tool,correction)};
   const context={turn:++turn,scope:1,patient:7,text:"Sí, créala",fresh:false,stale:false,final:true};
   const call=ops.confirmationArgs({...args,operation:order.operation,fields:plan.fields,confirmationId:id});
   const accepted=mode==="text"?writtenProposal(offer,id,context)&&repeatProposal(tool,call,offer):c.matchesRecovered(tool,call,context);
   if(!accepted||!takeVoiceConfirmation(tool,call)||takeVoiceConfirmation(tool,call))throw Error("permiso incorrecto en "+mode);
   const receipt=await ops.run(args,active,true);
   if(receipt.verified!==true||items.length!==1||items[0].price!==23000)throw Error("comprobante incorrecto en "+mode);
 }
 return writes;
}
