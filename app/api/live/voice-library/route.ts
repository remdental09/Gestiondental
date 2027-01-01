import {audioAccess} from "@/app/niza-audio-access";
import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace,personalIdOf} from "@/app/chatgpt-auth";
import {flowEvidence} from "@/lib/niza-flow-evidence";
import {flowHistory,operationExists} from "@/app/niza-operations-db";
import {claim,type LabEnv} from "@/app/niza-lab";
import {currentRehearsal,dropAll,dropRun,libraryOwner,libraryVault,readConsent,readRuns,replay,saveRun,syncExamples,type Consent} from "@/app/niza-replay";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {limitedBody} from "@/lib/limited-body";
import {evidenceId,maxLibraryBytes,readRecording,reviewOnly} from "@/lib/niza-audio-incident";
import {goalChoices,libraryEvent,libraryReport,type Run} from "@/lib/niza-voice-library";

export const runtime="edge";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
const fail=(status:number)=>json({ok:false},status);

/** Biblioteca de voz del propio desarrollador. Nadie más la abre: el dueño sale de la sesión, nunca del cliente. */
export async function POST(request:Request){
  const url=new URL(request.url);
  if(request.headers.get("origin")!==url.origin)return fail(403);
  const user=await getChatGPTUser(),config=env as unknown as LabEnv;
  if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,config.DEVELOPER_EMAILS))return fail(403);
  try{
    if(!config.BUCKET||!config.DB)return fail(503);
    const action=url.searchParams.get("action");
    const access=await audioAccess(env as Parameters<typeof audioAccess>[0],user.email,personalIdOf(user),
      url.searchParams.get("developer"),action,["status","open"]);
    if(!access)return fail(403);
    const bucket=config.BUCKET,personal=access.personal,owner=await libraryOwner(personal);
    const vault=await libraryVault(config,owner);
    const consent=await readConsent(vault);
    if(action==="arm")return json(consent?await vault.arm():{off:true});
    if(action==="store"){
      const token=request.headers.get("x-niza-grant")||"",issued=await vault.authorized(token);
      if(!consent||!issued||issued<consent.since)return fail(403);
      const bytes=await limitedBody(request,maxLibraryBytes);
      if(!bytes)return fail(413);
      const record=readRecording(bytes,Date.now(),true),event=record?.info.event;
      if(!event||!libraryEvent(event)||event.at<consent.since-60000||event.at>Date.now()+60000)return fail(400);
      if(!await operationExists(config.DB,event))return fail(409);
      const links=record.info.links;
      if(links?.length){
        const rows=await config.DB.prepare("SELECT id,flow,at_ms,tool,result FROM niza_operations WHERE build=? AND platform=? AND browser=? AND mode=? AND id IN ("+links.map(()=>"?").join(",")+")")
          .bind(event.build,event.platform,event.browser,event.mode,...links.map(x=>x.id)).all();
        if(!links.every(x=>x.at>=consent.since-60000&&rows.results.some(r=>r.id===x.id&&r.flow===x.flow&&r.at_ms===x.at&&
          r.tool===x.tool&&r.result===(x.result==="stalled"?"running":x.result))))return fail(409);
      }
      if((await readConsent(vault))?.since!==consent.since)return fail(403);
      if(await vault.store(event,bytes,Date.now(),{tool:event.tool,result:event.result,platform:event.platform,
        ...(record.info.guide?{guide:"1"}:{}),...(reviewOnly(record.info)?{review:"1"}:{}),reply:record.clips.reply?"1":"0",
        output:record.clips.output||record.clips.question?"1":"0"}))return json({ok:true});
      // Si se perdió la respuesta del primer envío, solo aceptar los mismos bytes.
      if(request.headers.get("x-niza-audio-retry")==="1"){
        const prior=await vault.open(event);
        if(prior?.length===bytes.length&&prior.every((value,i)=>value===bytes[i]))return json({ok:true});
      }
      return fail(409);
    }
    const raw=await limitedBody(request,512);
    if(!raw)return fail(400);
    let body:{id?:unknown;at?:unknown;consent?:unknown;expected?:unknown};
    try{body=JSON.parse(new TextDecoder().decode(raw));}catch{return fail(400);}
    if(action==="evidence"){
      if(access.remote||!consent||consent.personal!==personal||consent.space!==user.userId||consent.email!==user.email)return fail(403);
      if(!evidenceId(body?.id))return fail(400);
      const {events}=await flowHistory(config.DB,body.id);
      const {entries}=await vault.list();
      const selected=flowEvidence(events,entries,consent.since);
      const runs=selected.length?(await readRuns(bucket,owner)).filter(r=>selected.some(e=>e.id===r.id&&e.at===r.at)):[];
      if((await readConsent(vault))?.since!==consent.since)return fail(403);
      return json({entries:selected,runs});
    }
    if(action==="status"){
      const {entries,runs}=access.remote
        ? {...await vault.list(),runs:await readRuns(bucket,owner)}
        : await syncExamples(bucket,owner,vault);
      return json({canReview:access.canReview,shared:access.shared,on:!!consent,since:consent?.since??null,entries,runs,report:libraryReport(runs),goals:goalChoices()});
    }
    if(action==="enable"){
      if(body?.consent!==true)return fail(400);
      const record:Consent={email:user.email,personal,space:user.userId,since:Date.now()};
      if(!consent)await vault.note("consent",JSON.stringify(record));
      return json({ok:true});
    }
    if(action==="disable"){await vault.dropNote("consent");await vault.dropNote("matrix");return json({ok:true});}
    if(action==="clear"){await dropAll(bucket,owner,vault);return json({ok:true});}
    if(!evidenceId(body?.id)||!Number.isSafeInteger(body.at))return fail(400);
    const entry={id:body.id,at:Number(body.at)};
    if(action==="delete"){await vault.remove(entry);await dropRun(bucket,owner,entry);return json({ok:true});}
    const data=await vault.open(entry);
    if(!data)return fail(404);
    if(action==="open")return new Response(new Uint8Array(data),{headers:{...headers,"Content-Type":"application/octet-stream"}});
    const record=readRecording(data,Date.now(),true);
    if(!record||reviewOnly(record.info))return fail(409);
    if(action==="goal"){
      if(record.clips.reply||!goalChoices().some(([name])=>name===body.expected))return fail(400);
      const run:Run={...entry,expected:String(body.expected),manual:true,build:0,ranAt:0};
      await saveRun(bucket,owner,run);
      return json({run});
    }
    if(action==="replay"){
      const run=(await readRuns(bucket,owner)).find(r=>r.id===entry.id&&r.at===entry.at);
      if(!run||run.device||record.clips.reply)return fail(409);
      if(!await claim(bucket,"replay/"+owner,String(Math.floor(Date.now()/20000))))return fail(429);
      const done=await replay(config,owner,vault,{email:user.email,personal,space:user.userId,since:0},run,await currentRehearsal(config,personal));
      await saveRun(bucket,owner,done);
      return json({run:done});
    }
    return fail(400);
  }catch{return fail(503);}
}
