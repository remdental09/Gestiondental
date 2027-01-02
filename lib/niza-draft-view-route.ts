import { directDraftView, missingDraftView } from "./live-show-phrase.ts";
import { isBudgetDisplayRequest } from "./niza-budget-presentation.ts";

const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const reads=new Set(["show_budget_draft","get_budget_draft","list_budget_drafts","list_patient_budgets","open_budget_draft","resume_budget_draft","look_at_screen","list_buttons","find_ui_element","get_screen_state"]);
const draftLabel=/^(?:(?:abrir|mostrar|ver|retomar) )?(?:el )?(?:borrador(?: de(?:l)? presupuesto)?|presupuesto|cotizacion)(?: actual| en curso)?$/;

export function requestsDraftEditor(text:string,bound:boolean){
  return directDraftView(text,bound) || bound && isBudgetDisplayRequest(text,true) &&
    /^(?:niza )?(?:por favor )?(?:vuelve a mostrarme|vuelve a mostrar|muestra(?:me|melo|lo)?|ensena(?:me|melo|lo)?|abre(?:me|lo)?|quiero ver)(?: de nuevo| otra vez)?(?: (?:el |este |mi )?(?:borrador|presupuesto|cotizacion)(?: actual| en curso)?)?(?: en pantalla)?(?: de nuevo| otra vez)?(?: por favor)?$/.test(fold(text));
}

// Una solicitud visual inequívoca llama al editor identificado. Las referencias del DOM
// no se reutilizan para pulsar, ni permiten inferir un paciente o elegir entre borradores.
export function draftViewRoute(name:string,raw:string,text:string,patient:unknown,owner:number|null,id:string|null,recent=false){
  const button=name==="press_button"||name==="click";
  const retry=recent&&missingDraftView(text);
  if(!reads.has(name)&&!button||!owner||!Number.isSafeInteger(owner)||owner<1||!id?.trim()||
     patient!=null&&patient!==owner||!retry&&!requestsDraftEditor(text,true))return;
  try{
    const args=JSON.parse(raw||"{}");
    if(!args||typeof args!=="object"||Array.isArray(args)||args.patientId!=null&&args.patientId!==owner||
       args.draftId!=null&&args.draftId!==id)return;
    if(button){
      if(Object.keys(args).some(k=>!["label","expect"].includes(k)))return;
      const label=typeof args.label==="string"?fold(args.label):"";
      const expect=typeof args.expect==="string"?fold(args.expect):"";
      if("expect" in args&&!draftLabel.test(expect))return;
      if(!draftLabel.test(label)&&!(label==="abrir"&&draftLabel.test(expect)))return;
    }else if(Object.keys(args).some(k=>!["draftId","patientId","query","limit","offset"].includes(k))||
       args.offset||args.query&&(typeof args.query!=="string"||!draftLabel.test(fold(args.query))))return;
    return {name:"show_budget_draft",arguments:JSON.stringify({patientId:owner,draftId:id})};
  }catch{return;}
}
