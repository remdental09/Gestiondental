import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace,personalIdOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {budgetPdfDigest} from "@/lib/budget-document-proof";
import {guideJson,serveGuides} from "@/app/niza-guides-store";

export const runtime="edge";
export const dynamic="force-dynamic";

async function handle(request:Request){
  try{
    const user=await getChatGPTUser();
    if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS))
      return guideJson({error:"Acceso no permitido."},403);
    if(!env.BUCKET)return guideJson({error:"Guías temporalmente no disponibles."},503);
    // Mismo ámbito que /api/live/operations?simulation=access, nunca elegido por el cliente.
    const scope=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([user.userId,personalIdOf(user)])));
    return await serveGuides(request,env.BUCKET,scope);
  }catch{return guideJson({error:"Guías temporalmente no disponibles."},503);}
}

export async function GET(request:Request){return handle(request);}
export async function POST(request:Request){
  if(request.headers.get("origin")!==new URL(request.url).origin)
    return guideJson({error:"Acceso no permitido."},403);
  return handle(request);
}
