import {causalFinding} from "./niza-causal-trace.ts";
import {incidentSummary} from "./niza-incident.ts";
import {incidentLesson} from "./niza-repair-plans.ts";
import {outcome} from "./niza-verification.ts";
import {issues,validOperation,retention,type Operation} from "./niza-operations.ts";

// Los recorridos se cuentan en memoria. Solo se exportan códigos del catálogo y agregados.
type Group=Pick<Operation,"tool"|"mode"|"platform">;
function counter(){return {met:0,verified:0,negative:0,neutral:0,totalMs:0,flows:new Set<string>()};}
function metrics(c:ReturnType<typeof counter>){
  const {verified,met,negative,neutral,flows}=c,n=verified+met+negative;
  return {verified,met,negative,neutral,flows:flows.size,meanMs:n?Math.round(c.totalMs/n):null,
    success:n?Math.round(1000*(verified+met)/n)/10:null};
}
function totals(){return {confirmed:0,failed:0,unchecked:0,pending:0,cancelled:0};}
function bucket(group:Group){
  return {...group,before:counter(),after:counter(),outcomes:{before:totals(),after:totals()}};
}
function pattern({tool,mode,platform,result,signal,points}:Operation){
  const stages=points.map(p=>p.stage+"."+p.code);
  const reason=points.find(p=>p.budgetDiagnostic)?.budgetDiagnostic?.kind;
  const causal=causalFinding({result,signal,points});
  return {tool,mode,platform,result,signal,stages,reason,...(causal.timeline?{causal}:{} )};
}
export function learningReport(events:(Operation|null)[],truncated=false,now=Date.now(),pair?:[number,number|null]){
  const valid=events.filter((e):e is Operation=>validOperation(e,now,retention)&&e.build>0&&e.build<=now);
  const [afterBuild,beforeBuild]=pair??[...new Set(valid.map(e=>e.build))].sort((a,b)=>b-a);
  type Stage=Operation["points"][number]["stage"];
  type Order=Pick<Operation,"platform"|"mode"|"result">&{goal:Stage;input?:Stage;links:Stage[];count:number};
  const orders=new Map<string,Order>();
  const groups=new Map<string,ReturnType<typeof bucket>>();
  const patterns=new Map<string,ReturnType<typeof pattern>&{count:number;flows:Set<string>;positive:boolean}>();
  const previous=new Map<string,Set<string>>();
  let blind=0,active=0;
  for(const row of valid){
    const {tool,mode,platform,build,flow,ms,signal}=row;
    if(build!==beforeBuild&&build!==afterBuild)continue;
    if(row.result==="voice_connected")continue;
    if(build===afterBuild&&mode!=="text"&&tool==="intent_review"){
      const goals=row.points.filter(p=>p.stage.startsWith("want_"));
      const input=row.points.find(p=>["voice_partial","voice_final","voice_missing"].includes(p.stage))?.stage;
      if(goals.length===1||!goals.length&&row.result==="intent_unclear"){
        const goal=goals[0]?.stage??"voice_unclear",result=row.result;
        const links=row.points.map(p=>p.stage).filter(s=>s.startsWith("link_")||s.startsWith("assist_")||s==="voice_overflow");
        const key=[platform,mode,goal,result,input,...links].join("/");
        const order=orders.get(key)??{platform,mode,goal,result,input,links,count:0};
        order.count++;
        orders.set(key,order);
      }
    }
    if(row.result==="running"&&row.at>now-180000){active++;continue;}
    const result=row.result==="running"?"stalled":row.result;
    const key=[tool,mode,platform].join("/");
    const b=groups.get(key)??bucket({tool,mode,platform});
    groups.set(key,b);
    const c=build===afterBuild?b.after:b.before;
    const state=outcome({...row,result});
    b.outcomes[build===afterBuild?"after":"before"][state]++;
    const positive=state==="confirmed"&&tool!=="intent_review";
    const met=result==="intent_met"&&tool==="intent_review"&&signal==="none";
    const negative=(issues.includes(result)||result==="correction")&&signal!=="human_stop"&&signal!=="record_stop";
    if(!positive&&!negative&&!met){c.neutral++;continue;}
    if(positive)c.verified++;else if(met)c.met++;else c.negative++;
    c.totalMs+=ms;c.flows.add(flow);
    if(met||build!==afterBuild&&!negative)continue;
    const path=pattern({...row,result});
    // El agrupamiento no depende del milisegundo exacto ni combina versiones o canales.
    const id=JSON.stringify({...path,causal:path.causal?{reason:path.causal.reason,certainty:path.causal.certainty,dependencies:path.causal.dependencies,
      model:path.causal.timeline?.model,events:path.causal.timeline?.events.map(([stage])=>stage),dropped:!!path.causal.timeline?.dropped}:undefined});
    if(build!==afterBuild){
      const seen=previous.get(id)??new Set<string>();
      seen.add(flow);previous.set(id,seen);
      continue;
    }
    if(negative&&["none","unknown","context","task_gate"].includes(signal))blind++;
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
  const paths=[...patterns].map(([id,{flows,...p}])=>({...p,flows:flows.size,
    ...(!p.positive?{lesson:{id:incidentLesson(p),previousFlows:beforeBuild&&!truncated&&valid.length===events.length?previous.get(id)?.size??0:null}}:{})}))
    .sort((a,b)=>b.flows-a.flows||b.count-a.count);
  const channelComparisons=comparisons.filter(c=>c.mode!=="text"&&c.tool!=="intent_review").flatMap(voice=>{
    const chat=comparisons.find(c=>c.tool===voice.tool&&c.platform===voice.platform&&c.mode==="text");
    if(!chat)return [];
    return [{tool:voice.tool,platform:voice.platform,mode:voice.mode,voice:voice.after,chat:chat.after,
      sufficient:!truncated&&valid.length===events.length&&voice.after.flows>=10&&chat.after.flows>=10}];
  });
  const failures=paths.filter(p=>!p.positive),verified=paths.filter(p=>p.positive);
  return {incidents:incidentSummary(valid.filter(r=>r.build===afterBuild),now),voiceOrders:[...orders.values()],beforeBuild:beforeBuild??null,afterBuild:afterBuild??null,truncated,active,blind,
    excluded:events.length-valid.length,comparisons,channelComparisons,failures:failures.slice(0,20),verified:verified.slice(0,20),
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

// Correcciones visuales privadas. Solo se propone una etiqueta para volver a buscar
// en el DOM. El punto marcado nunca se convierte en un clic ni se exporta por MCP.
import type {Lesson,Target} from "./niza-visual-evidence.ts";
import {normalizeLabel,unaskedDestructive} from "./live-labels.ts";
import {audioRetention} from "./niza-audio-incident.ts";
export function learnedControl(lessons:Lesson[],target:Target,now=Date.now()){
  const q=normalizeLabel(target.query);
  if(q.length<2||!target.section||target.query.length>120)return;
  const hits=lessons.filter(l=>l.at>now-audioRetention&&l.at<=now+60000&&l.section===target.section&&
    l.tab===target.tab&&l.tool===target.tool&&l.context===target.context&&normalizeLabel(l.query)===q);
  if(!hits.length||new Set(hits.map(h=>normalizeLabel(h.label))).size!==1)return;
  const label=hits[0].label;
  if(!unaskedDestructive(label,q))return label;
}
