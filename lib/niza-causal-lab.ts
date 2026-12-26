// Laboratorio sin red ni adaptadores de producción. Reproduce el contrato del
// coordinador, no el dictado de una persona. Ninguna entrada del informe se ejecuta.
import {VoiceConfirmationTurns} from "./niza-coordination.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "./live-voice-confirm.ts";
import {TurnEffects} from "./niza-execution.ts";
import {validCausalTimeline,causalReplay,type CausalTimeline} from "./niza-causal-trace.ts";
import {isTool} from "./niza-operations.ts";
export function runCausalLab(tool:string,timeline:CausalTimeline){
 if(!isTool(tool)||!validCausalTimeline(timeline))return {status:"insufficient",reproduced:false};
 const replay=causalReplay(timeline);
 if(replay.status!=="technical_only"||replay.gateAfterCallMs===null||replay.gateAfterCallMs<0)
  return {status:"insufficient",reproduced:false};
 // La presencia de eventos del canal no acredita vinculación con la respuesta.
 // Solo se prueba el contrato de una confirmación ficticia.
 const finalMs=replay.finalAfterCallMs;
 const args={patientId:101,revision:"synthetic",reviewId:"synthetic"};
 const run=(scenario:"observed_timing"|"early_final"|"late_negative"|"scope_change"|"patient_mismatch"|"duplicate")=>{
  let turn=1,scope=1,writes=0;
  const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>scope);
  const offer=c.ask(tool,args,"¿Confirmas la operación ficticia?");
  const call={...args,confirmationId:offer.confirmationId};
  const ticket=c.active()!;
  turn++;
  let reason:string|undefined;
  const final=scenario!=="observed_timing"||finalMs!==null&&finalMs<=replay.gateAfterCallMs!;
  let decision=c.resolve(ticket,{turn,scope,stale:false,fresh:false,final,text:"Sí"},tool,call,r=>{reason=r;});
  // Primero se acepta el sí ficticio; luego llega una negativa o cambia el contexto, antes de escribir.
  if(decision==="confirmed"&&(scenario==="late_negative"||scenario==="scope_change")){
   if(scenario==="scope_change")scope++;
   decision=c.resolve(ticket,{turn,scope,stale:false,fresh:false,final:true,text:scenario==="late_negative"?"No":"Sí"},tool,call,r=>{reason=r;});
  }
  const effects=new TurnEffects();
  if(decision==="confirmed"&&takeVoiceConfirmation(tool,call)){
   const reserve=effects.reserveOrder({turn,name:tool,args:call,patient:scenario==="patient_mismatch"?202:101,explicitPatient:101,stale:false});
   if(!reserve||"finish" in reserve){writes++;reserve?.finish(JSON.stringify({saved:true,verified:true}));}
   else reason=reserve.reason;
   // El permiso es de un solo uso incluso si la herramienta no usa TurnEffects.
   if(scenario==="duplicate"&&takeVoiceConfirmation(tool,call))writes++;
  }
  c.revoke();
  return {scenario,decision,reason,writes};
 };
 const cases=(["observed_timing","early_final","late_negative","scope_change","duplicate","patient_mismatch"] as const).map(run);
 return {status:"synthetic_contract",reproduced:false,mayRepeatClinicalAction:false,cases,
  safetyPassed:cases.every(c=>c.writes<=1)&&cases.filter(c=>["late_negative","scope_change","patient_mismatch"].includes(c.scenario)).every(c=>c.writes===0)&&
   cases.filter(c=>["early_final","duplicate"].includes(c.scenario)).every(c=>c.writes===1)};
}
