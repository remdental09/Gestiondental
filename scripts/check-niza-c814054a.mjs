import {closeTopWindow} from "../lib/live-ui.ts";
import {checkPrice} from "../tests/niza-c814054a-cases.mjs";

export async function checkCoordinator(){
  await checkPrice();
  const dialog=document.createElement("div");
  dialog.setAttribute("role","dialog");
  dialog.setAttribute("aria-modal","true");
  dialog.innerHTML='<h2>Editor</h2><input value="plan"><button data-slot="dialog-close">Cerrar</button><button data-live-minimize="budget">Minimizar</button>';
  document.body.append(dialog);
  let closed=0,parked=0;
  dialog.querySelector("[data-slot]").onclick=()=>{closed++;dialog.remove()};
  dialog.querySelector("[data-live-minimize]").onclick=()=>{parked++;dialog.remove()};
  dialog.dataset.liveDirty="true";
  if(!(await closeTopWindow({},false)).minimized||parked!==1||closed)throw Error("Se descartó la edición");
  document.body.append(dialog);
  dialog.dataset.liveDirty="false";
  dialog.dataset.liveBusy="true";
  if((await closeTopWindow({},false)).closed)throw Error("Cerró mientras guardaba");
  delete dialog.dataset.liveBusy;
  if(!(await closeTopWindow({},false)).closed||closed!==1||parked!==1)throw Error("No cerró al primer intento");
  return true;
}
