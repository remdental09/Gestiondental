import {aiAllowed,limitsFor,recordAiUsage} from "../lib/ai-usage.ts";
import {isDeveloperEmail} from "../lib/developer-dashboard.ts";
import {goal,subject,replayIncident,type Goal,type Verdict} from "../lib/niza-conversation.ts";
import {runSimulation,type Subject} from "../lib/niza-simulation.ts";
import {liveLab} from "../lib/niza-live-lab.ts";
import {chileDay} from "../lib/niza-operation-report.ts";
import type {Operation} from "../lib/niza-operations.ts";

export type LabEnv={BUCKET:R2Bucket;DB:D1Database;OPENAI_API_KEY?:string;SESSION_SECRET?:string;NIZA_INCIDENT_SECRET?:string;GOOGLE_DRIVE_CLIENT_SECRET?:string;DEVELOPER_EMAILS?:string};
type Sample={email:string;personal:string;kind:Subject;expected:Goal;profile:Pick<Operation,"platform"|"browser">;expires:number};
const root="niza-sim/v2/",enc=new TextEncoder(),week=7*86400000;
const digest=(s:string)=>crypto.subtle.digest("SHA-256",enc.encode(s));
export async function ownerId(space:string,personal:string){
 return Array.from(new Uint8Array(await digest(JSON.stringify(["lab",space,personal]))),x=>x.toString(16).padStart(2,"0")).join("");
}
export const slot=(owner:string,g:Goal)=>root+"voice/"+owner+"/"+g;
async function keyFor(env:LabEnv,path:string){
 const secret=env.NIZA_INCIDENT_SECRET||env.SESSION_SECRET||env.GOOGLE_DRIVE_CLIENT_SECRET;
 if(!secret||secret.length<24)throw Error("vault");
 return crypto.subtle.importKey("raw",await digest(JSON.stringify(["simulation-v2",path,secret])),"AES-GCM",false,["encrypt","decrypt"]);
}
export async function retain(env:LabEnv,owner:string,data:Omit<Sample,"expires">,pcm:Uint8Array){
 const path=slot(owner,data.expected),expires=Date.now()+week;
 const header=enc.encode(JSON.stringify({...data,expires})+"\n");
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const body=await crypto.subtle.encrypt({name:"AES-GCM",iv},await keyFor(env,path),new Uint8Array([...header,...pcm]));
 await env.BUCKET.put(path,new Blob([iv,body]),{customMetadata:{expires:String(expires),kind:data.kind}});
}
export async function status(bucket:R2Bucket,owner:string){
 const read=async(k:string)=>(await bucket.get(root+k))?.json();
 const samples=await Promise.all((["save","decline","send"] as const).map(async expected=>{
   const obj=await bucket.head(slot(owner,expected)),meta=obj?.customMetadata;
   if(!meta||!subject(meta.kind)||Number(meta.expires)<=Date.now())return null;
   const last=await read("last/"+owner+"/"+expected) as {version:string;at:number;result:Verdict}|undefined;
   return {expected,kind:meta.kind,expires:Number(meta.expires),last:last?.version===obj?.etag?last:null};
 }));
 return {samples:samples.filter(Boolean),night:await read("night"),incidents:await read("incidents")};
}
// Reserva atómica y de tamaño constante. Un disparo repetido no vuelve a consumir Live.
export async function claim(bucket:R2Bucket,name:string,stamp:string){
 const path=root+"lock/"+name,prev=await bucket.get(path);
 if(prev&&await prev.text()>=stamp)return false;
 return !!await bucket.put(path,stamp,{onlyIf:prev?{etagMatches:prev.etag}:{etagDoesNotMatch:"*"}});
}
export async function evaluate(env:LabEnv,owner:string,d:Omit<Sample,"expires">,pcm:Uint8Array){
 if(!await aiAllowed(env.DB,d.personal,limitsFor({...env},d.email),"audio"))return {state:"limit"} as Verdict;
 const verdict=await liveLab(env.OPENAI_API_KEY??"",owner,pcm,d.kind,d.expected,d.profile);
 if(verdict.state!=="connection"||verdict.heard)await recordAiUsage(env.DB,d.personal,{calls:1,audioSeconds:verdict.seconds??pcm.length/48000});
 return verdict;
}
async function nightlyClip(env:LabEnv,path:string,night:boolean){
 const [owner,g]=path.slice((root+"voice/").length).split("/");
 if(!goal(g)||!/^[a-f0-9]{64}$/.test(owner))return;
 const b=env.BUCKET,meta=await b.head(path);
 if(!meta)return;
 const last=root+"last/"+owner+"/"+g;
 if(Number(meta.customMetadata?.expires)<=Date.now()){await b.delete([path,last]);return;}
 if(!night)return;
 const item=await b.get(path);
 if(!item||item.etag!==meta.etag)return;
 let result:Verdict={state:"expired"};
 try{
   const raw=await item.arrayBuffer();
   const plain=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:raw.slice(0,12)},await keyFor(env,path),raw.slice(12)));
   const i=plain.indexOf(10),data:Sample=JSON.parse(new TextDecoder().decode(plain.slice(0,i)));
   if(data.expected===g&&subject(data.kind)&&data.expires>Date.now()&&isDeveloperEmail(data.email,env.DEVELOPER_EMAILS)&&(await b.head(path))?.etag===item.etag)
     result=await evaluate(env,owner,data,plain.subarray(i+1));
 }catch{result={state:"connection"};}
 await b.put(last,JSON.stringify({at:Date.now(),version:item.etag,result}));
}
export async function forget(b:R2Bucket,owner:string,g:Goal){
 await b.delete([slot(owner,g),root+"last/"+owner+"/"+g]);
}
async function replay(env:LabEnv,at:number){
 const rows=await env.DB.prepare(`SELECT platform,browser,tool,result,signal,points FROM niza_operations
 WHERE at_ms>=? AND at_ms<=? AND tool IN ('document_save','document_issue','document_email','fill_clinical_document','save_clinical_review','save_reviewed_evolution','revise_existing_evolution','save_budget_draft','send_budget_email','make_budget','prepare_budget_email')
 AND result IN ('blocked','unresolved','failed','mismatch','mail_failed','mail_unknown','interrupted','stalled','unverified','abandoned','unknown','partial') ORDER BY at_ms DESC LIMIT 20`).bind(at-86400000,at).all<Omit<Operation,"points">&{points:string}>();
 const cases=[];
 for(const row of rows.results){
   try{const item=await replayIncident({...row,points:JSON.parse(row.points)});if(item)cases.push(item);}catch{/* Sin evidencia utilizable. */}
 }
 await env.BUCKET.put(root+"incidents",JSON.stringify({at,cases,skipped:rows.results.length-cases.length}));
}
export async function tick(env:LabEnv,at:number){
 const hour=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Santiago",hour:"2-digit",hourCycle:"h23"}).format(at);
 const b=env.BUCKET;
 const night=hour==="03"&&await claim(b,"daily",chileDay(at));
 await Promise.all([replay(env,at), (async()=>{
   if(!night)return;
   const r=await runSimulation("all",{platform:"pc",browser:"other"});
   await b.put(root+"night",JSON.stringify({at,failed:r.failed,total:r.rows.length,proposals:r.proposals.length,build:r.build}));
 })(),(async()=>{
   let cursor:string|undefined;
   do{
     const list:R2Objects=await b.list({prefix:root+"voice/",cursor});
     for(const obj of list.objects)await nightlyClip(env,obj.key,night);
     cursor=list.truncated?list.cursor:undefined;
   }while(cursor);
 })()]);
}
