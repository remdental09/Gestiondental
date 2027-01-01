// Solo dimensiones cerradas. Ningún texto del dictado o identificador sale del navegador.
const targets:Record<string,string>={
 createPatient:"ingreso",updatePatient:"editarFicha",addAppointment:"cita",updateAppointment:"moverCita",
 addNote:"evoluciones",updateEvolution:"correccion",setToothStatus:"odontograma",setToothSurface:"odontograma",
 syncEvolutionOdontogram:"odontograma",applyToothDictation:"odontograma",addBudget:"presupuestos",addBudgetItems:"presupuestos",
 updateBudget:"presupuestos",addPayment:"pagos",savePerio:"periodontograma",setBudgetItemDone:"avance",
 create_appointment:"cita",move_appointment:"moverCita",register_budget_payment:"pagos",save_budget_draft:"presupuestos",
 mark_teeth:"odontograma",set_tooth_surface:"odontograma",set_tooth_status:"odontograma",save_clinical_review:"evoluciones",
 save_reviewed_evolution:"evoluciones",revise_existing_evolution:"correccion",find_patient:"buscar",open_patient_record:"ficha",
 fill_new_patient_form:"ingreso",search_budget_tariffs:"aranceles",make_budget:"borrador",edit_budget_draft:"borrador",complete_budget_treatment:"avance",
 structure_clinical_evolution:"dictado",get_appointment_availability:"disponibilidad",search_agenda_availability:"disponibilidad"
};
const modules=["evoluciones","historial","odontograma","periodontograma","imagenes","cadcam","productos","endodoncia","implantologia","ortodoncia","presupuestos","pagos","aranceles","examenes-pases"];
const allowed=new Set([...modules,...Object.values(targets)]);
export function parseUsage(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 const {source,task,result,seconds,previous}=r;
 if(Object.keys(r).length!==5||typeof source!=="string"||!["voz","api","menu","formulario","turnos","habla"].includes(source)||
 typeof task!=="string"||!allowed.has(task)||typeof previous!=="string"||previous!=="inicio"&&!allowed.has(previous)||
 typeof result!=="string"||!["abrir","respuesta","error","pregunta","verificado","aceptado","parcial","salida","repetida","uno","dos","tres","cuatroMas"].includes(result)||
 typeof seconds!=="number"||![0,1,3,10,30,60].includes(seconds))return null;
 return {source,task,result,seconds,previous};
}
export function outcome(r:Record<string,unknown>){
 if(r.partial||r.uncertain||r.verificationFailed)return "parcial";
 if(r.error||r.blocked||r.ok===false)return "error";
 if(r.needsConfirmation||r.needsVoiceConfirmation||r.nextQuestion||r.question||r.needsOverlapConfirmation)return "pregunta";
 return r.verified===true?"verificado":"respuesta";
}
const last=new Map<string,{task:string;at:number;result:string}>();
export function measure(source:"voz"|"menu"|"api"|"formulario"|"turnos"|"habla",name:unknown,result:string,ms=0){
 if(typeof name!=="string")return;
 const task=source==="menu"?name:Object.hasOwn(targets,name)?targets[name]:"";
 if(!allowed.has(task))return;
 const prior=last.get(source),at=Date.now();
 const previous=prior&&at-prior.at<300000?prior.task:"inicio";
 const seconds=[60,30,10,3,1].find(t=>ms>=t*1000)??0;
 const event=parseUsage({source,task,result:source==="voz"&&result==="pregunta"&&prior?.result==="pregunta"&&previous===task?"repetida":result,seconds,previous});
 if(!event)return;
 last.set(source,{task,at,result});
 try{void fetch("/api/visit-usage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(event),keepalive:true}).catch(()=>{});}catch{/* No interrumpir la atención. */}
}
export function resetSequence(){last.clear()}
export function ranked<T extends {value:string}>(tabs:T[],history:string[]){
 const score=(key:string)=>history.filter(h=>h===key).length;
 return [...tabs].sort((a,b)=>score(b.value)-score(a.value));
}
export function remember(scope:string,tab?:string):string[]{
 if(!scope)return [];
 try{
 const key="sd:modules:v1:"+scope;
 const raw:unknown=JSON.parse(localStorage.getItem(key)||"[]");
 const recent:string[]=Array.isArray(raw)?raw.filter(t=>modules.includes(t)).slice(-40):[];
 if(tab&&modules.includes(tab)){recent.push(tab);localStorage.setItem(key,JSON.stringify(recent.slice(-40)))}
 return recent.slice(-40);
 }catch{return []}
}

export function countBand(n:number){
 return n>=4?"cuatroMas":n===3?"tres":n===2?"dos":"uno";
}
// Salida sin guardar no implica un error. Una consulta puede terminar sin escritura.
export class FlowMeter{
 private name="";
 private clicks=0;
 private start=0;
 open(name:string){this.name=name;this.start=Date.now();this.clicks=0}
 touch(){if(this.name)this.clicks++}
 accept(action:unknown){if(this.name===action)this.close(true)}
 close(accepted=false){
  if(this.name&&this.clicks)measure("formulario",this.name,accepted?countBand(this.clicks):"salida",Date.now()-this.start);
  this.name="";
 }
}
export class VoiceMeter{
 private turns=0;
 private speech=0;
 private start=0;
 heard(now=Date.now()){if(!this.turns)this.start=now;this.turns++}
 finish(tool:string,result:string,speech:number,now=Date.now()){
  if(!this.turns||!Object.hasOwn(targets,tool)||!["verificado","error","parcial"].includes(result))return;
  measure("turnos",tool,countBand(this.turns),now-this.start);
  measure("habla",tool,result,Math.max(0,speech-this.speech)*1000);
  this.turns=0;this.speech=speech;
 }
}
