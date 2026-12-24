import {issues,validOperation,retention,type Operation} from "./niza-operations.ts";

// Los recorridos se cuentan en memoria. Solo se exportan códigos del catálogo y agregados.
type Group=Pick<Operation,"tool"|"mode"|"platform">;
type Outcome="verified"|"met"|"negative";
function counter(){
  return {neutral:0,attempts:0,flows:new Map<string,{at:number;outcome:Outcome;ms:number}>()};
}
function metrics(c:ReturnType<typeof counter>){
  const counts={verified:0,met:0,negative:0};
  let totalMs=0;
  for(const {outcome,ms} of c.flows.values()){
    counts[outcome]++;
    totalMs+=ms;
  }
  const n=c.flows.size;
  return {...counts,neutral:c.neutral,flows:n,attempts:c.attempts,retries:c.attempts-n,
    meanMs:n?Math.round(totalMs/n):null,
    success:n?Math.round(1000*(counts.verified+counts.met)/n)/10:null};
}
function bucket(group:Group){
  return {...group,before:counter(),after:counter()};
}
function pattern({tool,mode,platform,result,signal,points}:Operation){
  const stages=points.map(p=>p.stage+"."+p.code);
  const reason=points.find(p=>p.budgetDiagnostic)?.budgetDiagnostic?.kind;
  return {tool,mode,platform,result,signal,stages,reason};
}
export function learningReport(events:(Operation|null)[],truncated=false,now=Date.now(),pair?:[number,number|null]){
  const valid=events.filter((e):e is Operation=>validOperation(e,now,retention)&&e.build>0&&e.build<=now);
  const [afterBuild,beforeBuild]=pair??[...new Set(valid.map(e=>e.build))].sort((a,b)=>b-a);
  const groups=new Map<string,ReturnType<typeof bucket>>();
  const patterns=new Map<string,ReturnType<typeof pattern>&{count:number;flows:Set<string>;positive:boolean}>();
  let blind=0,active=0;
  for(const row of valid){
    const {tool,mode,platform,build,flow,ms,signal}=row;
    if(build!==beforeBuild&&build!==afterBuild)continue;
    if(row.result==="running"&&row.at>now-180000){active++;continue;}
    const result=row.result==="running"?"stalled":row.result;
    const key=[tool,mode,platform].join("/");
    const b=groups.get(key)??bucket({tool,mode,platform});
    groups.set(key,b);
    const c=build===afterBuild?b.after:b.before;
    const positive=result==="verified"&&tool!=="intent_review"&&signal==="none";
    const met=result==="intent_met"&&tool==="intent_review"&&signal==="none";
    const negative=(issues.includes(result)||result==="correction")&&signal!=="human_stop"&&signal!=="record_stop";
    if(!positive&&!negative&&!met){c.neutral++;continue;}
    // La consulta llega en orden descendente. En empate conservamos el fallo.
    // Los patrones siguen contando todos los intentos para investigar bloqueos.
    c.attempts++;
    const previous=c.flows.get(flow);
    const outcome=positive?"verified":met?"met":"negative";
    if(!previous||row.at>previous.at||
      (row.at===previous.at&&(negative&&previous.outcome!=="negative"||
        outcome===previous.outcome&&ms>previous.ms))){
      c.flows.set(flow,{at:row.at,outcome,ms});
    }
    if(build!==afterBuild||met)continue;
    if(negative&&["none","unknown","context","task_gate"].includes(signal))blind++;
    const path=pattern({...row,result}),id=JSON.stringify(path);
    const p=patterns.get(id)??{...path,count:0,flows:new Set<string>(),positive};
    p.count++;p.flows.add(flow);patterns.set(id,p);
  }
  const comparisons=[...groups.values()].map(({before,after,...group})=>{
    const a=metrics(before),b=metrics(after);
    const insufficient=truncated||valid.length!==events.length||a.flows<10||b.flows<10;
    return {...group,before:a,after:b,trend:insufficient||a.success===null||b.success===null||a.meanMs===null||b.meanMs===null?"insufficient":
      b.success<a.success||b.meanMs>a.meanMs?"regression":
      b.success>a.success||b.meanMs<a.meanMs?"candidate":"unchanged"};
  });
  const paths=[...patterns.values()].map(({flows,...p})=>({...p,flows:flows.size}))
    .sort((a,b)=>b.flows-a.flows||b.count-a.count);
  const failures=paths.filter(p=>!p.positive),verified=paths.filter(p=>p.positive);
  return {beforeBuild:beforeBuild??null,afterBuild:afterBuild??null,truncated,active,blind,
    excluded:events.length-valid.length,comparisons,failures:failures.slice(0,20),verified:verified.slice(0,20),
    omittedPatterns:Math.max(0,failures.length-20)+Math.max(0,verified.length-20)};
}
export type LearningReport=ReturnType<typeof learningReport>;

// La decisión siempre se recalcula. No aceptar un veredicto aportado por el cliente.
export function releaseVerdict(report:LearningReport){
  if(!Number.isSafeInteger(report?.beforeBuild)||!Number.isSafeInteger(report?.afterBuild)||
    !report.beforeBuild||!report.afterBuild||report.beforeBuild>=report.afterBuild||
    !Array.isArray(report.comparisons)||report.truncated!==false||report.excluded!==0)return "insufficient";
  let improved=false,missing=report.active!==0,seen=false;
  for(const group of report.comparisons){
    const {before:a,after:b}=group;
    if(!a||!b)return "insufficient";
    const n=(m:typeof a)=>m.verified+m.met+m.negative;
    for(const m of [a,b]){
      if(![m.flows,m.verified,m.met,m.negative,m.neutral].every(x=>Number.isSafeInteger(x)&&x>=0)||
        m.flows>n(m)||n(m)>2000||n(m)>0&&(!Number.isSafeInteger(m.meanMs)||m.meanMs!<0))return "insufficient";
    }
    if(!n(a)&&!n(b))continue;
    seen=true;
    if(a.flows<10||b.flows<10){missing=true;continue;}
    const delta=b.negative*n(a)-a.negative*n(b);
    if(delta>0||b.meanMs!>a.meanMs!)return "regression";
    if(delta<0||b.meanMs!<a.meanMs!)improved=true;
  }
  return !seen||missing?"insufficient":improved?"candidate":"unchanged";
}
