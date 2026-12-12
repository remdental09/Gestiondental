import { env } from "cloudflare:workers";
import { getChatGPTUser, managesSpace } from "@/app/chatgpt-auth";
import { clinicalFunctions } from "@/lib/live-clinical";
import { catalogDiagnostics, diagnosticView, type DiagnosticRow } from "@/lib/live-diagnostics";
import { LiveOrchestrator } from "@/lib/live-orchestrator";
import { isDeveloperEmail } from "@/lib/developer-dashboard";
import { pharmacologyDiagnosticRows } from "@/app/pharmacology-diagnostics";
import { pharmaCatalogRow } from "@/lib/pharmacology-diagnostics";

export const runtime="edge";
export const dynamic="force-dynamic";
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
/** No sesiones de voz, consultas de pacientes, escrituras ni llamadas a IA. */
export async function POST(request:Request) {
  const user=await getChatGPTUser();
  if(!user||!managesSpace(user)||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
  const wantsDeveloper=new URL(request.url).searchParams.get("view")==="developer";
  const allowedDeveloper=isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS);
  if(wantsDeveloper&&!allowedDeveloper)return json({error:"Acceso no permitido."},403);
  const developer=wantsDeveloper&&allowedDeveloper;
  const rows:DiagnosticRow[]=[];
  const probe=async(id:string,label:string,run:()=>Promise<boolean>,ok:string,failed:string)=>{
    const start=Date.now();
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const pass=await Promise.race([run(),new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),4000);})]);
      rows.push({id,label,status:pass?"ok":"error",detail:pass?ok:failed,ms:Date.now()-start});
    }catch{rows.push({id,label,status:"error",detail:failed,ms:Date.now()-start});}
    finally{if(timer!==undefined)clearTimeout(timer);}
  };
  const config=env as unknown as {OPENAI_API_KEY?:string;NIZA_VISUAL_ANALYSIS?:string;NIZA_VISUAL_MODEL?:string;NIZA_VADEMECUM?:string};
  const vademecumEnabled=config.NIZA_VADEMECUM?.trim()==="1";
  rows.push({id:"live",label:"GPT Live",status:config.OPENAI_API_KEY?.trim()?"warning":"error",detail:config.OPENAI_API_KEY?.trim()?"Clave configurada; falta comprobar una conversación real.":"Falta clave del servicio."});
  rows.push({id:"vision",label:"IA visual",status:config.NIZA_VISUAL_ANALYSIS==="1"&&config.NIZA_VISUAL_MODEL?.trim()&&config.OPENAI_API_KEY?.trim()?"warning":"untested",detail:config.NIZA_VISUAL_ANALYSIS==="1"?"Requiere validación del modelo y prueba con foto ficticia.":"Desactivada por configuración. Recuperar archivos no implica interpretarlos."});
  rows.push({id:"calendar",label:"Google Calendar",status:"untested",detail:"Requiere comprobar sincronización de una cita de prueba; no se crea ni modifica ninguna cita."});
  await Promise.all([
    pharmacologyDiagnosticRows().then(result=>{rows.push(...result);}),
    probe("db","Base de datos D1",async()=>Boolean(env.DB&&await env.DB.prepare("SELECT 1 AS ok").first()),"Consulta de lectura respondida.","No respondió la consulta de lectura."),
    probe("r2","Almacenamiento R2",async()=>{if(!env.BUCKET)return false;await env.BUCKET.head("__niza_diagnostic_probe__");return true;},"Almacenamiento respondió a HEAD de una clave de prueba.","No respondió el almacenamiento."),
    probe("orchestrator","Orquestador central",async()=>{const q=new LiveOrchestrator();const epoch=q.beginSession();let sequence="";await Promise.all([q.enqueue(epoch,()=>true,async()=>{sequence+="A";}),q.enqueue(epoch,()=>true,async()=>{sequence+="B";})]);q.endSession();await q.enqueue(epoch,()=>true,async()=>{sequence+="C";});return sequence==="AB";},"Cola sintética ordenada; tarea obsoleta descartada.","Falló la prueba sintética de orden o descarte."),
  ]);
  const start=Date.now();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const catalog=await Promise.race([clinicalFunctions(user.userId,{vademecum:vademecumEnabled}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("timeout")),4000);})]);
    rows.push({id:"catalog",label:"Catálogo de herramientas",status:"ok",detail:"Catálogo interno consultado.",ms:Date.now()-start});
    rows.push(...catalogDiagnostics(catalog.map(x=>x.name)));
    rows.push(pharmaCatalogRow(vademecumEnabled,catalog.map(x=>x.name)));
  }catch{
    rows.push({id:"catalog",label:"Catálogo de herramientas",status:"error",detail:"No se pudo consultar el catálogo interno.",ms:Date.now()-start});
    rows.push(vademecumEnabled?{id:"pharma_catalog",label:"Herramientas farmacológicas de voz",status:"error",detail:"No se pudo consultar el catálogo."}:pharmaCatalogRow(false,[]));
  }finally{if(timer!==undefined)clearTimeout(timer);}
  return json({checkedAt:new Date().toISOString(),...diagnosticView(rows,developer)});
}
