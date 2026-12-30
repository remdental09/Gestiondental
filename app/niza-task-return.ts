import {reasonHint} from "../lib/niza-dia-agenda.ts";
import {safeId} from "../lib/niza-sideband.ts";

// La sesión web conserva el audio. El Worker entrega únicamente un comprobante
// ya verificado. El audio reflejado y la conversación no salen de este socket.
type Data=Record<string,unknown>;
const obj=(v:unknown):Data=>v&&typeof v==="object"&&!Array.isArray(v)?v as Data:{};
export type ReturnWire={accept():void;send(s:string):void;close():void;
  addEventListener(type:string,cb:(e:{data?:unknown})=>void):void};
export function observeCall(socket:ReturnWire,session:string,call:string,name:string,target:Data){
  let active=true,response="",complete=false;
  const seen=new Set<string>();
  function close(){
    active=false;
    try{socket.close();}catch{/* cierre remoto */}
  }
  socket.addEventListener("close",()=>{active=false;});
  socket.addEventListener("error",()=>{active=false;});
  socket.addEventListener("message",({data})=>{
    if(!active||typeof data!=="string"||data.length>262144)return;
    try{
      const envelope=obj(JSON.parse(data));
      if(envelope.session_id&&envelope.session_id!==session)return;
      const e=envelope.type==="response.event"?obj(envelope.event):envelope;
      const key=e.event_id??envelope.event_id;
      if(safeId(key)){
        if(seen.has(key))return;
        if(seen.size>=512)return close();
        seen.add(key);
      }
      const item=obj(e.item),res=obj(e.response);
      if(e.type==="session.closed"||e.type==="error")return close();
      if(e.type==="response.output_item.done"&&item.type==="function_call"&&item.call_id===call){
        const id=e.response_id??envelope.response_id;
        if(item.name!==name||!safeId(id)||response&&response!==id)return close();
        const args=obj(JSON.parse(String(item.arguments)));
        for(const field of ["patientId","blockId","day","occurrenceDay","revision","appointmentId","agendaRef","time","removeScope"]){
          if(args[field]!==undefined&&args[field]!==target[field])return close();
        }
        response=id;
      }else if(response){
        if(e.type==="response.created"||e.type==="session.input_transcript.delta"||
          e.type==="input_audio_buffer.speech_started"||e.type==="response.output_item.done"&&item.type==="function_call")return close();
        if(res.id===response&&["response.done","response.completed","response.incomplete","response.cancelled","response.canceled"].includes(String(e.type))){
          if(res.status!=="completed"&&!(e.type==="response.completed"&&!res.status))return close();
          complete=true;
        }
      }
    }catch{close();}
  });
  socket.accept();
  return {
    close,ready:()=>active&&complete,
    send(value:Data){
      if(!active||!complete)return false;
      // Antes de enviar se ha adjudicado en D1 el único derecho de entrega.
      active=false;
      const output=JSON.stringify({saved:true,verified:true,
        ...(value.removed===true?{removed:true}:{}),...(value.created===true?{created:true}:{}),
        ...(value.optionalReasonQuestion?{optionalReasonQuestion:"¿Quiere agregar un motivo?"}:{}),
        message:"La operación se completó y se verificó en SpeakDent. No la repitas."+(value.optionalReasonQuestion?reasonHint:"")});
      socket.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:call,output}}));
      socket.send(JSON.stringify({type:"response.create",event_id:"speakdent_task_"+crypto.randomUUID()}));
      return true;
    }
  };
}
export type CallReturn=ReturnType<typeof observeCall>;
export async function attachReturn(apiKey:string,session:string,call:string,name:string,target:Data):Promise<CallReturn|undefined>{
  const result=await fetch("https://api.openai.com/v1/live/sessions/"+encodeURIComponent(session)+"/attach",
    {headers:{Authorization:"Bearer "+apiKey,Upgrade:"websocket"},signal:AbortSignal.timeout(2200)});
  const socket=(result as unknown as {webSocket?:ReturnWire}).webSocket;
  if(result.status===101&&socket)return observeCall(socket,session,call,name,target);
}
