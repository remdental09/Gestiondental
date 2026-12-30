import { isTool, tools, type Operation, type Tool } from "./niza-operations.ts";
import { expectedTools, intentStages } from "./niza-intent.ts";
import type { ReportFilter } from "./niza-operation-report.ts";

type Platform = Operation["platform"];
export type OrderGroup = {
  platform: Platform; voice: number; goal: string; target: string | null;
  evaluated: number; first: number; succeeded: number; interruptions: number;
  resumed: number; timed: number; elapsed: number; excluded: number;
};
export type WriteGroup = {tool:Tool; attempts:number; verified:number; conflicts:number; duplicates:number; identity:number};
export type VoiceSpend = {sessions:number; pending:number; micros:number};
export type Comparison = {key:string; platform:Platform; label:string; timed:number; elapsed:number};
export type Impact = ReturnType<typeof summarizeImpact>;

export function summarizeImpact(orders:OrderGroup[], writes:WriteGroup[], filter:ReportFilter, spend:VoiceSpend|null){
  const times=new Map<string,Comparison>();
  const totals={evaluated:0,first:0,succeeded:0,interruptions:0,resumed:0,excluded:0,voiceSuccess:0};
  const allOrders=(!filter.area||filter.area==="intentions")&&(!filter.action||filter.action==="intent_review");
  for(const row of orders){
    const expected=expectedTools(row.goal);
    const target=row.target&&isTool(row.target)&&(!expected.length||expected.includes(row.target))
      ?row.target:expected.length===1?expected[0]:null;
    if(!allOrders&&(!target||filter.action&&target!==filter.action||filter.area&&tools[target][0]!==filter.area))continue;
    totals.excluded+=row.excluded;
    for(const key of ["evaluated","first","succeeded","interruptions","resumed"] as const)totals[key]+=row[key];
    if(row.voice)totals.voiceSuccess+=row.succeeded;
    if(!row.timed||!target||!Object.hasOwn(intentStages,row.goal)||!row.goal.startsWith("want_"))continue;
    const key=[row.platform,row.goal,target].join("/");
    const label=row.goal==="want_action"?tools[target][1]:intentStages[row.goal as keyof typeof intentStages];
    const entry=times.get(key)??{key,platform:row.platform,label:label===tools[target][1]?label:label+" · "+tools[target][1],timed:0,elapsed:0};
    entry.timed+=row.timed;
    entry.elapsed+=row.elapsed;
    times.set(key,entry);
  }
  const integrity={attempts:0,verified:0,conflicts:0,duplicates:0,identity:0};
  for(const row of writes){
    if(!isTool(row.tool)||filter.action&&filter.action!==row.tool||filter.area&&tools[row.tool][0]!==filter.area)continue;
    for(const key of ["attempts","verified","conflicts","duplicates","identity"] as const)integrity[key]+=row[key];
  }
  return {...totals,...integrity,spend,comparisons:[...times.values()].sort((a,b)=>b.timed-a.timed||a.key.localeCompare(b.key))};
}

export function positiveSeconds(value:unknown){
  return typeof value==="number"&&Number.isFinite(value)&&value>0&&value<=86400;
}
// El tiempo extra cuenta en contra del ahorro. Una referencia ausente no vale cero.
export function timeSavings(rows:Comparison[],references:Record<string,number>){
  let count=0,delta=0;
  for(const r of rows){
    const seconds=references[r.key];
    if(!positiveSeconds(seconds))continue;
    count+=r.timed;
    delta+=seconds*1000*r.timed-r.elapsed;
  }
  return {count,minutes:count?delta/60000:null,perOrder:count?delta/count/1000:null};
}

export function usdPerSuccess(count:number,ai:number|null,infrastructure:number|null){
  if(!count||ai===null||infrastructure===null||ai<0||infrastructure<0||!Number.isFinite(ai+infrastructure))return null;
  return (ai+infrastructure)/count;
}
