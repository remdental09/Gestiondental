export type UsageRow={source:string;task:string;result:string;seconds:number;previous:string;total:number};
export const usageLabels:Record<string,string>={
 ingreso:"Ingreso de paciente",editarFicha:"Editar ficha",cita:"Agendar cita",moverCita:"Mover cita",
 evoluciones:"Evoluciones",correccion:"Correcciones de evolución",odontograma:"Odontograma",
 presupuestos:"Presupuestos",pagos:"Pagos",periodontograma:"Periodontograma",avance:"Avance de tratamiento",
 buscar:"Buscar paciente",ficha:"Abrir ficha",aranceles:"Aranceles",borrador:"Editar borrador",
 dictado:"Dictado",disponibilidad:"Disponibilidad",historial:"Historial",imagenes:"Imágenes",
 cadcam:"CAD/CAM",productos:"Productos",endodoncia:"Endodoncia",implantologia:"Implantología",
 ortodoncia:"Ortodoncia","examenes-pases":"Exámenes, pases y dispositivos médicos"
};
export const durationLabels:Record<number,string>={0:"Menos de 1 s",1:"1 a menos de 3 s",3:"3 a menos de 10 s",10:"10 a menos de 30 s",30:"30 a menos de 60 s",60:"60 s o más"};
const sum=(rows:UsageRow[])=>rows.reduce((n,r)=>n+r.total,0);
const group=(rows:UsageRow[],key:(r:UsageRow)=>string)=>{
 const counts=new Map<string,number>();
 for(const r of rows){const k=key(r);counts.set(k,(counts.get(k)??0)+r.total);}
 return [...counts].map(([key,total])=>({key,total})).sort((a,b)=>b.total-a.total||a.key.localeCompare(b.key));
};
/** Fuentes distintas pueden describir la misma acción. Nunca se suman como tareas completadas. */
export function usageReport(input:UsageRow[]){
 const rows=input.filter(r=>r&&typeof r.task==="string"&&typeof r.source==="string"&&typeof r.result==="string"&&typeof r.previous==="string"&&Number.isSafeInteger(r.total)&&r.total>0&&Object.hasOwn(durationLabels,r.seconds));
 const source=(s:string)=>rows.filter(r=>r.source===s);
 const api=source("api"),menu=source("menu"),voice=source("voz"),forms=source("formulario"),turns=source("turnos"),speech=source("habla");
 const duration=(r:UsageRow[])=>[0,1,3,10,30,60].map(seconds=>({seconds,total:sum(r.filter(x=>x.seconds===seconds))}));
 const tasks=group(api,r=>r.task).map(t=>({...t,accepted:sum(api.filter(r=>r.task===t.key&&r.result==="aceptado")),duration:duration(api.filter(r=>r.task===t.key))}));
 const clicks=group(forms.filter(r=>["uno","dos","tres","cuatroMas"].includes(r.result)),r=>r.result);
 const exchanges=group(turns,r=>r.result);
 const sequences=group(rows.filter(r=>r.previous!=="inicio"),r=>JSON.stringify([r.source,r.previous,r.task]));
 const completedSpeech=speech.filter(r=>r.result==="verificado");
 const speechByTask=group(completedSpeech,r=>r.task).map(t=>({...t,duration:duration(completedSpeech.filter(r=>r.task===t.key))}));
 return {
  hasData:rows.length>0,menu:group(menu,r=>r.task),tasks,voice:group(voice,r=>r.task),
  repeated:sum(voice.filter(r=>r.result==="repetida")),questions:sum(voice.filter(r=>r.result==="pregunta"||r.result==="repetida")),
  exits:sum(forms.filter(r=>r.result==="salida")),corrections:sum(api.filter(r=>r.task==="correccion"&&r.result==="aceptado")),
  clicks,exchanges,speechByTask,otherSpeech:sum(speech.filter(r=>r.result!=="verificado")),
  formsByTask:group(forms,r=>r.task).map(t=>({...t,bands:group(forms.filter(r=>r.task===t.key),r=>r.result)})),
  turnsByTask:group(turns,r=>r.task).map(t=>({...t,bands:group(turns.filter(r=>r.task===t.key),r=>r.result)})),
  sequences:sequences.map(s=>{const [source,previous,task]=JSON.parse(s.key) as string[];return {source,previous,task,total:s.total};}),
 };
}
