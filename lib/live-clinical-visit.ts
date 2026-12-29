import type {EditStep} from "./niza-edit-signals.ts";

type Data=Record<string,unknown>;
const steps=["evolucion","odontograma","especialidad","tratamiento","disponibilidad","presupuesto","pago","cita"] as const;
type Step=typeof steps[number];
type State="pendiente"|"confirmar"|"revisar"|"verificado"|"omitido";
const record=(v:unknown):Data|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Data:null;
const id=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const isStep=(v:unknown):v is Step=>steps.some(s=>s===v);
const names:Record<Step,readonly string[]>={
 evolucion:["save_clinical_review","save_reviewed_evolution","revise_existing_evolution"],
 odontograma:["mark_teeth","set_tooth_status","set_tooth_surface"],
 especialidad:["consult_specialty_record"],
 tratamiento:["complete_budget_treatment"],
 presupuesto:["save_budget_draft"],
 pago:["register_budget_payment"],
 cita:["create_appointment"],
 disponibilidad:["get_appointment_availability","search_agenda_availability"],
};
export const visitTool={
 type:"function" as const,name:"coordinate_clinical_visit",strict:false,
 description:"Coordina una orden de varios módulos de una misma atención. start indica solo los pasos solicitados, en orden. status informa el resultado, skip omite el paso actual sin deshacer nada, finish cierra el seguimiento. Ejecuta cada paso con su herramienta habitual y las autorizaciones correspondientes. No inventa datos clínicos.",
 parameters:{type:"object",additionalProperties:false,required:["patientId","action"],properties:{
 patientId:{type:"integer",minimum:1},action:{type:"string",enum:["start","status","skip","finish"]},
 steps:{type:"array",minItems:2,maxItems:steps.length,items:{type:"string",enum:[...steps]}}
 }}};
export class ClinicalVisit {
 private patient?:number;
 private states=new Map<Step,State>();
 private until=0;
 private reset(){this.patient=undefined;this.states.clear();this.until=0}
 private sync(patient:unknown){if(id(patient)&&patient!==this.patient)this.reset()}
 focus(patient:unknown){if(patient!==this.patient)this.reset()}
 private summary(){
  const rows=Array.from(this.states);const next=rows.find(([,s])=>s!=="verificado"&&s!=="omitido");
  return {steps:Object.fromEntries(rows),next:next?.[0]??null,finished:!!rows.length&&!next,
   allVerified:!!rows.length&&rows.every(([,s])=>s==="verificado")};
 }
 control(args:Data,patient:unknown,now=Date.now()){
  this.sync(patient);
  if(!id(patient)||args.patientId!==patient)return {error:"Comprueba la ficha abierta."};
  if(args.action==="finish"){const summary=this.summary();this.reset();return {...summary,closed:true}}
  if(args.action==="start"){
   if(this.states.size&&now>=this.until)return {error:"Relee los comprobantes y cierra la atención vencida.",...this.summary()};
   if(!Array.isArray(args.steps)||args.steps.length<2||args.steps.length>steps.length||!args.steps.every(isStep)||new Set(args.steps).size!==args.steps.length)return {error:"Indica pasos distintos y en orden."};
   if(this.states.size&&!this.summary().finished)return {error:"Hay una atención pendiente. Consulta su estado antes de cerrarla.",...this.summary()};
   this.reset();this.patient=patient;this.until=now+600000;
   for(const s of args.steps as Step[])this.states.set(s,"pendiente");
  }else if(args.action==="skip"){
   const next=this.summary().next;if(!next)return {error:"No hay pasos pendientes."};
   this.states.set(next,"omitido");
  }else if(args.action!=="status")return {error:"Acción desconocida."};
  return {active:!!this.states.size&&now<this.until,expired:!!this.states.size&&now>=this.until,...this.summary()};
 }
 // Una interrupción anterior al envío no equivale a una escritura sin verificar.
 paused(patient:unknown,now=Date.now()){
   this.sync(patient);
   return id(patient)&&patient===this.patient&&now<this.until&&this.states.size?this.summary():undefined;
 }
 before(name:string,args:Data,patient:unknown,now=Date.now()){
  this.sync(patient);
  const step=Array.from(this.states.keys()).find(s=>names[s].includes(name));
  if(!step)return;
  const stop=(editSignal:EditStep,message:string)=>({blocked:true,done:false,editSignal,message,...this.summary()});
  if(now>=this.until)return stop("edit_step_expired","La atención venció. Consulta el estado, relee los comprobantes y cierra el seguimiento antes de iniciar otra orden.");
  if(patient!==this.patient||args.patientId!==undefined&&args.patientId!==this.patient)return stop("edit_step_patient","Comprueba la ficha original.");
  if(step==="cita"&&(args.patientId!==patient||args.newPatient===true))return stop("edit_step_patient","Agenda solo para la ficha activa con su identificador.");
  if(this.states.get(step)==="verificado"||this.states.get(step)==="omitido")return stop("edit_step_closed","Este paso ya se cerró. No lo repitas.");
  if(this.summary().next!==step)return stop("edit_step_pending","Resuelve primero el paso pendiente de la atención.");
  if(this.states.get(step)==="revisar"&&step!=="disponibilidad"&&step!=="especialidad")return stop("edit_step_uncertain","Relee el registro antes de repetir una escritura. Revisa o cierra el seguimiento.");
 }
 observe(name:string,value:Data,patient:unknown,now=Date.now(),requestPatient?:unknown){
  this.sync(patient);
  if(patient!==this.patient||!id(patient))return;
  const step=Array.from(this.states.keys()).find(s=>names[s].includes(name));
  if(!step||this.summary().next!==step)return;
  if(this.states.get(step)==="revisar"&&step!=="disponibilidad"&&step!=="especialidad")return this.summary();
  const owners=[requestPatient,value.patientId,record(value.patient)?.id,record(value.evolution)?.patientId,record(value.appointment)?.patient_id].filter(owner=>owner!==undefined);
  if(owners.some(owner=>owner!==patient)||(!owners.length&&value.verified===true)){this.states.set(step,"revisar");return this.summary()}
  if(value.needsVoiceConfirmation||value.needsConfirmation||value.needsOverlapConfirmation){this.states.set(step,"confirmar");return this.summary()}
  if(value.inProgress||value.nextQuestion||value.askTarget||value.ready)return;
  const failed=!!(value.error||value.blocked||value.verificationFailed||value.uncertain||value.partial);
  const ok=!failed&&value.ok!==false&&(step==="cita"?value.created===true&&value.verified===true&&record(value.appointment)?.patient_id===patient&&id(record(value.appointment)?.id):
   step==="pago"||step==="presupuesto"?value.saved===true&&value.verified===true&&value.patientId===patient&&id(value.budgetId)&&(step!=="pago"||id(value.paymentId)):
   step==="especialidad"?value.found===true&&value.patientId===patient:
   step==="disponibilidad"?(name==="search_agenda_availability"
    ?typeof value.from==="string"&&typeof value.to==="string"&&Array.isArray(value.slots)&&record(value.sources)?.googleCheck==="live_enabled_calendars"
    :typeof value.day==="string"&&(typeof value.available==="boolean"||value.available===null)&&value.calendarRefresh==="completed"):
   value.verified===true&&(value.saved===true||value.updated===true||value.marked===true));
  if(ok){
   this.states.set(step,"verificado");
   if(name==="save_clinical_review"&&value.stage==="verified"&&id(value.evolutionId)&&!value.noteOnly&&Array.isArray(value.checkedSteps)){
    for(const done of ["odontograma","pago","cita","presupuesto"] as const){
     if(this.states.get(done)==="pendiente"&&value.checkedSteps.includes(done))this.states.set(done,"verificado");
    }
   }
  }
  else if(value.created===true||value.uncertain||value.verificationFailed||value.partial||value.saved===true||typeof value.applied==="number"&&value.applied>0||step==="disponibilidad")this.states.set(step,"revisar");
  return this.summary();
 }
}

// Relectura exclusiva del folio y la fila elegidos. La escritura usa la versión del servidor.
export type TreatmentRow={budgetId:number;index:number;label:string;doneOn?:string};
export function selectTreatment(budgets:unknown,patientId:number,budgetId:number,index:number):TreatmentRow|null{
 if(!Array.isArray(budgets)||!id(patientId)||!id(budgetId)||!Number.isSafeInteger(index)||index<0)return null;
 const b=budgets.map(record).find(x=>x?.id===budgetId&&x.patientId===patientId);
 if(!b||b.status==="Alta"||b.isAlternative||/anul|rechaz/i.test(String(b.status))||!Array.isArray(b.items))return null;
 const item=record(b.items[index]);
 if(!item||typeof item.label!=="string"||!item.label.trim()||item.doneOn||item.status==="desevolucion")return null;
 return {budgetId,index,label:item.label};
}
export const treatmentTool={
 type:"function" as const,name:"complete_budget_treatment",strict:false,
 description:"Marca como realizada una prestación expresamente indicada. Identifica primero folio e identificador treatmentRef con list_patient_budgets. La primera llamada pregunta por voz y no guarda. Tras el sí repite los mismos datos con confirmationId.",
 parameters:{type:"object",additionalProperties:false,required:["patientId","budgetId","treatmentRef","doneOn"],properties:{
 patientId:{type:"integer",minimum:1},budgetId:{type:"integer",minimum:1},treatmentRef:{type:"string"},
 doneOn:{type:"string",description:"Fecha de realización AAAA-MM-DD"}
 }}};


/** Las filas antiguas quedan vinculadas a la versión completa consultada. */
export async function treatmentRefs(items:readonly {itemId?:string}[],version:string){
 const digest=items.some(item=>!item.itemId)
   ?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(version))),byte=>byte.toString(16).padStart(2,"0")).join("")
   :"";
 return items.map((item,index)=>item.itemId?"id/"+item.itemId:"version/"+digest+"/"+index);
}
export function treatmentIndex(refs:string[],ref:string){
 const index=refs.indexOf(ref);
 return index>=0&&refs.lastIndexOf(ref)===index?index:-1;
}
