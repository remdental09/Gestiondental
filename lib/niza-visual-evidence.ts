import {evidenceId,type Entry} from "./niza-audio-incident.ts";
import {tools,type Operation} from "./niza-operations.ts";

export const visualEndpoint="/api/live/visual-incidents?action=";
export const imageLimit=750000;
export type Target={section:string;tab:string;query:string;context:string;tool:string};
export type SnapshotPair=Target&{event:Operation;before:string;after?:string;next?:string;nextLabel?:string;effect?:boolean};
export type Annotation={frame:"before"|"after";x:number;y:number;label:string};
export type Lesson=Entry&Target&Annotation;
export function validMark(m:Annotation){
  return !!m&&["before","after"].includes(m.frame)&&[m.x,m.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1)
    &&typeof m.label==="string"&&m.label.trim().length>=2&&m.label.length<=80&&!/[\r\n<>@]|\d{5}/.test(m.label);
}
export const picture=(v:unknown):v is string=>typeof v==="string"&&v.length<=imageLimit&&v.length>100&&
  v.startsWith("data:image/jpeg;base64,/9j/")&&/^[A-Za-z0-9+/]+=*$/.test(v.slice(23));
export function validPair(p:SnapshotPair){
  const e=p?.event;
  return !!e&&evidenceId(e.id)&&e.platform==="pc"&&e.mode!=="text"&&tools[e.tool]?.[0]==="stalls"&&
    (e.tool==="stall_"+p.tool||e.tool==="stall_find_ui_element"&&["look_at_screen","list_buttons"].includes(p.tool))&&
    ["retry_ok","unresolved","rescue_timeout","interrupted"].includes(e.result)&&
    e.points.some(v=>(v.stage==="video_on"||v.stage==="video_local")&&v.code==="ok")&&picture(p.before)&&
    (p.after===undefined||picture(p.after))&&[p.query,p.context,p.section,p.tab,p.tool,p.nextLabel??""].every(v=>typeof v==="string"&&v.length<=120)&&
    (p.next===undefined||Object.hasOwn(tools,p.next))&&(p.effect===undefined||typeof p.effect==="boolean");
}
export async function visualRequest<T>(action:string,body:object,grant?:string,signal?:AbortSignal):Promise<T>{
  const r=await fetch(visualEndpoint+action,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
    headers:{"Content-Type":"application/json",...(grant?{"x-niza-grant":grant}:{})},body:JSON.stringify(body),
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  if(!r.ok)throw Error(String(r.status));
  return r.json();
}

// Primer cambio de fecha en Chile, incluso si el horario de verano salta la medianoche.
const chile=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",dateStyle:"short"});
export function visualDayEnd(issued:number){
  const day=chile.format(issued);
  let low=Math.floor(issued/60000),high=low+26*60;
  while(high-low>1){
    const mid=Math.floor((high+low)/2);
    if(chile.format(mid*60000)===day)low=mid;
    else high=mid;
  }
  return high*60000;
}
