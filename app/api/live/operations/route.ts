import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf,managesSpace,spaceRoleOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {budgetPdfDigest} from "@/lib/budget-document-proof";
import {actor,tagIncidents} from "@/app/niza-real-incidents";
import {readImpact} from "@/app/niza-impact-db";
import {readLearning} from "@/app/niza-learning-db";
import {parseBatch} from "@/lib/niza-operation-input";
import {readFilters} from "@/lib/niza-operation-report";
import {recordOperations,operationReport,flowHistory} from "@/app/niza-operations-db";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

export async function POST(request:Request){
  const user=await getChatGPTUser();
  if(!user||!["titular","admin","dentista"].includes(spaceRoleOf(user))||
     request.headers.get("origin")!==new URL(request.url).origin)return json({recorded:false},403);
  const batch=await parseBatch(request);
  if(!batch)return json({recorded:false},400);
  try{
    if(!env.DB)return json({recorded:false},503);
    const receipts=await recordOperations(env.DB,batch);
    try{
      const scopes=request.headers.get("x-niza-sources")?.split(",");
      if(env.BUCKET&&scopes?.length===batch.length){
        const scope=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([user.userId,personalIdOf(user)])));
        const source=actor(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS);
        await tagIncidents(env.BUCKET,batch.filter((_,i)=>scopes[i]===scope),receipts,source);
      }
    }catch{/* La pérdida de atribución no invalida el acuse de D1. */}
    return json({recorded:true,receipts});
  }catch{return json({recorded:false},503);}
}

export async function GET(request:Request){
  const user=await getChatGPTUser();
  if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS))
    return json({error:"Acceso no permitido."},403);
  const params=new URL(request.url).searchParams;
  if(params.get("simulation")==="access"){
    const demoScope=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([user.userId,personalIdOf(user)])));
    return json({authorized:true,demoScope});
  }
  try{
    if(!env.DB)return json({error:"Diagnóstico no disponible."},503);
    if(params.get("learning")==="1")return json(await readLearning(env.DB));
    const flow=params.get("flow");
    if(flow!==null){
      if(!/^[0-9a-f-]{36}$/.test(flow))return json({error:"Recorrido inválido."},400);
      return json(await flowHistory(env.DB,flow));
    }
    const impact=params.get("impact")==="1";
    if(impact)params.delete("impact");
    const filter=readFilters(params);
    if(!filter)return json({error:"Filtro inválido."},400);
    if(impact)return json(await readImpact(env.DB,filter));
    return json(await operationReport(env.DB,filter));
  }catch{return json({error:"Diagnóstico temporalmente no disponible."},503);}
}
