type Row=Record<string,unknown>;
export type ClinicalAlert={kind:string;message:string};
const obj=(v:unknown):Row|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Row:null;
const fold=(v:unknown)=>typeof v==="string"?v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim():"";
const tooth=(v:unknown)=>typeof v==="number"&&Number.isInteger(v)&&/^[1-8][1-8]$/.test(String(v))?String(v):null;
export function clinicalAlerts(input:{
 chart?:Row|null; proposed?:Row; treatments?:Row[]; notes?:Row[];
 controls?:Row[]; images?:Row[]; orders?:Row[]; today:string;
}):ClinicalAlert[]{
 const alerts:ClinicalAlert[]=[];
 const add=(kind:string,message:string)=>{if(!alerts.some(a=>a.message===message))alerts.push({kind,message});};
 const chart= input.chart??{};
 const statuses=obj(chart.teeth)??{};
 const proposed=input.proposed??{};
 for(const change of Array.isArray(proposed.teeth)?proposed.teeth:[]){
  const row=obj(change);if(!row)continue;
  const id=tooth(row.tooth),old=id?fold(statuses[id]):"",next=fold(row.status);
  if(id&&old&&next&&old!==next) add("odontograma",`Pieza ${id[0]}.${id[1]}: el odontograma registra «${String(statuses[id])}» y el dictado propone «${String(row.status)}». Revisa el cambio.`);
 }
 for(const t of input.treatments??[]){
  if(t.status!=="pendiente"&&t.status!=="iniciada")continue;
  const phrase=fold(t.clinicalSentence).replace(/[.]$/,"");
  if(!phrase||phrase.length<12)continue;
  const note=(input.notes??[]).find(n=>n.clinicalDate===input.today&&fold(n.body).includes(phrase));
  if(note)add("tratamiento",`La evolución de hoy contiene «${String(t.treatment)}» y la prestación sigue pendiente en el folio ${String(t.budgetId)}. Revisa su estado.`);
 }
 for(const c of input.controls??[]){
  if(c.status==="pendiente"&&!c.appointmentId) add("control",`Control sin cita vinculada: ${String(c.reason).slice(0,100)} (${String(c.dueOn)}).`);
 }
 const body=fold(proposed.body);
 if(body.length>=30){
  const duplicate=(input.notes??[]).find(n=>n.clinicalDate===proposed.clinicalDate&&fold(n.body)===body);
  if(duplicate)add("duplicacion",`Ya existe una evolución del mismo día con texto idéntico (registro ${String(duplicate.id)}). Revisa antes de guardar otra.`);
 }
 for(const order of input.orders??[]){
  const title=fold(order.exam);
  if(!title||typeof order.requestedAt!=="string"||!/^\d{4}-\d{2}-\d{2}/.test(order.requestedAt))continue;
  const image=(input.images??[]).find(i=>typeof i.addedAt==="string"&&i.addedAt>=String(order.requestedAt)&&[i.kind,i.name].some(v=>fold(v)===title));
  if(image)add("examen",`Examen solicitado «${String(order.exam).slice(0,100)}» con archivo coincidente incorporado a la ficha. Revisa su asociación.`);
 }
 return alerts.slice(0,8);
}
