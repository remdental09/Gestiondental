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
  "inicio", "pacientes", "buscar paciente", "abrir ficha", "nueva ficha", "resumen", "anamnesis",
  "evolucion", "nueva evolucion", "dictar nueva evolucion", "dictar evolucion", "diagnostico",
  "receta", "recetas", "certificados", "ordenes", "documentos medicos", "pases", "examenes",
  "mostrar imagenes", "ocultar imagenes", "subir imagenes", "archivos", "adjuntar", "radiografias",
  "nuevo presupuesto", "agregar prestacion", "guardar presupuesto", "enviar al correo", "enviar",
  "registrar pago", "abonar", "cartola", "pagos y abonos", "tratamientos", "implantologia",
  "bloquear", "desbloquear", "bloquear agenda", "desbloquear agenda", "agendar", "nueva cita",
  "programar proxima cita", "dia", "semana", "mes", "hoy", "calendario", "sala de espera",
  "configuracion", "profesionales", "arancel", "aranceles", "laboratorio", "imprimir", "descargar",
  "guardar borrador", "cerrar panel", "cerrar menu", "opciones", "aceptar cambios", "confirmar",
  "prestacion", "material", "descuento", "observaciones", "fecha", "hora"
]);
function key(s: string) {
  return s.slice(0, 128).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}
const selectable = 'button,[role="button"],a[href],[role="tab"],[role="menuitem"],input:not([type="hidden"]):not([type="file"]),textarea,select,[role="combobox"],[role="textbox"],[role="switch"],[role="checkbox"],[role="radio"],[role="option"],[role="treeitem"],[role="gridcell"][tabindex],[data-tooth-cell],summary';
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
  const direct=el.getAttribute("aria-label");
  if(direct)return key(direct);
  const id=el.getAttribute("aria-labelledby")?.trim();
  const byId=id && !/\s/.test(id) ? document.getElementById(id) : null;
  const caption=field && "labels" in el ? (el as HTMLInputElement).labels?.[0] : null;
  const label=byId || caption;
  const text=label && !label.closest(excluded) && !label.matches("input,textarea,select") ?
    label.textContent : "";
  return key(text || el.title || (field ? el.getAttribute("placeholder") : el.textContent) || "");
}
function inspect(root: HTMLElement, target: string, primary=false) {
  const controls: { control: string; matches: boolean; state: string; kind: string; zone: string; ref?: string }[] = [];
  const nodes = root.querySelectorAll<HTMLElement>(selectable);
  // En listas largas el viewport puede empezar después del control 400.
  // No recorrer geometría de toda la ficha para saber qué se ve.
  let sample=Array.from({length:Math.min(nodes.length,400)},(_,i)=>nodes[i]);
  if(primary && nodes.length>400) {
    const hits=new Set<HTMLElement>();
    for(let y=12;y<innerHeight;y+=Math.max(48,innerHeight/16))for(let x=16;x<innerWidth;x+=Math.max(84,innerWidth/12)){
      const hit=document.elementFromPoint(x,y)?.closest<HTMLElement>(selectable);
      if(hit && root.contains(hit))hits.add(hit);
    }
    sample=Array.from(new Set([...hits,...sample])).slice(0,400);
  }
  for (const el of sample) {
    if (!el.isConnected || el.matches('input[type="file"],input[type="hidden"]') || el.closest(excluded) || el.closest('dialog:not([open])')) continue;
    const name = controlName(el);
    const label = labels.has(name) ? name : name === "×" || name === "✕" ? "×" : "";
    const matches = !!target && name === target;
    if (!label && !matches) continue;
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
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const front = document.elementFromPoint(x, y);
    const state = el.matches(":disabled") || el.closest('[aria-disabled="true"]') ? "deshabilitado"
      : !front || !el.contains(front) ? "cubierto" : "visible";
    if(primary && state==="cubierto")continue;
    controls.push({
      control: label || "coincidencia exacta", matches, state,
      kind: field ? "campo" : el.matches('a[href]') ? "enlace" : "control",
      zone: ["arriba", "centro", "abajo"][Math.floor(3 * y / innerHeight)] + " " +
        ["izquierda", "centro", "derecha"][Math.floor(3 * x / innerWidth)],
      ...(state === "visible" ? { ref: anchor(el,label,root) } : {})
    });
  }
  const rank = (c: typeof controls[number]) => c.matches ? 2 : /^(cerrar|×|volver|cancelar)/.test(c.control) ? 1 : 0;
  return controls.sort((a,b) => rank(b) - rank(a)).slice(0, primary ? 8 : 12);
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

// Lectura normal de SpeakDent. Las referencias solo describen controles actuales.
// No añadir a la ficha, al historial del paciente ni a métricas.
export function readDomView(dialog:Dialog) {
  try {
    if(clinicalVoiceActive())return;
    const root=scope(dialog);
    if(!root || !root.isConnected || root.closest(excluded))return;
    const controls=inspect(root,"",true).map(c=>({
      control:c.control, kind:c.kind, ...(c.ref ? {ref:c.ref} : {state:c.state})
    }));
    if(!controls.length)return;
    return {scope:root===document.body?"vista actual":"ventana activa",partial:true,controls};
  } catch {return;}
}

// React puede reutilizar el mismo botón para otra acción mientras se mueve el cursor.
// Un control relabelado exige una nueva lectura, incluso si conserva el identificador.
export function domTargetChanged(ref:unknown,el:HTMLElement){
  if(typeof ref!=="string")return false;
  const seen=anchors.get(ref);
  if(!seen)return false;
  const name=controlName(el);
  return elementForRef(ref)!==el || !el.isConnected || seen.parent.deref()!==el.parentElement ||
    !seen.scope.deref()?.contains(el) || seen.label!==(name==="✕"?"×":name);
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
function watch(root:HTMLElement, expired:()=>boolean, hasTarget:boolean, ready:()=>boolean) {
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
      frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{
        // Un scroll o un cambio ajeno no termina la espera del control solicitado.
        if(!finished&&!expired()&&ready())finish(true);
      });});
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
    if(!await watch(root,expired,!!exact(first),()=>!target||!!exact(inspect(root,target))) || !valid())return result;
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
    if(((tool==="find_ui_element" && result.total===0) ||
        (tool==="look_at_screen" && result.uiIssue==="ui_missing" && !args.ref && !args.context)) &&
        labels.has(target) && refresh) {
      const found=refresh(ref,target);
      if(found && valid())return enrich(found,root,controls,ref);
    }
    return enrich(result,root,controls,replaced?ref:undefined);
  } catch {return result;}
}
