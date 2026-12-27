import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf,managesSpace} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {budgetPdfDigest} from "@/lib/budget-document-proof";
import {incidentVault} from "@/lib/niza-audio-vault";
import {evidenceId,type Entry} from "@/lib/niza-audio-incident";
import {validOperation} from "@/lib/niza-operations";
import {bindings} from "@/app/niza-operations-db";
import {visualDayEnd,imageLimit,validMark,validPair,type Annotation,type SnapshotPair,type Lesson} from "@/lib/niza-visual-evidence";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"}});
const fail=(s:number)=>json({ok:false},s);
const encode=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v));
const decode=(v:Uint8Array)=>JSON.parse(new TextDecoder().decode(v));
async function input(req:Request,max:number){
  if(!req.body||Number(req.headers.get("content-length"))>max)return;
  const reader=req.body.getReader(),data=new Uint8Array(max);
  let n=0;
  for(;;){
    const part=await reader.read();
    if(part.done){try{return decode(data.subarray(0,n));}catch{return;}}
    if(n+part.value.length>max){await reader.cancel();return;}
    data.set(part.value,n);n+=part.value.length;
  }
}
export async function POST(req:Request){
  const url=new URL(req.url);
  if(req.headers.get("origin")!==url.origin||!req.headers.get("content-type")?.startsWith("application/json"))return fail(403);
  const user=await getChatGPTUser();
  const settings=env as typeof env&{DEVELOPER_EMAILS?:string;NIZA_INCIDENT_SECRET?:string;SESSION_SECRET?:string;GOOGLE_DRIVE_CLIENT_SECRET?:string};
  if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,settings.DEVELOPER_EMAILS))return fail(403);
  try{
    const secret=settings.NIZA_INCIDENT_SECRET||settings.SESSION_SECRET||settings.GOOGLE_DRIVE_CLIENT_SECRET;
    const scope=await budgetPdfDigest(encode([user.userId,personalIdOf(user)]));
    const action=url.searchParams.get("action");
    // Permite consultar solo estados locales si la bóveda no responde.
    if(action==="scope")return json({scope});
    if(!secret||!env.DB||!env.BUCKET)return fail(503);
    // Espacios cifrados independientes del audio. Comparten el borrado programado a los siete días.
    const owner=await budgetPdfDigest(encode(["visual-v1",scope]));
    // Compatibilidad con pestañas anteriores sin ampliar su autorización de 30 minutos.
    const vault=await incidentVault(env.BUCKET,secret,owner,action==="shift"||(action==="store"&&req.headers.get("x-niza-grant")?.startsWith("day."))?visualDayEnd:undefined);
    const lessons=await incidentVault(env.BUCKET,secret,await budgetPdfDigest(encode(["visual-lessons-v1",scope])));
    const body=await input(req,action==="store"?2*imageLimit+40000:2048);
    if(!body)return fail(400);
    if(action==="list")return json({scope,entries:(await vault.list()).entries});
    if(body.scope!==scope)return fail(403);
    if(action==="shift"){
      if(body.consent!==true)return fail(403);
      const g=await vault.arm();
      return json({...g,scope,grant:"day."+g.grant});
    }
    if(action==="arm"&&body.consent===true)return json({...await vault.arm(),scope});
    if(action==="store"){
      const token=(req.headers.get("x-niza-grant")||"").replace(/^day\./,"");
      const issued=await vault.authorized(token);
      if(!issued)return fail(403);
      const p:SnapshotPair=body.pair,e=p?.event;
      if(!validOperation(e)||!validPair(p)||e.at<issued-60000||e.at>Date.now()+60000)return fail(400);
      const row=await env.DB.prepare(`SELECT 1 FROM niza_operations WHERE id=? AND flow=? AND at_ms=? AND day=? AND build=? AND platform=?
        AND browser=? AND mode=? AND tool=? AND result=? AND signal=? AND ms=? AND requested=? AND confirmed=? AND checked IS ? AND points=?`).bind(...bindings(e)).first();
      if(!row||!await vault.authorized(token))return fail(409);
      const {before,after,query,context,section,tab,tool,next,nextLabel,effect}=p;
      return await vault.store(e,encode({event:e,before,after,query,context,section,tab,tool,next,nextLabel,effect}))?json({ok:true}):fail(409);
    }
    if(action==="lessons"){
      const items=(await lessons.list()).entries.slice(0,30);
      const rows=await Promise.all(items.map(async e=>{
        const data=await lessons.open(e);
        return data?decode(data) as Lesson:null;
      }));
      return json({lessons:rows.filter(Boolean)});
    }
    const e:Entry={id:body.id,at:body.at};
    if(!evidenceId(e.id)||!Number.isSafeInteger(e.at))return fail(400);
    if(action==="delete"){
      await lessons.remove(e);
      return await vault.remove(e)?json({ok:true}):fail(404);
    }
    if(action==="forget")return await lessons.remove(e)?json({ok:true}):fail(404);
    const bytes=await vault.open(e);
    if(!bytes)return fail(404);
    const pair:SnapshotPair=decode(bytes);
    if(action==="open"){
      const stored=await lessons.open(e);
      return json({pair,lesson:stored?decode(stored):null});
    }
    if(action==="teach"){
      const mark:Annotation=body.mark;
      if(!validMark(mark)||!validMark({...mark,label:body.alias})||!pair[mark.frame])return fail(400);
      const {section,tab,context}=pair;
      // El desplazamiento y las órdenes sin nombre no resuelven etiquetas por sí solos.
      const tool=!pair.query||pair.tool==="scroll_to_element"||pair.tool==="scroll_screen"?"find_ui_element":pair.tool;
      const query=body.alias.trim();
      const lesson:Lesson={...e,query,section,tab,context,tool,frame:mark.frame,x:mark.x,y:mark.y,label:mark.label.trim()};
      if(!await lessons.store(e,encode(lesson)))return fail(409);
      if(!await vault.open(e)){await lessons.remove(e);return fail(409);}
      return json({lesson});
    }
    return fail(400);
  }catch{return fail(503);}
}
