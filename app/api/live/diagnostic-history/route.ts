import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {parseDiagnosticIncident,INCIDENT_RETENTION_DAYS} from "@/lib/live-diagnostic-history";
import {addDiagnosticIncident,listDiagnosticIncidents,listDiagnosticPatterns} from "@/app/niza-history-db";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
/** Lectura global exclusiva para desarrolladores autenticados. */
export async function GET(){
 const user=await getChatGPTUser();
 if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS))return json({error:"Acceso no permitido."},403);
 try{const [history,patterns]=await Promise.all([listDiagnosticIncidents(),listDiagnosticPatterns()]);return json({...history,patterns,retentionDays:INCIDENT_RETENTION_DAYS});}catch{return json({error:"Historial no disponible."},503);}
}
/** Cualquier usuario autorizado a usar Niza puede aportar un contador cerrado, pero no consultar el historial. */
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||!managesSpace(user)||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return json({error:"Formato inválido."},415);
 // Limita el cuerpo antes de parsearlo, incluso sin Content-Length.
 const reader=request.body?.getReader();if(!reader)return json({error:"Solicitud inválida."},400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512){await reader.cancel();return json({error:"Solicitud demasiado grande."},413);}chunks.push(value);}}catch{return json({error:"Solicitud inválida."},400);}
 let raw:unknown;try{const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:"Solicitud inválida."},400);}
 const incident=parseDiagnosticIncident(raw);if(!incident)return json({error:"Código de incidencia inválido."},400);
 try{await addDiagnosticIncident(incident);return json({recorded:true});}catch{return json({recorded:false},503);}
}
