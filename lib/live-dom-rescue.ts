import { clinicalVoiceActive, trackClinicalVoice } from "./clinical-voice-owner.ts";
import { trackUiInterrupt } from "./live-ui-wait.ts";
import { elementForRef, refFor } from "./live-refs.ts";
import { visualObstacle } from "./live-visual-rescue.ts";

// Solo vocabulario de interfaz. Ni HTML, ni texto libre, ni valores, ni imágenes.
const labels = new Set([
  "cerrar", "cerrar ventana", "cerrar dialogo", "cerrar periodontograma", "cerrar ventana periodontal", "cerrar ventana de la pieza", "cerrar pieza", "cerrar ficha de la pieza", "volver",
  "salir", "cancelar", "listo", "aceptar", "siguiente", "anterior", "continuar",
  "minimizar", "expandir", "mostrar", "ocultar", "editar", "guardar", "guardar cambios",
  "buscar", "limpiar", "agregar", "nuevo", "abrir", "menu", "mas opciones",
  "agenda", "ficha", "ficha clinica", "presupuesto", "presupuestos", "pagos",
  "periodontograma", "odontograma", "evoluciones", "imagenes", "imaginologia",
  "documentos", "dictar", "detener dictado", "iniciar dictado", "precio", "cantidad",
  "prestacion", "material", "descuento", "observaciones", "fecha", "hora"
]);
function key(s: string) {
  return s.slice(0, 128).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}
const selectable = 'button,[role="button"],a[href],[role="tab"],[role="menuitem"],input:not([type="hidden"]):not([type="file"]),textarea,select,[role="combobox"],[role="textbox"],summary';
const excluded = '[hidden],[inert],[aria-hidden="true"],[data-testid^="gpt-live"],[data-niza-private],[contenteditable="true"]';
const privateArea = '[data-niza-private],input[type="password"],input[autocomplete~="one-time-code"]';

// Los identificadores del rescate no se transfieren de un nodo a otro.
// Guardar únicamente la identidad estructural y el vocabulario permitido, nunca valores.
const anchors = new Map<string, { label:string; parent:WeakRef<Element>; scope:WeakRef<Element>; kind:string; expired:()=>boolean }>();
function anchor(el:HTMLElement, label:string, scope:HTMLElement) {
  const ref=refFor(el);
  if(label && el.parentElement) {
    anchors.set(ref,{label,parent:new WeakRef(el.parentElement),scope:new WeakRef(scope),kind:el.tagName,expired:trackUiInterrupt()});
    if(anchors.size>160)anchors.delete(anchors.keys().next().value!);
  }
  return ref;
}

function controlName(el:HTMLElement) {
  const field=el.matches('input,textarea,select,[role="combobox"],[role="textbox"]');
  return key(el.getAttribute("aria-label") || el.title ||
    (field ? el.getAttribute("placeholder") : el.textContent) || "");
}
function inspect(root: HTMLElement, target: string) {
  const controls: { control: string; matches: boolean; state: string; kind: string; zone: string; ref?: string }[] = [];
  const nodes = root.querySelectorAll<HTMLElement>(selectable);
  for (let i = 0; i < Math.min(nodes.length, 400); i++) {
    const el = nodes[i];
    if (!el.isConnected || el.closest(excluded) || el.closest('dialog:not([open])')) continue;
    const box = el.getBoundingClientRect();
    const left = Math.max(0, box.left), top = Math.max(0, box.top);
    const right = Math.min(innerWidth, box.right), bottom = Math.min(innerHeight, box.bottom);
    if (right <= left || bottom <= top || getComputedStyle(el).visibility !== "visible") continue;
    let transparent = false;
    for (let p: HTMLElement | null = el; p; p = p.parentElement) {
      if (getComputedStyle(p).opacity === "0") { transparent = true; break; }
    }
    if (transparent) continue;
    const field = el.matches('input,textarea,select,[role="combobox"],[role="textbox"]');
    const name = controlName(el);
    const label = labels.has(name) ? name : name === "×" || name === "✕" ? "×" : "";
    const matches = !!target && name === target;
    if (!label && !matches) continue;
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const front = document.elementFromPoint(x, y);
    const state = el.matches(":disabled") || el.closest('[aria-disabled="true"]') ? "deshabilitado"
      : !front || !el.contains(front) ? "cubierto" : "visible";
    controls.push({
      control: label || "coincidencia exacta", matches, state,
      kind: field ? "campo" : el.matches('a[href]') ? "enlace" : "control",
      zone: ["arriba", "centro", "abajo"][Math.floor(3 * y / innerHeight)] + " " +
        ["izquierda", "centro", "derecha"][Math.floor(3 * x / innerWidth)],
      ...(state === "visible" ? { ref: anchor(el,label,root) } : {})
    });
  }
  const rank = (c: typeof controls[number]) => c.matches ? 2 : /^(cerrar|×|volver|cancelar)/.test(c.control) ? 1 : 0;
  return controls.sort((a,b) => rank(b) - rank(a)).slice(0, 12);
}

function obstacle(tool:string,args:Record<string,unknown>,result:Record<string,unknown>) {
  const search = ["find_ui_element", "look_at_screen", "list_buttons"].includes(tool);
  const query = args.query ?? args.label ?? args.name;
  const target = typeof query === "string" ? key(query) : "";
  if (clinicalVoiceActive() || args.expect || args.confirmationId || result.closed || (search && !target)) return;
  const empty = tool === "list_buttons" && [result.buttons, result.fields, result.selects]
    .every(v => Array.isArray(v) && !v.length);
  if (visualObstacle(tool, empty ? {...result, uiIssue:"ui_missing"} : result)) return target;
}

type Dialog=()=>HTMLElement|undefined;
function scope(dialog:Dialog) {
  if (typeof document === "undefined" || document.hidden || !document.hasFocus() || window.top !== window ||
      document.querySelector(privateArea)) return;
  return dialog() ?? Array.from(document.querySelectorAll<HTMLElement>("dialog[open]")).at(-1) ?? document.body;
}

type Controls=ReturnType<typeof inspect>;
function enrich<T>(result:T,root:HTMLElement,controls:Controls,recoveredRef?:string) {
  if(!root.isConnected || !controls.length || document.hidden) return result;
  return {...result, domRescue:{
    scope:root===document.body ? "vista actual" : "ventana activa", controls,
    ...(recoveredRef ? {recoveredRef} : {}),
    hint:"Vista parcial. No se ejecutó otra acción. Verifica destino y referencia actual antes de actuar. No elijas por posición ni repitas escrituras. Para cerrar usa close_window y respeta la confirmación y el borrador."
  }};
}

export function withDomRescue<T extends Record<string, unknown>>(tool: string, args: Record<string, unknown>,
    result: T, dialog: Dialog): T {
  try {
    const target=obstacle(tool,args,result);
    if(target===undefined)return result;
    const root=scope(dialog);
    return root ? enrich(result,root,inspect(root,target)) : result;
  } catch { return result; }
}

function exact(controls:Controls) {
  const matches=controls.filter(c=>c.matches);
  return matches.length===1 && matches[0].state==="visible" ? matches[0].ref : undefined;
}

// Durante el obstáculo, agrupar cambios de React, scroll y animaciones. Sin observador
// permanente. El límite también libera la espera cuando se suspende el repintado.
function watch(root:HTMLElement, expired:()=>boolean, hasTarget:boolean) {
  return new Promise<boolean>(resolve=>{
    let frame=0, guard=0, finished=false;
    function finish(ok=false) {
      if(finished)return;
      finished=true;
      observer.disconnect();
      cancelAnimationFrame(guard);
      cancelAnimationFrame(frame);
      clearTimeout(deadline);
      window.removeEventListener("blur",cancel);
      document.removeEventListener("visibilitychange",cancel);
      window.removeEventListener("scroll",changed,true);
      root.removeEventListener("transitionend",changed,true);
      resolve(ok);
    }
    const cancel=()=>finish();
    function changed(){
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>finish(true));});
    }
    const observer=new MutationObserver(changed);
    const deadline=setTimeout(()=>finish(true),150);
    try{
      observer.observe(root,{childList:true,subtree:true,attributes:true,
        attributeFilter:["hidden","aria-label","aria-disabled","disabled","class","style","inert","aria-hidden","open"]});
      window.addEventListener("blur",cancel);
      document.addEventListener("visibilitychange",cancel);
      window.addEventListener("scroll",changed,true);
      root.addEventListener("transitionend",changed,true);
      if(hasTarget)changed();
      function check() {
        if(finished)return;
        if(expired())return cancel();
        guard=requestAnimationFrame(check);
      }
      check();
    }catch{cancel();}
  });
}

// Actualiza únicamente la lectura. No repite clics, escrituras ni confirmaciones.
export async function observeDomRescue<T extends Record<string,unknown>>(tool:string,args:Record<string,unknown>,
    result:T,dialog:Dialog,interrupted:()=>boolean,refresh?:(ref:string,label:string)=>T|undefined):Promise<T> {
  try {
    const query=obstacle(tool,args,result);
    if(query===undefined || interrupted())return result;
    const root=scope(dialog);
    if(!root)return result;
    if(typeof MutationObserver==="undefined" || typeof requestAnimationFrame==="undefined")
      return withDomRescue(tool,args,result,dialog);
    const changedOwner=trackClinicalVoice(), url=location.href;
    const expired=()=>interrupted()||changedOwner()||url!==location.href||!root.isConnected;
    const valid=()=>!expired()&&scope(dialog)===root;
    const stale=typeof args.ref==="string"&&!elementForRef(args.ref)?anchors.get(args.ref):undefined;
    const target=query || (stale?.scope.deref()===root && !stale.expired() ? stale.label : "");
    const first=inspect(root,target);
    if(!await watch(root,expired,!!exact(first)) || !valid())return result;
    const controls=inspect(root,target);
    const ref=exact(controls);
    if(!valid())return result;
    // Las vistas recortadas no permiten concluir que exista un solo destino.
    if(!ref || root.querySelectorAll(selectable).length>400)return enrich(result,root,controls);
    const el=elementForRef(ref);
    const replaced=tool!=="find_ui_element" && stale && !stale.expired() && el && el.parentElement===stale.parent.deref() && el.tagName===stale.kind &&
      root===stale.scope.deref() && target===stale.label &&
      !Array.from(root.querySelectorAll<HTMLElement>(selectable)).some(other=>
        other!==el && !other.closest(excluded) && controlName(other)===target);
    if(tool==="find_ui_element" && result.total===0 && labels.has(target) && refresh) {
      const found=refresh(ref,target);
      if(found && valid())return enrich(found,root,controls,ref);
    }
    return enrich(result,root,controls,replaced?ref:undefined);
  } catch {return result;}
}
