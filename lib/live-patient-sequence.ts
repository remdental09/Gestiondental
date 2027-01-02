import type {EditStep} from "./niza-edit-signals.ts";
import {readWhole,type LiveRead} from "./live-write-verify.ts";

const steps=["ultima_evolucion","imagenes_recientes","pagos_recientes"] as const;
type Step=typeof steps[number];
type Data=Record<string,unknown>;
const object=(v:unknown):Data|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Data:null;
const id=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const step=(v:unknown):v is Step=>steps.some(s=>s===v);

export const patientSequenceTool={
  type:"function" as const,name:"consult_patient_sequence",strict:false,
  description:"Reúne en orden las consultas pedidas de una sola ficha identificada. Solo lectura. Las imágenes son referencias y los pagos son abonos, no saldo.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","steps"],properties:{
    patientId:{type:"integer",minimum:1},steps:{type:"array",items:{type:"string",enum:[...steps]},minItems:1,maxItems:3}
  }}
};

class ContextChanged extends Error {}
class Unavailable extends Error {}

// Los resultados solo viven durante esta llamada. La cola del panel conserva el orden entre órdenes.
export async function runPatientSequence(args:Data,current:()=>boolean,read:LiveRead,parallel=false){
  const {patientId,steps:requested}=args;
  if(!id(patientId)||!Array.isArray(requested)||!requested.length||requested.length>3||!requested.every(step)){
    return {done:false,error:"Identifica una ficha y solicita solo consultas admitidas."};
  }
  const plan=[...new Set<Step>(requested)];
  const completed:Step[]=[], pending:Step[]=[];
  const results:Partial<Record<Step,Data>>={};
  const check=()=>{if(!current())throw new ContextChanged()};
  const fetchRead=async(name:string,extra:Data={})=>{
    const value=object(await readWhole(async(tool,input)=>{
      check();
      const response=await read(tool,input);
      check();
      return response;
    },name,{patientId,...extra}));
    check();
    if(!value||value.error||value.found===false||value.blocked||value.partial)throw new Unavailable();
    const owner=object(value.patient);
    if((owner&&owner.id!==patientId)||(value.patientId!==undefined&&value.patientId!==patientId))throw new ContextChanged();
    return value;
  };
  const load=async(kind:Step):Promise<Data>=>{
    if(kind==="ultima_evolucion"){
      const list=await fetchRead("list_patient_evolutions");
      if(!Array.isArray(list.evolutions)||object(list.patient)?.id!==patientId)throw new Unavailable();
      if(!list.evolutions.length)return {empty:true};
      const evolutionId=object(list.evolutions[0])?.id;
      if(!id(evolutionId))throw new Unavailable();
      const note=object((await fetchRead("get_evolution",{evolutionId})).evolution);
      if(!note||note.patientId!==patientId||note.id!==evolutionId)throw new ContextChanged();
      if(note.status==="anulada"||typeof note.body!=="string"||!note.body.trim())throw new Unavailable();
      return {id:evolutionId,date:note.clinicalDate,title:note.title,body:note.body.slice(0,2200),truncated:note.body.length>2200};
    }
    const images=kind==="imagenes_recientes";
    const list=await fetchRead(images?"list_patient_images":"list_patient_payments",{limit:3});
    const rows=images?list.images:list.payments;
    if(!Array.isArray(rows)||list.found!==true||(images?list.patientId!==patientId:object(list.patient)?.id!==patientId))throw new Unavailable();
    const items=rows.slice(0,3).map(entry=>{
      const row=object(entry);
      if(!row||!id(row.id))throw new Unavailable();
      if(row.patientId!==undefined&&row.patientId!==patientId)throw new ContextChanged();
      if(images){
        if(typeof row.kind!=="string")throw new Unavailable();
        return {id:row.id,kind:row.displayType??row.kind,tooth:row.tooth,addedAt:row.addedAt};
      }
      if(typeof row.amount!=="number"||!Number.isFinite(row.amount)||typeof row.paidOn!=="string")throw new Unavailable();
      return {id:row.id,paidOn:row.paidOn,amount:row.amount,method:row.method};
    });
    return {items,more:list.nextOffset!=null};
  };
  try{
    // Solo el servidor anticipa lecturas independientes de la orden validada.
    // El detalle de la evolución sigue dependiendo de la lista de esta ficha.
    if(parallel){
      const values=await Promise.all(plan.map(async kind=>{
        try{return await load(kind)}
        catch(error){if(error instanceof ContextChanged)throw error;return undefined}
      }));
      check();
      plan.forEach((kind,i)=>{
        const value=values[i];
        if(value){results[kind]=value;completed.push(kind)}
        else pending.push(kind);
      });
    }else for(const kind of plan){
      check();
      try{results[kind]=await load(kind);completed.push(kind)}
      catch(error){
        if(error instanceof ContextChanged)throw error;
        check();
        pending.push(kind);
      }
    }
    check();
    return {patientId,done:!pending.length,partial:!!pending.length&&!!completed.length,completed,pending,results,
      message:pending.length?"Informa lo pendiente. Si se solicita reintentar, consulta solo esos pasos.":"Consultas terminadas. No se modificó la ficha."};
  }catch{
    return {done:false,blocked:true,error:"Cambió la ficha, sesión o identidad. Descarté la consulta completa."};
  }
}

// Seguimiento de una orden mixta. No ejecuta escrituras ni guarda argumentos, textos o importes.
const tasks=["save_clinical_review","save_periodontal_exam","register_budget_payment","create_appointment","move_app_appointment","fill_clinical_document"] as const;
type Task=typeof tasks[number];
type State="omitido"|"pendiente"|"confirmar"|"revisar"|"verificado";
const task=(v:unknown):v is Task=>tasks.some(t=>t===v);
export const trackTasksTool={
  type:"function" as const,name:"track_patient_tasks",strict:false,
  description:"Organiza una orden con varias escrituras distintas de la ficha actual. start inicia seguimiento, status consulta, skip omite el paso actual tras autorización verbal, clear termina solo el seguimiento. No ejecuta ni autoriza acciones.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","action"],properties:{
    patientId:{type:"integer",minimum:1},action:{type:"string",enum:["start","status","skip","clear"]},
    tasks:{type:"array",items:{type:"string",enum:[...tasks]},minItems:2,maxItems:6}
  }}
};

export class PatientTasks {
  private patient?:number;
  private states=new Map<Task,State>();
  private until=0;
  private revision=0;
  private skipApproval?:{token:string;revision:number;expires:number};
  private reset(){this.skipApproval=undefined;this.revision++;this.patient=undefined;this.states.clear();this.until=0}
  private sync(patient:unknown,now:number){
    if(now>=this.until||id(patient)&&patient!==this.patient)this.reset();
    else if(!id(patient))this.skipApproval=undefined;
  }
  private summary(){
    const pending=Array.from(this.states).filter(([,s])=>s!=="verificado"&&s!=="omitido");
    const omitted=Array.from(this.states).filter(([,s])=>s==="omitido").map(([name])=>name);
    return {steps:Object.fromEntries(this.states),next:pending[0]?.[0]??null,omitted,finished:this.states.size>0&&!pending.length,allVerified:this.states.size>0&&!pending.length&&!omitted.length};
  }
  control(args:Data,patient:unknown,now=Date.now()){
    this.sync(patient,now);
    if(!id(patient)||args.patientId!==patient)return {error:"Comprueba la ficha abierta."};
    if(args.action==="clear"){this.reset();return {cleared:true,message:"Se terminó el seguimiento. No se deshizo ninguna acción."}}
    if(args.action==="skip"){
      const next=this.summary().next;
      if(!next)return {error:"No hay pasos pendientes."};
      const approval=this.skipApproval;
      this.skipApproval=undefined;
      if(!approval||approval.token!==args.confirmationId||approval.revision!==this.revision||now>=approval.expires){
        const token=crypto.randomUUID();
        this.skipApproval={token,revision:this.revision,expires:now+120000};
        const labels:Record<Task,string>={save_clinical_review:"la evolución",save_periodontal_exam:"el periodontograma",register_budget_payment:"el abono",create_appointment:"la cita",move_app_appointment:"el cambio de cita",fill_clinical_document:"el documento"};
        return {needsVoiceConfirmation:true,confirmationId:token,question:"¿Dejo sin verificar "+labels[next]+" y continúo solo con lo independiente? Esto no revierte operaciones.",...this.summary()};
      }
      this.states.set(next,"omitido");this.revision++;
      return {...this.summary(),message:"Paso omitido. No se verificó ni se deshizo. Continúa solo si el paso siguiente es independiente."};
    }
    if(args.action==="start"){
      const list=args.tasks;
      if(!Array.isArray(list)||list.length<2||list.length>tasks.length||!list.every(task)||new Set(list).size!==list.length)return {error:"Indica acciones distintas de la misma ficha."};
      if(this.states.size&&!this.summary().finished)return {error:"Hay una orden pendiente. Revisa su estado antes de sustituirla.",...this.summary()};
      this.reset();this.patient=patient;this.until=now+600000;
      for(const name of list)this.states.set(name,"pendiente");
    }else if(args.action!=="status")return {error:"Acción no disponible."};
    return {found:!!this.states.size,...this.summary()};
  }
  // La cola serializa las llamadas. Esta comprobación precede al consumo del sí y a cualquier escritura.
  awaitingConfirmation(name:string){return task(name)&&this.states.get(name)==="confirmar"}
  // Una interrupción anterior al envío no equivale a una escritura sin verificar.
  paused(patient:unknown,now=Date.now()){
    this.sync(patient,now);
    this.skipApproval=undefined;
    return id(patient)&&patient===this.patient&&now<this.until&&this.states.size?this.summary():undefined;
  }
  before(name:string,args:Data,patient:unknown,now=Date.now()){
    if(!task(name)||!this.states.has(name))return;
    if(name==="fill_clinical_document"&&!args.save&&!args.emit&&!args.email&&!args.print)return;
    const stop=(editSignal:EditStep,message:string)=>({blocked:true,done:false,editSignal,message,taskProgress:this.summary()});
    if(!id(patient)&&now<this.until){
      this.skipApproval=undefined;
      return {blocked:true,done:false,taskProgress:undefined,editSignal:"edit_step_patient" as const,message:"La orden está en pausa. Vuelve a la ficha original y consulta el estado antes de continuar."};
    }
    if(patient!==this.patient||now>=this.until){
      const reason=now>=this.until?"edit_step_expired":"edit_step_patient";
      this.reset();
      return stop(reason,"Cambió la ficha o venció la orden. Identifica al paciente y revisa los registros antes de continuar.");
    }
    if((args.patientId!==patient && (args.patientId!==undefined||name==="create_appointment"||name==="move_app_appointment"))||args.newPatient===true)
      return stop("edit_step_patient","La orden corresponde a otra ficha. No se ejecutó el paso.");
    const state=this.states.get(name);
    if(state==="verificado"||state==="omitido")return stop("edit_step_closed","Paso ya cerrado en esta orden. No lo repitas. Para otra solicitud inicia un seguimiento nuevo o termina el actual.");
    if(name!==this.summary().next)return stop("edit_step_pending","Primero resuelve el paso pendiente. No se ejecutó esta acción.");
    if(state==="revisar")return stop("edit_step_uncertain","Relee el registro antes de continuar. No repitas la escritura. Puedes omitir este paso por voz o terminar el seguimiento.");
  }
  observe(name:string,args:Data,value:Data,patient:unknown,now=Date.now()){
    this.sync(patient,now);
    if(!task(name)||!this.states.has(name)||!id(patient)||args.patientId!==undefined&&args.patientId!==patient)return;
    if(name==="fill_clinical_document"&&!args.save&&!args.emit)return;
    if(this.states.get(name)==="verificado"||this.states.get(name)==="omitido"||name!==this.summary().next)return;
    this.revision++;
    this.skipApproval=undefined;
    const mismatch=value.patientId!==undefined&&value.patientId!==patient;
    const verified=!mismatch&&!value.uncertain&&value.ok!==false&&value.done!==false&&!value.error&&!value.verificationFailed&&!value.verificationUnavailable&&!value.partial&&!value.blocked&&
      !value.needsVoiceConfirmation&&!value.needsConfirmation&&value.verified===true&&
      (value.saved===true||value.emitted===true)&&(!args.emit||value.emitted===true)&&(!args.email||value.emailed===true);
    const asks=!mismatch&&!value.uncertain&&!value.saved&&!value.emitted&&!value.verificationFailed&&(value.needsVoiceConfirmation||value.needsConfirmation);
    this.states.set(name,verified?"verificado":asks?"confirmar":"revisar");
    return this.summary();
  }
}
