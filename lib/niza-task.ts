import {differentServerTarget} from "./niza-action-proof.ts";
import {contradictory,budgetReceipt,matchesMailReceipt} from "./niza-receipts.ts";
// El identificador de la orden no depende del contenido ni lo contiene.
// Para una llamada de Live, el mismo replay produce siempre la misma clave.
export async function digest(text:string){
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))),
    b=>b.toString(16).padStart(2,"0")).join("");
}
export const liveTaskId=(session:string,call:string)=>digest(JSON.stringify([session,call]));
export const validTaskId=(key:string)=>/^(?:[0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.test(key);
export type TaskPhase="running"|"verified"|"answered"|"rejected"|"uncertain";
export type Delivery="pending"|"client"|"sideband"|"uncertain";
export type TaskStatus={phase:TaskPhase;delivery:Delivery};
export const statusURL="/api/live/task-status";
export const draftPath="/api/presupuesto/borradores",mailPath="/api/presupuesto/enviar";
export function resultPhase(status:number,body:unknown,path="",request:Record<string,unknown>={}):TaskPhase{
  if(status>=500||status===408)return "uncertain";
  if(status>=400)return body&&typeof body==="object"&&(body as Record<string,unknown>).uncertain?"uncertain":"rejected";
  if(!body||typeof body!=="object"||status<200||status>=300)return "uncertain";
  const r=body as Record<string,unknown>;
  if(differentServerTarget(path,request,r))return "uncertain";
  if(r.uncertain||r.verificationFailed||r.verificationUnavailable||r.partial||r.verified===false)return "uncertain";
  if(path===mailPath&&request.op!=="prepare"){
    if(!request.confirmation||!matchesMailReceipt(r,request.confirmation as Record<string,unknown>))return "uncertain";
    return r.replayed||r.manualVerified?"answered":"verified";
  }
  if(path===draftPath&&r.ok===false&&!r.saved)return "rejected";
  if(path===draftPath&&r.saved===true)return budgetReceipt("save_budget_draft",r,request)?"verified":"uncertain";
  if(r.verified===true&&contradictory(r))return "uncertain";
  if(path===draftPath&&r.ok===true&&r.prepared===true&&!contradictory(r))return "answered";
  if(r.error||r.blocked||r.needsConfirmation||r.needsVoiceConfirmation||r.saved===false)return "rejected";
  return r.verified===true?"verified":"answered";
}
const paths=new Set([draftPath,mailPath,"/api/live/action","/api/clinical","/api/agenda-box","/api/appointment-mail",
  "/api/appointment-confirmation","/api/documentos","/api/recordatorios","/api/anamnesis",
  "/api/agenda-digest","/api/aranceles","/api/aranceles/custom","/api/box","/api/caja","/api/clinica",
  "/api/controles","/api/dental-numbering","/api/equipo","/api/inbox","/api/inventario","/api/llamar",
  "/api/pacientes/eliminar","/api/payment-link","/api/profesionales","/api/profile","/api/niza-preferences"]);
export const taskPath=(path:string)=>paths.has(path);
