import {active,runTask,type Actor} from "./niza-task-server.ts";
import {safeId} from "../lib/niza-sideband.ts";
import {liveTaskId} from "../lib/niza-task.ts";
import type {ReturnWire} from "./niza-task-return.ts";

type Data=Record<string,unknown>;
const record=(value:unknown):Data=>value&&typeof value==="object"&&!Array.isArray(value)?value as Data:{};
type Control={scope:Actor;db:D1Database;run:(request:Request)=>Promise<Response>;
  authorize:()=>Promise<boolean>;origin:string;now?:()=>number};

// Único ejecutor autónomo de la vista previa. Las órdenes de escritura no
// tienen entrada aquí. Solo acepta eventos de la conexión de OpenAI y vuelve
// a consultar identidad, rol y espacio antes de tocar la agenda.
export function observePreview(up:ReturnWire,session:string,deps:Control){
  const seen=new Set<string>();
  let current="",generation=0,stopped=false;
  let pending:{id:string;call:string;args:Data}|undefined;
  const close=()=>{stopped=true;generation++;pending=undefined;};
  const listen=async(raw:unknown)=>{
    if(stopped||typeof raw!=="string"||raw.length>262144)return;
    const envelope=record(JSON.parse(raw));
    if(envelope.session_id&&envelope.session_id!==session)return;
    if(envelope.type==="session.closed"){close();return;}
    if(envelope.type==="session.input_transcript.delta"||envelope.type==="input_audio_buffer.speech_started"){
      generation++;pending=undefined;return;
    }
    const e=envelope.type==="response.event"?record(envelope.event):envelope;
    if(!["response.created","response.output_item.done","response.done","response.completed","response.cancelled","response.failed","response.incomplete"].includes(String(e.type)))return;
    const event=e.event_id??envelope.event_id;
    if(safeId(event)){
      if(seen.has(event))return;
      if(seen.size>=512)seen.delete(seen.keys().next().value!);
      seen.add(event);
    }
    const res=record(e.response),item=record(e.item);
    if(e.type==="response.created"){
      generation++;current=safeId(res.id)?res.id:"";pending=undefined;return;
    }
    if(e.type==="response.output_item.done"){
      const id=e.response_id??envelope.response_id??current;
      if(item.type!=="function_call"||!safeId(id)||id!==current)return;
      if(item.name!=="preview_agenda_block"||!safeId(item.call_id)){pending=undefined;return;}
      const args=record(JSON.parse(String(item.arguments)));
      if(typeof args.day==="string")pending={id,call:item.call_id,args};
      return;
    }
    if(!pending||res.id!==pending.id)return;
    const {args,call}=pending,turn=generation;
    pending=undefined;
    if(!(e.type==="response.done"&&res.status==="completed"||e.type==="response.completed"&&(!res.status||res.status==="completed")))return;
    const relevant=()=>!stopped&&generation===turn;
    const id=await liveTaskId(session,call);
    if(!await deps.authorize()||!relevant())return;
    const req=new Request(deps.origin+"/api/live/action",{method:"POST",headers:{origin:deps.origin,
      "content-type":"application/json","x-niza-task":id,"x-niza-session":session,"x-niza-call":call},
      body:JSON.stringify({name:"preview_agenda_block",args,approved:false})});
    await runTask(req,{...deps,preview:{ready:relevant,send(value){
      if(!relevant())return false;
      // La vista previa normalizada y su token bastan. Sin nombres de
      // pacientes afectados, sin dar una orden de bloqueo por confirmada.
      const output=JSON.stringify(value.ready===true?{ready:true,normalized:value.normalized,
        previewToken:value.previewToken,affectedCount:value.affectedCount,googleCheck:value.googleCheck,
        note:"Solo se consultó el impacto. Las citas se conservan. No se ha bloqueado."}:
        {ready:false,error:typeof value.error==="string"?value.error:"No se pudo comprobar el bloqueo."});
      up.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:call,output}}));
      up.send(JSON.stringify({type:"response.create",event_id:"speakdent_preview_"+crypto.randomUUID()}));
      return true;
    }}});
  };
  return {close,listen};
}
export function openPreview(req:Request,key:string,deps:Control){
  if(!key||!deps.db||req.method!=="GET"||req.headers.get("upgrade")?.toLowerCase()!=="websocket"||
    req.headers.get("origin")!==deps.origin||!["titular","admin","dentista"].includes(deps.scope.role))
    return new Response(null,{status:403});
  const pair=new WebSocketPair(),browser=pair[1];
  let started=false,closed=false,up:ReturnWire|undefined,control:ReturnType<typeof observePreview>|undefined;
  const stop=()=>{
    if(closed)return;
    closed=true;control?.close();
    try{browser.close();}catch{/* ya cerrado */}
    try{up?.close();}catch{/* ya cerrado */}
  };
  browser.addEventListener("close",stop);browser.addEventListener("error",stop);
  // El navegador únicamente entrega el ID de su sesión una vez. Nunca
  // puede inyectar una llamada, argumentos o un resultado.
  browser.addEventListener("message",async({data})=>{
    if(started||!safeId(data))return stop();
    started=true;
    try{
      if(!await active(deps.db,deps.scope,data,Date.now())||closed)return stop();
      const r=await fetch("https://api.openai.com/v1/live/sessions/"+encodeURIComponent(data)+"/attach",
        {headers:{Authorization:"Bearer "+key,Upgrade:"websocket"},signal:AbortSignal.timeout(5000)});
      if(r.status!==101||!r.webSocket)return stop();
      up=r.webSocket as unknown as ReturnWire;
      if(closed){up.accept();up.close();return;}
      const monitor=observePreview(up,data,deps);control=monitor;
      up.addEventListener("close",stop);up.addEventListener("error",stop);
      up.addEventListener("message",async e=>{try{await monitor.listen(e.data);}catch{stop();}});
      up.accept();browser.send("ready");
    }catch{stop();}
  });
  browser.accept();
  return new Response(null,{status:101,webSocket:pair[0]} as ResponseInit);
}
