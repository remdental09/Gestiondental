import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {closeGuard,heartbeatLive,reportEfficiency,type GuardDb} from "@/app/live-guard";
import {readLiveCredit} from "@/app/live-credit-db";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||!["titular","admin","dentista"].includes(spaceRoleOf(user)))return json({error:"Acceso no permitido."},403);
 if(request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Origen no permitido."},403);
 if(!request.headers.get("content-type")?.toLowerCase().includes("application/json"))return json({error:"Se requiere JSON."},415);
 const raw=await request.text();
 if(raw.length>2048)return json({error:"Solicitud demasiado grande."},413);
 let input:Record<string,unknown>;
 try{input=JSON.parse(raw);if(!input||typeof input!=="object")throw Error();}catch{return json({error:"JSON inválido."},400);}
 const id=typeof input.sessionId==="string"?input.sessionId:"";
 if(!/^[A-Za-z0-9_-]{1,160}$/.test(id))return json({error:"Sesión inválida."},400);
 const db=(env as unknown as {DB?:GuardDb}).DB;
 const key=env.OPENAI_API_KEY?.trim();
 if(!db||!key)return json({error:"Control de voz no disponible."},503);
 try{
  if(input.action==="heartbeat"){
   const owner=personalIdOf(user);
   const active=await heartbeatLive(db,owner,id,input.metrics);
   if(active&&(await readLiveCredit(owner)).remainingSeconds<=0){await closeGuard(db,owner,id,key,"credit_exhausted");return json({active:false,creditExhausted:true},409);}
   if(!active){await closeGuard(db,owner,id,key,"server_timeout");return json({active:false},409);}
   return json({active:true});
  }
  if(input.action==="close"){
   await reportEfficiency(db,personalIdOf(user),id,input.metrics).catch(()=>undefined);
   const closed=await closeGuard(db,personalIdOf(user),id,key,"client_close");
   if(closed)return json({closed});
   const settled=await db.prepare("SELECT token FROM niza_allocation_sessions WHERE owner_id=? AND session_id=? AND state='settled'").bind(personalIdOf(user),id).first();
   return json({closed:false,reservationReleased:Boolean(settled)},409);
  }
  return json({error:"Acción inválida."},400);
 }catch{return json({error:"No se pudo verificar la sesión."},503);}
}
