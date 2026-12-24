import {extraStages} from "./niza-operation-voice.ts";
import { tools, platforms, browsers, modes, areas, results, issues, writeTools, retention, dayMs, type Operation, type Area, type Result, type Tool } from "./niza-operations.ts";
export const periods={"24h":"Últimas 24 h","7d":"Últimos 7 días","30d":"Últimos 30 días"};
export type ReportFilter = { period:keyof typeof periods; day:string; platform:string; browser:string; mode:string; area:string; build:string; status:string; step:string; action:string };
export const initial:ReportFilter={period:"24h",day:"",platform:"",browser:"",mode:"",area:"",build:"",status:"",step:"",action:""};
export type Bucket=Pick<Operation,"tool"|"platform"|"result"|"signal">&{n:number;elapsed:number;requested:number;confirmed:number;checked:number; slow:number; created?:number; accepted?:number; issued?:number};
export type Report={now:number;totals:Bucket[];recent:Operation[];builds:number[];hasMore:boolean};
export const chileDay=(ms:number)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(ms);
export function readFilters(params:URLSearchParams):ReportFilter|null{
  const f={...initial};
  for(const [key,value] of params){
    if(!Object.hasOwn(f,key))return null;
    Object.assign(f,{[key]:value});
  }
  if(!Object.hasOwn(periods,f.period)||f.day&&!/^20\d\d-\d\d-\d\d$/.test(f.day)||
     f.build&&!/^\d{1,13}$/.test(f.build)||f.status&&f.status!=="issues"&&!Object.hasOwn(results,f.status))return null;
  for(const [key,options] of Object.entries({platform:platforms,browser:browsers,mode:{...modes,voice:"Voz"},area:areas,action:tools,step:extraStages})){
    const v=f[key as keyof ReportFilter];
    if(v&&!Object.hasOwn(options,v))return null;
  }
  return f;
}
export function reportScope(f:ReportFilter,now:number){
  const duration=f.day?retention:({"24h":dayMs,"7d":7*dayMs,"30d":retention})[f.period];
  const terms=["at_ms>=?","at_ms<=?"];
  const values:(number|string)[]=[now-duration,now+300000];
  for(const key of ["day","platform","browser","mode","build"] as const)if(f[key]){
    if(key==="mode"&&f.mode==="voice"){terms.push("mode IN ('hands','screen','quiet')");continue;}
    terms.push(key+"=?");
    values.push(f[key]);
  }
  if(f.action){terms.push("tool=?");values.push(f.action);}
  if(f.step){
    terms.push("EXISTS(SELECT 1 FROM json_each(points) AS point WHERE json_extract(point.value,'$.stage')=?)");
    values.push(f.step);
  }
  if(f.area){
    const names=Object.entries(tools).filter(([,v])=>v[0]===f.area).map(([name])=>name);
    terms.push("tool IN ("+names.map(()=>"?").join(",")+")");
    values.push(...names);
  }
  if(f.status==="issues"){
    terms.push("result IN ("+issues.map(()=>"?").join(",")+")");
    values.push(...issues);
  }else if(f.status){terms.push("result=?");values.push(f.status);}
  return {where:" WHERE "+terms.join(" AND "),values};
}
export function stats(rows:Bucket[]){
  let timed=0,created=0,existing=0,corrections=0,intakeVerified=0,accepted=0,issued=0,sendFailed=0,sendUnknown=0;
  let n=0,errors=0,elapsed=0,verified=0,writes=0,interrupted=0,slow=0,empty=0,ambiguous=0,selected=0,requested=0,confirmed=0,checked=0;
  const byArea:Record<Area,number>={stalls:0,agenda:0,search:0,evolution:0,chart:0,intake:0,documents:0};
  const alarms=new Map<string,number>();
  for(const b of rows){
    n+=b.n;
    created+=b.created??0;accepted+=b.accepted??0;issued+=b.issued??0;
    if(b.result==="existing")existing+=b.n;
    if(b.result==="correction")corrections+=b.n;
    if(b.tool==="fill_new_patient_form"&&b.result==="verified")intakeVerified+=b.n;
    if(b.result==="mail_failed")sendFailed+=b.n;
    if(b.result==="mail_unknown")sendUnknown+=b.n;
    if(b.result!=="running"&&b.result!=="stalled"){timed+=b.n;elapsed+=b.elapsed;slow+=b.slow;}
    if(issues.includes(b.result)){
      errors+=b.n;
      byArea[tools[b.tool][0]]+=b.n;
      const k=b.tool+"|"+b.result+"|"+b.signal;
      alarms.set(k,(alarms.get(k)??0)+b.n);
    }
    if(writeTools.has(b.tool)&&(["verified","unverified","partial","mismatch","failed","interrupted"] as Result[]).includes(b.result)){
      writes+=b.n;
      if(b.result==="verified")verified+=b.n;
    }
    if(b.result==="interrupted")interrupted+=b.n;
    if(b.result==="empty")empty+=b.n;
    if(b.result==="ambiguous")ambiguous+=b.n;
    if(b.result==="selected")selected+=b.n;
    requested+=b.requested;confirmed+=b.confirmed;checked+=b.checked;
  }
  const mismatch=rows.reduce((n,r)=>n+(r.result==="mismatch"?r.n:0),0);
  const top=[...alarms.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,count])=>{
    const [tool,result,signal]=k.split("|") as [Tool,Result,Operation["signal"]];
    return {tool,result,signal,count};
  });
  return {n,errors,mismatch,created,existing,corrections,intakeVerified,accepted,issued,sendFailed,sendUnknown,ms:timed?Math.round(elapsed/timed):null,verified,writes,byArea,top,interrupted,slow,empty,ambiguous,selected,requested,confirmed,checked};
}
