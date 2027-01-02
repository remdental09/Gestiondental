import {normalizeLiveUsage,type LiveUsageSeconds} from "./live-usage.ts";
export type LiveTerminal={usage:LiveUsageSeconds;reason:string};
type SidebandSocket={
 accept():void;send(text:string):void;close(code?:number,reason?:string):void;
 addEventListener(type:string,listener:(event:{data?:unknown})=>void):void;
};
export const LIVE_SIDEBAND_CLOSE_MS=8000;
const reasons=new Set(["close_requested","expired","content","remote_hangup","connection_lost"]);
export function terminalLiveEvent(raw:unknown,sessionId:string):LiveTerminal|null{
 if(typeof raw!=="string")return null;
 try{
  const e=JSON.parse(raw);
  if(e?.type!=="session.closed"||e?.session?.id!==sessionId||!reasons.has(e.reason)||typeof e.usage?.seconds!=="number")return null;
  const usage=normalizeLiveUsage(e.usage);
  return usage?{usage,reason:e.reason}:null;
 }catch{return null;}
}
/** Attach to existing WebRTC session; never create a new session or send audio.
 * Only a matching terminal event confirms finalization; HTTP errors/transport close do not.
 */
export async function closeLiveSideband(id:string,key:string,fetcher:typeof fetch=fetch,timeoutMs=LIVE_SIDEBAND_CLOSE_MS):Promise<LiveTerminal|null>{
 if(!id||!key)return null;
 let response:Response;
 // Tras el upgrade solo el plazo de espera del evento terminal puede
 // finalizar el canal. Un enlace lento no consume la ventana del acuse.
 const opening=new AbortController(),timerOpen=setTimeout(()=>opening.abort(),timeoutMs);
 try{
  response=await fetcher("https://api.openai.com/v1/live/sessions/"+encodeURIComponent(id)+"/attach",{
   headers:{Authorization:"Bearer "+key,Upgrade:"websocket"},signal:opening.signal
  });
 }catch{return null;}finally{clearTimeout(timerOpen)}
 const socket=(response as unknown as {webSocket?:SidebandSocket}).webSocket;
 if(response.status!==101||!socket)return null;
 return new Promise(resolve=>{
  let done=false;
  const finish=(result:LiveTerminal|null)=>{
   if(done)return;
   done=true;clearTimeout(timer);
   try{socket.close(1000,"done");}catch{/* transport already closed */}
   resolve(result);
  };
  const timer=setTimeout(()=>finish(null),timeoutMs);
  socket.addEventListener("message",e=>{const terminal=terminalLiveEvent(e.data,id);if(terminal)finish(terminal);});
  socket.addEventListener("close",()=>finish(null));
  socket.addEventListener("error",()=>finish(null));
  try{socket.accept();if(!done)socket.send(JSON.stringify({type:"session.close",event_id:"speakdent_server_close"}));}
  catch{finish(null);}
 });
}
