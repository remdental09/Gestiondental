import {fold,mentionsUnlock} from "./niza-agenda-words.ts";
import {relativeDay,spokenDate} from "./spoken-datetime.ts";
import {isIsoDay} from "./agenda-box.ts";

type Args=Record<string,unknown>;
export const agendaWrite=(name:string)=>name==="create_agenda_block"||name==="remove_agenda_block";
// Esta clasificación solo carga herramientas y permite lecturas. Nunca genera una escritura.
export function agendaIntent(text:string){
  const s=fold(text);
  if(/\b(?:pantalla|telefono|celular|cuenta|clave|usuario|odontograma|evolucion|presupuesto|anestesia|nervio|mandibular|anestesico)\b/.test(s))return;
  if(/\b(?:abre|abrir|abreme)\b/.test(s)&&!s.includes("bloque"))return;
  if(mentionsUnlock(text))return "remove";
  if(/\bbloqueos?\b/.test(s)&&/\b(?:edit\w*|modific\w*|cambi\w*|ajust\w*|corrig\w*)\b/.test(s))return "edit";
  if(/\bbloque(?:a|ame|ar|alo|ala|as)\b/.test(s))return "create";
}
export function agendaRoute(name:string,raw:string,text:string,today:string){
  const intent=agendaIntent(text);
  if(!intent||/\b(?:muestra\w*|ver|ensena\w*|visualiza\w*|navega\w*|pulsa\w*|haz clic|toca|abre la pantalla)\b/.test(fold(text)))return;
  let a:Args;
  try{a=JSON.parse(raw)}catch{return}
  if(!a||typeof a!=="object")return;
  if(name==="manage_clinic_operations"){
    if(a.readTool==="list_agenda_blocks")return;
    if(!["capabilities","read","list"].includes(String(a.action))||a.readTool&&a.readTool!=="list_agenda_blocks")return;
  }else if(!["get_screen_state","look_at_screen","open_agenda_date","press_button","click","list_buttons","find_ui_element","consult_speakdent_manual"].includes(name))return;
  const date=spokenDate(text,today)??relativeDay(text,today);
  const day=date&&isIsoDay(date)&&date>=today?date:undefined;
  const next=intent==="remove"?"remove_agenda_block":intent==="edit"?"list_agenda_blocks y preview_agenda_block con editBlockId y editRevision":"preview_agenda_block";
  const hint="Usa "+next+". No navegues ni pulses botones. Si falta fecha o alcance, pregunta solo lo pendiente. No se ha escrito nada.";
  return {day,hint,intent};
}

// El servidor exige el alcance, la revisión y el permiso de la propuesta vigente.
// El token de vista previa se comprueba contra la agenda actual en createAgendaBlock.
export function agendaPermit(name:string,a:Args,permission:unknown){
  if(!agendaWrite(name))return true;
  if(!isIsoDay(a.day)||permission!=="direct"&&permission!=="confirmed")return false;
  if(name==="remove_agenda_block"){
    if(!Number.isSafeInteger(a.blockId)||Number(a.blockId)<1||typeof a.revision!=="string"||!a.revision)return false;
    if(a.removeScope==="series")return permission==="confirmed"&&["daily","weekly"].includes(String(a.repeat));
    if(a.removeScope==="occurrence")return isIsoDay(a.occurrenceDay)&&["daily","weekly"].includes(String(a.repeat));
    return a.removeScope==="single"&&a.repeat==="none"&&a.occurrenceDay===undefined;
  }
  if(typeof a.previewToken!=="string"||!a.previewToken||!["boxName","start","end"].every(k=>typeof a[k]==="string"&&!!String(a[k]).trim()))return false;
  if(a.editBlockId!==undefined||a.editRevision!==undefined){
    if(!Number.isSafeInteger(a.editBlockId)||Number(a.editBlockId)<1||typeof a.editRevision!=="string"||!a.editRevision||a.repeat!=="none")return false;
  }
  return a.repeat==null||a.repeat==="none"||permission==="confirmed"&&["daily","weekly"].includes(String(a.repeat))&&isIsoDay(a.until);
}
