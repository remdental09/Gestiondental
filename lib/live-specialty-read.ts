import {phaseLabel,type Implant} from "./implants.ts";
import {caseStatus,type EndoCase} from "./endodontics.ts";
import {summarizeOrtho,type OrthoData} from "./orthodontics.ts";
import {summarizePerio,type PerioExam,type OdontogramData} from "../app/clinical-data.ts";
import {spokenTooth} from "./live-chart.ts";
import {formatFdiTooth,isFdiTooth} from "./tooth-numbering.ts";
import {tabAllowed} from "./role-policy.ts";

const tabs={
  implantologia:"implantologia",endodoncia:"endodoncia",periodoncia:"periodontograma",
  rehabilitacion:"odontograma",ortodoncia:"ortodoncia",cadcam:"cadcam",operatoria:"odontograma",
} as const;
type Area=keyof typeof tabs;
type Data=Record<string,unknown>;
export const specialtyTool={
  type:"function" as const,name:"consult_specialty_record",strict:false,
  description:"Consulta registros existentes de una especialidad. No escribe, no diagnostica y no programa citas. La pieza es opcional salvo operatoria y rehabilitación. No conviertas la numeración.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","specialty"],properties:{
    patientId:{type:"integer",minimum:1},specialty:{type:"string",enum:Object.keys(tabs)},
    tooth:{type:"string",description:"Pieza literal; un número suelto sigue la nomenclatura configurada."},
    numbering:{type:"string",enum:["chile","fdi"]},offset:{type:"integer",minimum:0}
  }}
};
type Plan={id:number;patientId:number;status:string;isAlternative?:boolean;items:{label:string;teeth?:number[];doneOn?:string;status?:string;phase?:string}[]};
export type SpecialtySource={
  patientId:number;role:unknown;today:string;current:()=>boolean;
  chart?:OdontogramData;exam?:PerioExam;plans:Plan[];
  read:(path:string)=>Promise<unknown>;
};
const paths={implantologia:"implantes",endodoncia:"endodontics",ortodoncia:"orthodontics",cadcam:"cadcam"} as const;
const unavailable={found:false,error:"No pude comprobar los datos de esa especialidad. No deduzcas que no hay registros."};
const changed={found:false,blocked:true,error:"Cambió la ficha, la sesión o la clínica. Descarté la consulta."};
const ask=(nextQuestion:string)=>({found:false,nextQuestion});
const list=(items:unknown[],offset:number)=>({items:items.slice(offset,offset+5),total:items.length,nextOffset:items.length>offset+5?offset+5:null});
const latest=<T extends {date:string}>(items:T[])=>[...items].sort((a,b)=>b.date.localeCompare(a.date))[0];
export async function readSpecialty(args:Data,source:SpecialtySource):Promise<Data>{
  const {patientId,role,today}=source;
  if(!source.current()||patientId!==args.patientId||!Number.isSafeInteger(patientId)||patientId<1)return changed;
  if(typeof args.specialty!=="string"||!Object.hasOwn(tabs,args.specialty))return ask("¿Qué especialidad quieres consultar?");
  const area=args.specialty as Area;
  if((role!=="titular"&&role!=="admin"&&role!=="dentista")||!tabAllowed(role,tabs[area]))return {found:false,error:"No tienes permiso para consultar este módulo."};
  const tooth=args.tooth===undefined?null:spokenTooth(args.tooth,args.numbering);
  if(args.tooth!==undefined&&(!tooth||args.numbering==="chile"&&/[.,]|punto/i.test(String(args.tooth))||
    args.numbering!==undefined&&args.numbering!=="chile"&&args.numbering!=="fdi"))return ask("Confirma la pieza y su numeración.");
  const offset=args.offset===undefined?0:Number(args.offset);
  if(!Number.isSafeInteger(offset)||offset<0)return unavailable;
  const base={patientId,specialty:area,tab:tabs[area],readOnly:true,found:true,...(tooth?{toothFDI:tooth,fdi:formatFdiTooth(tooth)}:{})};
  if(area==="periodoncia"){
    const exam=source.exam;
    if(!exam)return {...base,exam:null,message:"Sin examen periodontal en la ficha cargada."};
    const item=tooth?exam.teeth[tooth]:undefined;
    return {...base,recordedAt:exam.recordedAt,epb:exam.epb??null,classification:exam.classification??null,
      wholeExam:summarizePerio(exam),selectedTooth:tooth?item??null:undefined,
      message:"EPB y resumen corresponden a la boca. Solo selectedTooth corresponde a la pieza. Ausencia de medición no significa normalidad."};
  }
  if(area==="operatoria"||area==="rehabilitacion"){
    if(!tooth)return ask("¿De qué pieza?");
    const chart=source.chart;
    const recorded={status:chart?.teeth[tooth]??null,additional:chart?.extras?.[tooth]??[],surfaces:chart?.surfaces[tooth]??{},crown:chart?.crowns?.[tooth]??null};
    if(area==="operatoria")return {...base,recorded};
    const plans=source.plans.filter(b=>b.patientId===patientId&&!b.isAlternative&&!/anul|rechaz/i.test(b.status));
    const rows=plans.flatMap(b=>b.items.filter(i=>i.teeth?.includes(tooth)).map(i=>({
      budgetId:b.id,procedure:i.label,phase:i.phase||null,teethFDI:i.teeth,
      status:i.status==="desevolucion"?"revertida":i.doneOn?"terminada":i.status==="iniciada"?"iniciada":"pendiente",
      doneOn:i.status==="desevolucion"?null:i.doneOn||null
    })));
    return {...base,recorded,budgetItems:list(rows,offset),message:"Prestaciones presupuestadas asociadas a la pieza, incluidas otras áreas. No equivalen a procedimientos clínicos verificados."};
  }
  if(area==="ortodoncia"&&tooth)return ask("El registro de ortodoncia es general. ¿Consulto el plan y los controles de la ficha?");
  try{
    const raw=await source.read("/api/"+paths[area]+"?patientId="+patientId);
    if(!source.current())return changed;
    if(!raw||typeof raw!=="object"||"error" in raw)return unavailable;
    const data=raw as Data;
    if(data.patientId!==patientId)return changed;
    if(area==="implantologia"){
      if(!Array.isArray(data.implants))return unavailable;
      if(data.implants.some(i=>i.patientId!==patientId))return changed;
      const items=(data.implants as Implant[]).filter(i=>!tooth||i.tooth===formatFdiTooth(tooth)).map(i=>({
        id:i.id,fdi:i.tooth,stage:phaseLabel(i.phase),brand:i.brand,system:i.system,connection:i.connection,
        diameter:i.diameter,length:i.length,placedOn:i.placedOn,torque:i.torque,isq:i.isq,
        history:i.history.slice(-5).map(h=>({stage:phaseLabel(h.phase),date:h.date})),historyCount:i.history.length
      }));
      return {...base,...list(items,offset),message:"Etapas registradas. No infieras integración ni fechas de carga."};
    }
    if(area==="endodoncia"){
      const cases=(data.data as {cases:EndoCase[]})?.cases;
      if(!Array.isArray(cases))return unavailable;
      const items=cases.filter(c=>!tooth||c.tooth===tooth).map(c=>{
        if(!isFdiTooth(c.tooth))throw Error();
        const session=latest(c.sessions);
        return {id:c.id,fdi:formatFdiTooth(c.tooth),status:caseStatus(c,today),openedOn:c.openedOn,
          pulpal:c.pulpal,periapical:c.periapical,canals:c.canals.map(a=>({name:a.name,workingLength:a.workingLength||null,masterFile:a.masterFile,masterCone:a.masterCone})),
          sessions:c.sessions.length,lastSession:session?{date:session.date,steps:session.steps,irrigants:session.irrigants}:null,
          obturationDate:c.obturation.date||null,technique:c.obturation.technique,nextControlDate:c.nextControlDate||null};
      });
      return {...base,...list(items,offset)};
    }
    if(area==="ortodoncia"){
      const ortho=data.data as OrthoData;
      if(!Array.isArray(ortho?.controls)||typeof data.finished!=="boolean")return unavailable;
      const last=latest(ortho.controls);
      return {...base,summary:summarizeOrtho(ortho,today,data.finished),appliances:ortho.plan.appliances,
        lastControl:last?{date:last.date,upperArch:last.upperArch,lowerArch:last.lowerArch,aligner:last.aligner}:null};
    }
    if(!Array.isArray(data.items))return unavailable;
    const files=data.items as Data[];
    if(files.some(f=>f.patientId!==patientId))return changed;
    const items=files.filter(f=>!tooth||String(f.teeth).split(/,\s*/).includes(String(tooth))).map(f=>({
      id:f.id,kind:f.kind,format:f.format,arch:f.arch,teethFDI:f.teeth,takenOn:f.takenOn,software:f.software,job:f.job,status:f.status
    }));
    return {...base,...list(items,offset),message:"El filtro de pieza excluye escaneos generales sin pieza asignada. Un diseño no prueba fabricación ni entrega."};
  }catch{return unavailable}
}
