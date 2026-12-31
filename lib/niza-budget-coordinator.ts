import {isBudgetDisplayRequest,isBudgetSaveRequest} from "./niza-budget-presentation.ts";
import {isBudgetEmailRequest} from "./live-budget-delivery.ts";

type Data=Record<string,unknown>;
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

// Redirigir solo la visualización de un único borrador, sin trasladar referencias de pantalla.
export function draftViewRoute(name:string,raw:string,text:string,patient:unknown,owner:number|null,id:string|null){
  if(!["list_budget_drafts","list_patient_budgets","open_budget_draft","resume_budget_draft","look_at_screen","list_buttons","find_ui_element","get_screen_state"].includes(name)||
    !owner||!id||patient!=null&&patient!==owner||!isBudgetDisplayRequest(text,true))return;
  const order=fold(text);
  if(!/^(?:niza )?(?:por favor )?(?:vuelve a mostrarme|vuelve a mostrar|muestra(?:me|melo|lo)?|ensena(?:me|melo|lo)?|abre(?:me|lo)?|quiero ver)(?: de nuevo| otra vez)?(?: (?:el |este |mi )?(?:borrador|presupuesto|cotizacion)(?: actual| en curso)?)?(?: en pantalla)?(?: de nuevo| otra vez)?(?: por favor)?$/.test(order))return;
  try{
    const args=JSON.parse(raw||"{}");
    if(!args||typeof args!=="object"||Array.isArray(args)||args.patientId!=null&&args.patientId!==owner||
       args.draftId!=null&&args.draftId!==id||Object.keys(args).some(k=>!["draftId","patientId","query","limit","offset"].includes(k))||
       args.offset||args.query&&!/^(?:el )?(?:borrador|presupuesto|cotizacion)(?: actual)?$/.test(fold(String(args.query))))return;
    return {name:"show_budget_draft",arguments:JSON.stringify({patientId:owner,draftId:id})};
  }catch{return;}
}

// Preparar una sola revisión por guardado. La autorización de envío sigue en send_budget_email.
export function nextBudgetMail(order:string,receipt:Data,patient:unknown){
  if(!isBudgetSaveRequest(order)||!isBudgetEmailRequest(order,true)||receipt.saved!==true||receipt.verified!==true||
    receipt.uncertain||receipt.partial||receipt.sent||receipt.needsVoiceConfirmation||receipt.patientId!==patient||
    typeof patient!=="number"||!Number.isSafeInteger(patient)||patient<=0||
    typeof receipt.budgetId!=="number"||!Number.isSafeInteger(receipt.budgetId)||receipt.budgetId<=0)return;
  if(!/^(?:niza )?(?:por favor )?(?:guarda(?:lo|la)?|guardar)(?: (?:el |este |la |esta )?(?:presupuesto|borrador|cotizacion))? y (?:envia|manda)(?:r|lo|la|le|selo|sela|rlo|rla)?(?: (?:por |al |a su )?(?:correo(?: electronico)?|mail|email))?(?: al paciente)?(?: por favor)?$/.test(fold(order)))return;
  return {patientId:patient,budgetId:receipt.budgetId};
}
