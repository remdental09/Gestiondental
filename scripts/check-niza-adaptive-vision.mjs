import { runLiveUi } from "../lib/live-ui.ts";
import { runLiveComputer } from "../lib/live-computer.ts";
import { VisualRescue } from "../lib/live-visual-rescue.ts";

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
    return true;
  } finally { rescue.stop(); host.remove(); }
}
