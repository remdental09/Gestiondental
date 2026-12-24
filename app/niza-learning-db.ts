import {learningReport} from "../lib/niza-learning.ts";
import {retention,type Operation} from "../lib/niza-operations.ts";
import {developerEmails} from "../lib/developer-dashboard.ts";
import {resolveOwnerWithRegistration,type OwnerConfig} from "./access-owners.ts";

export async function readLearning(db:D1Database,now=Date.now()){
  const rows=await db.prepare(`SELECT id,flow,at_ms AS at,build,platform,browser,mode,tool,result,signal,
    ms,requested,confirmed,checked,points FROM niza_operations WHERE at_ms BETWEEN ? AND ? AND build>0
    ORDER BY at_ms DESC,id LIMIT 2001`).bind(now-retention,now).all<Record<string,unknown>>();
  const events=rows.results.slice(0,2000).map(row=>{
    try{return {...row,points:JSON.parse(String(row.points))} as Operation;}
    catch{return null;}
  });
  return learningReport(events,rows.results.length>2000,now);
}

const tool={name:"read_niza_diagnostics",description:"Compara señales técnicas agregadas de las dos últimas compilaciones observadas. Sin fichas, texto libre ni identificadores de recorrido.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
type Config=OwnerConfig&{DB?:D1Database;DEVELOPER_EMAILS?:string};
export async function diagnosticMcp(request:Request,env:Config,ownerId:string){
  const headers={"Cache-Control":"private, no-store"};
  let developer=false;
  for(const email of developerEmails(env.DEVELOPER_EMAILS)){
    const match=await resolveOwnerWithRegistration(email,env);
    if(match.ok&&match.owner.ownerId===ownerId)developer=true;
  }
  if(!developer||!ownerId)return new Response(null,{status:403,headers});
  if(request.method!=="POST")return new Response(null,{status:405,headers});
  const raw=await request.text();
  if(raw.length>8192)return new Response(null,{status:413,headers});
  let rpc;
  try{rpc=JSON.parse(raw);}catch{return new Response(null,{status:400,headers});}
  if(rpc?.jsonrpc!=="2.0")return new Response(null,{status:400,headers});
  const {id,method,params}=rpc;
  if(method==="notifications/initialized"&&id===undefined)return new Response(null,{status:202,headers});
  if(typeof id!=="number"&&typeof id!=="string")return new Response(null,{status:400,headers});
  const reply=(result:unknown)=>Response.json({jsonrpc:"2.0",id,result},{headers});
  const error=(code:number,message:string)=>Response.json({jsonrpc:"2.0",id,error:{code,message}},{headers});
  if(method==="initialize")return reply({protocolVersion:["2025-03-26","2025-06-18","2025-11-25"].includes(params?.protocolVersion)?params.protocolVersion:"2025-06-18",
    capabilities:{tools:{listChanged:false}},serverInfo:{name:"niza-diagnostics",version:"1.0.0"}});
  if(method==="ping")return reply({});
  if(method==="tools/list")return reply({tools:[tool]});
  if(method!=="tools/call"||params?.name!==tool.name)return error(-32601,"Método no disponible.");
  const args=params.arguments===undefined?{}:params.arguments;
  if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length)return error(-32602,"No admite parámetros.");
  try{
    const report=await readLearning(env.DB!);
    return reply({content:[{type:"text",text:JSON.stringify(report)}],structuredContent:report});
  }catch{return error(-32603,"Diagnóstico no disponible.");}
}
