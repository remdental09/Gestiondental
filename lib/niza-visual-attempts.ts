import {audioRetention,evidenceId,type Entry} from "./niza-audio-incident.ts";
import type {Operation} from "./niza-operations.ts";

// Solo estado técnico en el navegador. No persistir capturas, etiquetas ni permisos.
export const reasons={
  off:"Respaldo sin autorización vigente",source:"La fuente de pantalla no entregó una vista válida",
  context:"Cambió la vista autorizada o se interrumpió el rescate",frame:"No llegó una imagen local utilizable",
  receipt:"Sin confirmación del registro técnico",pending:"Guardado en curso",
  expired:"Se retiró o venció el permiso",invalid:"El servidor rechazó los datos de la captura",
  denied:"Permiso de respaldo rechazado",conflict:"El registro no coincide o ya existe una copia",
  unavailable:"Almacenamiento no disponible",network:"No se pudo confirmar la carga por red",
  initial:"Solo imagen inicial guardada",pair:"Antes y después guardados · Centro de Diagnóstico"
};
type Attempt=Entry&{reason:keyof typeof reasons;video:"failed"|"ok"|"unknown"};
const key=(scope:string)=>"niza.visual.attempts.v1."+scope;
export function attempts(scope:string):Attempt[]{
  try{
    const rows=JSON.parse(localStorage.getItem(key(scope))||"[]");
    return rows.filter((a:Attempt)=>a&&evidenceId(a.id)&&Number.isSafeInteger(a.at)&&a.at>Date.now()-audioRetention&&
      a.at<=Date.now()+60000&&Object.hasOwn(reasons,a.reason)&&["ok","failed","unknown"].includes(a.video)).slice(0,100);
  }catch{return [];}
}
export function remember(scope:string,event:Operation,reason:keyof typeof reasons){
  if(!scope)return;
  const {id,at}=event;
  const code=event.points.find(p=>p.stage==="video_frames")?.code;
  const video=code==="failed"||code==="ok"?code:"unknown";
  try{
    const rows=attempts(scope).filter(a=>a.id!==id);
    localStorage.setItem(key(scope),JSON.stringify([{id,at,reason,video},...rows].sort((a,b)=>b.at-a.at).slice(0,100)));
  }catch{/* No interferir con el guardado privado. */}
}
export function forgetAttempt(scope:string,id:string){
  try{localStorage.setItem(key(scope),JSON.stringify(attempts(scope).filter(a=>a.id!==id)));}catch{}
}
