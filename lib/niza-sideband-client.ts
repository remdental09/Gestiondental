import {pilotKey,pilotMode,safeId,verifiedProof,type SideStage} from "./niza-sideband.ts";

type Signal=(stage:SideStage,flow?:string)=>void;
type Pair={local?:string;remote?:boolean;reported?:boolean;timer?:ReturnType<typeof setTimeout>};

// Una sola vía para el comprobante. Un envío aceptado por WebRTC nunca se reenvía,
// aunque falte el evento siguiente. El servidor no recibe el texto del resultado.
export function startSideband(id:string,current:()=>boolean,signal:Signal,hands=false,account=false,control=false){
  const mode=pilotMode()==="recover"?"recover":account?"observe":control?"operate":"off";
  if(mode==="off"||!safeId(id))return;
  const pairs=new Map<string,Pair>();
  const attempted=new Set<string>();
  let socket:WebSocket|undefined,ready=false,stopped=false,failures=0;
  let retry:ReturnType<typeof setTimeout>|undefined;
  let pending:{call:string;valid:()=>boolean;timer:ReturnType<typeof setTimeout>}|undefined;
  // Lo normal se anota una vez por sesión: repetirlo en cada llamada tapaba los registros del Centro.
  const routine=new Set<SideStage>();
  const report=(stage:SideStage,call?:string)=>{
    if(mode==="operate")return;
    if(stage==="side_call"||stage==="side_primary"){
      if(routine.has(stage))return;
      routine.add(stage);
    }
    try{signal(stage,call?pairs.get(call)?.local:undefined);}catch{/* Diagnóstico opcional. */}
  };
  // El plazo limita el inicio de pruebas. Una sesión en curso se observa hasta su cierre.
  const stored=()=>{try{return localStorage.getItem(pilotKey);}catch{return null;}};
  const selection=stored();
  const valid=()=>{
    try{return !stopped&&current()&&selection===stored();}
    catch{return false;}
  };
  const finish=(stage:SideStage)=>{
    if(!pending)return;
    clearTimeout(pending.timer);
    report(stage,pending.call);
    pending=undefined;
  };
  function close(){
    if(stopped)return;
    stopped=true;
    clearInterval(watch);clearTimeout(retry);
    window.removeEventListener("storage",check);
    window.removeEventListener(pilotKey,close);
    window.removeEventListener("pagehide",close);
    finish("side_uncertain");
    for(const p of pairs.values())clearTimeout(p.timer);
    pairs.clear();
    try{socket?.close();}catch{/* Ya cerrado. */}
  }
  function check(){if(!valid())close();}
  function pair(call:string,flow?:string){
    if(!safeId(call)||stopped)return;
    let entry=pairs.get(call);
    if(!entry){
      if(pairs.size>=256){
        const first=pairs.keys().next().value!;
        clearTimeout(pairs.get(first)?.timer);pairs.delete(first);
      }
      entry={};
      pairs.set(call,entry);
      entry.timer=setTimeout(()=>{if(valid())report("side_missing",call);},3000);
    }
    if(flow)entry.local=flow;else entry.remote=true;
    if(entry.remote&&entry.local&&!entry.reported){
      entry.reported=true;clearTimeout(entry.timer);report("side_call",call);
    }
  }
  function connect(){
    if(!valid())return close();
    let ws:WebSocket;
    try{ws=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+(control?"/api/live/task-control":"/api/live/sideband"));}
    catch{report("side_lost");close();return;}
    socket=ws;
    const deadline=setTimeout(()=>{if(!ready)ws.close();},8000);
    ws.onopen=()=>{
      if(!valid()||ws!==socket)return ws.close();
      ws.send(JSON.stringify({id,mode,hands}));
    };
    ws.onmessage=e=>{
      if(ws!==socket)return;
      if(!valid())return close();
      try {
        const {type,call}=JSON.parse(e.data);
        if(type==="ready"){clearTimeout(deadline);ready=true;report("side_connected");}
        else if(type==="call")pair(call);
        else if(type==="partial")report("side_partial");
        else if(type==="final")report("side_final");
        else if(type==="error")report("side_error");
        else if(type==="ended")close();
        else if(pending&&call===pending.call){
          if(type==="checked"){
            if(!pending.valid())return finish("side_uncertain");
            ws.send(JSON.stringify({commit:call}));
          }else if(type==="sent")report("side_sent",call);
          else if(type==="response")finish("side_response");
          else if(type==="uncertain")finish("side_uncertain");
        }
      }catch{/* Nunca interpretar mensajes como órdenes. */}
    };
    ws.onclose=()=>{
      clearTimeout(deadline);
      if(stopped||socket!==ws)return;
      ready=false;finish("side_uncertain");report("side_lost");
      if(!valid()||++failures>4)return close();
      retry=setTimeout(connect,250*2**failures);
    };
  }
  const watch=setInterval(check,1000);
  window.addEventListener("storage",check);
  // Cada elección en este navegador corta la conexión, aunque el almacenamiento esté bloqueado.
  window.addEventListener(pilotKey,close);
  window.addEventListener("pagehide",close);
  connect();
  return {
    close,
    operational:()=>control&&valid()&&ready,
    recovering:()=>valid()&&ready&&mode==="recover",
    received:(call:string,flow:string)=>{if(mode!=="operate")pair(call,flow);},
    result(call:string,kind:string,patient:unknown,output:string,sent:boolean,stillCurrent:()=>boolean){
      if(mode==="operate"||!valid()||!safeId(call)||attempted.has(call))return;
      attempted.add(call);
      const proof=verifiedProof(call,kind,patient,output);
      if(proof)report("side_verified",call);
      report(sent?"side_primary":"side_unavailable",call);
      if(sent||!proof||mode!=="recover")return;
      try{
        if(pending||!ready||socket?.readyState!==1||!stillCurrent())return report("side_uncertain",call);
        pending={call,valid:stillCurrent,timer:setTimeout(()=>finish("side_uncertain"),7000)};
        socket.send(JSON.stringify({proof}));
      }catch{finish("side_uncertain");}
    }
  };
}
