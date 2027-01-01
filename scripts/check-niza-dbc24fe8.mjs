import {verifyEditor,previewWindow,watchWindow} from "../lib/niza-window-proof.ts";
import {closeTopWindow} from "../lib/live-ui.ts";
import {classify} from "../lib/niza-operations.ts";

export async function checkDraftWindows(){
  const dialog=document.createElement("div");
  dialog.setAttribute("role","dialog");
  dialog.setAttribute("aria-modal","true");
  dialog.style.cssText="position:fixed;inset:10%;background:white;z-index:5";
  dialog.dataset.nizaBudgetEditor="editor";
  dialog.innerHTML='<input value="local"><button data-slot="dialog-close">Cerrar</button>';
  const field=dialog.querySelector("input");
  field.value=""; // eliminación local aún no sincronizada
  document.body.append(dialog);
  if(!await verifyEditor("editor",()=>true)||field.value!=="")throw Error("Editor no visible");
  const cover=document.createElement("div");
  cover.style.cssText="position:fixed;inset:0;background:white;z-index:7";
  document.body.append(cover);
  if(await verifyEditor("editor",()=>true,100))throw Error("Editor tapado");
  cover.remove();
  if(!await verifyEditor("editor",()=>true)||field.value!=="")throw Error("No conservó el editor");
  let clicks=0;
  dialog.dataset.liveDirty="false";
  dialog.querySelector("button").onclick=()=>{
    clicks++;
    dialog.dataset.state="closed";
    setTimeout(()=>dialog.remove(),160);
  };
  const result=await closeTopWindow({},false);
  if(dialog.isConnected||clicks!==1||classify("close_window",result,[])!=="verified")throw Error("Cierre prematuro");
  const pdf=document.createElement("div");
  pdf.dataset.budgetPrintDialog="";
  pdf.dataset.budgetId="7";
  pdf.textContent="PDF";
  document.body.append(pdf);
  if(previewWindow(8)||previewWindow(7)!==pdf)throw Error("Folio incorrecto");
  const gone=watchWindow(pdf);
  pdf.dataset.state="closed";
  if(await gone(120))throw Error("Se confundió estado con cierre");
  const copy=pdf.cloneNode(true);
  pdf.replaceWith(copy);
  if(await gone(120))throw Error("Se ignoró el remontaje del PDF");
  copy.remove();
  if(!await gone()||classify("close_budget_preview",{closed:true,ok:true,visualVerified:true},[])!=="verified")throw Error("Cierre no verificado");
  return true;
}
