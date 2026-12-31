export const actors=["Profesional","Skydive","Niza"] as const;
export type Actor=typeof actors[number];
export const limit=200, lifetime=15*60*1000;
const sections=["Inicio","Pacientes","Agenda","Presupuestos","Pagos","Caja","Imagenología recibida","Exámenes y pases","Configuración","Aranceles","Documentación","Resumen"];
const tabs=["evoluciones","presupuestos","imagenes","periodontograma","odontograma","implantologia","endodoncia","ortodoncia","aranceles","productos","cadcam"];
export function view(section:string,tab:string){
 if(section==="Ficha clínica")return tabs.includes(tab)?"Ficha · "+tab:"Ficha clínica";
 return sections.includes(section)?section:"Otra sección";
}
export const dialogs=[
 ["[data-niza-budget-editor]","Presupuesto"],
 ['[data-testid="appt-dialog"]',"Cita"],
 ['[data-testid="appointment-mail-dialog"]',"Correo de cita"],
 ['[data-testid="clinical-review"]',"Revisión"],
] as const;
const windows=["Ventana",...dialogs.map(d=>d[1])];
const actions=["Clic","Cerrar","Guardar","Agregar","Cancelar","Volver","Buscar","Editar","Nuevo presupuesto","Mostrar borrador","Desplazamiento","Campo editado","Selección","Buscar prestación","Cambiar valor"];
export function action(label:string){
 return actions.find(a=>a.toLowerCase()===label.trim().toLowerCase())??"Clic";
}
const milestones=[...sections,...tabs.map(t=>"Ficha · "+t),"Ficha clínica","Otra sección",
 ...windows.flatMap(w=>[w+" abierta",w+" cerrada"]),"Borrador en pausa","Borrador fuera de pausa","Fila añadida","Fila retirada","Valor modificado"];
export type Step={code:string,ms:number};
export type Run={actor:Actor,at:number,steps:Step[],partial:boolean};
export function append(run:Run,code:string,ms:number){
 if(![...milestones,...actions].includes(code)||run.steps.length>=limit)return;
 const prev=run.steps.at(-1);
 if(prev?.code===code&&["Desplazamiento","Campo editado","Valor modificado","Buscar prestación","Cambiar valor"].includes(code)&&ms-prev.ms<1200)return;
 run.steps.push({code,ms});
}
export function readRuns(raw:string|null):Run[]{
 try{
  if(!raw||raw.length>250000)return [];
  const data=JSON.parse(raw);
  if(!Array.isArray(data))return [];
  return data.slice(0,10).flatMap((r:Run)=>{
   if(!r||!actors.includes(r.actor)||!Number.isSafeInteger(r.at)||r.at<=0||r.at>8640000000000000||
     typeof r.partial!=="boolean"||!Array.isArray(r.steps)||!r.steps.length||r.steps.length>limit)return [];
   let last=0;
   const steps:Step[]=[];
   for(const s of r.steps){
    if(!s||![...actions,...milestones].includes(s.code)||!Number.isSafeInteger(s.ms)||s.ms<last||s.ms>lifetime)return [];
    last=s.ms;steps.push({code:s.code,ms:s.ms});
   }
   return [{actor:r.actor,at:r.at,partial:r.partial,steps}];
  });
 }catch{return [];}
}
// Align repeated steps without shifting every subsequent row after a single omission.
export function compare(a:Run,b:Run,all=false){
 const filter=(s:Step)=>all||milestones.includes(s.code);
 const x=a.steps.filter(filter),y=b.steps.filter(filter);
 const lengths=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1));
 for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)
  lengths[i][j]=x[i].code===y[j].code?1+lengths[i+1][j+1]:Math.max(lengths[i+1][j],lengths[i][j+1]);
 let i=0,j=0;
 const rows:{left?:Step;right?:Step}[]=[];
 while(i<x.length||j<y.length){
  if(x[i]&&y[j]&&x[i].code===y[j].code)rows.push({left:x[i++],right:y[j++]});
  else if(i<x.length&&(j===y.length||lengths[i+1][j]>=lengths[i][j+1]))rows.push({left:x[i++]});
  else rows.push({right:y[j++]});
 }
 return rows;
}
