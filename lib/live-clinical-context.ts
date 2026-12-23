import {spokenSurfaces,spokenTooth} from "./live-chart.ts";
import {isFdiTooth,formatFdiTooth,fdiToChile} from "./tooth-numbering.ts";
import {readWhole,type LiveRead} from "./live-write-verify.ts";

type Data=Record<string,unknown>;
const valid=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const obj=(v:unknown):Data=>v&&typeof v==="object"&&!Array.isArray(v)?v as Data:{};
const ask=(question:string)=>({found:false,nextQuestion:question});
const intents=["pieza","misma_pieza","contralateral","pieza_ayer","ultima_evolucion","saldo","control","olvidar"];
export const clinicalContextTool={
  type:"function" as const,name:"resolve_clinical_context",strict:false,
  description:"Resuelve referencias de la ficha abierta sin modificarla. pieza solo con número explícito. Para la misma pieza u otro lado no inventes número. Usa ultima_evolucion para corregir lo último, saldo para cuánto le queda y control para plazos relativos.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","intent"],properties:{
    patientId:{type:"integer",minimum:1},intent:{type:"string",enum:intents},
    tooth:{type:"string",description:"Tal como fue dictada, sin convertir."},numbering:{type:"string",enum:["chile","fdi"]},
    surfaces:{type:"array",items:{type:"string"},description:"Solo caras mencionadas ahora."},
    budgetId:{type:"integer",minimum:1},amount:{type:"integer",minimum:1},unit:{type:"string",enum:["dias","semanas","meses"]}
  }}
};
type Source={today:string;current:()=>boolean;read:LiveRead;budgets:(id?:number)=>Promise<unknown>};
const day=(date:Date)=>date.toISOString().slice(0,10);
export function relativeDate(today:string,amount:number,unit:string){
  const date=new Date(today+"T12:00:00Z");
  if(!Number.isFinite(date.getTime())||day(date)!==today||!valid(amount)||amount>3660)return null;
  if(unit==="meses"){
    const d=date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth()+amount,1);
    const end=new Date(date);end.setUTCMonth(end.getUTCMonth()+1,0);
    date.setUTCDate(Math.min(d,end.getUTCDate()));
  }else if(unit==="dias"||unit==="semanas")date.setUTCDate(date.getUTCDate()+amount*(unit==="semanas"?7:1));
  else return null;
  return day(date);
}
const label=(fdi:number)=>({toothFDI:fdi,fdi:formatFdiTooth(fdi),chile:fdiToChile(fdi)});
const mirror=(tooth:number)=>Math.floor(tooth/10)%2===1?tooth+10:tooth-10;

// Solo referencias efímeras. No se guarda el relato ni se reutilizan diagnósticos como hechos.
export class ClinicalContext{
  private patient?:number;
  private tooth?:{fdi:number;faces:string[];source:string;until:number};
  private budget?:{id:number;until:number};
  private onScreen?:number;
  private revision=0;
  checkpoint(){const initial=this.revision;return ()=>initial===this.revision}
  reset(){this.patient=undefined;this.onScreen=undefined;this.tooth=undefined;this.budget=undefined;this.revision++}
  focus(patient:unknown){
    if(this.patient!==patient){this.reset();if(valid(patient))this.patient=patient}
  }
  remember(patient:unknown,items:Data[],source:string,now=Date.now()){
    if(!valid(patient)||patient!==this.patient)return;
    this.tooth=undefined;
    const teeth=new Set(items.map(i=>i.toothFDI));
    const fdi=items[0]?.toothFDI;
    if(teeth.size!==1||!valid(fdi)||!isFdiTooth(fdi))return;
    const faces=[...new Set(items.map(i=>i.surface).filter((v):v is string=>typeof v==="string"&&/^[VPMDO]$/.test(v)))];
    this.tooth={fdi,faces,source,until:now+600000};
  }
  /** Pieza elegida en el odontograma abierto (con el mouse o por Niza). Cada elección (pick) cuenta una vez: no pisa una pieza dictada después, y volver a elegir la misma sí la recupera. */
  screenTooth(patient:unknown,fdi:number|null,pick:number,now=Date.now()){
    if(!valid(patient)||patient!==this.patient||!fdi||pick===this.onScreen)return;
    this.onScreen=pick;
    this.remember(patient,[{toothFDI:fdi}],"pieza seleccionada en el odontograma",now);
  }
  specialtyFocus(patient:unknown,result:Data|undefined,now=Date.now()){
    // Una consulta general o ambigua nunca convierte la primera fila en la pieza activa.
    const fdi=result?.found===true&&result.patientId===patient?result.toothFDI:undefined;
    this.remember(patient,valid(fdi)?[{toothFDI:fdi}]:[],"pieza de la consulta de especialidad",now);
  }
  rememberBudget(patient:unknown,id:unknown,now=Date.now()){
    if(valid(patient)&&patient===this.patient)this.budget=valid(id)?{id,until:now+600000}:undefined;
  }
  async resolve(args:Data,src:Source,now=Date.now()):Promise<Data>{
    const {patientId,intent}=args;
    const rev=this.revision;
    const active=()=>valid(patientId)&&patientId===this.patient&&rev===this.revision&&src.current();
    const changed={found:false,blocked:true,message:"Verifica la ficha activa antes de continuar."};
    if(!active())return changed;
    if(intent==="olvidar"){this.reset();this.focus(patientId);return {done:true,message:"Referencias de la sesión borradas. La ficha sigue intacta."}}
    if(intent==="control"){
      const date=valid(args.amount)&&typeof args.unit==="string"?relativeDate(src.today,args.amount,args.unit):null;
      return date?{found:true,day:date,message:"Fecha calculada en Santiago. Consulta disponibilidad antes de agendar."}:ask("¿En cuántos días, semanas o meses?");
    }
    if(intent==="saldo"){
      if(args.budgetId!==undefined&&!valid(args.budgetId))return ask("¿Qué folio consulto?");
      if(args.budgetId!==undefined)this.budget=undefined;
      const id=args.budgetId??(this.budget&&now<this.budget.until?this.budget.id:undefined);
      const result=obj(await src.budgets(id));
      if(!active()||result.patientId!==patientId)return changed;
      if(result.ok!==true||!Array.isArray(result.budgets))return ask("No pude consultar el presupuesto. ¿Qué folio revisamos?");
      const activeBudget=(b:Data)=>!b.alternative&&!/anul|rechaz/i.test(String(b.status));
      const rows=result.budgets.map(obj).filter(b=>id?b.id===id:activeBudget(b));
      if(rows.length!==1||(!id&&result.more))return ask("¿Qué folio de presupuesto quieres consultar?");
      const b=rows[0];
      if(!activeBudget(b)){
        this.budget=undefined;
        return {found:false,budgetId:b.id,nextQuestion:"Este folio es alternativo, anulado o rechazado. No corresponde a deuda vigente. ¿Qué folio activo revisamos?"};
      }
      if(!valid(b.id)||!Number.isFinite(b.balance)||!Number.isFinite(b.paid))return {found:false,message:"No pude comprobar el saldo."};
      this.rememberBudget(patientId,b.id,now);
      return {found:true,budgetId:b.id,paid:b.paid,balance:b.balance,source:"presupuesto de la ficha"};
    }
    if(intent==="pieza_ayer"||intent==="ultima_evolucion"){
      const read:LiveRead=async(name,input)=>active()?src.read(name,input):null;
      if(intent==="pieza_ayer"){
        const date=new Date(src.today+"T12:00:00Z");date.setUTCDate(date.getUTCDate()-1);
        const clinicalDate=day(date);
        const list=obj(await readWhole(read,"find_evolutions_by_date",{patientId,clinicalDate}));
        if(!active())return changed;
        if(!Array.isArray(list.evolutions)||list.nextAfterId!=null||list.evolutions.length!==1)return ask("No hay una única evolución de ayer. ¿Qué pieza indicas?");
        const note=obj(list.evolutions[0]);
        if(note.patientId!==patientId||note.clinicalDate!==clinicalDate||!valid(note.evolutionId))return changed;
        // Solo candidatos rotulados. Un torque, una dosis o una longitud no son piezas.
        const mentions=new Set<number>();
        const body=typeof note.body==="string"?note.body:"";
        for(const match of body.matchAll(/\b(?:pieza|diente)\s+(?:n[°º]\s*)?(FDI\s+)?([1-8][.,][1-8]|[1-9][0-9]?|[A-T])\b(?![.,]\d|\s*(?:mm|mg|ncm|ml|%|días)\b)/gi)){
          const rest=body.slice(match.index+match[0].length);
          if(/^\s*(?:,|y|e|\/)\s*\d/i.test(rest))return ask("La numeración de ayer puede incluir varias piezas. ¿Cuál necesitas?");
          const fdi=spokenTooth(match[2],match[1]||/^\s*\(?FDI\b/i.test(rest)?"fdi":"chile"); // así quedan en las notas guardadas: sin punto ni etiqueta, chilena
          if(fdi)mentions.add(fdi);
        }
        if(mentions.size>1)return {...ask("Se mencionan varias piezas en la evolución de ayer. ¿Cuál necesitas?"),candidates:[...mentions].map(label)};
        return {found:true,clinicalDate,evolutionId:note.evolutionId,candidates:[...mentions].map(label),message:"Relee get_evolution de este ID. Si hay una pieza inequívoca, confirma con el profesional antes de aplicarla. Si hay varias, pregunta cuál."};
      }
      const list=obj(await readWhole(read,"list_patient_evolutions",{patientId}));
      if(!active()||obj(list.patient).id!==patientId)return changed;
      const last=obj(Array.isArray(list.evolutions)?list.evolutions[0]:null);
      if(!valid(last.id))return ask("No encontré una evolución vigente. ¿Cuál buscas?");
      return {found:true,evolutionId:last.id,clinicalDate:last.clinicalDate,message:"Relee get_evolution y usa revise_existing_evolution con ese ID y el texto original. No agregues otra."};
    }
    if(!["pieza","misma_pieza","contralateral"].includes(String(intent)))return ask("¿Qué referencia necesitas?");
    if(intent!=="pieza"&&args.tooth!==undefined)return ask("¿Quieres usar la pieza indicada o la referencia anterior?");
    if(intent==="pieza"){
      if(args.numbering!==undefined&&args.numbering!=="fdi"&&args.numbering!=="chile"){
        this.tooth=undefined;
        return ask("¿Usas numeración chilena o FDI?");
      }
      if(args.numbering==="chile"&&/[.,]|punto/i.test(String(args.tooth))){
        this.tooth=undefined;
        return ask("El número con punto parece FDI. ¿Qué pieza y numeración indicas?");
      }
      const fdi=spokenTooth(args.tooth,args.numbering);
      if(!fdi){this.tooth=undefined;return ask("¿Qué pieza y numeración quieres usar?")}
      this.remember(patientId,[{toothFDI:fdi}],"dictada",now);
    }
    if(!this.tooth||now>=this.tooth.until)return ask("¿A qué pieza te refieres?");
    const opposite=intent==="contralateral";
    const fdi=opposite?mirror(this.tooth.fdi):this.tooth.fdi;
    const surfaces=args.surfaces===undefined?[]:Array.isArray(args.surfaces)&&args.surfaces.every(x=>typeof x==="string")?spokenSurfaces(args.surfaces):null;
    if(!surfaces){if(intent==="pieza")this.tooth=undefined;return ask("¿Qué caras quieres indicar?")}
    return {found:true,...label(fdi),source:this.tooth.source,surfaces,previousSurfaces:opposite?[]:this.tooth.faces,
      proposal:true,message:opposite?"Confirma la pieza contralateral y el procedimiento. No copies el tratamiento anterior.":"Referencia para revisión. Para registrar usa la herramienta clínica y confirma pieza y caras."};
  }
}
