import {env} from "cloudflare:workers";
import {getChatGPTUser,managesSpace,personalIdOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {device} from "@/lib/niza-operations";
import {goal,maxBytes,pcmOK,subject} from "@/lib/niza-conversation";
import {realPanel} from "@/app/niza-real-incidents";
import {evidenceId} from "@/lib/niza-audio-incident";
import {claim,evaluate,forget,ownerId,retain,status,type LabEnv} from "@/app/niza-lab";
export const runtime="edge";
export const dynamic="force-dynamic";
const config=env as unknown as LabEnv;
const json=(data:unknown,code=200)=>Response.json(data,{status:code,headers:{"Cache-Control":"private, no-store"}});
async function readPCM(req:Request){
 if(!req.body||req.headers.get("content-type")!=="application/octet-stream"||Number(req.headers.get("content-length"))>maxBytes)return null;
 const reader=req.body.getReader(),out=new Uint8Array(maxBytes);
 let n=0;
 for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   if(n+value.length>maxBytes){await reader.cancel();return null;}
   out.set(value,n);n+=value.length;
 }
 return out.subarray(0,n);
}
async function handle(req:Request){
 const user=await getChatGPTUser(),url=new URL(req.url);
 if(!user||!managesSpace(user)||!isDeveloperEmail(user.email,config.DEVELOPER_EMAILS)||
    (req.method!=="GET"&&req.headers.get("origin")!==url.origin))return json({},403);
 try{
   const personal=personalIdOf(user),owner=await ownerId(user.userId,personal);
   if(req.method==="GET"&&url.searchParams.has("real")){
     const id=url.searchParams.get("event")??undefined,offset=Number(url.searchParams.get("offset")??0);
     if((id!==undefined&&!evidenceId(id))||!Number.isSafeInteger(offset)||offset<0||offset>480)return json({},400);
     return json(await realPanel(config.DB,config.BUCKET,id,offset));
   }
   if(req.method==="GET")return json(await status(config.BUCKET,owner));
   const op=url.searchParams.get("op"),expected=url.searchParams.get("expected"),kind=url.searchParams.get("kind");
   if(!goal(expected))return json({},400);
   if(op==="delete"){await forget(config.BUCKET,owner,expected);return json({removed:true});}
   if(!subject(kind)||(op!=="test"&&op!=="retain"))return json({},400);
   const pcm=await readPCM(req);
   if(!pcm||!pcmOK(pcm))return json({},400);
   const data={email:user.email,personal,kind,expected,profile:device(req.headers.get("user-agent")??"",0)};
   if(op==="retain"){
     if(req.headers.get("x-lab-consent")!=="nightly-7d")return json({},400);
     await retain(config,owner,data,pcm);return json({saved:true});
   }
   if(!await claim(config.BUCKET,"manual/"+owner,String(Math.floor(Date.now()/10000))))return json({},429);
   return json(await evaluate(config,owner,data,pcm));
 }catch{return json({},503);}
}
export const GET=handle;
export const POST=handle;
