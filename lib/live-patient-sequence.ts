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
export async function runPatientSequence(args:Data,current:()=>boolean,read:LiveRead){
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
    for(const kind of plan){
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
type State="pendiente"|"confirmar"|"revisar"|"verificado";
const task=(v:unknown):v is Task=>tasks.some(t=>t===v);
export const trackTasksTool={
  type:"function" as const,name:"track_patient_tasks",strict:false,
  description:"Organiza una orden con varias escrituras distintas de la ficha actual. start inicia seguimiento, status consulta, clear termina solo el seguimiento. No ejecuta ni autoriza acciones.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","action"],properties:{
    patientId:{type:"integer",minimum:1},action:{type:"string",enum:["start","status","clear"]},
    tasks:{type:"array",items:{type:"string",enum:[...tasks]},minItems:2,maxItems:6}
  }}
};

export class PatientTasks {
  private patient?:number;
  private states=new Map<Task,State>();
  private until=0;
  private reset(){this.patient=undefined;this.states.clear();this.until=0}
  private sync(patient:unknown,now:number){
    if(patient!==this.patient||now>=this.until)this.reset();
  }
  private summary(){
    const pending=Array.from(this.states).filter(([,s])=>s!=="verificado");
    return {steps:Object.fromEntries(this.states),next:pending[0]?.[0]??null,allVerified:this.states.size>0&&!pending.length};
  }
  control(args:Data,patient:unknown,now=Date.now()){
    this.sync(patient,now);
    if(!id(patient)||args.patientId!==patient)return {error:"Comprueba la ficha abierta."};
    if(args.action==="clear"){this.reset();return {cleared:true,message:"Se terminó el seguimiento. No se deshizo ninguna acción."}}
    if(args.action==="start"){
      const list=args.tasks;
      if(!Array.isArray(list)||list.length<2||list.length>tasks.length||!list.every(task)||new Set(list).size!==list.length)return {error:"Indica acciones distintas de la misma ficha."};
      if(this.states.size&&!this.summary().allVerified)return {error:"Hay una orden pendiente. Revisa su estado antes de sustituirla.",...this.summary()};
      this.reset();this.patient=patient;this.until=now+600000;
      for(const name of list)this.states.set(name,"pendiente");
    }else if(args.action!=="status")return {error:"Acción no disponible."};
    return {found:!!this.states.size,...this.summary()};
  }
  observe(name:string,args:Data,value:Data,patient:unknown,now=Date.now()){
    this.sync(patient,now);
    if(!task(name)||!this.states.has(name)||!id(patient)||args.patientId!==undefined&&args.patientId!==patient)return;
    if(name==="fill_clinical_document"&&!args.save&&!args.emit)return;
    if(this.states.get(name)==="verificado")return;
    const mismatch=value.patientId!==undefined&&value.patientId!==patient;
    const verified=!mismatch&&!value.uncertain&&value.ok!==false&&value.done!==false&&!value.error&&!value.verificationFailed&&!value.verificationUnavailable&&!value.partial&&!value.blocked&&
      !value.needsVoiceConfirmation&&!value.needsConfirmation&&value.verified===true&&
      (value.saved===true||value.emitted===true)&&(!args.emit||value.emitted===true)&&(!args.email||value.emailed===true);
    this.states.set(name,verified?"verificado":value.needsVoiceConfirmation||value.needsConfirmation?"confirmar":"revisar");
    return this.summary();
  }
}
