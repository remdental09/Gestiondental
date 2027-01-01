import {isEditStop} from "./niza-edit-signals.ts";
import {libraryEvent} from "./niza-voice-library.ts";
import { CausalJournal, causalFinding, causalReasons, causalModel, type CausalModel, type CausalStage } from "./niza-causal-trace.ts";
import { needsEvidence } from "./niza-audio-incident.ts";
import type {AudioStage,AudioCode,AudioMeasure} from "./android-audio-guard.ts";
import { uiDiagnosis } from "./niza-ui-diagnosis.ts";
import { checkedEffect } from "./niza-verification.ts";
import { VoiceTurns } from "./niza-voice-turns.ts";
import { IntentMonitor } from "./niza-intent.ts";
import { actionName, voiceContext, voiceOutcome, type Point } from "./niza-operation-voice.ts";
import { visualObstacle, obstacleCode } from "./live-visual-rescue.ts";
import { writeTools, signals, results, issues, tools, classify, cause, device, isTool, validOperation, type Operation, type Signal } from "./niza-operations.ts";
import type { TracePoint } from "./live-diagnostic-trace.ts";
import { budgetDiagnostic, budgetDiagnosticText } from "./niza-budget-diagnostic.ts";

declare const __BUILD_TIME__:string;
const endpoint="/api/live/operations";
const key="speakdent.operations.v1";
const maxPending=512;
type Ack={id:string;result:Operation["result"]};
type Delivery=boolean|Ack[];
export const operationReceipt=(e:Operation)=>receipts.get(e);
// Cada referencia incluida en el audio necesita su propio acuse, incluso al colgar.
// Los acuses se asocian a los objetos originales y no a copias ni a la última llamada.
export function recordingReceipts(main:Operation,linked:Operation[]){
  return Promise.all([main,...linked].map(operationReceipt)).then(acks=>acks.every(ok=>ok===true));
}
// La cola recuperada de disco nunca hereda la cuenta activa al cambiar de profesional.
const liveScopes=new WeakMap<Operation,string>();
const receipts=new WeakMap<Operation,Promise<boolean>>();
const confirm=new WeakMap<Operation,(ok:boolean)=>void>();
export function technicalFailure(event:Operation){
  if(!issues.includes(event.result)&&event.result!=="correction")return;
  if(event.signal==="human_stop"||event.signal==="record_stop")return;
  const detail=event.points.find(p=>p.budgetDiagnostic)?.budgetDiagnostic;
  const causal=causalFinding(event);
  // Un motivo específico del ejecutor tiene prioridad sobre la categoría causal genérica.
  const reason=isEditStop(event.signal)?signals[event.signal]:detail&&detail.kind!=="unclassified"?budgetDiagnosticText(detail):
    causal.timeline&&causal.certainty==="observed"&&causal.reason!=="verified"?causalReasons[causal.reason]:
    event.signal==="unknown"||event.signal==="none"?"Causa exacta sin determinar":
    ["context","task_gate","recipient","server","validation"].includes(event.signal)?
      signals[event.signal]+". Causa exacta sin determinar":signals[event.signal];
  return {action:tools[event.tool][1],outcome:results[event.result],reason};
}
export async function withDiagnostic(output:string,event?:Operation,wait=550){
  if(!event)return output;
  const failure=technicalFailure(event);
  if(!failure)return output;
  const receipt=receipts.get(event);
  let timer:ReturnType<typeof setTimeout>|undefined;
  const registered=receipt&&await Promise.race([receipt,new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),wait)})]);
  clearTimeout(timer);
  const diagnostic={...failure,registration:registered?"verified":"pending"};
  try{
    const data=JSON.parse(output);
    if(data&&typeof data==="object"&&!Array.isArray(data))return JSON.stringify({...data,nizaDiagnostic:diagnostic});
  }catch{/* No cambiar el formato de una respuesta inesperada. */}
  return output;
}
export function diagnosticNotice(event:Operation,show:(message:string)=>void){
  const f=technicalFailure(event);
  if(!f)return;
  const title=f.action+" · "+f.outcome+". "+f.reason;
  show(title+" · Registro pendiente de confirmación.");
  void receipts.get(event)?.then(ok=>{if(ok)show(title+" · Registrado en el Centro de Diagnóstico.");});
}

// Una entrada por UUID. Un acuse tardío del inicio nunca elimina el desenlace.
export class ReportQueue {
  private pending:Operation[]=[];
  private flushing=false;
  private retry?:ReturnType<typeof setTimeout>;
  private delay=1500;
  private store?:Pick<Storage,"getItem"|"setItem">;
  private send:(batch:Operation[])=>Promise<Delivery>;
  constructor(send:(batch:Operation[])=>Promise<Delivery>,store?:Pick<Storage,"getItem"|"setItem">){
    this.send=send;
    this.store=store;
    try {
      const saved=JSON.parse(store?.getItem(key)||"[]");
      if(Array.isArray(saved))this.pending=saved.filter(v=>validOperation(v)).slice(-maxPending);
    }catch{/* Una cola ilegible se descarta. */}
    this.persist();
  }
  private persist(){
    try{this.store?.setItem(key,JSON.stringify(this.pending));}catch{/* El teléfono puede denegar almacenamiento. */}
  }
  push(event:Operation){
    if(!validOperation(event))return;
    if(event.tool.startsWith("stall_")||technicalFailure(event)||needsEvidence(event)||libraryEvent(event)||event.mode!=="text"&&event.result==="running")receipts.set(event,new Promise<boolean>(resolve=>confirm.set(event,resolve)));
    this.pending=[...this.pending.filter(v=>v.id!==event.id),event].slice(-maxPending);
    this.persist();
    void this.flush();
  }
  async flush(){
    if(this.flushing)return;
    this.flushing=true;
    clearTimeout(this.retry);
    this.pending=this.pending.filter(v=>validOperation(v));
    this.persist();
    try{
      while(this.pending.length){
        let batch=this.pending.slice(0,6);
        while(batch.length>1&&new TextEncoder().encode(JSON.stringify(batch)).length>24576)batch=batch.slice(0,-1);
        const ack=await this.send(batch);
        if(!ack)break;
        const accepted=ack===true?batch:batch.filter(item=>ack.some(v=>v?.id===item.id&&v.result===item.result));
        for(const item of accepted){
          confirm.get(item)?.(Array.isArray(ack));
          confirm.delete(item);
        }
        this.pending=this.pending.filter(v=>!accepted.includes(v));
        const missing=batch.filter(v=>!accepted.includes(v)&&this.pending.includes(v));
        this.pending=[...this.pending.filter(v=>!missing.includes(v)),...missing];
        this.persist();
        if(missing.length)break;
        this.delay=1500;
      }
    }catch{/* La entrega se reintenta sin ejecutar herramientas clínicas. */}
    finally{
      this.flushing=false;
      if(this.pending.length){
        this.retry=setTimeout(()=>void this.flush(),this.delay);
        this.delay=Math.min(this.delay*2,60000);
      }
    }
  }
  stop(){clearTimeout(this.retry);}
}

let queue:ReportQueue|undefined;
function reports(){
  if(!queue){
    let local:Storage|undefined;
    try{local=window.localStorage;}catch{/* modo privado */}
    queue=new ReportQueue(async batch=>{
      if(navigator.onLine===false)return false;
      const scope=batch.map(e=>liveScopes.get(e)??"").join(",");
      const response=await fetch(endpoint,{method:"POST",credentials:"same-origin",keepalive:true,
        headers:{"Content-Type":"application/json","X-Niza-Sources":scope},body:JSON.stringify(batch),signal:AbortSignal.timeout?.(12000)});
      if(!response.ok)return false;
      const data=await response.json() as {recorded?:boolean;receipts?:Ack[]};
      return data.recorded===true?(Array.isArray(data.receipts)?data.receipts:[]):false;
    },local);
  }
  return queue;
}
export function periodontalObservation(flow:string,stage:Extract<AudioStage,`audio_perio_${string}`>,elapsed=0){
  try{
    const ms=Math.min(300000,Math.max(0,Math.round(elapsed)));
    const event:Operation={id:crypto.randomUUID(),flow,at:Date.now(),
      build:typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0,
      ...device(navigator.userAgent,navigator.maxTouchPoints),mode:"screen",tool:"audio_route_check",
      result:"read",signal:"none",ms,points:[{stage,code:"ok",ms}],requested:0,confirmed:0,checked:null};
    reports().push(event);
    return event;
  }catch{return undefined;}
}

export function connectReports(){
  const flush=()=>{try{void reports().flush();}catch{/* No interferir con la ficha. */}};
  flush();
  window.addEventListener("online",flush);
  window.addEventListener("pageshow",flush);
  window.addEventListener("pagehide",flush);
  document.addEventListener("visibilitychange",flush);
  return ()=>{
    window.removeEventListener("online",flush);
    window.removeEventListener("pageshow",flush);
    window.removeEventListener("pagehide",flush);
    document.removeEventListener("visibilitychange",flush);
  };
}

type Packet=Pick<Operation,"id"|"flow"|"at"|"tool"|"mode"|"build"|"browser"|"platform">;
const bounded=(n:number)=>Math.max(0,Math.min(10000,Math.floor(n)||0));
export class Measure {
  terminal?:Operation;
  private packet:Packet;
  private started:number;
  private active=true;
  private sentStart=false;
  private snapshot:()=>TracePoint[];
  private emit:(event:Operation)=>void;
  private forget:()=>void;
  private timer:ReturnType<typeof setTimeout>;
  private requested=0;
  private confirmed=0;
  private checked:number|null=null;
  private evidence:Point[]=[];
  private copied=0;
  private detached=false;
  private journal?:CausalJournal;
  attachCausal(start:number,previous:readonly {stage:CausalStage;at:number}[],model:CausalModel){
    this.journal=new CausalJournal(start,model);
    for(const event of previous)this.journal.add(event.stage,event.at);
    this.causal("call_received",start);
  }
  causal(stage:CausalStage,at=performance.now()){if(this.active)this.journal?.add(stage,at);}
  private providerError=false;
  errorDuringCall(){this.providerError=true;}
  // El inicio y el desenlace comparten SIEMPRE el recorrido que D1 recibirá.
  flowId(){return this.packet.flow;}
  incidentKey(){return this.packet.id;}
  changeFlow(flow:string){if(!this.sentStart)this.packet.flow=flow;}
  constructor(packet:Packet,start:number,snapshot:()=>TracePoint[],emit:(event:Operation)=>void,forget:()=>void){
    this.packet=packet;this.started=start;this.snapshot=snapshot;this.emit=emit;this.forget=forget;
    // Las operaciones largas dejan constancia aun si el sistema termina el navegador.
    this.timer=setTimeout(()=>{
      // Si la cola aún no entregó la orden, se desconoce la ficha definitiva.
      // Separar ese recorrido antes de emitir el primer evento.
      if(!this.snapshot().length)this.packet.flow=this.packet.id;
      this.publish("running","none");
    },3000);
  }
  marks(requested:number,confirmed:number,checked:number|null=null){
    this.requested=bounded(requested);
    this.confirmed=Math.min(this.requested,bounded(confirmed));
    this.checked=checked===null?null:Math.min(this.confirmed,bounded(checked));
  }
  private sync(){
    const points=this.snapshot();
    if(points.length>this.copied)this.evidence.push(...points.slice(this.copied));
    this.copied=points.length;
  }
  step(stage:Point["stage"],code:Point["code"],ms=0){
    this.sync();
    this.evidence.push({stage,code,ms:Math.max(0,Math.min(300000,Math.round(ms)))});
  }
  handoff(){this.detached=true;this.forget();}
  private points(){
    this.sync();
    const points=this.evidence.slice();
    return points.length>32?[...points.slice(0,16),...points.slice(-16)]:points;
  }
  private reportPoints(){
    const points=this.points();
    if(!this.journal)return points;
    // La cronología nunca entra a classify, checkedEffect ni a la decisión clínica.
    if(points.length===32)points.splice(15,1);
    points.push({stage:"causal_trace",code:"ok",ms:0,timeline:this.journal.snapshot()});
    return points;
  }
  private publish(result:Operation["result"],signal:Signal){
    if(!this.active)return;
    if(result!=="running")this.causal(result==="interrupted"?"interrupted":"result");
    if(result==="running")this.sentStart=true;
    if(result!=="running"){this.active=false;clearTimeout(this.timer);this.forget();}
    try{
      const {requested,confirmed,checked}=this;
      const event:Operation={...this.packet,result,signal,ms:Math.min(3600000,Math.max(0,Math.round(performance.now()-this.started))),
        points:this.reportPoints(),requested,confirmed,checked};
      if(result!=="running")this.terminal=event;
      this.emit(event);
    }catch{/* Un fallo de telemetría no cambia la respuesta de Niza. */}
  }
  private obstacle?:Signal;
  startStall(reason:Signal){
    clearTimeout(this.timer);
    this.obstacle=reason;
    this.publish("running",reason);
  }
  endStall(result:"retry_ok"|"unresolved"|"rescue_timeout"|"interrupted"){
    if(!this.active||!this.obstacle)return;
    if(!this.evidence.some(p=>p.stage==="video_on"))this.step("video_off","uncertain");
    this.publish(result,this.obstacle);
  }
  redirect(){this.publish("redirected","none");}
  retry(){this.publish("retrying","none");}
  discard(){
    if(this.sentStart)this.publish("cancelled","none");
    clearTimeout(this.timer);
    this.active=false;
    this.forget();
  }
  finish(output:unknown){
    if(!this.active)return;
    try{
      const data=typeof output==="string"?JSON.parse(output):output;
      const v=data&&typeof data==="object"?data:{};
      const tool=this.packet.tool;
      const status=v.httpStatus??v.status;
      if(typeof status==="number"&&status>=400&&status<600)this.step("http",status>=500?"http_5xx":"http_4xx");
      const view=v.domView??v.state?.domView;
      if(Array.isArray(view?.controls) && view.controls.length)this.step("dom_view","ok");
      if(Array.isArray(v.domRescue?.controls) && v.domRescue.controls.length) this.step("dom_rescue","ok");
      const finding=uiDiagnosis(tool,v,(stage,code)=>this.step(stage,code));
      if(finding){
        this.publish(finding.result,finding.signal);
        return;
      }
      if(visualObstacle(tool,v)){
        this.step("navigation","blocked");
        this.publish("blocked",obstacleCode(v.message));
        return;
      }
      voiceOutcome(this.packet.tool,v,this.points(),(s,c)=>this.step(s,c));
      let result=classify(this.packet.tool,v,this.points());
      if(tools[tool][0]==="budgets" &&
          (result==="failed"||result==="blocked")){
        // Al final para no perder el motivo cuando la traza supera los 32 puntos.
        this.evidence.push({stage:"content",code:"blocked",ms:0,budgetDiagnostic:budgetDiagnostic(v)});
      }
      const points=this.points();
      if(this.checked!==null&&this.checked<this.confirmed&&result==="verified")result="mismatch";
      if(checkedEffect(tool,result,v,points,writeTools.has(tool)))this.step("effect","ok");
      const rejected=result==="failed"||result==="blocked";
      const signal=rejected&&(status===401||status===403||v.reason==="permission")?"permission":
        rejected&&(status===409||v.reason==="stale_revision"||v.reason==="source_changed")?"conflict":
        rejected&&v.reason==="timeout"?"timeout":cause(result,points,typeof navigator==="undefined"||navigator.onLine!==false);
      // Solo evidencia de diagnóstico. No modifica clasificación, permisos ni resultados.
      if(v.recovered===true)this.step("receipt_recovered","ok");
      if(v.previouslyVerified===true||v.replayed===true||v.duplicate===true||v.alreadySaved===true)this.step("receipt_previous","ok");
      if((v.reason==="same_turn_retry"||v.reason==="patient_mismatch")&&!points.some(p=>p.stage===v.reason))this.step(v.reason,"blocked");
      this.publish(result,this.providerError&&signal==="unknown"?"model":signal);
    }catch{this.publish("unknown","invalid_response");}
  }
  interrupt(why:Signal){if(this.obstacle)return this.endStall("interrupted");this.publish("interrupted",why);}
  abandon(){if(!this.detached)this.interrupt("unknown");}
}

export class ClinicalMonitor {
  observer?:(e:Operation,turn?:number)=>void;
  sourceScope="";
  private observed(e:Operation,turn?:number){
    if(/^[a-f0-9]{64}$/.test(this.sourceScope))liveScopes.set(e,this.sourceScope);
    this.emit(e);
    try{this.observer?.(e,turn);}catch{/* Solo observación. */}
  }
  private flow="";
  private expires=0;
  private scope:unknown;
  private open=new Set<Measure>();
  private emit:(event:Operation)=>void;
  readonly intent:IntentMonitor;
  readonly voice:VoiceTurns;
  private audioFlow?:string;
  private audioSeen=new Set<string>();
  private model:CausalModel="unknown";
  setCausalModel(value:unknown){this.model=causalModel(value);}
  private channelEvents:{stage:CausalStage;at:number}[]=[];
  channelEvent(stage:CausalStage,at=performance.now()){
    if(!this.causalEnabled)return;
    try{
      const last=this.channelEvents.at(-1);
      if(last?.stage===stage&&["partial","output_start"].includes(stage))return;
      this.channelEvents=[...this.channelEvents.filter(e=>at-e.at<=15000).slice(-23),{stage,at}];
      for(const m of this.open)m.causal(stage,at);
    }catch{/* Nunca participa en la autorización. */}
  }
  // Un botón o una orden directa puede detener la vista sin generar una llamada de Live.
  // No crear una intención nueva, no adjuntar texto ni alterar la ejecución.
  pauseObservation(mode:Operation["mode"],stage:import("./niza-operation-voice.ts").StopSource|"pause_released"){
    try{
      const at=Date.now();
      if(!this.flow||at>=this.expires){this.flow=crypto.randomUUID();this.expires=at+600000;this.scope=undefined;}
      this.emit({id:crypto.randomUUID(),flow:this.flow,at,mode,tool:"stop_ui_actions",
        build:typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0,
        ...device(navigator.userAgent,navigator.maxTouchPoints),result:stage==="pause_released"?"continued":"executed",
        signal:"none",ms:0,points:[{stage,code:"ok",ms:0}],requested:0,confirmed:0,checked:null});
    }catch{/* Solo diagnóstico. */}
  }
  sideObservation(mode:Operation["mode"],stage:import("./niza-sideband.ts").SideStage,flow?:string){
    if(mode==="text"||mode==="quiet")return;
    try{
      if(!flow&&this.audioSeen.has(stage))return;
      if(!flow)this.audioSeen.add(stage);
      this.audioFlow??=crypto.randomUUID();
      const uncertain=["side_missing","side_unavailable","side_uncertain","side_error","side_lost"].includes(stage);
      this.emit({id:crypto.randomUUID(),flow:flow??this.audioFlow,at:Date.now(),mode,tool:"audio_route_check",
        build:typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0,
        ...device(navigator.userAgent,navigator.maxTouchPoints),result:uncertain?"waiting":"read",signal:"none",
        ms:0,points:[{stage,code:uncertain?"uncertain":"ok",ms:0}],requested:0,confirmed:0,checked:null});
    }catch{/* Solo códigos técnicos. */}
  }
  audioObservation(mode:Operation["mode"],stage:AudioStage,code:AudioCode,recovery?:{id:string;ms:number},measures:Partial<Record<AudioMeasure,number>>={},linked?:Operation,recordingId?:string){
    if(mode==="text"||mode==="quiet"&&!linked&&!stage.startsWith("audio_recovery_"))return;
    if(stage.startsWith("audio_recovery_"))this.channelEvent(stage==="audio_recovery_requested"?"backup_requested":stage==="audio_recovery_completed"?"backup_completed":stage.includes("overlap")?"backup_overlap":"backup_lost");
    const key=stage+":"+code;
    if(!recovery&&!linked&&!stage.startsWith("audio_capture_")){if(this.audioSeen.has(key))return;this.audioSeen.add(key);}
    try{
      this.audioFlow??=crypto.randomUUID();
      const ms=recovery?Math.max(0,Math.min(60_000,Math.round(recovery.ms))):0;
      this.emit({id:crypto.randomUUID(),flow:linked?.flow??recovery?.id??this.audioFlow,at:Date.now(),
        build:typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0,
        ...device(navigator.userAgent,navigator.maxTouchPoints),mode,tool:"audio_route_check",
        result:code==="failed"?"failed":code==="ok"?"read":"waiting",signal:code==="failed"?(stage==="audio_connection"?"connection":"audio"):"none",
        ms,points:[{stage,code,ms,...(linked?{recordingFor:linked.id}:{}),...(recordingId?{recordingId}:{})},...(Object.entries(measures) as [AudioMeasure,number][]).map(([measure,value])=>({stage:measure,code:"ok" as const,ms:value}))],requested:0,confirmed:0,checked:null});
    }catch{/* solo diagnóstico */}
  }
  private causalEnabled:boolean;
  constructor(emit:(event:Operation)=>void=event=>reports().push(event),causalEnabled=false){
    this.causalEnabled=causalEnabled;
    this.emit=emit;
    this.intent=new IntentMonitor((report,turn)=>{
      this.observed({...report,tool:"intent_review",id:crypto.randomUUID(),flow:report.flow??crypto.randomUUID(),
        build:typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0,
        ...device(navigator.userAgent,navigator.maxTouchPoints),requested:0,confirmed:0,checked:null},turn);
    },tools);
    this.voice=new VoiceTurns(this.intent);
  }
  begin(rawName:string,mode:Operation["mode"],start:number,snapshot:()=>TracePoint[],scope?:unknown,args:Record<string,unknown>={},turn?:number){
    const mapped=actionName(rawName,args);
    const name=isTool(mapped)&&mapped!=="intent_review"?mapped:"unknown_tool";
    try{
      const at=Date.now();
      if(name==="find_patient"||name==="fill_new_patient_form"&&args.differentPerson===true||at>=this.expires||scope!=null&&this.scope!=null&&this.scope!==scope){
        this.flow=crypto.randomUUID();
        this.expires=at+600000;
        this.scope=undefined;
      }
      // La referencia vive solo en memoria para separar recorridos. Jamás se serializa.
      if(scope!=null&&name!=="find_patient")this.scope=scope;
      const packet={id:crypto.randomUUID(),flow:this.flow,at,mode,tool:name,
        build:typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0,
        ...device(navigator.userAgent,navigator.maxTouchPoints)};
      const observeIntent=this.intent.call(name,start,args,turn);
      const measure=new Measure(packet,start,snapshot,event=>{this.observed(event,turn);observeIntent?.(event);},()=>this.open.delete(measure));
      if(this.causalEnabled)measure.attachCausal(start,this.channelEvents.filter(e=>e.at<=start),mode==="text"?"chat":this.model);
      if(tools[name][0]==="budgets")measure.step("presupuesto","ok");
      voiceContext(name,args,(s,c)=>measure.step(s,c));
      this.open.add(measure);
      return measure;
    }catch{return;}
  }
  // Subacciones de una secuencia. La operación solo se invoca una vez.
  async nested<T>(name:string,mode:Operation["mode"],scope:unknown,run:()=>Promise<T>|T,turn?:number):Promise<T>{
    const call=this.begin(name,mode,performance.now(),()=>[],scope,{},turn);
    try{
      const output=await run();
      call?.finish(output);
      return output;
    }catch(error){
      call?.step("result",error instanceof Error&&["TimeoutError","AbortError"].includes(error.name)?"timeout":"network_or_exception");
      call?.finish({ok:false});
      throw error;
    }
  }
  scopeFor(m:Measure,id:number){
    if(!this.open.has(m))return;
    if(this.scope!=null&&this.scope!==id){
      try{this.flow=crypto.randomUUID();m.changeFlow(this.flow);}catch{return;}
    }
    this.scope=id;
  }
  modelError(){for(const m of this.open)m.errorDuringCall();}
  stop(why:Signal){
    for(const m of this.open)m.interrupt(why);
    this.voice.stop();
    this.intent.stop(why);
    this.scope=undefined;this.expires=0;this.flow="";this.channelEvents=[];
  }
}


