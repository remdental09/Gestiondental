import {pendingClinicalSpeech} from "./niza-scoped-candidate.ts";
import {verifiedMark} from "./niza-scoped-candidate.ts";
import {readRecording,reviewOnly,type Entry,type Recording} from "./niza-audio-incident.ts";
import {pcm16} from "./niza-conversation.ts";
import {draftViewRoute} from "./niza-scoped-candidate.ts";
import {resumesWork} from "./niza-scoped-candidate.ts";
import * as original from "./niza-scoped-base.ts";
import {isTool} from "./niza-operations.ts";

export const targets=["172add46-84aa-4101-9612-df7efb2ce02d","864331ac-cc20-4155-8568-5907b2d91167"];

export type Source=Entry&{flow:string;tool:string;result:string;build:number};
export type Decision={provisional?:boolean;name:string;args:string;words:string;initial?:string;final?:boolean;quiet?:boolean};
type Difference="same"|"added"|"lost"|"unknown";
export type Comparison={flow:string;sourceBuild:number;tool:string;result:string;
 status:"review"|"context"|"error"|"compared"|"provisional";heard?:string;resume?:Difference;draft?:Difference;wait?:boolean;receipt?:boolean;changed?:boolean};

const diff=(before:boolean,after:boolean):Difference=>before===after?"same":after?"added":"lost";

export function compareDecision(record:Recording,d:Decision){
 const {event,state}=record.info;
 const row:Comparison={flow:event.flow.slice(0,8),sourceBuild:event.build,tool:event.tool,result:event.result,
   status:d.provisional?"provisional":"compared",heard:isTool(d.name)?d.name:"unknown_tool",resume:"unknown",draft:"unknown"};
 // Sin texto nuevo no se sustituye lo oído por la transcripción histórica.
 if(d.name===event.tool&&["save_clinical_review","mark_teeth"].includes(d.name)){
   if(d.initial?.trim()){
     row.changed=d.words!==d.initial;
     row.wait=pendingClinicalSpeech(d.name,!!d.final,false,!!d.quiet,false);
   }
   if(event.result==="verified"&&event.tool==="mark_teeth")
     row.receipt=verifiedMark({saved:true,verified:true,total:event.requested,applied:event.checked});
 }
 if(!d.words.trim())return row;
 row.resume=diff(original.resumesWork(d.words),resumesWork(d.words));
 if(state?.target==="match"&&state.patientId&&state.draftId){
   const args=[d.name,d.args,d.words,state.patientId,state.patientId,state.draftId] as const;
   row.draft=diff(!!original.draftViewRoute(...args),!!draftViewRoute(...args));
 }
 return row;
}

type Hooks={
 allowed:(id:number)=>Promise<boolean>;active:()=>Promise<boolean>;open:(entry:Entry)=>Promise<Uint8Array|null>;
 send:(record:Recording,pcm:Uint8Array,question:string,active:()=>Promise<boolean>)=>Promise<Decision|undefined>;
};
export async function compareJourneys(sources:Source[],entries:Entry[],since:number,h:Hooks,limit:number){
 const owned=new Map(entries.filter(x=>x.at>=since).map(x=>[x.id,x.at]));
 const rows:Comparison[]=[],seen=new Set<string>();
 let sent=0,missing=0;
 for(const e of [...sources].sort((a,b)=>a.at-b.at)){
   if(!targets.includes(e.flow)||e.at<since||seen.has(e.id)||["intent_review","audio_route_check"].includes(e.tool))continue;
   seen.add(e.id);
   if(owned.get(e.id)!==e.at){missing++;continue;}
   if(!await h.active())return;
   const data=await h.open(e),record=data&&readRecording(data,Date.now(),true);
   if(!record){missing++;continue;}
   const {info,clips}=record,event=info.event;
   if(event.id!==e.id||event.at!==e.at||event.flow!==e.flow||event.build!==e.build||
     event.tool!==e.tool||event.result!==e.result||event.platform!=="pc"||event.mode!=="screen"){missing++;continue;}
   const row:Comparison={flow:e.flow.slice(0,8),sourceBuild:e.build,tool:e.tool,result:e.result,status:"review"};
   if(reviewOnly(info)){rows.push(row);continue;}
   const clip=clips.reply??clips.order;
   if(!clip||info.state?.target!=="match"||!info.state.patientId||!await h.allowed(info.state.patientId)||clips.reply&&(!info.question.trim()||!info.capture||
      info.state?.target!=="match"||info.state.session!==info.capture.session||info.state.turn!==info.capture.turn)){
      rows.push({...row,status:"context"});continue;
   }
   if(sent>=limit){rows.push({...row,status:"error"});continue;}
   const view=new DataView(await clip.arrayBuffer(),44),samples=new Float32Array(view.byteLength/2);
   for(let i=0;i<samples.length;i++)samples[i]=view.getInt16(i*2,true)/32768;
   const id=info.state.patientId;
   const active=async()=>await h.active()&&await h.allowed(id)&&!!await h.open(e);
   if(!await active())return;
   sent++;
   const d=await h.send(record,pcm16(samples,16000,35*48000),clips.reply?info.question:"",active);
   if(!await active())return;
   rows.push(d?compareDecision(record,d):{...row,status:"error"});
 }
 return {rows,missing,sent,seen};
}
