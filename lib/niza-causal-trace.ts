import {isLiveVoiceModel,type LiveVoiceModelId} from "./live-models.ts";
// Solo códigos técnicos cerrados. Los eventos del proveedor son observaciones del canal,
// no prueba de que una frase pertenezca a una persona ni a un call_id determinado.
export const causalLabels={
 speech_start:"Canal: inicio de voz",speech_stop:"Canal: fin de voz",partial:"Canal: fragmento de entrada",
 final:"Canal: transcripción final admitida",final_rejected:"Canal: final recibido pero descartado por el correlador",final_empty:"Canal: final sin palabras",rejected_event:"Canal: evento no aceptado por el correlador",
 output_start:"Canal: salida de Niza",output_end:"Canal: terminó la salida",provider_response:"Live: respuesta iniciada",
 provider_error:"Live: error de respuesta",backup_requested:"Respaldo: solicitado",backup_completed:"Respaldo: completado",
 backup_overlap:"Respaldo: solape observado",backup_overlap_preserved:"Respaldo: segmento cerrado conservado pese al solape",
 backup_overlap_discarded:"Respaldo: segmento descartado por solape",backup_lost:"Respaldo: no obtenido",call_received:"Coordinador: llamada recibida",
 call_final:"Entrada al recibir la llamada: final",call_partial:"Entrada al recibir la llamada: sin final",
 queue_enter:"Coordinador: comienza ejecución en cola",wait_start:"Coordinador: inicia espera por transcripción de respaldo",
 wait_end:"Coordinador: termina espera por respaldo",gate_final:"Entrada al validar: final",
 gate_partial:"Entrada al validar: sin final",gate_fresh:"Entrada al validar: voz nueva sin resolver",
 gate_pass:"Coordinador: sin veto previo",gate_block:"Coordinador: veto previo activo",
 duplicate:"Coordinador: reserva duplicada o no vigente",dispatch:"Coordinador: pasa al ejecutor",
 native_confirmation:"Confirmación emitida por el coordinador",result:"Ejecutor: resultado recibido",
 interrupted:"Coordinador: operación interrumpida"
} as const;
export type CausalStage=keyof typeof causalLabels;
export type CausalEvent=readonly [CausalStage,number];
export type CausalModel=LiveVoiceModelId|"chat"|"unknown";
export const causalModel=(value:unknown):CausalModel=>isLiveVoiceModel(value)||value==="chat"?value:"unknown";
export type CausalTimeline={events:CausalEvent[];dropped:number;model?:CausalModel};
const maxEvents=24;
const own=(o:object,k:unknown)=>typeof k==="string"&&Object.hasOwn(o,k);
export function validCausalTimeline(raw:unknown):raw is CausalTimeline{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const v=raw as CausalTimeline;
 return (Object.keys(v).length===2||Object.keys(v).length===3&&Object.hasOwn(v,"model")&&(isLiveVoiceModel(v.model)||v.model==="chat"||v.model==="unknown"))&&Object.hasOwn(v,"events")&&Object.hasOwn(v,"dropped")&&
  Number.isSafeInteger(v.dropped)&&v.dropped>=0&&v.dropped<=100000&&Array.isArray(v.events)&&v.events.length<=maxEvents&&
  v.events.every((e,i)=>Array.isArray(e)&&e.length===2&&own(causalLabels,e[0])&&Number.isSafeInteger(e[1])&&
    e[1]>=-15000&&e[1]<=3600000&&(i===0||e[1]>=v.events[i-1][1]));
}
const offset=(n:number)=>Math.max(-15000,Math.min(3600000,Math.round(n)));
export class CausalJournal{
 private events:CausalEvent[]=[];
 private dropped=0;
 private start:number;
 private model:CausalModel;
 constructor(start:number,model:CausalModel="unknown"){this.start=start;this.model=causalModel(model);}
 add(stage:CausalStage,at:number){
  if(!own(causalLabels,stage)||!Number.isFinite(at)||at<this.start-15000)return;
  const ms=offset(at-this.start);
  const last=this.events.at(-1);
  // Los deltas sucesivos no son nuevas órdenes. Conservar el primero de cada tramo.
  if(last?.[0]===stage&&["partial","output_start"].includes(stage))return;
  if(last&&ms<last[1])return;
  this.events.push([stage,ms]);
  if(this.events.length>maxEvents){this.events.splice(8,1);this.dropped=Math.min(100000,this.dropped+1);}
 }
 snapshot():CausalTimeline{return {events:this.events.slice(),dropped:this.dropped,model:this.model};}
}
export function channelCausalStage(message:Record<string,unknown>):CausalStage|undefined{
 const inner=message.type==="response.event"?message.event:message;
 if(!inner||typeof inner!=="object")return;
 const type=(inner as Record<string,unknown>).type;
 if(typeof type!=="string")return;
 if(type==="input_audio_buffer.speech_started")return "speech_start";
 if(type==="input_audio_buffer.speech_stopped")return "speech_stop";
 if(/^(session\.input_transcript|conversation\.item\.input_audio_transcription)\.delta$/.test(type))return "partial";
 if(/^(session\.input_transcript|conversation\.item\.input_audio_transcription)\.(done|completed)$/.test(type))return "final";
 if(type==="response.created")return "provider_response";
 if(["error","response.failed","response.incomplete"].includes(type))return "provider_error";
 if(type==="output_audio_buffer.started"||/^(session\.output_transcript|response\.output_audio_transcript)\.delta$/.test(type))return "output_start";
 if(type==="output_audio_buffer.stopped"||/^(session\.output_transcript|response\.output_audio_transcript)\.(done|completed)$/.test(type))return "output_end";
}
type Point={stage:string;code:string;ms:number;timeline?:CausalTimeline};
type Input={result:string;signal:string;points:readonly Point[]};
export const causalReasons={
 final_missing:"La validación rechazó la operación porque faltaba el final de la respuesta.",
 reply_invalid:"La validación rechazó la respuesta o su vínculo con la propuesta.",
 context_changed:"El coordinador rechazó la vigencia del turno, ficha o propuesta.",
 safety_stop:"Una orden de detener o una pausa impidió actuar.",
 engine_rejected:"El motor no confirmó su configuración o disponibilidad.",
 duplicate:"La reserva rechazó una repetición o una orden no vigente.",
 readback:"La relectura no acreditó el resultado.",
 transport:"La traza acredita un fallo de comunicación o respuesta HTTP.",
 guard:"Una condición específica de la operación rechazó continuar.",
 overlap_missing:"Se observó solape y falta de final; no se ha demostrado que el solape causara la ausencia.",
 unknown:"La evidencia no identifica la condición causal.",
 verified:"El resultado se verificó."
} as const;
// Rutas de investigación fijas, no parches automáticos ni conclusiones sobre el proveedor.
export const causalInvestigations:Record<keyof typeof causalReasons,{component:string;next:string}>={
 final_missing:{component:"Coordinador · confirmación de voz",next:"Reproducir el orden de llegada llamada/final con el mismo permiso. Medir la dependencia exacta; no añadir una espera ni quitar autorización sin prueba de negativa y destino."},
 reply_invalid:{component:"Coordinador · propuesta y respuesta",next:"Contrastar permiso, turno y propuesta ficticios. Probar respuesta negativa, pregunta ajena y permiso vencido."},
 context_changed:{component:"Coordinador · vigencia de contexto",next:"Probar cambio de ficha o formulario durante la cola y antes de escribir; conservar el destino original sin repetir."},
 safety_stop:{component:"Coordinador · pausa o negativa",next:"Comprobar que la negativa realmente se conserva. Un veto solicitado no es una regresión."},
 engine_rejected:{component:"Live · actualización de herramientas",next:"Reproducir confirmación de catálogo, demora y rechazo; verificar disponibilidad antes de cambiar configuración."},
 duplicate:{component:"Coordinador · reserva de operación",next:"Ensayar doble llamada y acuse perdido; comprobar el resultado existente antes de repetir."},
 readback:{component:"Ejecutor · verificación",next:"Simular escritura aplicada con relectura tardía, ausente o contradictoria; no repetir la escritura."},
 transport:{component:"Transporte o servicio",next:"Simular el estado HTTP observado y pérdida de acuse; separar rechazo explícito del resultado incierto."},
 guard:{component:"Ejecutor · condición registrada",next:"Ir a la condición registrada; probar su motivo y una ruta equivalente exitosa antes de modificarla."},
 overlap_missing:{component:"Canal de audio y coordinador",next:"Probar audio aislado, solape antes y después del cierre y final tardío. No atribuirlo al eco sin evidencia."},
 unknown:{component:"Sin atribución",next:"Instrumentar el punto que falta, no cambiar permisos ni proponer un parche causal sin evidencia."},
 verified:{component:"Ejecutor · resultado verificado",next:"Conservar como referencia técnica; no es una reproducción del incidente."}
};
export type CausalReason=keyof typeof causalReasons;
export const dependencyLabels={
 call_before_final:"La llamada precedió a un final admitido del canal.",
 final_rejected:"Se recibió un final que el correlador descartó.",
 backup_discarded:"Se descartó un tramo por solape de audio.",
 backup_preserved:"El tramo cerrado se conservó pese al solape.",
 veto_after_acceptance:"Posible control redundante o cambio posterior: hubo aceptación y después un veto. Revisar vigencia; no retirar controles automáticamente.",
 multiple_guards:"Se registraron varios controles con rechazo. Revisar si dependen de la misma condición.",
 verified_without_final:"La llamada se verificó con el estado de entrada aún parcial en la validación."
} as const;
export type CausalDependency=keyof typeof dependencyLabels;
export function causalDependencies(row:Input,timeline:CausalTimeline):CausalDependency[]{
 const out:CausalDependency[]=[];
 const stages=timeline.events.map(([stage])=>stage);
 const call=stages.indexOf("call_received"),final=stages.indexOf("final",call+1);
 if(call>=0&&final>call&&stages.includes("call_partial"))out.push("call_before_final");
 if(stages.includes("final_rejected"))out.push("final_rejected");
 if(stages.includes("backup_overlap_discarded"))out.push("backup_discarded");
 if(stages.includes("backup_overlap_preserved"))out.push("backup_preserved");
 const accepted=row.points.findIndex(p=>p.code==="ok"&&["confirmation_direct","order_confirmed","review_gate_late","review_gate_order"].includes(p.stage));
 const rejected=row.points.filter(p=>p.code==="blocked"&&/^(?:review_gate_|confirmation_incomplete|confirmation_mismatch|causal_final_required|review_commit_check)/.test(p.stage));
 if(accepted>=0&&rejected.some(p=>row.points.indexOf(p)>accepted))out.push("veto_after_acceptance");
 if(new Set(rejected.map(p=>p.stage)).size>1)out.push("multiple_guards");
 if(row.result==="verified"&&stages.includes("gate_partial"))out.push("verified_without_final");
 return out;
}
export function causalFinding(row:Input):{reason:CausalReason;certainty:"observed"|"hypothesis"|"insufficient";stage?:string;timeline?:CausalTimeline;dependencies:CausalDependency[]}{
 const timeline=row.points.find(p=>p.stage==="causal_trace"&&validCausalTimeline(p.timeline))?.timeline;
 const out=(reason:CausalReason,certainty:"observed"|"hypothesis"|"insufficient",stage?:string)=>({reason,certainty,stage,timeline,dependencies:timeline?causalDependencies(row,timeline):[]});
 const has=(s:string)=>timeline?.events.some(e=>e[0]===s);
 const bad=row.points.filter(p=>["blocked","failed","timeout","network_or_exception","http_4xx","http_5xx","http_other"].includes(p.code));
 const pick=(predicate:(p:Point)=>boolean)=>bad.find(predicate);
 if(row.result==="verified")return out("verified","observed");
 let p=pick(p=>["review_final_missing","causal_final_required"].includes(p.stage));
 if(p)return out("final_missing","observed",p.stage);
 p=pick(p=>["human_stop","record_stop","screen_pause","record_pause","review_declined","order_declined"].includes(p.stage));
 if(p)return out("safety_stop","observed",p.stage);
 p=pick(p=>/^(?:review_(?:scope_changed|provider_stale|turn_stale|turn_current|screen_target|patient_mismatch|revision_mismatch|commit_turn|read_patient)|patient_mismatch|context_change|turn_sequence|response_origin|handoff_revision|record_changed|record_edit|record_scope|stale_turn)$/.test(p.stage));
 if(p)return out("context_changed","observed",p.stage);
 p=pick(p=>p.stage==="same_turn_retry");
 if(p)return out("duplicate","observed",p.stage);
 p=pick(p=>/^engine_(?:timeout|size|incomplete|rejected|transport|missing)$/.test(p.stage));
 if(p)return out("engine_rejected","observed",p.stage);
 p=pick(p=>["post_read","review_commit_uncertain","review_read_failed","record_verify","record_verify_tab"].includes(p.stage));
 if(p||row.result==="mismatch")return out("readback","observed",p?.stage);
 p=pick(p=>p.stage==="http"||p.code.startsWith("http_"));
 if(p)return out("transport","observed",p.stage);
 p=pick(p=>/^review_(?:reply_|turn_(?:same|after|before)|confirmation_|permission_|offer_|order_binding|empty_reply|fresh_input|tool_mismatch|args_mismatch|id_|revision_|patient_missing)/.test(p.stage)||p.stage==="confirmation_mismatch");
 if(p)return out("reply_invalid","observed",p.stage);
 if((has("backup_overlap")||has("backup_overlap_discarded"))&&has("gate_partial")&&bad.some(p=>p.stage==="confirmation_incomplete"))
  return out("overlap_missing","hypothesis","confirmation_incomplete");
 p=pick(p=>!["queue","input","context","motor","result","task_gate","confirmation_incomplete","review_gate_late","review_gate_order","review_gate_recovered","review_commit_check"].includes(p.stage));
 if(p)return out("guard","observed",p.stage);
 return out("unknown","insufficient");
}
// Un escenario de laboratorio es una secuencia técnica, no una conversación ni una orden ejecutable.
export function causalReplay(timeline:CausalTimeline){
 const received=timeline.events.find(e=>e[0]==="call_received")?.[1];
 const final=timeline.events.find(e=>e[0]==="final"&&(received===undefined||e[1]>=received))?.[1];
 const gate=timeline.events.find(e=>e[0]==="gate_block"||e[0]==="gate_pass")?.[1];
 return {status:received===undefined||gate===undefined||timeline.dropped?"insufficient":"technical_only",
   finalAfterCallMs:received!==undefined&&final!==undefined?final-received:null,
   gateAfterCallMs:received!==undefined&&gate!==undefined?gate-received:null,
   events:timeline.events,negativeControls:["late_negative","scope_change","duplicate","patient_mismatch"],reproduced:false,mayRepeatClinicalAction:false};
}
