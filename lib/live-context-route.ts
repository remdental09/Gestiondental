import type { LiveNavigation } from "./live-navigation.ts";
import { budgetDraftTools } from "./niza-budget-presentation.ts";

type Args = Record<string, unknown>;
type View = {section?:string; patientId?:number};
type Bridge = {
  allowPresentation?:boolean;
  screen:()=>View|undefined;
  active:()=>boolean;
  blocked:()=>boolean;
  navigate:(target:LiveNavigation)=>{shown:boolean;message:string}|undefined;
  wait:()=>Promise<void>;
};
const tabs = new Map([
  ["manage_implant_record","implantologia"],["manage_periodontal_reading","periodontograma"],
  ["manage_patient_image","imagenes"],["upload_patient_image","imagenes"],["manage_clinical_document","evoluciones"],
  ["coordinate_clinical_visit","evoluciones"],["complete_budget_treatment","presupuestos"],
  ["consult_patient_sequence","evoluciones"],["consult_specialty_record","evoluciones"],
  ["list_patient_budgets","presupuestos"],["preview_budget_pdf","presupuestos"],
  ["prepare_budget_email","presupuestos"],["prepare_budget_payment","pagos"],
  ["open_payment_receipt_scanner","pagos"],["open_budget_draft","presupuestos"],
  ["structure_patient_anamnesis","evoluciones"],["structure_clinical_evolution","evoluciones"],
  ["structure_document_dictation","evoluciones"],["fill_clinical_document","evoluciones"],
  ["review_patient_image","imagenes"],
]);

// Abre la ficha exacta (patientId resuelto) que la operación necesita, también para escribir o enviar.
export async function routeLiveContext(name:string,args:Args,bridge:Bridge):Promise<string|null>{
  // El presupuesto se prepara y consulta sin mover la pantalla. La acción de mostrar valida su propia intención.
  if(budgetDraftTools.has(name)||["list_patient_budgets","preview_budget_pdf","prepare_budget_email","send_budget_email"].includes(name))return null;
  const specialtyTabs:Record<string,string>={endodoncia:"endodoncia",ortodoncia:"ortodoncia",cadcam:"cadcam",productos:"productos"};
  const tab=name==="manage_specialty_record"?specialtyTabs[String(args.specialty)]:name==="manage_patient_finance"?"pagos":
    name==="read_patient_anamnesis"?"evoluciones":name==="upload_cadcam_file"?"cadcam":name==="read_clinical_file"&&args.source==="patient"?"imagenes":tabs.get(name);
  if(!tab)return null;
  const id=args.patientId;
  if(id===undefined && (name==="fill_clinical_document"||name==="structure_document_dictation"))return null;
  if(typeof id!=="number"||!Number.isSafeInteger(id)||id<1)return "Busca al paciente e identifica una sola ficha antes de continuar.";
  const initial=bridge.screen();
  if(!initial||!bridge.active())return "La sesión cambió. Comprueba la ficha antes de continuar.";
  const image=name==="review_patient_image";
  if(initial.patientId===id&&!image)return null;
  // 20-dic-2026, Luis: «no debe haber nada que Niza no pueda hacer que haría un humano». Antes, con otra ficha abierta o sin
  // ficha, una escritura se rechazaba («Hay otra ficha abierta…», «Abre la ficha exacta…»). Una persona abriría la ficha
  // pedida y seguiría: Niza hace lo mismo. La identidad sigue exigiéndose (patientId exacto, arriba) y el servidor vuelve
  // a comprobar que la ficha sea de esta clínica; lo escrito sin guardar en otro formulario se conserva (blocked, abajo).
  if(image&&(typeof args.imageId!=="number"||!Number.isSafeInteger(args.imageId)||args.imageId<1||!["recover","photo_quality","clinical_description"].includes(String(args.mode))))return "Selecciona la imagen exacta de la ficha.";
  // Equivalencia operativa (19-dic-2026, Luis): «no bloquees una operación porque no pidió verla». Estas preparaciones solo existen
  // dentro de la ficha (revisor de evoluciones, anamnesis, visor de imágenes…), así que la orden de hacerlas autoriza abrir esa
  // ficha como soporte. No es «mostrar»: la vista no se anuncia y una escritura nunca abre otra ficha para ejecutarse (arriba).
  if(bridge.blocked())return "Conservé el formulario activo. Revisa su estado y ofrece terminarlo por voz antes de navegar.";
  const result=bridge.navigate({kind:"patient",patientId:id,tab,...(image?{imageId:Number(args.imageId)}:{})});
  if(!result?.shown)return result?.message||"No se pudo abrir la ficha.";
  for(let attempt=0;attempt<40;attempt++){
    await bridge.wait();
    if(!bridge.active())break;
    const next=bridge.screen();
    if(next?.patientId===id&&next.section==="Ficha clínica")return null;
    // Mientras carga puede verse aún la ficha anterior; solo una tercera ficha corta la espera.
    if(next?.patientId!==undefined&&next.patientId!==initial.patientId)break;
  }
  return "La pantalla cambió o no terminó de cargar. Verifica la ficha antes de continuar. No se ejecutó la operación.";
}

let revision=0;
export const navigationRevision=()=>revision;
const edits=new WeakMap<Element,string>();
// Listas que alguien cambió (a mano o Niza). React no marca la opción inicial en la página: sin esto, una lista que nace en
// «Diciembre» parecía editada y Niza preguntaba «¿salir de todos modos?» en el Dashboard sin que nadie tocara nada (22-dic-2026).
const picked=new WeakMap<HTMLSelectElement,{from?:string;changed:boolean}>();
const inNizaChat=(node:Element)=>!!node.closest('[data-testid="niza-chat"]');
const editable='main textarea,main input:not([type="search"]):not([type="hidden"]),main [contenteditable="true"],main form select';
export function watchLiveEdits(root:Document){
  // El valor de una lista se anota al tomarla: el aviso de cambio llega cuando ya cambió.
  const before=(event:Event)=>{const field=event.target;if(field instanceof HTMLSelectElement&&!picked.has(field))picked.set(field,{from:field.value,changed:false});};
  const chosen=(event:Event)=>{const field=event.target;if(field instanceof HTMLSelectElement&&field.matches(editable))picked.set(field,{from:picked.get(field)?.from,changed:true});};
  const remember=(event:Event)=>{
    const field=event.target;
    if(!(field instanceof Element)||!field.matches(editable)||inNizaChat(field))return;
    revision++;
    if(edits.has(field))return;
    if(/buscar|filtrar|búsqueda/i.test([field.getAttribute("placeholder"),field.getAttribute("aria-label")].join(" ")))return;
    if(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement){
      edits.set(field,field instanceof HTMLInputElement&&["checkbox","radio"].includes(field.type)?String(field.defaultChecked):field.defaultValue);
    }else edits.set(field,field.textContent||"");
  };
  root.addEventListener("beforeinput",remember,true);
  root.addEventListener("input",remember,true);
  for(const type of ["pointerdown","focusin"])root.addEventListener(type,before,true);
  root.addEventListener("change",chosen,true);
  return ()=>{for(const type of ["pointerdown","focusin"])root.removeEventListener(type,before,true);root.removeEventListener("change",chosen,true);root.removeEventListener("beforeinput",remember,true);root.removeEventListener("input",remember,true);};
}

export function blockingDialog(root:Document):boolean {
  // Cerrar solamente el comprobante de correo ya enviado. No descartar borradores ni alertas.
  const sent=root.querySelector('[data-testid="appointment-mail-dialog"]');
  if(sent?.querySelector('[data-testid="appointment-mail-sent"]')?.textContent?.trim() &&
     !sent.querySelector('input,textarea,select,[contenteditable=true]')){
    sent.querySelector<HTMLElement>('[data-slot="dialog-close"]')?.click();
  }
  if(root.querySelector('[role="dialog"]:not([data-state="closed"]),[role="alertdialog"]:not([data-state="closed"]),dialog[open],[aria-busy="true"][data-clinical-form]'))return true;
  return false;
}
/** Un guardado por función no cambia de pantalla: un formulario abierto de otra cosa no lo detiene (31-dic-2026, Luis).
 * Solo se detiene si a la vista se edita ese mismo registro, porque uno de los dos cambios borraría al otro.
 * data-live-record nombra lo que edita una sección; data-live-editing, que tiene cambios que no se ven en sus casillas. */
export function editingRecord(root:Document,records:readonly string[]):boolean {
  return records.some(record=>Array.from(root.querySelectorAll('[data-live-record~="'+record+'"]')).some(place=>
    place.getClientRects().length>0&&(place.hasAttribute("data-live-editing")||unsavedFields(place))));
}
export function navigationBlocked(root:Document):boolean {
  return blockingDialog(root)||unsavedFields(root);
}
function unsavedFields(root:Pick<Element,"querySelectorAll">|Document):boolean {
  return Array.from(root.querySelectorAll(editable)).some(node=>{
    // Los filtros (data-live-filter) no guardan nada: cambiar de pantalla no pierde trabajo.
    if(inNizaChat(node)||!node.getClientRects().length||node.closest("[data-live-filter]"))return false;
    const original=edits.get(node);
    if(node instanceof HTMLSelectElement){
      const field=node;
      if(field.disabled)return false;
      const seen=picked.get(field);
      return !!seen?.changed&&(field.multiple||seen.from!==field.value);
    }
    if(!(node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement))return original!==undefined&&original!==node.textContent;
    const field=node;
    if(field.disabled||field.readOnly||(!field.form&&original===undefined))return false;
    if("checked" in field && (field.type==="checkbox"||field.type==="radio"))return String(field.checked)!==(original??String(field.defaultChecked));
    return (original??field.defaultValue)!==field.value;
  });
}

// El destinatario se fija al recibir la orden, incluso si no se volvió a dictar el ID.
export function patientGuard(requested:unknown,initial:number|undefined,screen:()=>number|undefined,active:()=>boolean){
  const id=requested===undefined?initial:requested;
  // 20-dic-2026: con otra ficha abierta, routeLiveContext abre la pedida; desde ahí vale la ficha a la vista (screen()===id).
  return (handlerId:unknown=id)=>typeof id==="number"&&Number.isSafeInteger(id)&&id>0&&
    active()&&screen()===id&&handlerId===id;
}
