import {endsWithQuestion} from "./live-idle.ts";
import {isLiveVoiceModel} from "./live-models.ts";
import {isPerioSample,libraryEvent,libraryRetention} from "./niza-voice-library.ts";
import { isTool, results, issues, validOperation, type Operation } from "./niza-operations.ts";

export const audioRetention=7*86400000;
export const consentWindow=30*60000;
export const maxIncidentBytes=3_500_000;
// Solo la biblioteca autorizada admite una pista adicional de salida de Live.
export const maxLibraryBytes=maxIncidentBytes+44+35*32000;
export const clipKinds=["order","question","reply"] as const;
export type ClipKind=typeof clipKinds[number];
// Exclusivamente dentro de la evidencia cifrada de una sesión autorizada.
export type PrivateState={at:number;turn:number;session:string;target:"match"|"different"|"unknown";section:string;tab:string;
 patientId?:number;patient?:string;revision?:string;reviewId?:string;draftId?:string;kind?:string;operation?:string};
export function validPrivateState(v:PrivateState){
 const fields=["at","turn","session","target","section","tab","patientId","patient","revision","reviewId","draftId","kind","operation"];
 return !!v&&Object.keys(v).every(k=>fields.includes(k))&&Number.isSafeInteger(v.at)&&Number.isSafeInteger(v.turn)&&v.turn>=0&&
   evidenceId(v.session)&&["match","different","unknown"].includes(v.target)&&
   (v.target==="match"?Number.isSafeInteger(v.patientId)&&Number(v.patientId)>0:v.patientId===undefined&&v.patient===undefined)&&
   typeof v.section==="string"&&typeof v.tab==="string"&&
   [v.section,v.tab,v.patient,v.revision,v.reviewId,v.draftId,v.kind,v.operation].every(t=>t===undefined||typeof t==="string"&&t.length<=320);
}
export const minimumVoiced=1920;
// Un delta de Live a veces trae solo el signo de apertura.
export const spokenQuestion=(text:string)=>endsWithQuestion(text)||/¿[^¿?!.]{2,240}$/u.test(text.trim());
type CaptureDetail={session:string;turn:number;voiced:number;partial:string;incompatible:string;cut:""|"mixed"|"overlap"|"limit"|"interrupted"|"boundary"};
export const reviewOnly=(info:Evidence)=>isPerioSample(info.event)||!!info.capture&&
  (info.capture.voiced<minimumVoiced||!!info.capture.cut||!!info.capture.incompatible);
import {validGuideTrace,type GuideTrace} from "./perio-trace.ts";
export type Evidence={
  guide?:GuideTrace;
  capture?:CaptureDetail;
  outputBytes?:number;
  outputCut?:boolean;
  links?:Pick<Operation,"id"|"flow"|"at"|"tool"|"result">[];
  state?:PrivateState;
  event:Operation; model:string; live:string; final:boolean; reference:string;
  origin:string; question:string; offer:string; sizes:[number,number,number];
};
export type Recording={info:Evidence;clips:Partial<Record<ClipKind|"output",Blob>>};
export type Entry={id:string;at:number};
export const evidenceId=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);

export function needsEvidence(e:Operation){
  if(e.mode==="text"||e.signal==="human_stop"||e.signal==="record_stop"||e.signal==="closed"||
     e.tool==="audio_route_check"||e.result==="running"||e.result==="cancelled"||e.result==="verified"||e.result==="intent_met")return false;
  if(e.result==="intent_unclear")return e.points.some(p=>p.stage==="voice_partial")&&
    !e.points.some(p=>p.stage==="asked_data"||p.stage==="first_call"||p.stage.startsWith("assist_")||p.stage.startsWith("link_"));
  return issues.includes(e.result)||e.points.some(p=>
    (p.stage==="confirmation_incomplete"||p.stage==="confirmation_mismatch")&&p.code==="blocked");
}

// El único formato de reproducción permitido es WAV PCM mono de 16 kHz generado por el capturador.
function pcm(bytes:Uint8Array,short=false){
  if(bytes.length<44+(short?2:3200)||bytes.length>44+35*32000||bytes.length%2)return false;
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  return v.getUint32(0)===0x52494646&&v.getUint32(4,true)===bytes.length-8&&v.getUint32(8)===0x57415645&&
    v.getUint32(12)===0x666d7420&&v.getUint32(16,true)===16&&v.getUint16(20,true)===1&&
    v.getUint16(22,true)===1&&v.getUint32(24,true)===16000&&v.getUint32(28,true)===32000&&
    v.getUint16(32,true)===2&&v.getUint16(34,true)===16&&v.getUint32(36)===0x64617461&&v.getUint32(40,true)===bytes.length-44;
}
export function packRecording(info:Omit<Evidence,"sizes"|"outputBytes"|"outputCut">,clips:Recording["clips"],outputCut=false){
  const parts=clipKinds.map(k=>clips[k]??new Blob());
  const header=new TextEncoder().encode(JSON.stringify({...info,sizes:parts.map(p=>p.size),...(clips.output?{outputBytes:clips.output.size,outputCut}:{})}));
  const prefix=new Uint8Array(4);
  new DataView(prefix.buffer).setUint32(0,header.length);
  if(clips.output)parts.push(clips.output);
  return new Blob([prefix,header,...parts],{type:"application/octet-stream"});
}
export function readRecording(bytes:Uint8Array,now=Date.now(),library=false):Recording|null{
  const keep=library?libraryRetention:audioRetention;
  try{
    if(bytes.length<4||bytes.length>(library?maxLibraryBytes:maxIncidentBytes))return null;
    const n=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0);
    if(n>100000||4+n>=bytes.length)return null;
    const info:Evidence=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(4,n+4)));
    const keys=["event","model","live","final","reference","origin","question","offer","sizes"];
    if(info&&Object.hasOwn(info,"guide")){
      if(!library||!isPerioSample(info.event)||info.event.platform!=="pc"||!validGuideTrace(info.guide))return null;
      keys.push("guide");
    }
    if(info&&Object.hasOwn(info,"capture")){
      const c=info.capture;
      if(!library||!c||Object.keys(c).length!==6||!evidenceId(c.session)||!Number.isSafeInteger(c.turn)||c.turn<0||
         !Number.isSafeInteger(c.voiced)||c.voiced<1||c.voiced>35*16000||!["","mixed","overlap","limit","interrupted","boundary"].includes(c.cut)||
         ![c.partial,c.incompatible].every(t=>typeof t==="string"&&t.length<=4000))return null;
      keys.push("capture");
    }
    if(info&&Object.hasOwn(info,"outputBytes")){
      if(!library||!info.capture||!Number.isSafeInteger(info.outputBytes)||!info.outputBytes||
         info.outputBytes<46||typeof info.outputCut!=="boolean")return null;
      keys.push("outputBytes","outputCut");
    }else if(bytes.length>maxIncidentBytes)return null;
    if(info&&Object.hasOwn(info,"links")){
      if(!library||!Array.isArray(info.links)||!info.links.length||info.links.length>63)return null;
      const seen=new Set([info.event.id]);
      for(const link of info.links){
        if(!link||Object.keys(link).length!==5||!evidenceId(link.id)||seen.has(link.id)||!evidenceId(link.flow)||
          !Number.isSafeInteger(link.at)||link.at<=now-keep||link.at>now+60000||
          typeof link.tool!=="string"||!isTool(link.tool)||link.tool==="audio_route_check"||
          typeof link.result!=="string"||!Object.hasOwn(results,link.result)||link.result==="running")return null;
        seen.add(link.id);
      }
      keys.push("links");
    }
    if(info&&Object.hasOwn(info,"state")){
      if(!info.state||!validPrivateState(info.state)||info.capture&&(info.state.turn!==info.capture.turn||info.state.session!==info.capture.session)||Math.abs(info.state.at-info.event.at)>10000)return null;
      keys.push("state");
    }
    if(!info||Object.keys(info).length!==keys.length||keys.some(k=>!Object.hasOwn(info,k))||
       !validOperation(info.event,now,keep)||!(library?libraryEvent(info.event):needsEvidence(info.event))||info.event.at<=now-keep||
       ![info.live,info.reference,info.origin,info.question,info.offer].every(t=>typeof t==="string"&&t.length<=4000)||
       info.model!==""&&!isLiveVoiceModel(info.model)||typeof info.final!=="boolean"||
       !Array.isArray(info.sizes)||info.sizes.length!==3||!info.sizes[0]&&!info.sizes[2]||
       (info.sizes[1]||info.question||info.offer||info.origin)&&!info.sizes[2]&&
         !(library&&info.capture&&info.sizes[0]&&info.sizes[1]&&!info.offer&&!info.origin&&spokenQuestion(info.question)))return null;
    const clips:Recording["clips"]={};
    let offset=n+4;
    for(const [i,len] of info.sizes.entries()){
      if(!Number.isSafeInteger(len)||len<0||offset+len>bytes.length)return null;
      if(!len)continue;
      const part=bytes.subarray(offset,offset+len);
      const capture=i===(info.sizes[2]?2:0)?info.capture:undefined;
      if(capture&&capture.voiced*2>len-44||!pcm(part,!!capture&&capture.voiced<minimumVoiced))return null;
      clips[clipKinds[i]]=new Blob([new Uint8Array(part)],{type:"audio/wav"});
      offset+=len;
    }
    if(info.outputBytes){
      if(offset+info.outputBytes!==bytes.length||!pcm(bytes.subarray(offset),true))return null;
      clips.output=new Blob([new Uint8Array(bytes.subarray(offset))],{type:"audio/wav"});
      offset+=info.outputBytes;
    }
    return offset===bytes.length?{info,clips}:null;
  }catch{return null;}
}

const words=(s:string)=>s.normalize("NFC").toLocaleLowerCase("es").replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function compareIncident(info:Evidence,reference=info.reference){
  const e=info.event;
  const mismatch=!!words(reference)&&!!words(info.live)&&words(reference)!==words(info.live);
  const summary=!info.live?"Live no entregó palabras para este tramo.":
    !reference?"Falta la segunda transcripción.":mismatch?"Las transcripciones difieren. Escucha el audio para decidir cuál es fiel.":
    "Las dos transcripciones coinciden en las palabras.";
  const where=e.points.some(p=>p.stage==="confirmation_incomplete"||p.stage==="confirmation_mismatch")?
    "Revisa la confirmación y si correspondía a la propuesta vigente.":
    e.result==="mismatch"||e.result==="unverified"||e.result==="partial"?"Revisa el comprobante antes de repetir la operación.":
    e.result==="different_action"||e.result==="omitted"||e.tool==="intent_review"?"Contrasta la orden con las herramientas solicitadas.":
    e.points.some(p=>p.stage==="http"&&p.code!=="ok")?"Revisa la respuesta del servidor.":"Revisa las etapas de la operación.";
  return {summary,where,mismatch};
}
