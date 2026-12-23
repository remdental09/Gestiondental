import {diagnosticGroups,type DiagnosticGroup} from "./live-diagnostics.ts";
export type TraceStage="queue"|"input"|"context"|"navigation"|"viewer"|"http"|"motor"|"pre_read"|"write"|"post_read"|"result";
export type TraceCode="ok"|"blocked"|"failed"|"timeout"|"network_or_exception"|"http_4xx"|"http_5xx"|"http_other"|"uncertain"|"waiting";
export type TracePoint={stage:TraceStage;code:TraceCode;ms:number};
export type DiagnosticTrace={group:DiagnosticGroup;points:TracePoint[]};
const safeMs=(n:number)=>Number.isFinite(n)?Math.max(0,Math.min(300000,Math.round(n))):0;
export function traceHttp(status:number):TraceCode{
 return status>=200&&status<300?"ok":status>=400&&status<500?"http_4xx":status>=500&&status<600?"http_5xx":"http_other";
}
/** Relectura tras una escritura de agenda: solo es «failed» si se escribió y no coincide. Una pregunta pendiente
 * (needsBoxSelection, needsProfessionalSelection, cruce…) no escribió nada: es «waiting», no un fallo (21-dic-2026). */
export function postReadCode(output:string):TraceCode{
 let v:Record<string,unknown>;
 try{const p=JSON.parse(output);if(!p||typeof p!=="object"||Array.isArray(p))return "failed";v=p as Record<string,unknown>;}catch{return "failed";}
 if(v.verified===true)return "ok";
 if(v.verified===false||v.verificationFailed===true)return v.verificationUnavailable===true?"uncertain":"failed";
 const asking=Object.keys(v).some(k=>/^needs[A-Z]/.test(k)&&v[k]===true)||typeof v.nextQuestion==="string"||Array.isArray(v.existingPatients);
 if(asking)return "waiting";
 return typeof v.error==="string"?"failed":"uncertain";
}
export class NizaTrace{
 private points:TracePoint[]=[];
 private group:DiagnosticGroup|undefined;
 private now:()=>number;
 constructor(tool:string,queueMs:number,now=()=>performance.now()){
  this.now=now;
  this.group=(Object.keys(diagnosticGroups) as DiagnosticGroup[]).find(k=>(diagnosticGroups[k] as readonly string[]).includes(tool));
  this.add("queue","ok",queueMs);
 }
 add(stage:TraceStage,code:TraceCode,ms=0){if(this.group&&this.points.length<32)this.points.push({stage,code,ms:safeMs(ms)});}
 async run<T>(stage:TraceStage,fn:()=>Promise<T>,classify?:(value:T)=>TraceCode):Promise<T>{
  const start=this.now();
  try{const value=await fn();this.add(stage,classify?classify(value):"ok",this.now()-start);return value;}
  catch(error){this.add(stage,error instanceof Error&&(error.name==="TimeoutError"||error.name==="AbortError")?"timeout":"network_or_exception",this.now()-start);throw error;}
 }
 snapshot():TracePoint[]{return this.points.slice();}
 finish(output:string):DiagnosticTrace|null{
  if(!this.group)return null;
  let v:Record<string,unknown>={};
  try{const p=JSON.parse(output);if(p&&typeof p==="object"&&!Array.isArray(p))v=p;}catch{/* no almacenar texto */}
  const contradiction=v.saved===true&&v.verificationFailed===true||v.analyzed===true&&v.retrieved!==true;
  const fail=typeof v.error==="string"||v.updated===false||v.shown===false||v.retrieved===false||v.prepared===false||v.verificationFailed===true||v.done===false;
  const waiting=v.cancelled===true||v.needsVoiceConfirmation===true||v.needsConfirmation===true||v.inProgress===true||v.prepared===true||v.ready===true||typeof v.nextQuestion==="string"||Array.isArray(v.questions)&&v.questions.length>0;
  if(this.group==="budget"){
    const pending=v.needsVoiceConfirmation===true||v.needsConfirmation===true||v.needsChoice===true||v.needsPriceDecision===true||v.pending===true||v.cancelled===true&&v.saved!==true;
    this.add("result",pending?"waiting":v.uncertain===true||v.saved===true&&v.verified!==true?"uncertain":v.ok===false||fail?"failed":v.verified===true&&v.saved===true||v.ok===true?"ok":"uncertain");
    return {group:this.group,points:this.points.slice()};
  }
  this.add("result",contradiction||v.partial===true?"uncertain":fail?"failed":waiting?"waiting":v.verified===true&&v.saved===true||v.found===true||v.shown===true||v.retrieved===true?"ok":"uncertain");
  return {group:this.group,points:this.points.slice()};
 }
}
export const stageLabels:Record<TraceStage,string>={queue:"Espera en cola",input:"Validación de entrada",context:"Ficha y contexto",navigation:"Navegación",viewer:"Comprobación del visor",http:"Respuesta HTTP",motor:"Ejecución del motor",pre_read:"Lectura previa",write:"Solicitud de escritura",post_read:"Relectura",result:"Resultado final"};
export const traceCodeLabels:Record<TraceCode,string>={ok:"Paso completado",blocked:"Bloqueado",failed:"Fallo observado",timeout:"Tiempo de espera o cancelación",network_or_exception:"Excepción; origen por comprobar",http_4xx:"Respuesta HTTP 4xx",http_5xx:"Respuesta HTTP 5xx",http_other:"Respuesta HTTP no exitosa",uncertain:"Sin verificación concluyente",waiting:"Espera normal"};
export function traceFinding(trace:DiagnosticTrace){
 const point=trace.points.find(p=>!["ok","waiting","uncertain"].includes(p.code))??trace.points.find(p=>p.code==="uncertain");
 if(!point)return null;
 return {stage:stageLabels[point.stage],code:traceCodeLabels[point.code],ms:point.ms,
  recommendation:point.stage==="write"||point.stage==="post_read"||point.stage==="result"?"Comprueba el registro antes de repetir una escritura; este indicador no confirma si se guardó.":point.stage==="http"?"Revisa el estado HTTP y los registros del servicio, sin copiar datos clínicos.":point.stage==="viewer"||point.stage==="navigation"?"Reproduce la navegación con datos ficticios y comprueba el estado del visor.":"Reproduce este paso con datos ficticios y revisa el componente; la traza no demuestra la causa interna."};
}
let traces:DiagnosticTrace[]=[];
const listeners=new Set<()=>void>();
export function readNizaTraces(){return traces;}
export function subscribeNizaTraces(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}
export function recordNizaTrace(trace:DiagnosticTrace|null){if(!trace)return;traces=[...traces.slice(-99),trace];for(const f of listeners){try{f();}catch{/* no afecta operación */}}}
export function clearNizaTraces(){traces=[];for(const f of listeners){try{f();}catch{/* no afecta operación */}}}
