import {waitForUiMatch,trackUiInterrupt} from "../lib/live-ui-wait.ts";
import {cancelPendingAct} from "../lib/live-showcase.ts";
import {runLiveComputer} from "../lib/live-computer.ts";
import {runLiveUi} from "../lib/live-ui.ts";
import {verifyEditor} from "../lib/niza-window-proof.ts";
import {adaptWebVideo} from "../lib/live-web-video.ts";

// Solo hitos técnicos. Elementos y valores aislados, sin micrófono ni red.
export async function checkWebContinuity(){
  const check=(value,why)=>{if(!value)throw Error(why)};
  const host=document.createElement("section");
  host.style.cssText="position:fixed;inset:4%;background:white;z-index:300";
  document.body.append(host);
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let stop;
  try{
    // 4d635668 · clic sin prueba de resultado. 5a3d0221 · clic cancelado en iOS.
    host.innerHTML='<button>Ver detalle de prueba</button>';
    let clicks=0;
    const button=host.querySelector("button");
    button.onclick=()=>{clicks++;setTimeout(cancelPendingAct,50);};
    const result=await runLiveComputer("click",{label:"Ver detalle de prueba",expect:"Resultado visible de prueba"});
    check(result.cancelled&&!result.verified&&clicks===1,"Clic interrumpido repetido o verificado");
    // 62849b13 · stop_ui_actions seguido de continued. La orden vieja sigue invalidada.
    const old=trackUiInterrupt();
    const pending=waitForUiMatch(()=>host.querySelector("output"),4000);
    cancelPendingAct();
    const next=waitForUiMatch(()=>host.querySelector("output"),600);
    host.append(document.createElement("output"));
    check(await pending===null&&old()&&await next===host.lastChild,"Orden antigua reactivada");
    // dbc24fe8 · no repetir un cierre en curso aunque el diálogo continúe montado.
    host.setAttribute("role","dialog");host.setAttribute("aria-modal","true");
    button.textContent="Cerrar";
    const close=await runLiveUi("close_window",{});
    check(close.cancelled&&!close.closed&&clicks===2,"Cierre interrumpido sin verificar");
    // Mostrar un borrador puede montar otra ficha y cancelar sus gestos antiguos.
    // Solo sirve el editor solicitado si la operación sigue vigente.
    const editor=verifyEditor("prueba",()=>true,800);
    cancelPendingAct();
    host.dataset.nizaBudgetEditor="prueba";
    check(await editor,"Cambio de ficha invalidó el editor de destino");
    const expired=verifyEditor("prueba",()=>host.isConnected && !!host.dataset.nizaBudgetEditor,500);
    delete host.dataset.nizaBudgetEditor;
    check(!await expired,"Se acreditó un editor que dejó de estar vigente");
    // Emisor simulado. No se abre una captura.
    const changes=[];
    let params={encodings:[{maxFramerate:5}]};
    stop=adaptWebVideo({getParameters:()=>structuredClone(params),setParameters:async p=>{
      params=p;changes.push(p.encodings[0].maxFramerate);
    }},()=>true,50);
    await sleep(120);
    check(changes.at(-1)===1,"Vista inmóvil sin reducción");
    window.dispatchEvent(new Event("scroll"));
    await sleep(5);
    check(changes.at(-1)===5,"Scroll sin restablecer vídeo");
    await sleep(100);stop();await sleep(5);
    check(changes.join()==="1,5,1,5","Límite de vídeo no restaurado");
    return true;
  }finally{stop?.();host.remove();}
}
