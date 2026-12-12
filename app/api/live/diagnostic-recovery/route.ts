import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {clinicalFunctions} from "@/lib/live-clinical";
import {LiveOrchestrator} from "@/lib/live-orchestrator";
import {catalogDiagnostics} from "@/lib/live-diagnostics";
import {parseRecoveryRequest,supervisedRecovery,type RecoveryAction} from "@/lib/live-recovery";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function bounded(probe:()=>Promise<boolean>){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([probe(),new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),4000);})]);}
 finally{if(timer!==undefined)clearTimeout(timer);}
}
/** Solo desarrolladores autorizados. No hay dispatcher de herramientas clínicas ni comandos arbitrarios. */
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS)||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return json({error:"Formato inválido."},415);
 const reader=request.body?.getReader();if(!reader)return json({error:"Solicitud inválida."},400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256){await reader.cancel();return json({error:"Solicitud demasiado grande."},413);}chunks.push(value);}}catch{return json({error:"Solicitud inválida."},400);}
 let raw:unknown;
 try{const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:"Solicitud inválida."},400);}
 const action=parseRecoveryRequest(raw);if(!action)return json({error:"Acción no autorizada o sin confirmación."},400);
 const probes:Record<RecoveryAction,()=>Promise<boolean>>={
  recheck_db:async()=>Boolean(env.DB&&await env.DB.prepare("SELECT 1 AS ok").first()),
  recheck_storage:async()=>{if(!env.BUCKET)return false;await env.BUCKET.head("__niza_diagnostic_probe__");return true;},
  refresh_catalog:async()=>{const catalog=await clinicalFunctions(user.userId);return catalogDiagnostics(catalog.map(x=>x.name)).every(row=>row.status==="ok");},
  recheck_queue:async()=>{const q=new LiveOrchestrator();const epoch=q.beginSession();let sequence="";await Promise.all([q.enqueue(epoch,()=>true,async()=>{sequence+="A";}),q.enqueue(epoch,()=>true,async()=>{sequence+="B";})]);q.endSession();await q.enqueue(epoch,()=>true,async()=>{sequence+="C";});return sequence==="AB";}
 };
 const receipt=await supervisedRecovery(action,()=>bounded(probes[action]));
 return json({receipt,clinicalChanges:false});
}
