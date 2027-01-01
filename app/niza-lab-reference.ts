import {budgetPdfDigest} from "../lib/budget-document-proof.ts";
import {decodeBudgetData} from "../lib/budget-plans.ts";
import type {LabEnv} from "./niza-lab.ts";
import type {Operation} from "../lib/niza-operations.ts";
import type {Run} from "../lib/niza-voice-library.ts";

// El marcador privado depende de la clínica, ficha y fecha de alta. No se selecciona por coincidencia de nombres.
export async function referenceAllowed(env:LabEnv,space:string,id:number){
  if(!space||!Number.isSafeInteger(id)||id<1)return false;
  const patient=await env.DB.prepare("SELECT created_at FROM patients WHERE owner_id=? AND id=?").bind(space,id).first<{created_at:string}>();
  if(!patient?.created_at)return false;
  const key=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify(["lab-v1",space,id,patient.created_at])));
  return !!await env.BUCKET.head("niza-lab-target-v1-"+key);
}
const sources={
  appointments:["appointments","created_at","day,time,minutes"],
  budgets:["budgets","created_at","items,title"],
  payments:["payments","created_at","amount,method"],
  evolutions:["evolutions","recorded_at","title,body"],
  documents:["patient_documents","created_at","kind,title"],
  images:["clinical_images","added_at","kind,tooth"],
  implants:["implants","created_at","tooth,phase"],
  alerts:["patient_alerts","created_at","kind"],
  controls:["patient_controls","created_at","due_on"],
  anamnesis:["patient_anamnesis","updated_at","data"],
  chart:["tooth_statuses","updated_at","data"],
  perio:["periodontal_exams","recorded_at","teeth"]
} as const;
type Section=keyof typeof sources;
type Row=Record<string,unknown>;
const writes:Record<string,Section>={
  create_appointment:"appointments",register_budget_payment:"payments",make_budget:"budgets",save_budget_draft:"budgets",
  save_clinical_review:"evolutions",save_reviewed_evolution:"evolutions",document_save:"documents",
  upload_patient_image:"images",manage_implant_record:"implants",set_tooth_status:"chart",set_tooth_surface:"chart",mark_teeth:"chart"
};
export async function referenceFields(db:D1Database,space:string,id:number,e:Operation,proposal:unknown):Promise<Run["fields"]>{
  if(e.result!=="verified"||!Object.hasOwn(writes,e.tool))return;
  if(!proposal||typeof proposal!=="object")return "missing";
  const args=proposal as Row;
  if(args.patientId!==undefined&&args.patientId!==id)return "different";
  const section=writes[e.tool],[table,date,columns]=sources[section];
  const {results}=await db.prepare("SELECT "+columns+" FROM "+table+" WHERE owner_id=? AND patient_id=? AND "+date+" BETWEEN ? AND ? LIMIT 2")
    .bind(space,id,new Date(e.at-1000).toISOString(),new Date(e.at+e.ms+1000).toISOString()).all<Row>();
  if(results.length!==1)return "missing";
  const row=results[0];
  if(section==="budgets"){
    if(!Array.isArray(args.items)||!args.items.length)return "missing";
    const saved=decodeBudgetData(String(row.items)).items;
    if(args.items.some(x=>!x||typeof x.label!=="string"||!Number.isFinite(x.amount)))return "missing";
    return saved.length===args.items.length&&args.items.every((x,n)=>x.label===saved[n].label&&x.amount===saved[n].amount&&
      (x.quantity??1)===(saved[n].quantity??1))?"match":"different";
  }
  if(section==="chart"){
    const data=JSON.parse(String(row.data));
    const tooth=Number(args.tooth),surface=args.surface;
    if(!Number.isInteger(tooth)||typeof args.status!=="string")return "missing";
    const value=e.tool==="set_tooth_surface"&&typeof surface==="string"?data?.surfaces?.[tooth]?.[surface]:data?.statuses?.[tooth];
    return value==null?"missing":value===args.status?"match":"different";
  }
  const fields=columns.split(",");
  if(fields.some(k=>args[k]==null||row[k]==null))return "missing";
  return fields.every(k=>row[k]===args[k])?"match":"different";
}

// Copia de trabajo en memoria de la estructura de la ficha. Sin identificadores externos ni contenido de archivos.
export async function referenceShape(db:D1Database,space:string,id:number){
  const sections=Object.keys(sources) as Section[];
  const counts=sections.map(key=>"(SELECT count(*) FROM "+sources[key][0]+" WHERE owner_id=p.owner_id AND patient_id=p.id) AS "+key);
  return db.prepare("SELECT "+counts.join(",")+" FROM patients p WHERE p.owner_id=? AND p.id=?").bind(space,id).first<Record<Section,number>>();
}
