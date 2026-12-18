import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {parseUsage} from "@/lib/visit-usage";
import {incidentDay,incidentCutoff} from "@/lib/live-diagnostic-history";
const ddl=`CREATE TABLE IF NOT EXISTS visit_usage_daily (
 day TEXT NOT NULL, source TEXT NOT NULL, task TEXT NOT NULL, result TEXT NOT NULL,
 seconds INTEGER NOT NULL, previous TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(day,source,task,result,seconds,previous)
);`;
let initialized=false,cleanedDay='';
async function storage(){
 const db=env.DB;
 if(!db)throw Error("Sin almacenamiento");
 if(!initialized){await db.prepare(ddl).run();initialized=true;}
 return db;
}
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
/** Lectura global exclusiva para desarrolladores autenticados. */
export async function GET(){
 const user=await getChatGPTUser();
 if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS))return json({error:"Acceso no permitido."},403);
 try{
  const db=await storage();
  const data=await db.prepare("SELECT source,task,result,seconds,previous,SUM(total) AS total FROM visit_usage_daily WHERE day>=? GROUP BY source,task,result,seconds,previous ORDER BY total DESC").bind(incidentCutoff(incidentDay(),30)).all();
  return json({days:30,counts:data.results});
 }catch{return json({error:"Métricas no disponibles."},503)}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return json({error:"Formato inválido."},415);
 // Limita el cuerpo antes de parsearlo, incluso sin Content-Length.
 const reader=request.body?.getReader();if(!reader)return json({error:"Solicitud inválida."},400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512){await reader.cancel();return json({error:"Solicitud demasiado grande."},413);}chunks.push(value);}}catch{return json({error:"Solicitud inválida."},400);}
 let raw:unknown;try{const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:"Solicitud inválida."},400);}
 const event=parseUsage(raw);
 if(!event)return json({recorded:false},400);
 try{
 const db=await storage(),day=incidentDay();
 await db.prepare("INSERT INTO visit_usage_daily(day,source,task,result,seconds,previous) VALUES(?,?,?,?,?,?) ON CONFLICT(day,source,task,result,seconds,previous) DO UPDATE SET total=MIN(total+1,1000000)").bind(day,event.source,event.task,event.result,event.seconds,event.previous).run();
 if(cleanedDay!==day){
  await db.prepare("DELETE FROM visit_usage_daily WHERE day<?").bind(incidentCutoff(day,30)).run();
  cleanedDay=day;
 }
 return json({recorded:true});
 }catch{return json({recorded:false},503)}
}
