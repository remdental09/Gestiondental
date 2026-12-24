import type { Result, Signal, Tool } from "./niza-operations.ts";
import type { Point } from "./niza-operation-voice.ts";

export const uiStages={
  ui_target:"Localizar destino",ui_move:"Mover el contenedor",ui_click:"Pulsar el control",
  ui_visibility:"Comprobar visibilidad",ui_effect:"Comprobar efecto de la acción"
};
export const uiSignals={
  ui_target_required:"Faltó la referencia o la etiqueta del control",
  ui_wrong_context:"El destino existe fuera del contexto solicitado",
  ui_popup:"El navegador bloqueó la ventana emergente",
  ui_form_invalid:"El formulario tiene campos pendientes o inválidos",
  ui_no_motion:"El destino sigue fuera de vista y no se detectó desplazamiento",
  ui_not_visible:"Hubo desplazamiento pero el destino no quedó visible",
  ui_expectation:"Tras el clic no se pudo confirmar el resultado esperado",
  ui_no_change:"Tras el clic no se detectó un cambio aparte del foco",
  ui_manual:"El control requiere intervención manual",
  ui_restricted:"Acción protegida por la aplicación",
  ui_no_screen:"No hay pantalla disponible"
};
export type UiIssue=keyof typeof uiSignals|"human_stop"|"ui_stale"|"ui_covered"|"ui_disabled"|"ui_many"|"ui_missing";
type Observe=(stage:keyof typeof uiStages,code:Point["code"])=>void;
type Finding={result:Result;signal:Signal};

// Solo códigos locales. Ninguna etiqueta, referencia, texto de campo ni captura sale de la vista.
export function uiDiagnosis(tool:Tool,v:Record<string,unknown>,step:Observe):Finding|undefined{
  if(tool!=="click"&&tool!=="scroll_to_element")return;
  if(v.cancelled===true||v.inProgress||v.needsVoiceConfirmation||v.needsConfirmation||
    v.needsClarification||v.question||v.confirmationId||v.partial||v.blocked||v.error||
    v.verificationFailed||v.uncertain||Number(v.httpStatus??v.status)>=400)return;
  const fail=(stage:keyof typeof uiStages,signal:Signal,result:Result="failed"):Finding=>{
    step(stage,result==="unverified"?"uncertain":result==="blocked"?"blocked":"failed");
    return {result,signal};
  };
  if(v.done===false&&v.uiIssue==="ui_no_screen")return fail("ui_target","ui_no_screen");
  if(tool==="scroll_to_element"){
    if(v.done===false&&v.uiIssue==="ui_wrong_context")return fail("ui_target","ui_wrong_context");
    if(v.done===false&&v.uiIssue==="ui_stale")return fail("ui_target","ui_stale");
    if(typeof v.moved==="boolean"&&typeof v.inView==="boolean"){
      step("ui_target","ok");
      if(v.moved||!v.inView)step("ui_move",v.moved?"ok":"failed");
      if(!v.inView)return fail("ui_visibility",v.moved?"ui_not_visible":"ui_no_motion");
      step("ui_visibility","ok");
    }
    return;
  }
  if(v.done===false&&v.pressed!==true){
    switch(v.uiIssue){
      case "human_stop":return {result:"cancelled",signal:"human_stop"};
      case "ui_restricted":case "ui_manual":case "ui_disabled":return fail("ui_click",v.uiIssue,"blocked");
      case "ui_stale":case "ui_target_required":return fail("ui_target",v.uiIssue);
    }
  }
  if(v.pressed!==true)return;
  step("ui_target","ok");
  step("ui_click","ok");
  if(v.popupBlocked===true)return fail("ui_effect","ui_popup");
  if(v.done===false&&v.uiIssue==="ui_form_invalid")return fail("ui_effect","ui_form_invalid");
  if(v.uiIssue==="ui_covered"||v.onScreen===false&&v.verified===true)return fail("ui_visibility","ui_covered","unverified");
  if(v.verified===false)return fail("ui_effect",v.done===true?"ui_no_change":"ui_expectation","unverified");
  if(v.verified===true&&v.done===true)step(v.onScreen===true?"ui_visibility":"ui_effect","ok");
}
