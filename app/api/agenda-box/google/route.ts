import { getChatGPTUser, managesSpace, SPACE_ADMIN_ONLY } from "@/app/chatgpt-auth";
import { configureBlockCalendar, listBlockCalendarTargets, syncBlockCalendar } from "@/app/agenda-block-google";
import { listCalendarChoices, listCalendarConnections } from "@/app/drive-oauth";
import { listProfessionals } from "@/app/professionals-db";
import { ownerSeedOf } from "@/app/professional-owner";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(){
 const user=await getChatGPTUser();
 if(!user?.userId)return json({error:"Inicia sesión."},401);
 if(!managesSpace(user))return json({error:SPACE_ADMIN_ONLY},403);
 try{
  const [targets,calendars,accounts,professionals]=await Promise.all([listBlockCalendarTargets(user.userId),listCalendarChoices(user.userId),listCalendarConnections(user.userId),ownerSeedOf(user).then(seed=>listProfessionals(user.userId,seed))]);
  return json({targets,calendars:calendars.filter(c=>c.enabled&&accounts.some(a=>a.id===c.account&&a.canWrite)),professionals:professionals.map(({id,name,active})=>({id,name,active}))});
 }catch{return json({error:"No se pudo consultar la configuración de bloqueos."},503);}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId)return json({error:"Inicia sesión."},401);
 if(!managesSpace(user))return json({error:SPACE_ADMIN_ONLY},403);
 if(request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Origen no permitido."},403);
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
 if(!body||typeof body.accountId!=="string"||typeof body.calendarId!=="string"||body.accountId.length>300||body.calendarId.length>300)return json({error:"Selecciona un calendario válido."},400);
 try{
  if(body.action==="configure"&&body.confirmed===true&&(body.professionalId===null||typeof body.professionalId==="number"))return json(await configureBlockCalendar(user.userId,body.accountId,body.calendarId,body.professionalId));
  if(body.action==="sync"&&body.confirmed===true&&typeof body.from==="string"&&typeof body.to==="string")return json(await syncBlockCalendar(user.userId,body.accountId,body.calendarId,body.from,body.to));
  return json({error:"Confirma el destino y la acción."},400);
 }catch(cause){return json({error:cause instanceof Error?cause.message:"No se pudo completar la operación."},409);}
}
