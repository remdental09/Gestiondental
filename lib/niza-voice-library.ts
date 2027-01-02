import {engineHomes,NIZA_ENGINES,type NizaEngine} from "./niza-engines.ts";
import {sharedReads} from "./niza-background.ts";
import {isTool,issues,tools,type Operation,type Tool} from "./niza-operations.ts";

// Grabaciones que cada desarrollador autoriza de forma permanente (Luis, 27-dic-2026).
// Se guarda cada orden o respuesta dirigida a Niza, nunca la sesión corrida.
export const libraryRetention=30*86400000;
export const libraryGrant=12*3600000;
export const libraryRoot="niza-voice/v1/";
export const librarySpace={root:libraryRoot,keep:libraryRetention};
export const libraryEndpoint="/api/live/voice-library?action=";

export const libraryEvent=(e:Operation)=>e.mode!=="text"&&e.result!=="running"&&e.tool!=="audio_route_check";

const good=new Set<Operation["result"]>(["verified","executed","read","identified","selected","ready","mail_sent","signature_sent"]);
/** Funciones de apoyo: no dicen qué se pidió, solo preparan el camino. */
const support=new Set(["intent_review","select_engine","get_screen_state","look_at_screen","list_buttons"]);

/** Un turno puede disparar varias acciones. Un fallo manda; si no lo hubo, la primera acción pedida.
 * Una frase sin acción ni fallo suele ser conversación de fondo: no se guarda. */
export function mainEvent(events:Operation[]):Operation|undefined{
  // Un lote puede llegar desordenado. En empates prevalece la primera
  // referencia observada, como en una ordenación estable por hora.
  let first:Operation|undefined,failed:Operation|undefined,failedSupport:Operation|undefined;
  for(const event of events){
    if(!libraryEvent(event))continue;
    const issue=issues.includes(event.result);
    if(support.has(event.tool)){
      if(issue&&(!failedSupport||event.at<failedSupport.at))failedSupport=event;
      continue;
    }
    if(!first||event.at<first.at)first=event;
    if(issue&&(!failed||event.at<failed.at))failed=event;
  }
  return failed??failedSupport??first;
}

/** Lo que terminó bien sirve de respuesta correcta sin que nadie lo marque.
 * Una respuesta («sí») depende de la conversación y no se puede repetir suelta. */
export const automaticGoal=(tool:string,result:string,reply:boolean):Tool|undefined=>
  !reply&&isTool(tool)&&!support.has(tool)&&good.has(result as Operation["result"])?tool:undefined;

/** Solo se marcan como respuesta correcta acciones que Niza puede elegir de verdad. */
export const goalChoices=():[Tool,string][]=>(Object.keys(tools) as Tool[])
  .filter(name=>engineHomes(name).length>0&&!support.has(name)).map(name=>[name,tools[name][1]] as [Tool,string])
  .sort((a,b)=>a[1].localeCompare(b[1],"es"));

export function engineFor(tool:string):NizaEngine{
  const homes=engineHomes(tool);
  return !homes.length||homes.includes("directo")?"directo":NIZA_ENGINES.find(e=>homes.includes(e))??"directo";
}

export const outcomes={ok:"Eligió la acción correcta",step:"Empezó por una consulta previa",other:"Eligió otra acción",
  none:"No eligió ninguna acción",error:"No se pudo simular"};
export type Outcome=keyof typeof outcomes;
export function score(expected:string,heard:string|undefined):Outcome{
  if(!heard)return "none";
  if(heard===expected)return "ok";
  return support.has(heard)||heard==="find_patient"||sharedReads.has(heard)?"step":"other";
}

export type Run={id:string;at:number;expected:string;manual:boolean;heard?:string;outcome?:Outcome;previous?:Outcome;build:number;ranAt:number};
const id=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const outcome=(v?:string):Outcome|undefined=>v&&Object.hasOwn(outcomes,v)?v as Outcome:undefined;
/** Metadatos sin palabras, nombres ni cuenta: solo nombres de funciones y horas. */
export const runMeta=(r:Run):Record<string,string>=>({expected:r.expected,manual:r.manual?"1":"0",heard:r.heard??"",
  outcome:r.outcome??"",previous:r.previous??"",build:String(r.build),ranAt:String(r.ranAt)});
export function readRun(name:string,m?:Record<string,string>):Run|null{
  const at=Number(name.slice(0,13)),key=name.slice(14);
  if(!m||!Number.isSafeInteger(at)||!id.test(key)||!isTool(m.expected))return null;
  return {id:key,at,expected:m.expected,manual:m.manual==="1",heard:isTool(m.heard)?m.heard:undefined,
    outcome:outcome(m.outcome),previous:outcome(m.previous),build:Number(m.build)||0,ranAt:Number(m.ranAt)||0};
}

/** Resumen que alimenta la mejora: qué acierta, qué confunde y qué dejó de funcionar con la versión nueva. */
export function libraryReport(runs:Run[]){
  const counts={ok:0,step:0,other:0,none:0};
  let simulated=0,regressions=0,recovered=0;
  const confusions=new Map<string,{expected:string;heard:string;count:number}>();
  for(const r of runs){
    if(!r.outcome||r.outcome==="error")continue;
    simulated++;
    if(Object.hasOwn(counts,r.outcome))counts[r.outcome]++;
    if(r.previous==="ok"&&r.outcome!=="ok")regressions++;
    if(r.outcome==="ok"&&r.previous&&r.previous!=="ok"&&r.previous!=="error")recovered++;
    if(r.outcome!=="other"&&r.outcome!=="none")continue;
    const heard=r.heard??"",key=r.expected+"/"+heard,item=confusions.get(key)??{expected:r.expected,heard,count:0};
    item.count++;confusions.set(key,item);
  }
  return {examples:runs.length,simulated,...counts,regressions,recovered,
    confusions:[...confusions.values()].sort((a,b)=>b.count-a.count).slice(0,20)};
}
export type LibraryReport=ReturnType<typeof libraryReport>;

/** Primero lo que falló, luego lo que nunca se probó. Lo ya probado con esta versión no vuelve a gastar. */
export function pickForNight(runs:Run[],build:number,limit:number){
  const rank=(r:Run)=>!r.ranAt?1:r.outcome==="ok"?2:0;
  return runs.filter(r=>!r.ranAt||r.build!==build||r.outcome==="error").sort((a,b)=>rank(a)-rank(b)||b.at-a.at).slice(0,limit);
}
