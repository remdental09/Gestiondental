import type { LiveNavigation } from "./live-navigation.ts";

type Args = Record<string, unknown>;
type View = {section?:string; patientId?:number};
type Bridge = {
  screen:()=>View|undefined;
  active:()=>boolean;
  blocked:()=>boolean;
  navigate:(target:LiveNavigation)=>{shown:boolean;message:string}|undefined;
  wait:()=>Promise<void>;
};
const tabs = new Map([
  ["list_patient_budgets","presupuestos"],["preview_budget_pdf","presupuestos"],
  ["prepare_budget_email","presupuestos"],["prepare_budget_payment","pagos"],
  ["open_payment_receipt_scanner","pagos"],["open_budget_draft","presupuestos"],
  ["structure_patient_anamnesis","evoluciones"],["structure_clinical_evolution","evoluciones"],
  ["structure_document_dictation","evoluciones"],["fill_clinical_document","evoluciones"],
  ["review_patient_image","imagenes"],
]);

// Solo preparación y lectura. Una escritura o envío nunca abre otra ficha para ejecutarse.
export async function routeLiveContext(name:string,args:Args,bridge:Bridge):Promise<string|null>{
  const tab=tabs.get(name);
  if(!tab)return null;
  const id=args.patientId;
  if(id===undefined && (name==="fill_clinical_document"||name==="structure_document_dictation"))return null;
  if(typeof id!=="number"||!Number.isSafeInteger(id)||id<1)return "Busca al paciente e identifica una sola ficha antes de continuar.";
  const initial=bridge.screen();
  if(!initial||!bridge.active())return "La sesión cambió. Comprueba la ficha antes de continuar.";
  if(initial.patientId!==undefined&&initial.patientId!==id)return "Hay otra ficha abierta. Confirma la identidad y usa open_patient_record antes de continuar. Conservé la ficha actual.";
  const image=name==="review_patient_image";
  if(initial.patientId===id&&!image)return null;
  if(args.confirmationId||args.save||args.emit||args.email||args.print||args.reviewId)return "Abre la ficha exacta y revisa de nuevo la operación antes de autorizarla.";
  if(image&&(typeof args.imageId!=="number"||!Number.isSafeInteger(args.imageId)||args.imageId<1||!["recover","photo_quality"].includes(String(args.mode))))return "Selecciona la imagen exacta de la ficha.";
  if(bridge.blocked())return "Conservé el formulario activo. Revisa su estado y ofrece terminarlo por voz antes de navegar.";
  const result=bridge.navigate({kind:"patient",patientId:id,tab,...(image?{imageId:Number(args.imageId)}:{})});
  if(!result?.shown)return result?.message||"No se pudo abrir la ficha.";
  for(let attempt=0;attempt<40;attempt++){
    await bridge.wait();
    if(!bridge.active())break;
    const next=bridge.screen();
    if(next?.patientId===id&&next.section==="Ficha clínica")return null;
    if(next?.patientId!==undefined||next?.section!==initial.section)break;
  }
  return "La pantalla cambió o no terminó de cargar. Verifica la ficha antes de continuar. No se ejecutó la operación.";
}

export function navigationBlocked(root:Document):boolean {
  // Cerrar solamente el comprobante de correo ya enviado. No descartar borradores ni alertas.
  const sent=root.querySelector('[data-testid="appointment-mail-dialog"]');
  if(sent?.querySelector('[data-testid="appointment-mail-sent"]')?.textContent?.trim() &&
     !sent.querySelector('input,textarea,select,[contenteditable=true]')){
    sent.querySelector<HTMLElement>('[data-slot="dialog-close"]')?.click();
  }
  if(root.querySelector('[role="dialog"]:not([data-state="closed"]),[role="alertdialog"]:not([data-state="closed"]),dialog[open],[aria-busy="true"][data-clinical-form]'))return true;
  return Array.from(root.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>("main form input,main form textarea,main form select")).some(field=>{
    if(field.disabled||field.type==="hidden"||!field.getClientRects().length)return false;
    if("options" in field){
      const options=Array.from(field.options);
      if(!field.multiple&&!options.some(o=>o.defaultSelected))return field.selectedIndex>0;
      return options.some(o=>o.selected!==o.defaultSelected);
    }
    if("checked" in field && (field.type==="checkbox"||field.type==="radio"))return field.checked!==field.defaultChecked;
    return field.defaultValue!==field.value;
  });
}
