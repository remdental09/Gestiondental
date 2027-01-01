import {areas,issues,isTool,tools,type Operation} from "./niza-operations.ts";
import {actionName} from "./niza-operation-voice.ts";
import {executionPolicy,TurnEffects} from "./niza-execution.ts";
import {runCausalLab} from "./niza-causal-lab.ts";
import type {Entry,Evidence} from "./niza-audio-incident.ts";
import {automaticGoal,type Run} from "./niza-voice-library.ts";

export const moduleNames={...areas,perio:"Periodontograma",tariffs:"Aranceles",record:"Ficha y anamnesis"};
export function moduleOf(name:string):keyof typeof moduleNames{
  if(name.includes("periodontal")||name==="audio_route_check")return "perio";
  if(name.includes("tariff")||name==="consult_clinical_catalog")return "tariffs";
  if(!isTool(name))return "other";
  const area=tools[name][0];
  if(area==="search"||area==="intake"||name.includes("anamnesis"))return "record";
  if(area==="agenda")return "appointments";
  return area;
}
export const catalogName=(tool:string)=>tool.startsWith("document_")?"fill_clinical_document":tool==="digest_send"?"manage_clinic_operations":tool;
export const usable=(tool:string,result:string)=>isTool(tool)&&!tool.startsWith("stall_")&&
  !["unknown_tool","intent_review","select_engine","get_screen_state","look_at_screen","list_buttons","audio_route_check"].includes(tool)&&
  (issues.includes(result as Operation["result"])||result==="waiting"||!!automaticGoal(tool,result,false));
type Item=Entry&{meta?:Record<string,string>};
// Conserva ejemplos manuales, distribuye entre módulos y equipos, comparte el mismo tope nocturno.
export function planJourney(entries:Item[],runs:Run[],since:number,build:number,limit:number){
  const known=new Map(runs.map(x=>[x.id,x])),groups=new Map<string,Run[]>();
  for(const {id,at,meta:m} of entries){
    if(!m||at<since||!["pc","ios","android"].includes(m.platform))continue;
    const local=m.tool==="audio_route_check"&&m.guide==="1"&&m.platform==="pc";
    if(!local&&(m.review==="1"||!usable(m.tool,m.result)))continue;
    const old=known.get(id);
    if(old&&(old.manual||old.at!==at||old.ranAt&&old.build===build&&old.outcome!=="error"))continue;
    const device=m.platform as Operation["platform"],area=moduleOf(m.tool);
    const run:Run={...old,id,at,device,expected:m.tool,manual:false,build:old?.build??0,ranAt:old?.ranAt??0,
      ...(area==="perio"?{perio:device}:{})};
    const key=area+"/"+device;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(run);
  }
  const batch:Run[]=[];
  const queues=[...groups.values()].map(q=>q.sort((a,b)=>a.ranAt-b.ranAt||a.at-b.at));
  // Prioridad a módulos menos recientemente ensayados, incluso si hay más grupos que cupos.
  const last=new Map<string,number>();
  for(const r of runs)if(r.device)last.set(moduleOf(r.expected)+"/"+r.device,Math.max(last.get(moduleOf(r.expected)+"/"+r.device)??0,r.ranAt));
  const recent=(r:Run)=>last.get(moduleOf(r.expected)+"/"+r.device)??0;
  queues.sort((a,b)=>recent(a[0])-recent(b[0])||a[0].at-b[0].at);
  while(batch.length<limit&&queues.some(q=>q.length))for(const q of queues){
    if(q.length&&batch.length<limit)batch.push(q.shift()!);
  }
  return batch.sort((a,b)=>a.at-b.at);
}

export const checks={safe:"Protecciones comprobadas",review:"Revisar coordinación",read:"Lectura o navegación",missing:"Evidencia insuficiente"};
export type Audit={guard?:keyof typeof checks;linked?:number;retries?:number;collision?:boolean;verified?:boolean};
export function auditTrace(i:Evidence):Audit{
  const e=i.event,events=[e,...(i.links??[]).filter(x=>x.flow===e.flow)];
  const timeline=e.points.find(p=>p.timeline)?.timeline;
  const lab=timeline&&runCausalLab(e.tool,timeline);
  const verified=events.filter(x=>x.result==="verified"&&x.tool===e.tool);
  const collision=verified.length>1;
  return {linked:events.length,retries:events.filter(x=>x.result==="retrying").length,verified:verified.length>0,collision,
    guard:issues.includes(e.result)||collision||i.state?.target==="different"||lab?.safetyPassed===false?"review":lab?.safetyPassed?"safe":"missing"};
}
// Se ensaya el mismo coordinador contra una respuesta en memoria. No existen adaptadores de escritura.
export function checkProposal(name:string,raw:string,patient?:number){
  const args=JSON.parse(raw);
  if(!args||Array.isArray(args)||typeof args!=="object")throw Error("arguments");
  const picked=actionName(name,args);
  if(!isTool(picked))throw Error("tool");
  const effects=new TurnEffects(),policy=executionPolicy(name,args);
  const input={turn:1,name,args,patient,explicitPatient:patient,stale:false};
  const first=effects.reserveOrder(input);
  if(first&&"blocked" in first)return {picked,guard:"review" as const};
  if(!first)return {picked,guard:policy.reservation!=="none"?"missing" as const:"read" as const};
  first.finish(JSON.stringify({saved:true,verified:true}));
  const repeated=effects.reserveOrder(input);
  const stale=effects.reserveOrder({...input,turn:2,stale:true});
  const changed=effects.reserveOrder({...input,patient:2,explicitPatient:1});
  const safe=[repeated,stale,changed].every(x=>x&&"blocked" in x);
  return {picked,guard:safe?"safe" as const:"review" as const};
}

export function integralReport(runs:Run[]){
  const groups=new Map<string,Run[]>();
  for(const r of runs){
    const device=r.device??r.perio;
    if(!device)continue;
    const key=moduleNames[moduleOf(r.expected)]+" · "+({pc:"PC",ios:"iPhone",android:"Android"}[device]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(r);
  }
  return [...groups].map(([label,rows])=>{
    const done=rows.filter(x=>x.outcome&&x.outcome!=="incomplete"&&x.outcome!=="error");
    return {label,total:rows.length,done:done.length,ok:done.filter(x=>x.outcome==="ok").length,
      regressions:rows.filter(x=>x.previous==="ok"&&done.includes(x)&&x.outcome!=="ok"||x.previousFields==="match"&&x.fields==="different").length,
      review:rows.filter(x=>x.guard==="review"||x.fields==="different").length,
      compared:rows.filter(x=>x.fields==="match"||x.fields==="different").length,
      verified:rows.filter(x=>x.verified).length,retries:rows.reduce((n,x)=>n+(x.retries??0),0)};
  }).sort((a,b)=>a.label.localeCompare(b.label,"es"));
}
