import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {setWatching,watching,watchReport} from "@/app/niza-sideband-watch-db";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

// Mismo alcance que la conexión: desarrollador titular en su espacio personal.
async function account(){
  const user=await getChatGPTUser();
  return user&&spaceRoleOf(user)==="titular"&&personalIdOf(user)===user.userId&&
    isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS)?personalIdOf(user):null;
}
export async function GET(){
  const owner=await account();
  if(!owner)return json({error:"Acceso no permitido."},403);
  try{
    if(!env.DB)return json({error:"No disponible."},503);
    const [on,report]=await Promise.all([watching(env.DB,owner),watchReport(env.DB)]);
    return json({on,report});
  }catch{return json({error:"No disponible."},503);}
}
export async function POST(request:Request){
  const owner=await account();
  if(!owner||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
  const body=await request.json().catch(()=>null) as {on?:unknown}|null;
  if(typeof body?.on!=="boolean")return json({error:"Solicitud inválida."},400);
  try{
    if(!env.DB)return json({error:"No disponible."},503);
    return json({on:await setWatching(env.DB,owner,body.on)});
  }catch{return json({error:"No disponible."},503);}
}
