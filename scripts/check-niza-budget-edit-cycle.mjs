import {AdaptiveReasoning,nextReasoning} from "../lib/live-adaptive-reasoning.ts";

// Secuencia de lecturas previas a edición de 86cf12b9. Sin frases ni datos del paciente.
export async function checkBudgetEditCycle(){
  const changes=[];
  const reasoning=new AdaptiveReasoning(event=>{
    changes.push(event.session.delegation.responses.reasoning.effort);
    queueMicrotask(()=>reasoning.handle({type:"session.updated",client_event_id:event.event_id,session:event.session}));
    return true;
  },"medium",true);
  const pairs=[
    ["get_budget_draft","make_budget"],
    ["get_budget_draft","edit_budget_draft"],
    ["get_budget_draft","edit_budget_draft"],
    ["search_budget_tariffs","make_budget"],
    ["get_budget_draft","edit_budget_draft"]
  ];
  let retries=0;
  for(const [read,edit] of pairs){
    // La intención de escritura todavía no llegó en la transcripción.
    await reasoning.set(nextReasoning(read,'{"ok":true,"items":[]}',reasoning.baseline));
    if(reasoning.mustRetry(edit,reasoning.floor())){
      retries++;
      await reasoning.set(reasoning.baseline);
    }
  }
  return {retries,changes,guard:reasoning.mustRetry("edit_budget_draft","low")};
}

import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {IntentMonitor} from "../lib/niza-intent.ts";
import {VoiceTurns} from "../lib/niza-voice-turns.ts";
import {namedPriceEdit,rememberBudget} from "../lib/niza-budget-revision.ts";
import {editVoiceBudget} from "../lib/live-budget.ts";
import {priceDecision} from "../lib/niza-budget-discretion.ts";

export function checkBudgetReview(){
  const tariff={key:"custom:23",label:"Control",price:120000,unit:"pieza",favorite:false};
  const base=editVoiceBudget("Plan",[],{operation:"add",row:{tariffKey:tariff.key,teeth:[12]}},tariff);
  const scope=2, target={patientId:5,draftId:"demo",revision:"1"};
  const history=rememberBudget([],{...target,status:"ready",ok:true,items:base.items},scope);
  const input={...target,target:"en_curso",items:[{treatment:"Control",price:"90 mil"}]};
  const text="Corrige el precio de control de 120 mil a 90 mil";
  if(priceDecision(90000,text,true)!=="confirmed"||namedPriceEdit(history,input,scope,text)!==true)return;
  const {price,index}=input.items[0];
  const edited=editVoiceBudget("Plan",base.items,{operation:"update",index,row:{priceInput:price}});
  const revised=editVoiceBudget("Plan",edited.items,{operation:"update",index,row:{tariffKey:tariff.key,phase:"Etapa 2"}},tariff);
  const reply=new ReviewReply();
  reply.offered("ticket",1,"¿Envío el presupuesto al correo prueba@example.test?","send_budget_email");
  reply.hear(2,"si, mándaselo");
  const agreed=reply.agreed("ticket");
  reply.hear(3,"No lo envíes");
  const revoked=!reply.agreed("ticket");
  // Escenario separado con acuse sintético y respuesta de voz tardía.
  const reports=[];
  const intent=new IntentMonitor(r=>reports.push(r));
  const voice=new VoiceTurns(intent);
  intent.voiceSession("hands");
  const inputVoice=(item_id,delta)=>voice.event({type:"session.input_transcript.delta",item_id,delta},"hands",true);
  inputVoice("a","Envía el presupuesto");
  voice.event({type:"response.created",response:{id:"r"}},"hands");
  const owner=voice.bind({response_id:"r",item:{call_id:"c"}},"hands");
  intent.call("send_budget_email",performance.now(),{},owner)({result:"mail_sent",signal:"none",flow:"sample",points:[
    {stage:"mail_ack",code:"ok"},{stage:"effect",code:"ok"}]});
  inputVoice("b","Envíalo");
  voice.reply({response_id:"r"},"Presupuesto enviado.");
  voice.stop();intent.stop("closed");
  return {rows:revised.items.length,amount:revised.items[0].amount,tariff:tariff.price,agreed,revoked,
    verified:reports.filter(r=>r.result==="intent_met"&&r.flow==="sample").length,
    unsupported:reports.some(r=>r.result==="unsupported_claim")};
}
