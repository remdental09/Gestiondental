import {budgetReceipt} from "./niza-receipts.ts";
import {isBudgetDisplayRequest,isBudgetSaveRequest} from "./niza-budget-presentation.ts";
import {isBudgetEmailRequest} from "./live-budget-delivery.ts";

type Data=Record<string,unknown>;
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

// Redirigir solo la visualización de un único borrador, sin trasladar referencias de pantalla.
export function draftViewRoute(name:string,raw:string,text:string,patient:unknown,owner:number|null,id:string|null){
  if(!["show_budget_draft","get_budget_draft","list_budget_drafts","list_patient_budgets","open_budget_draft","resume_budget_draft","look_at_screen","list_buttons","find_ui_element","get_screen_state"].includes(name)||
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

const combinedOrder=(order:string)=>isBudgetSaveRequest(order)&&isBudgetEmailRequest(order,true)&&
  /^(?:niza )?(?:por favor )?(?:guarda(?:lo|la)?|guardar)(?: (?:el |este |la |esta )?(?:presupuesto|borrador|cotizacion))? y (?:envia|manda)(?:r|lo|la|le|selo|sela|rlo|rla)?(?: (?:el |este )?presupuesto)?(?: (?:por |al |a su )?(?:correo(?: electronico)?|mail|email|e mail))?(?: (?:al|del) paciente)?(?: por favor)?$/.test(fold(order));

// Preparar una sola revisión por guardado. La autorización de envío sigue en send_budget_email.
export function nextBudgetMail(order:string,receipt:Data,patient:unknown){
  if(receipt.saved!==true||receipt.verified!==true||
    receipt.uncertain||receipt.partial||receipt.sent||receipt.needsVoiceConfirmation||receipt.patientId!==patient||
    typeof patient!=="number"||!Number.isSafeInteger(patient)||patient<=0||
    typeof receipt.budgetId!=="number"||!Number.isSafeInteger(receipt.budgetId)||receipt.budgetId<=0)return;
  if(!combinedOrder(order))return;
  return {patientId:patient,budgetId:receipt.budgetId};
}

type Context={scope:number;pause:number;turn:number;patient?:number|null};
type Target={patientId:number;budgetId:number};
const lookup=(name:string)=>name==="list_patient_budgets"||name==="list_budget_drafts";
const sendOrder=(text:string)=>isBudgetEmailRequest(text,true)&&!/[¿?@]/.test(text)&&
  /^(?:niza )?(?:por favor )?(?:envia|manda)(?:r|lo|la|le|selo|sela|rlo|rla)?(?: (?:el |este )?presupuesto)?(?: (?:por |al |a su )?(?:correo(?: electronico)?|mail|email|e mail))?(?: (?:al|del) paciente)?(?: por favor)?$/.test(fold(text));

// Una instancia por conexión. Solo conserva referencias, nunca el correo ni una autorización.
export class BudgetMailHandoff {
  private last?:Context&Target&{until:number;attempt?:number};
  private reads=new Map<string,number>();
  private epoch="";
  remember(name:string,result:Data,args:Data,c:Context,now=Date.now()){
    this.last=undefined;
    this.reads.clear();
    if(!["make_budget","save_budget_draft"].includes(name)||!budgetReceipt(name,result,args)||
       result.needsVoiceConfirmation||result.sent||c.patient!=null&&c.patient!==result.patientId)return;
    this.last={...c,patientId:result.patientId as number,budgetId:result.budgetId as number,until:now+120000};
  }
  offered(turn:number){if(this.last)this.last.attempt=turn;}
  private matches(c:Context,now:number){
    const last=this.last;
    return !!last&&last.scope===c.scope&&last.pause===c.pause&&now<=last.until&&
      c.turn>=last.turn&&c.turn<=last.turn+1&&(c.patient==null||last.patientId===c.patient);
  }
  afterAdminFailure(output:string,text:string,c:Context,now=Date.now()){
    if(!this.matches(c,now)||!this.last||this.last.attempt===c.turn||
      !(sendOrder(text)||combinedOrder(text)))return output;
    try{
      const result=JSON.parse(output);
      if(!result||result.uncertain||result.executed||result.pending||result.needsVoiceConfirmation||
        !(result.ok===false||result.blocked||result.error))return output;
      return JSON.stringify({...result,nextStep:{action:"prepare_budget_email",
        arguments:{patientId:this.last.patientId,budgetId:this.last.budgetId},
        message:"Retoma el correo del presupuesto verificado. Espera la confirmación. No repitas gestión ni listas."}});
    }catch{return output;}
  }
  route(name:string,args:Data,text:string,c:Context,now=Date.now()){
    const epoch=[c.scope,c.pause,c.turn,c.patient].join("/");
    if(epoch!==this.epoch){this.epoch=epoch;this.reads.clear();}
    const last=this.last;
    if(last&&(!this.matches(c,now)||
        args.patientId!=null&&last.patientId!==args.patientId||args.budgetId!=null&&last.budgetId!==args.budgetId||
        /^(?:make_budget|send_budget_email|(?:save|discard|edit|open|resume|show)_budget_draft|open_patient_record|preview_budget_pdf)$/.test(name))){
      this.last=undefined;
      this.reads.clear();
    }
    if(!lookup(name))return;
    // Únicamente las consultas genéricas. Una lista filtrada puede buscar otro documento.
    if(Object.keys(args).some(k=>!["patientId","budgetId","limit","offset"].includes(k))||args.offset)return;
    if(last&&this.last&&(sendOrder(text)||
      combinedOrder(text))){
      if(last.attempt===c.turn)return "stop";
      this.offered(c.turn);
      return {patientId:last.patientId,budgetId:last.budgetId};
    }
    const key=JSON.stringify([name,args.patientId,args.budgetId,args.limit,args.offset]);
    const n=this.reads.get(key)??0;
    if(n>=2)return "stop";
    this.reads.set(key,n+1);
  }
}
