import {tools,areas} from "../lib/niza-operations.ts";
import {executionPolicy,InterruptedEffects,TurnEffects} from "../lib/niza-execution.ts";
import {closeDispatch,dispatchPlan} from "../lib/niza-dispatch.ts";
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
