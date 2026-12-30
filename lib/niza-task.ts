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
export function resultPhase(status:number,body:unknown):TaskPhase{
  if(status>=500||status===408)return "uncertain";
  if(status>=400)return "rejected";
  if(!body||typeof body!=="object"||status<200||status>=300)return "uncertain";
  const r=body as Record<string,unknown>;
  if(r.uncertain||r.verificationFailed||r.verificationUnavailable||r.partial||r.verified===false)return "uncertain";
  if(r.error||r.blocked||r.needsConfirmation||r.needsVoiceConfirmation||r.saved===false)return "rejected";
  return r.verified===true?"verified":"answered";
}
const paths=new Set(["/api/live/action","/api/clinical","/api/agenda-box","/api/appointment-mail",
  "/api/appointment-confirmation","/api/documentos","/api/recordatorios","/api/anamnesis",
  "/api/agenda-digest","/api/aranceles","/api/aranceles/custom","/api/box","/api/caja","/api/clinica",
  "/api/controles","/api/dental-numbering","/api/equipo","/api/inbox","/api/inventario","/api/llamar",
  "/api/pacientes/eliminar","/api/payment-link","/api/profesionales","/api/profile","/api/niza-preferences"]);
export const taskPath=(path:string)=>paths.has(path);
