import {runTrial,subjects,type Subject,type Scenario} from "./niza-simulation.ts";
import {simulationScope} from "./niza-simulation-link.ts";
import {causalFinding,validCausalTimeline} from "./niza-causal-trace.ts";
import {isTool,type Operation} from "./niza-operations.ts";
import {LiveInputTurns} from "./live-transcript-turn.ts";
import {sameReviewAnswer} from "./niza-review-acceptance.ts";
import {lateVoiceAffirmation,voiceWithdrawal} from "./live-voice-confirm.ts";

export const actions={save:"Guardar",decline:"No guardar",send:"Enviar por correo"};
export type Goal=keyof typeof actions;
export const maxBytes=8*48000;
export const goal=(v:unknown):v is Goal=>typeof v==="string"&&Object.hasOwn(actions,v);
export const subject=(v:unknown):v is Subject=>typeof v==="string"&&Object.hasOwn(subjects,v);
export const pcmOK=(a:Uint8Array)=>a.length>=12000&&a.length<=maxBytes&&a.length%2===0;
export const states={limit:"Límite de IA alcanzado",ok:"Coincide con la orden",wrong:"Interpretación distinta",ambiguous:"Sin decisión única",connection:"Conexión no disponible",provider:"Sesión rechazada o interrumpida",timeout:"Sin respuesta a tiempo",failed:"Falló el recorrido",model:"Modelo inesperado",blocked:"Orden retirada o contradictoria",expired:"Muestra vencida o retirada"};
export type Verdict={state:keyof typeof states;heard?:Goal;seconds?:number;writes?:number;deliveries?:number;closed?:boolean};
export function pcm16(input:Float32Array,rate:number){
 const size=Math.min(maxBytes/2,Math.floor(input.length*24000/rate));
 const bytes=new Uint8Array(size*2),view=new DataView(bytes.buffer);
 for(let i=0;i<size;i++){
  const at=i*rate/24000,j=Math.floor(at),x=input[j]+(at-j)*((input[j+1]??input[j])-input[j]);
  view.setInt16(i*2,Math.round(Math.max(-1,Math.min(1,x))*32767),true);
 }
 return bytes;
}
export async function applyDecision(kind:Subject,expected:Goal,heard:Goal,words:string,profile:Pick<Operation,"platform"|"browser">):Promise<Verdict>{
 if(expected!==heard)return {state:"wrong",heard};
 if(heard!=="decline"&&voiceWithdrawal(heard==="send"?"document_email":"document_save","effect",words))return {state:"blocked",heard};
 const {trial}=await runTrial(kind,heard==="decline"?"decline":"complete",profile,undefined,heard==="save");
 return {state:trial.ok?"ok":"failed",heard,writes:trial.writes,deliveries:trial.deliveries};
}

// Reproducción de la secuencia técnica con palabras de laboratorio. Nunca inferir lo que se dijo.
export async function replayIncident(row:Pick<Operation,"tool"|"result"|"points"|"signal"|"platform"|"browser">){
 if(!isTool(row.tool)||!Array.isArray(row.points))return null;
 const key=simulationScope(row.tool,row.points.find(p=>subject(p.stage))?.stage);
 if(!key||key==="all")return null;
 const finding=causalFinding(row);
 const timeline=finding.timeline;
 const stages=row.points.map(p=>p.stage);
 const confirmation=["confirmation_mismatch","confirmation_late","confirmation_incomplete","review_final_missing","review_reply_not_affirmative"].includes(row.signal);
 const scenario:Scenario|undefined=row.signal==="patient_mismatch"||stages.includes("patient_mismatch")?"identity":
  row.signal==="readback"||row.result==="mismatch"?"mismatch":row.signal==="recipient"||row.signal==="recipient_changed"?"recipient":
  row.signal==="receipt"||row.result==="mail_unknown"?"uncertain":row.signal==="conflict"?"revision":
  row.signal==="same_turn_retry"||row.signal==="duplicate"?"retry":finding.reason==="safety_stop"?"decline":undefined;
 const sample=timeline&&validCausalTimeline(timeline)?timeline.events:[];
 const channel=new LiveInputTurns();
 let before=false,called=false,split=false,delay:number|undefined;
 for(const [event,ms] of sample){
  if(event==="call_received"){
    called=true;channel.read({type:"response.output_item.done",item:{type:"function_call"}},ms);continue;
  }
  if(event==="speech_start")channel.read({type:"input_audio_buffer.speech_started"},ms);
  if(event==="output_start")channel.read({type:"session.output_transcript.delta",delta:"…",start_ms:800,end_ms:900},ms);
  if(event==="partial"){
    if(!called){channel.read({type:"session.input_transcript.delta",delta:"Sí, guár",start_ms:100,end_ms:330},ms);before=true;}
    else if(before&&delay===undefined){
      split=channel.read({type:"session.input_transcript.delta",delta:"dala",start_ms:330,end_ms:600},ms)?.begin===true;
      delay=ms;
    }
  }
  if(event==="final")channel.read({type:"session.input_transcript.done",transcript:"Sí, guárdala"},ms);
 }
 const turn=delay!==undefined&&timeline?.dropped===0&&(row.signal==="stale_turn"||stages.includes("stale_turn"));
 if(confirmation&&!scenario&&!turn){
   // Contraste controlado, sin reconstruir las palabras originales.
   const agrees=lateVoiceAffirmation(row.tool,"Sí")&&!lateVoiceAffirmation(row.tool,"No")&&
     !lateVoiceAffirmation(row.tool,"Guárd")&&sameReviewAnswer("Guárd","Guárdala.")&&!sameReviewAnswer("Guárdala","No la guardes");
   const yes=await runTrial(key,"complete",row,undefined,!row.tool.includes("email"));
   const no=await runTrial(key,"decline",row);
   return {key,reason:finding.reason,scenario:"confirmation",status:agrees&&yes.trial.ok&&no.trial.ok&&!no.trial.writes&&!no.trial.deliveries?"passed" as const:"failed" as const};
 }
 if(!scenario&&!turn)return {key,reason:finding.reason,status:"insufficient" as const};
 const {trial}=await runTrial(key,scenario??"complete",row,undefined,turn&&!row.tool.includes("email"));
 return {key,reason:finding.reason,scenario:scenario??"continuity",delay,status:!trial.ok?"failed" as const:turn&&split?"split" as const:"passed" as const};
}
