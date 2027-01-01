import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace,spaceRoleOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {validEngineEvent} from "@/lib/niza-engine-health";
import {recordEngine,engineReport} from "@/app/niza-engine-health-db";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

export async function POST(request:Request){
  const user=await getChatGPTUser();
  if(!user||!["titular","admin","dentista"].includes(spaceRoleOf(user))||
     request.headers.get("origin")!==new URL(request.url).origin)return json({recorded:false},403);
  if(Number(request.headers.get("content-length"))>1024)return json({recorded:false},413);
  const sample:unknown=await request.json().catch(()=>null);
  if(!validEngineEvent(sample))return json({recorded:false},400);
  try{
    if(!env.DB)return json({recorded:false},503);
    await recordEngine(env.DB,sample);
    return json({recorded:true});
  }catch{return json({recorded:false},503);}
}

export async function GET(){
  const user=await getChatGPTUser();
  if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS))
    return json({error:"Acceso no permitido."},403);
  try{
    if(!env.DB)return json({error:"Diagnóstico no disponible."},503);
    return json(await engineReport(env.DB));
  }catch{return json({error:"Diagnóstico temporalmente no disponible."},503);}
}
