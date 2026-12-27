import {expressionMetrics} from "../lib/dictation/expression-store.ts";
import {learningReport,releaseVerdict} from "../lib/niza-learning.ts";
import {modes,platforms,retention,type Operation} from "../lib/niza-operations.ts";
import {detailTool,parseDetailArgs,readDiagnosticDetail} from "./niza-diagnostic-detail.ts";
import {developerEmails} from "../lib/developer-dashboard.ts";
import {resolveOwnerWithRegistration,type OwnerConfig} from "./access-owners.ts";

type Release={
  build:number;sha:string;previous:number|null;measured:number;verdict:string;
  evaluated:number;adverse:number;mean_ms:number|null;
};
async function history(db:D1Database,now:number){
  const {results}=await db.prepare(`SELECT build,sha,previous,measured,verdict,evaluated,adverse,mean_ms
    FROM niza_release_metrics WHERE measured BETWEEN ? AND ? ORDER BY build DESC LIMIT 100`)
    .bind(now-retention,now).all<Release>();
  return results.filter(r=>/^[0-9a-f]{40}$/.test(r.sha)&&
    ["insufficient","candidate","regression","unchanged"].includes(r.verdict));
}
async function sample(db:D1Database,now:number,current?:Release){
  const where=current?" AND build IN (?,?)":"";
  const rows=await db.prepare(`SELECT id,flow,at_ms AS at,build,platform,browser,mode,tool,result,signal,
    ms,requested,confirmed,checked,points FROM niza_operations WHERE at_ms BETWEEN ? AND ? AND build>0`+where+
    " ORDER BY at_ms DESC,id LIMIT 2001").bind(now-retention,now,...(current?[current.build,current.previous]:[])).all<Record<string,unknown>>();
  const events=rows.results.slice(0,2000).map(row=>{
    try{return {...row,points:JSON.parse(String(row.points))} as Operation;}
    catch{return null;}
  });
  return learningReport(events,rows.results.length>2000,now,current?[current.build,current.previous]:undefined);
}
// Conteo independiente de la referencia elegible y del límite de la muestra.
async function activity(db:D1Database,now:number){
  type Row=Pick<Operation,"mode"|"platform"|"build">&{connections:number;reviews:number;operations:number;lastHour:number};
  const {results}=await db.prepare(`SELECT platform,mode,build,
    SUM(CASE WHEN result='voice_connected' THEN 1 ELSE 0 END) AS connections,
    SUM(CASE WHEN tool='intent_review' AND result!='voice_connected' THEN 1 ELSE 0 END) AS reviews,
    SUM(CASE WHEN tool NOT IN ('intent_review','audio_route_check') THEN 1 ELSE 0 END) AS operations,
    CAST(MAX(at_ms)/3600000 AS INTEGER)*3600000 AS lastHour
    FROM niza_operations WHERE at_ms BETWEEN ? AND ? AND build IN (SELECT build FROM niza_release_metrics WHERE measured BETWEEN ? AND ?)
    GROUP BY platform,mode,build ORDER BY lastHour DESC,build DESC LIMIT 101`)
    .bind(now-86400000,now,now-retention,now).all<Row>();
  const rows=results.filter(r=>Object.hasOwn(platforms,r.platform)&&Object.hasOwn(modes,r.mode)&&
    [r.build,r.connections,r.reviews,r.operations,r.lastHour].every(n=>Number.isSafeInteger(n)&&n>=0));
  return {rows:rows.slice(0,100),truncated:results.length>100};
}
export async function readLearning(db:D1Database,now=Date.now()){
  const releases=await history(db,now);
  const report=await sample(db,now,releases[0]);
  const linked=releases.some(r=>r.build===releases[0]?.previous)&&releases[0].measured>=now-1800000;
  return {...report,deviceActivity:await activity(db,now),releases,verdict:linked?releaseVerdict(report):"insufficient"};
}

async function snapshot(db:D1Database,row:Release,now:number){
  const report=await sample(db,now,row);
  let evaluated=0,adverse=0,total=0;
  for(const {after:m} of report.comparisons){
    const n=m.met+m.verified+m.negative;
    evaluated+=n;adverse+=m.negative;total+=n*(m.meanMs??0);
  }
  const verdict=releaseVerdict(report);
  const eligible=verdict==="candidate"||row.previous===null&&!report.truncated&&!report.excluded&&
    report.comparisons.some(c=>c.after.flows>=10);
  await db.prepare(`UPDATE niza_release_metrics SET measured=?,verdict=?,evaluated=?,adverse=?,mean_ms=?,eligible=?
    WHERE build=? AND sha=? AND measured<=?`).bind(now,verdict,evaluated,adverse,
    evaluated?Math.round(total/evaluated):null,eligible?1:0,row.build,row.sha,now).run();
}

// Solo se aceptan versiones del Worker desplegado, nunca un SHA del navegador.
export async function measureRelease(db:D1Database,build:number,sha:string,now=Date.now()){
  if(!Number.isSafeInteger(build)||build<=0||build>now||!/^[0-9a-f]{40}$/.test(sha))return;
  const latest=await db.prepare("SELECT build,measured,sha,previous FROM niza_release_metrics ORDER BY build DESC LIMIT 1").first<Release>();
  if(latest&&(latest.build>build||latest.build===build&&(latest.sha!==sha||latest.measured>now-900000)))return;
  if(!latest||latest.build!==build){
    // Cerrar la versión previa antes de elegir referencia. Una regresión no puede sustituirla.
    if(latest)await snapshot(db,latest,now);
    await db.prepare(`INSERT OR IGNORE INTO niza_release_metrics(build,sha,previous)
      VALUES(?,?,(SELECT MAX(build) FROM niza_release_metrics WHERE build<? AND measured>=? AND eligible=1))`)
      .bind(build,sha,build,now-retention).run();
  }
  const row=await db.prepare("SELECT build,measured,sha,previous FROM niza_release_metrics ORDER BY build DESC LIMIT 1").first<Release>();
  if(!row||row.build!==build||row.sha!==sha)return;
  await snapshot(db,row,now);
  await db.prepare("DELETE FROM niza_release_metrics WHERE measured<? AND build<>?").bind(now-retention,build).run();
}

const tool={name:"read_niza_diagnostics",description:"Incluye actividad por plataforma de las últimas 24 horas y compara señales técnicas agregadas de la versión activa y su referencia técnica. Incluye indicadores agregados de revisión de dictados de 30 días. Sin fichas, texto libre ni identificadores de recorrido.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
type Config=OwnerConfig&{DB?:D1Database;BUCKET?:R2Bucket;DEVELOPER_EMAILS?:string;NIZA_INCIDENT_SECRET?:string;SESSION_SECRET?:string;GOOGLE_DRIVE_CLIENT_SECRET?:string};
export async function diagnosticMcp(request:Request,env:Config,ownerId:string,detail=false){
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
    capabilities:{tools:{listChanged:false}},serverInfo:{name:"niza-diagnostics",version:"1.1.0"}});
  if(method==="ping")return reply({});
  if(method==="tools/list")return reply({tools:detail?[tool,detailTool]:[tool]});
  if(method!=="tools/call")return error(-32601,"Método no disponible.");
  if(params?.name===detailTool.name){
    // El permiso de agregados no se amplía de forma retroactiva al renovar el token.
    if(!detail)return error(-32601,"Método no disponible. Autoriza el permiso técnico detallado.");
    const args=parseDetailArgs(params.arguments===undefined?{}:params.arguments);
    if(!args)return error(-32602,"Filtros técnicos inválidos.");
    try{const report=await readDiagnosticDetail(env.DB!,env.BUCKET,args,Date.now(),{ownerId,secret:env.NIZA_INCIDENT_SECRET||env.SESSION_SECRET||env.GOOGLE_DRIVE_CLIENT_SECRET});
      return reply({content:[{type:"text",text:JSON.stringify(report)}],structuredContent:report});
    }catch{return error(-32603,"Diagnóstico detallado no disponible.");}
  }
  if(params?.name!==tool.name)return error(-32601,"Método no disponible.");
  const args=params.arguments===undefined?{}:params.arguments;
  if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length)return error(-32602,"No admite parámetros.");
  try{
    const [technical,expression]=await Promise.all([
      readLearning(env.DB!),
      expressionMetrics(env.DB!,ownerId).catch(()=>({status:"unavailable"})),
    ]);
    const report={...technical,expression};
    return reply({content:[{type:"text",text:JSON.stringify(report)}],structuredContent:report});
  }catch{return error(-32603,"Diagnóstico no disponible.");}
}

