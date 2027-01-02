// Solo se observan controles en el documento actual. No se capturan imágenes ni valores de campos.
import {trackUiInterrupt} from "./live-ui-wait.ts";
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
  if(!node||!win||getComputedStyle(node).opacity==="0"||node.closest('[inert],[hidden],[aria-hidden="true"]'))return false;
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
