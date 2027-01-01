import {runLiveComputer} from "../lib/live-computer.ts";
import {observeDomRescue} from "../lib/live-dom-rescue.ts";
import {elementForRef} from "../lib/live-refs.ts";
import {claimClinicalVoice} from "../lib/clinical-voice-owner.ts";
import {interruptUiWaits} from "../lib/live-ui-wait.ts";

// Obstáculo y remontaje de 4d635668 / dbc24fe8 con controles locales, sin datos de fichas.
export async function checkDomRecovery(){
  const check=(condition,reason)=>{if(!condition)throw Error(reason)};
  const host=document.createElement("section");
  host.style.cssText="position:fixed;inset:5%;background:white;z-index:9999";
  host.setAttribute("role","dialog");
  host.setAttribute("aria-modal","true");
  const label="Cerrar ventana periodontal";
  let events=0;
  const close=()=>{
    const el=document.createElement("button");
    el.setAttribute("aria-label",label);
    el.textContent="×";
    host.append(el);
    return el;
  };
  const search=()=>runLiveComputer("find_ui_element",{query:label});
  try{
    document.body.append(host);
    host.innerHTML='<button>Volver</button><input aria-label="Precio" value="812345">';
    host.onclick=host.oninput=()=>{events++};
    const ambiguous=search();
    const pair=await new Promise(resolve=>setTimeout(()=>{
      const visible=close(), offscreen=close();
      offscreen.style.cssText="position:fixed;top:140vh";
      resolve([visible,offscreen]);
    },18));
    const multiple=await ambiguous;
    check(multiple.total!==1&&!multiple.domRescue?.recoveredRef,"Duplicado fuera de vista tratado como único");
    pair.forEach(el=>el.remove());
    const pending=search();
    const mount=new Promise(resolve=>setTimeout(()=>resolve(close()),18));
    const found=await pending, button=await mount;
    const original=found.domRescue?.recoveredRef;
    check(found.total===1&&original&&elementForRef(original)===button,"No recuperó el destino montado tarde");
    check(!JSON.stringify(found.domRescue).includes("812345"),"El rescate divulgó el valor");
    button.remove();
    const replacement=close();
    const stale={done:false,uiIssue:"ui_stale",pressed:false};
    const recover=()=>observeDomRescue("click",{ref:original},stale,()=>host,()=>false);
    const fresh=await recover();
    check(!elementForRef(original)&&!fresh.done&&elementForRef(fresh.domRescue?.recoveredRef??"")===replacement,
      "La referencia nueva debe ser distinta y no equivaler a un clic");
    const duplicate=close();
    check(!(await recover()).domRescue?.recoveredRef,"Se eligió un control ambiguo");
    duplicate.style.cssText="position:fixed;top:140vh";
    check(!(await recover()).domRescue?.recoveredRef,"Referencia ambigua fuera de la pantalla");
    duplicate.remove();
    replacement.remove();
    const cancelled=search();
    await Promise.resolve();
    interruptUiWaits();
    check(!(await cancelled).domRescue,"Rescate publicado después de detener");
    const clinical=search();
    await Promise.resolve();
    const release=claimClinicalVoice();
    release();
    check(!(await clinical).domRescue,"Rescate reanudado tras cambiar de motor");
    const blocked=search();
    await Promise.resolve();
    host.setAttribute("data-niza-private","");
    check(!(await blocked).domRescue,"Se inspeccionó contenido privado");
    check(events===0&&host.querySelector("input").value==="812345","Rescate con efectos secundarios");
    return true;
  }finally{host.remove();}
}
