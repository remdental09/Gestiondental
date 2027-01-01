import { claimClinicalVoice, observeClinicalVoice, clinicalVoiceActive, trackClinicalVoice, speakClinical } from "../lib/clinical-voice-owner.ts";
import { runLiveUi } from "../lib/live-ui.ts";
import { runLiveComputer } from "../lib/live-computer.ts";
import { VisualRescue } from "../lib/live-visual-rescue.ts";
import { elementForRef } from "../lib/live-refs.ts";
import { connectDemonstration, conDemostracion, guideKey, runKey, strategy } from "../lib/niza-demonstration.ts";

// Reproduce el orden de inspección y los efectos de 0f07084b y dbc24fe8.
// En esta página de prueba no se solicitan permisos de captura ni se conecta a servicios.
export async function checkAdaptiveVision(){
  const check=(value,why)=>{if(!value)throw Error(why)};
  const host=document.createElement("main");
  const rescue=new VisualRescue(()=>{});
  const writes={input:0,click:0};
  try {
    document.body.append(host);
    host.innerHTML='<label>Valor de prueba<input></label><select aria-label="Opción de prueba"><option>A</option><option>B</option></select><button aria-expanded="false">Detalle de prueba</button>';
    const input=host.querySelector("input"),button=host.querySelector("button");
    input.oninput=()=>{writes.input++};
    button.onclick=()=>{writes.click++};
    const field=await runLiveUi("fill_field",{label:"Valor de prueba",text:"A"});
    check(field.visualVerified && writes.input===1,"No se comprobó el campo tras un solo cambio");
    const list=await runLiveComputer("choose_option",{label:"Opción de prueba",option:"B"});
    check(list.visualVerified && host.querySelector("select").selectedIndex===1,"No se comprobó la opción");
    const noChange=await runLiveUi("press_button",{label:"Detalle de prueba"});
    check(noChange.visualVerified===false && noChange.done===false && writes.click===1,"El clic sin efecto no acredita apertura");
    const cover=document.createElement("div");
    cover.style.cssText="position:fixed;inset:0;z-index:1000;background:white";
    input.oninput=()=>{writes.input++;host.append(cover)};
    const obscured=await runLiveComputer("type_text",{label:"Valor de prueba",text:"B"});
    check(obscured.visualVerified===false && writes.input===2 && input.value==="B","Campo cubierto o repetido");
    cover.remove();
    button.onclick=()=>{writes.click++;button.setAttribute("aria-expanded","true")};
    const changed=await runLiveUi("press_button",{label:"Detalle de prueba"});
    check(changed.visualVerified && writes.click===2,"No se comprobó el cambio del control");
    let reads=0;
    const refined=JSON.parse(await rescue.outcome("press_button",JSON.stringify({done:false,uiIssue:"ui_missing"}),1,
      ()=>true,undefined,{label:"Detalle de prueba"},()=>++reads===2?{ref:"demo",label:"Detalle de prueba",kind:"button",context:"",inView:true}:undefined));
    check(reads===2 && refined.matches?.length===1 && !refined.done && writes.click===2,"La inspección debe resolver sin otro clic");
    host.innerHTML='<button data-niza-selection="true" aria-pressed="true">Hoy</button><button data-niza-selection="true" aria-pressed="true">Informe de prueba</button>';
    const today=await runLiveUi("press_button",{label:"Hoy"});
    const report=await runLiveComputer("click",{label:"Informe de prueba"});
    check(today.pressed && today.visualVerified && today.done!==false,"Volver a elegir Hoy conserva la selección");
    check(report.pressed && report.visualVerified && report.done!==false,"Volver a elegir el mismo informe conserva la selección");
    const at=Date.now()-366*86400000,steps=["Inicio","Nuevo presupuesto","Ventana de presupuesto abierta"].map((code,ms)=>({code,ms}));
    const guide={enabled:true,id:"a".repeat(64),approvedAt:at,steps:strategy({actor:"Profesional",at,steps,partial:false})};
    const disconnect=connectDemonstration({screen:()=>"Inicio",handle:()=>false,guides:()=>[guide]});
    try {
      sessionStorage.removeItem(runKey);sessionStorage.removeItem(guideKey);
      const inspect=()=>JSON.parse(conDemostracion("list_buttons",'{"buttons":[],"fields":[],"selects":[]}',true,{query:"Nuevo presupuesto"})).demonstration;
      host.innerHTML="<button>Nuevo presupuesto</button>";
      host.onclick=()=>{writes.click++};
      const first=inspect();
      check(first?.visible && elementForRef(first.ref)===host.firstChild,"No vinculó la guía al botón actual");
      host.innerHTML="<button>Nuevo presupuesto</button><button>Nuevo presupuesto</button>";
      check(!elementForRef(first.ref)&&!inspect(),"No usar una referencia retirada ni ambigua");
      host.lastChild.remove();
      const fresh=inspect();
      check(fresh?.visible && fresh.ref!==first.ref && elementForRef(fresh.ref)===host.firstChild && writes.click===2,"Nunca reproducir el clic de la demostración");
      guide.enabled=false;
      check(!inspect(),"Una guía desactivada no se reutiliza");
    } finally {
      disconnect();sessionStorage.removeItem(guideKey);sessionStorage.removeItem(runKey);
    }
    const changes=[];
    const off=observeClinicalVoice(()=>changes.push(clinicalVoiceActive()));
    const pending=trackClinicalVoice();
    const done=claimClinicalVoice();
    const utterance=new EventTarget();
    speakClinical({speak(){}},utterance);
    done();
    check(clinicalVoiceActive(),"La lectura todavía tiene la voz");
    utterance.dispatchEvent(new Event("end"));
    off();
    check(pending() && !clinicalVoiceActive() && changes.join()==="false,true,true,false","Espera o reanudación incorrecta");
    // 4d635668. La opacidad vive en la escena, la medición en el examen.
    host.innerHTML='<div role="dialog" aria-modal="true"><input type="range" data-perio-opacity="" value="72"><button aria-label="Cerrar ventana periodontal">Cerrar</button></div>';
    const layer=host.firstElementChild;
    layer.querySelector("button").onclick=()=>layer.remove();
    const closed=await runLiveUi("close_window",{});
    check(closed.closed && !layer.isConnected,"No se cerró la vista periodontal");
    host.append(layer);
    const edit=document.createElement("input");
    edit.value="3";layer.append(edit);
    const protectedResult=await runLiveUi("close_window",{});
    check(protectedResult.needsVoiceConfirmation && layer.isConnected,"Una medición en edición debe protegerse");
    return true;
  } finally { rescue.stop(); host.remove(); }
}
