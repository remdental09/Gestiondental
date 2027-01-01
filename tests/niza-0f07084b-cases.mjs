import {draftViewRoute,nextBudgetMail} from "../lib/niza-budget-coordinator.ts";
import {pendingRow,rememberBudget} from "../lib/niza-budget-revision.ts";
import {backgroundRead} from "../lib/niza-background.ts";
import {IntentMonitor} from "../lib/niza-intent.ts";
import {VisualRescue} from "../lib/live-visual-rescue.ts";
import {EngineSwitch} from "../lib/niza-engines.ts";
import {checkTurnAudio} from "../scripts/check-niza-turn-audio.mjs";

// 0f07084b: orden de herramientas observada. Las frases, los valores y el PCM son controles sintéticos.
export async function checkBudgetFlow(platform){
  const check=(ok,reason)=>{if(!ok)throw Error(reason)};
  const show=(name,text="Muéstrame el borrador",raw="{}")=>draftViewRoute(name,raw,text,7,7,"draft");
  for(const name of ["list_budget_drafts","open_budget_draft","look_at_screen"]){
    check(show(name)?.name==="show_budget_draft","No recuperó "+name);
    check(!show(name,"No muestres el borrador")&&!show(name,undefined,'{"patientId":8}')&&!show(name,undefined,'{"draftId":"other"}'),"Paciente o negativa");
  }
  check(!show("open_budget_draft",undefined,'{"newDraft":true}')&&!show("click"),"No sustituir acciones");
  const reports=[];
  const monitor=new IntentMonitor(r=>reports.push(r));
  monitor.heard(1,"screen","Muéstrame el presupuesto");
  monitor.call("show_budget_draft",performance.now(),{},1)?.({tool:"show_budget_draft",result:"verified",signal:"none",points:[{stage:"effect",code:"ok"}]});
  monitor.stop("none");
  check(reports.some(r=>r.result==="intent_met"),"No reconoció la vista verificada");
  check(backgroundRead("make_budget","{}",platform!=="pc","Consulta el valor de la prestación")?.name==="search_budget_tariffs","Omitió arancel");
  check(!backgroundRead("make_budget","{}",false,"Agrega una prestación según el arancel"),"Confundió composición");
  const key={patientId:7,draftId:"draft",revision:"5",target:"en_curso"};
  const items=[{label:"A",amount:10},{label:"B",amount:10},{label:"C",amount:0}];
  const history=rememberBudget([],{...key,items,status:"draft",ok:true},1);
  const input={...key,items:[{price:"45000"}]};
  check(pendingRow(history,input,1)&&input.items[0].index===2,"Perdió la pendiente");
  check(!pendingRow(history,{...key,revision:"4",items:[{price:"45000"}]},1),"Revisión anterior");
  const mixed=rememberBudget([],{...key,items:[{label:"A",amount:0,discountPercent:10},{label:"B",amount:0}],status:"draft",ok:true},1);
  check(pendingRow(mixed,{...key,items:[{price:"45000"}]},1)==="ambiguous","Descuento ocultó una segunda pendiente");
  const saved={saved:true,verified:true,budgetId:9,patientId:7};
  const order="Guárdalo y envíalo por correo";
  check(nextBudgetMail(order,saved,7)?.budgetId===9,"Perdió la preparación del envío");
  check(!nextBudgetMail(order,saved,8)&&!nextBudgetMail(order,{...saved,verified:false},7)&&!nextBudgetMail("Guárdalo y no lo envíes",saved,7),"Revisión indebida");
  const events=[];
  const engine=new EngineSwitch(event=>{events.push(event);queueMicrotask(()=>engine.handle({type:"session.updated",client_event_id:event.event_id}));return true;},[{name:"make_budget"}],500,{presupuestos:"instrucciones"});
  check((await engine.select("presupuestos")).loaded&&await engine.prepare("presupuestos","guía"),"Faltó acuse");
  check(events.length===2&&!events[1].session.delegation.responses.tools,"Se recargó el catálogo");
  if(typeof document!=="undefined"){
    const rescue=new VisualRescue(()=>{});
    const obstacle=JSON.stringify({uiIssue:"ui_missing",message:"No veo el editor."});
    let reads=0,started=0,finished=0;
    const hit=await rescue.outcome("look_at_screen",obstacle,1,()=>true,undefined,{query:"editor"},
      ()=>++reads===2?{ref:"target",label:"editor",context:"",kind:"button",inView:true}:undefined);
    check(reads===2&&JSON.parse(hit).matches?.[0]?.ref==="target","No se releyó la ventana");
    // Fuente local simulada, sin webcam, red ni imágenes.
    const track=()=>({readyState:"live",getSettings:()=>({displaySurface:"browser"}),
      getCaptureHandle:()=>({origin:location.origin,handle:"test"}),clone:track,stop(){},addEventListener(){}});
    rescue.source=track();rescue.key="test";
    let permitted=false;
    rescue.backup={authorized:()=>permitted,start:()=>{started++;return {first:async()=>{},finish:()=>finished++}}};
    const report=()=>({step(){},endStall(){},terminal:{}});
    await rescue.outcome("look_at_screen",obstacle,2,()=>true,report,{query:"editor"});
    check(!started,"Respaldo sin permiso");
    rescue.stop();permitted=true;
    await rescue.outcome("look_at_screen",obstacle,3,()=>true,report,{query:"editor"});
    check(started===1&&finished===1,"Sin respaldo local autorizado");
  }
  check(await checkTurnAudio(platform,true)===3,"Final antes de las muestras");
  return true;
}
