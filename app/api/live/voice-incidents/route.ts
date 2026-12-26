import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {budgetPdfDigest} from "@/lib/budget-document-proof";
import {bindings} from "@/app/niza-operations-db";
import {maxIncidentBytes,readRecording,type Entry} from "@/lib/niza-audio-incident";
import {claim} from "@/app/niza-lab";
import {aiLimitResponse,trackAi} from "@/app/ai-guard";
import {pcm16} from "@/lib/niza-conversation";
import {liveLab} from "@/lib/niza-live-lab";
import {incidentVault} from "@/lib/niza-audio-vault";

export const runtime="edge";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
const fail=(status:number)=>json({ok:false},status);

async function limited(request:Request,max:number){
  if(!request.body||Number(request.headers.get("Content-Length"))>max)return;
  const reader=request.body.getReader(),buf=new Uint8Array(max);
  let length=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)return buf.subarray(0,length);
    if(length+value.length>max){await reader.cancel();return;}
    buf.set(value,length);length+=value.length;
  }
}
export async function POST(request:Request){
  const url=new URL(request.url);
  if(request.headers.get("origin")!==url.origin)return fail(403);
  const user=await getChatGPTUser();
  if(!user||!["titular","admin","dentista"].includes(spaceRoleOf(user)))return fail(403);
  try{
    const settings=env as typeof env & {NIZA_INCIDENT_SECRET?:string;SESSION_SECRET?:string;GOOGLE_DRIVE_CLIENT_SECRET?:string};
    const secret=settings.NIZA_INCIDENT_SECRET||settings.SESSION_SECRET||settings.GOOGLE_DRIVE_CLIENT_SECRET;
    if(!env.BUCKET||!env.DB||!secret)return fail(503);
    const scope=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([user.userId,personalIdOf(user)])));
    const vault=await incidentVault(env.BUCKET,secret,scope);
    const action=url.searchParams.get("action");
    if(action==="list")return json(await vault.list());
    if(action==="store"){
      const token=request.headers.get("x-niza-grant")||"";
      const issued=await vault.authorized(token);
      if(!issued)return fail(403);
      const bytes=await limited(request,maxIncidentBytes);
      if(!bytes)return fail(413);
      const event=readRecording(bytes)?.info.event;
      if(!event||event.at<issued-60000||event.at>Date.now()+60000)return fail(400);
      // «stalled» es la misma proyección de una operación sin cierre que usa el Centro.
      if(event.result==="stalled"&&Date.now()-event.at<180000)return fail(409);
      const row=event.result==="stalled"?{...event,result:"running" as const}:event;
      const match=await env.DB.prepare(`SELECT 1 FROM niza_operations WHERE id=? AND flow=? AND at_ms=? AND day=? AND build=?
        AND platform=? AND browser=? AND mode=? AND tool=? AND result=? AND signal=? AND ms=? AND requested=?
        AND confirmed=? AND checked IS ? AND points=?`).bind(...bindings(row)).first();
      if(!match||!await vault.authorized(token))return fail(409);
      return await vault.store(event,bytes)?json({ok:true}):fail(409);
    }
    const bytes=await limited(request,512);
    if(!bytes)return fail(400);
    let body:Entry&{scope?:string;consent?:boolean};
    try{body=JSON.parse(new TextDecoder().decode(bytes));}catch{return fail(400);}
    if(body?.scope!==scope)return fail(403);
    if(action==="arm"&&body.consent===true)return json(await vault.arm());
    if(action==="delete")return await vault.remove(body)?json({ok:true}):fail(400);
    if(action==="compare-live"&&body.consent===true){
      const data=await vault.open(body);
      if(!data)return fail(404);
      const record=readRecording(data),event=record?.info.event;
      const clip=record?.clips.reply??record?.clips.order;
      if(!record||!event||event.id!==body.id||event.at!==body.at||!clip)return fail(409);
      const personal=personalIdOf(user);
      const limit=await aiLimitResponse(personal,"audio",user.email);
      if(limit)return limit;
      const bytes=new DataView(await clip.arrayBuffer(),44);
      const samples=new Float32Array(bytes.byteLength/2);
      for(let i=0;i<samples.length;i++)samples[i]=bytes.getInt16(i*2,true)/32768;
      if(!await claim(env.BUCKET,"comparison/"+scope,String(Math.floor(Date.now()/60000))))return fail(429);
      const result=await liveLab(env.OPENAI_API_KEY??"",scope,pcm16(samples,16000,35*48000),{
        tool:event.tool,question:record.clips.reply?record.info.question:""
      },null,event);
      await trackAi(personal,{calls:1,audioSeconds:result.seconds??samples.length/16000});
      return json(result);
    }
    if(action==="open"){
      const data=await vault.open(body);
      if(!data)return fail(404);
      return new Response(data,{headers:{...headers,"Content-Type":"application/octet-stream"}});
    }
    return fail(400);
  }catch{return fail(503);}
}
