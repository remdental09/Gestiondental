/** The visible PDF dialog is the only source of a voice email confirmation. */
export const liveBudgetDeliveryNames=new Set(["preview_budget_pdf","prepare_budget_email","send_budget_email","close_budget_preview","output_budget_pdf"]);
export type BudgetVoiceDeliveryHandler={patientId:number;budgetId:number;run:(name:string,args:Record<string,unknown>,approved:boolean)=>Promise<Record<string,unknown>>};
let current:BudgetVoiceDeliveryHandler|null=null;
export function registerBudgetDelivery(handler:BudgetVoiceDeliveryHandler){current=handler;return ()=>{if(current===handler)current=null;};}
export async function waitBudgetDelivery(patientId:number,budgetId:number,active:()=>boolean,timeoutMs=6000){
 const end=Date.now()+timeoutMs;
 while(active()&&Date.now()<end){
  if(current?.patientId===patientId&&current.budgetId===budgetId)return current;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 return null;
}
export type BudgetVoiceMailReview={id:string;mode:string;digest:string;issuedAt:string;to:string;from:string;expires:number;requestToken:number};
export function matchesBudgetMailReview(review:BudgetVoiceMailReview|null,expected:{id:unknown;mode:string;digest:string;issuedAt:string;to:string;from:string;requestToken:number},now=Date.now()){
 return !!review&&review.expires>now&&review.id===expected.id&&review.mode===expected.mode&&review.digest===expected.digest&&review.issuedAt===expected.issuedAt&&review.to===expected.to&&review.from===expected.from&&review.requestToken===expected.requestToken;
}


/** Una orden de correo sobre el presupuesto visible puede continuar sin buscar botones. */
const normalizeBudgetMailText=(text:string)=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export function isBudgetEmailRequest(text:string, hasBudgetContext:boolean):boolean {
  const t=normalizeBudgetMailText(text);
  if(!t || /\b(no|nunca|evita|cancelar|cancela|deten|espera)\b/.test(t))return false;
  if(/\b(como|explicame|explicar|dime si|para enviar|para mandar)\b/.test(t))return false;
  if(/\bsin (?:enviar|mandar|envio)\b/.test(t))return false;
  if(/\b(whatsapp|wasap|guasap|telegram|receta|certificado|consentimiento|orden de examenes|cita|citas)\b/.test(t))return false;
  const verb=/\b(?:envia(?:me|lo|la|los|las|le|les|melo|mela|selo|sela|selos|selas)?|enviar(?:me|lo|la|los|las|le|les|melo|mela|selo|sela)?|envie(?:s|lo|la|los|las)?|envies|manda(?:me|lo|la|los|las|le|les|melo|mela|selo|sela)?|mandar(?:me|lo|la|los|las|melo|mela|selo|sela)?|mande(?:s|lo|la|los|las)?|mandes)\b/.test(t);
  const budget=/\b(presupuestos?|cotizacion(?:es)?|cotizaciones)\b/.test(t);
  const email=/\b(correo|email|e mail|mail|gmail)\b/.test(t);
  const pronoun=/\b(?:envialo|enviala|mandalo|mandala|enviarlo|enviarla|mandarlo|mandarla|enviaselo|mandaselo)\b/.test(t);
  return verb && ((budget && (email || !/\b(por|via)\b/.test(t))) || (hasBudgetContext && (email || pronoun)));
}

/** Reconoce únicamente el botón de correo del diálogo de presupuesto. */
export function isBudgetEmailControl(label:unknown):boolean {
  return typeof label==="string" && normalizeBudgetMailText(label)==="enviar al correo del paciente";
}

export function activeBudgetDelivery():BudgetVoiceDeliveryHandler|null { return current; }

type BudgetMailOffer =
 | {kind:"ready"; prepared:Record<string,unknown>; args:{patientId:number;budgetId:number;reviewId:string}; question:string}
 | {kind:"result"; result:Record<string,unknown>};

/** Prepara la pregunta de envío. Nunca invoca el envío con autorización. */
export async function prepareBudgetEmailOffer(deps:{
  patientId:number; budgetId:number; active:()=>boolean;
  getHandler:()=>Promise<BudgetVoiceDeliveryHandler|null>;
  pause?:(ms:number)=>Promise<void>;
}):Promise<BudgetMailOffer> {
  const {patientId,budgetId,active,getHandler}=deps;
  const pause=deps.pause??((ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms)));
  const stopped=():BudgetMailOffer=>({kind:"result",result:{ok:false,sent:false,message:"Cambió la ficha o la sesión. No se envió el correo."}});
  for(let attempt=0;attempt<40;attempt++){
    if(!active())return stopped();
    const handler=await getHandler();
    if(!active())return stopped();
    if(!handler||handler.patientId!==patientId||handler.budgetId!==budgetId)
      return {kind:"result",result:{ok:false,sent:false,message:"La vista previa del presupuesto no está disponible. No se envió el correo."}};
    const prepared=await handler.run("prepare_budget_email",{patientId,budgetId},false);
    if(!active())return stopped();
    if(prepared.pending===true && prepared.uncertain!==true){await pause(250);continue;}
    if(prepared.prepared!==true||typeof prepared.reviewId!=="string"||!prepared.reviewId)
      return {kind:"result",result:prepared};
    const args={patientId,budgetId,reviewId:prepared.reviewId};
    const currentHandler=await getHandler();
    if(!active())return stopped();
    if(!currentHandler||currentHandler.patientId!==patientId||currentHandler.budgetId!==budgetId)return stopped();
    const question=await currentHandler.run("send_budget_email",args,false);
    if(!active())return stopped();
    if(typeof question.question!=="string")return {kind:"result",result:question};
    return {kind:"ready",prepared,args,question:question.question};
  }
  return {kind:"result",result:{ok:false,sent:false,pending:true,message:"El PDF aún se está preparando. No se envió el correo."}};
}

export type BudgetPreviewCheck={visible:boolean;reason?:"dialog_missing"|"not_rendered"|"covered"|"hidden"};
/**
 * Comprueba en la pantalla real que la vista previa del folio exacto se ve: montada, con tamaño, sin estar oculta
 * y sin otra capa encima (por ejemplo la pantalla del micrófono o el chat a pantalla completa).
 */
export function budgetPreviewVisible(budgetId:number,doc:Document=document):BudgetPreviewCheck{
 const box=doc.querySelector<HTMLElement>(`[data-budget-print-dialog][data-budget-id="${budgetId}"]`);
 if(!box)return {visible:false,reason:"dialog_missing"};
 const view=doc.defaultView;
 const frame=box.querySelector<HTMLElement>('[data-testid="budget-pdf-preview"]');
 const content=frame?.querySelector("iframe,canvas,img,[data-pdf-page]");
 if(!frame||!content)return {visible:false,reason:"not_rendered"};
 for(let el:HTMLElement|null=box;el;el=el.parentElement){
  const style=view?.getComputedStyle(el);
  if(style&&(style.display==="none"||style.visibility==="hidden"||Number(style.opacity)<0.9))return {visible:false,reason:"hidden"};
 }
 const r=frame.getBoundingClientRect();
 if(r.width<40||r.height<40)return {visible:false,reason:"not_rendered"};
 const x=Math.min(Math.max(r.left+r.width/2,0),(view?.innerWidth??r.right)-1),y=Math.min(Math.max(r.top+Math.min(r.height/2,160),0),(view?.innerHeight??r.bottom)-1);
 const top=doc.elementFromPoint(x,y);
 if(!top||!box.contains(top))return {visible:false,reason:"covered"};
 return {visible:true};
}

const PREVIEW_REASONS:Record<string,string>={
 dialog_missing:"La vista previa no llegó a montarse en pantalla.",
 not_rendered:"El PDF se generó pero todavía no se dibuja en pantalla.",
 covered:"La vista previa quedó tapada por otra capa (micrófono o chat).",
 hidden:"La vista previa quedó oculta.",
};
/**
 * Espera a que la vista previa del folio exacto esté de verdad visible. No depende de un temporizador fijo:
 * consulta al diálogo montado (PDF cargado y sincronizado) y a la pantalla (visible y sin capas encima).
 */
export async function waitBudgetPreview(deps:{patientId:number;budgetId:number;mode:string;active:()=>boolean;check?:(budgetId:number)=>BudgetPreviewCheck;timeoutMs?:number;pause?:(ms:number)=>Promise<void>}):Promise<Record<string,unknown>>{
 const {patientId,budgetId,mode,active}=deps;
 const check=deps.check??budgetPreviewVisible;
 const pause=deps.pause??((ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms)));
 const end=Date.now()+(deps.timeoutMs??20000);
 let last:Record<string,unknown>={};let mounted=false;let seen:BudgetPreviewCheck={visible:false,reason:"dialog_missing"};
 const stages=()=>({located:true,navigationStarted:true,previewMounted:mounted,documentLoaded:last.shown===true,visible:seen.visible});
 while(active()&&Date.now()<end){
  const handler=activeBudgetDelivery();
  if(handler?.patientId===patientId&&handler.budgetId===budgetId){
   mounted=true;
   last=await handler.run("preview_budget_pdf",{patientId,budgetId,mode},false);
   if(!active())break;
   if(last.ok===false&&last.pending!==true)return {...last,shown:false,...stages(),reason:"preview_rejected"};
   if(last.shown!==true&&last.pending!==true&&typeof last.message==="string"&&!/consulta el estado/i.test(last.message))return {...last,shown:false,...stages(),reason:"render_failed",message:"No se pudo dibujar el PDF: "+last.message};
   if(last.shown===true){seen=check(budgetId);if(seen.visible)return {ok:true,shown:true,...stages(),budgetId,patientId,mode,message:"La vista previa del presupuesto número "+budgetId+" está visible en pantalla."};}
  }
  await pause(200);
 }
 if(!active())return {ok:false,shown:false,...stages(),reason:"session_changed",message:"Cambió la sesión o la pantalla antes de mostrar el PDF."};
 const reason=!mounted?"dialog_missing":last.shown!==true?"pdf_loading_timeout":seen.reason??"covered";
 return {ok:false,shown:false,...stages(),reason,budgetId,message:(reason==="pdf_loading_timeout"?"El PDF del presupuesto "+budgetId+" no terminó de cargar a tiempo.":PREVIEW_REASONS[reason]??"No se pudo comprobar la vista previa.")+" No se envió nada; puedes pedir verlo de nuevo."};
}
