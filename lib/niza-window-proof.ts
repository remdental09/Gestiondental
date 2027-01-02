// Solo se observan controles en el documento actual. No se capturan imágenes ni valores de campos.
import {trackUiInterrupt,waitForUiMatch} from "./live-ui-wait.ts";
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

function painted(node:HTMLElement){
  if(!node.isConnected||!node.getClientRects().length)return false;
  for(let p:HTMLElement|null=node;p;p=p.parentElement){
    const css=getComputedStyle(p);
    if(css.display==="none"||css.visibility==="hidden"||css.visibility==="collapse")return false;
  }
  return true;
}

export function editorInFront(key:string,doc:Document=document){
  const node=Array.from(doc.querySelectorAll<HTMLElement>("[data-niza-budget-editor]"))
    .find(el=>el.dataset.nizaBudgetEditor===key&&el.dataset.state!=="closed"&&painted(el));
  const win=doc.defaultView;
  if(!node||!win||doc.hidden||node.closest('[inert],[hidden],[aria-hidden="true"]'))return false;
  for(let p:HTMLElement|null=node;p;p=p.parentElement)if(getComputedStyle(p).opacity==="0")return false;
  const box=node.getBoundingClientRect();
  const left=Math.max(box.left,0),right=Math.min(box.right,win.innerWidth);
  const top=Math.max(box.top,0),bottom=Math.min(box.bottom,win.innerHeight);
  if(right-left<32||bottom-top<32)return false;
  return [0.5,0.25,0.75].some(f=>node.contains(doc.elementFromPoint((left+right)/2,top+(bottom-top)*f)));
}

export async function verifyEditor(key:string,current:()=>boolean,timeout=2400){
  // Mostrar un borrador puede abrir su ficha durante la espera. La vigencia la
  // decide su propia operación. El cambio de vista solo cancela los gestos anteriores.
  const end=Date.now()+timeout;
  let seen=false;
  while(current()){
    const visible=editorInFront(key);
    if(visible&&seen)return true;
    if(Date.now()>=end)return false;
    seen=visible;
    // Esperar el render real y conservar el límite con la pestaña en segundo plano.
    if(typeof requestAnimationFrame!=="function")await pause(60);
    else await new Promise<void>(resolve=>{
      const frame=requestAnimationFrame(()=>{clearTimeout(timer);resolve()});
      const timer=setTimeout(()=>{cancelAnimationFrame(frame);resolve()},60);
    });
  }
  return false;
}

// Un «Abrir» de la lista ya identifica su destino. No inferirlo del título
// del diálogo, que varía entre creación y edición y puede repetirse en otro control.
export function listedDraftButton(el:HTMLElement){
  if(el.textContent?.trim()!=="Abrir"||!el.closest("[data-niza-budget-draft-list]"))return;
  return el.closest<HTMLElement>("[data-niza-budget-draft-id]")?.dataset.nizaBudgetDraftId;
}
export async function verifyListedDraft(id:string,timeout=4000){
  const interrupted=trackUiInterrupt();
  const find=()=>Array.from(document.querySelectorAll<HTMLElement>("[data-niza-budget-editor]"))
    .find(el=>el.dataset.nizaBudgetBoundId===id&&el.dataset.state!=="closed")??null;
  const node=await waitForUiMatch(find,timeout);
  const key=node?.dataset.nizaBudgetEditor;
  const current=()=>!interrupted()&&!!node&&node.isConnected&&node.dataset.nizaBudgetBoundId===id&&
    node.dataset.nizaBudgetEditor===key&&node.dataset.state!=="closed";
  const verified=!!key&&await verifyEditor(key,current,Math.min(timeout,1200))&&current();
  return {done:verified,pressed:true,verified,visualVerified:verified,onScreen:verified,
    message:verified?"Borrador solicitado visible en el editor.":"No se comprobó el borrador en pantalla. No repitas el clic. Revisa la ficha y usa show_budget_draft."};
}

// El atributo data-state cambia al INICIO de la animación. Esperar al desmontaje o al ocultamiento
// efectivo del elemento. Una nueva instancia del mismo editor o PDF tampoco acredita el cierre.
export function watchWindow(node:HTMLElement){
  const doc=node.ownerDocument, interrupted=trackUiInterrupt();
  const keys=["data-niza-budget-editor","data-budget-id","id"];
  const attr=keys.find(k=>node.getAttribute(k));
  const value=attr&&node.getAttribute(attr);
  return async(timeout=2000)=>{
    const end=Date.now()+timeout;
    let gone=false;
    do{
      if(interrupted())return false;
      const matches=doc&&attr&&value?(attr==="id"?[doc.getElementById(value)]:
        Array.from(doc.querySelectorAll<HTMLElement>(attr==="data-budget-id"?"[data-budget-print-dialog][data-budget-id]":"[data-niza-budget-editor]"))):[];
      const replacement=matches.some(other=>other&&other!==node&&attr&&other.getAttribute(attr)===value&&painted(other));
      const absent=!replacement&&!painted(node);
      if(absent&&gone)return true;
      gone=absent;
      if(Date.now()>=end)break;
      await pause(70);
    }while(true);
    return false;
  };
}

export function previewWindow(budgetId:number,doc:Document=document){
  return Array.from(doc.querySelectorAll<HTMLElement>("[data-budget-print-dialog][data-budget-id]"))
    .find(node=>node.dataset.budgetId===String(budgetId)&&painted(node));
}

type Origin={scope:string;patientId:number;editorKey:string;mode:string;parentId:number|null;budgetId:number|null};
type Bound={editorKey:string;patientId:number;draftId:string};
export function matchesDraftWindow(origin:Origin,shown:Bound|null,target:{draftId?:string;patientId?:number},
  scope:string,patient:number|null|undefined,folio:unknown){
  return !!scope&&origin.scope===scope&&origin.patientId===patient&&origin.parentId===null&&
    (target.patientId===undefined||target.patientId===patient)&&
    (folio==null||folio===origin.budgetId)&&
    (!shown||shown.editorKey===origin.editorKey&&shown.patientId===patient)&&
    (target.draftId===undefined||!!target.draftId&&target.draftId===shown?.draftId);
}

export function draftDisplayBlock(status:unknown){
  if(status==="draft"||status==="editing"||status==="ready"||status==="error")return null;
  const reason=status==="saved"||status==="discarded"||status==="saving"||status==="uncertain"?
    "locked_"+status:"draft_read_failed";
  return {ok:false,shown:false,reason,message:status==="saved"?"El presupuesto ya está guardado. Usa la vista previa del folio si el profesional pide verlo.":
    status==="discarded"?"Ese borrador fue descartado. No se abrió otro.":"Verifica el estado del borrador antes de abrirlo. No se modificó nada."};
}

export function detachEditor(origin:Origin|null,ref:{current:Bound|null}){
  const shown=ref.current;
  ref.current=null;
  if(origin&&shown&&origin.editorKey===shown.editorKey&&origin.patientId===shown.patientId)
    return {draftId:shown.draftId,patientId:shown.patientId,scope:origin.scope};
}
