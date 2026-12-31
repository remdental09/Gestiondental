import test from "node:test";
import assert from "node:assert/strict";
import { ReviewReply } from "../lib/niza-review-acceptance.ts";
import { closeTopWindow, guardedClose } from "../lib/live-ui.ts";
import { takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { dialogChanged, roomToScroll } from "../lib/live-dialog-state.ts";

const saved = { text:"precargado", checked:false };
function modal(dirty, busy=false) {
  const layer = {
    isConnected:true, closest:()=>null, matches:()=>true, getClientRects:()=>[{}],
    contains:el=>el===layer||el===button,
    getAttribute:k=>({"aria-label":"Formulario","data-live-dirty":String(dirty),"data-live-busy":String(busy)})[k]??null,
    querySelectorAll:()=>[],querySelector:s=>s.includes("dialog-close")?button:null,
  };
  const button={matches:()=>true,click(){layer.isConnected=false;}};
  globalThis.document={querySelectorAll:s=>layer.isConnected&&s.includes("dialog-content")?[layer]:[]};
  globalThis.getComputedStyle=()=>({visibility:"visible"});
  return {layer,button};
}
test.afterEach(()=>{delete globalThis.document;delete globalThis.getComputedStyle;});

test("se cierra una consulta precargada o una edición revertida",async()=>{
  const dirty=dialogChanged(saved,{...saved},"",false);
  assert.equal(dirty,false);
  const {layer}=modal(dirty);
  assert.equal((await closeTopWindow({},false)).closed,true);
  assert.equal(layer.isConnected,false);
});
test("cambio de casilla, borrado y dictado pendiente conservan el trabajo",()=>{
  assert.ok(dialogChanged(saved,{...saved,checked:true},"",false));
  assert.ok(dialogChanged(saved,{...saved,text:""},"",false));
  assert.ok(dialogChanged(saved,saved,"texto",false));
  assert.ok(dialogChanged(saved,saved,"",true));
});
test("no se cierra al guardar ni al transcribir",async()=>{
  const {layer}=modal(true,true);
  assert.equal((await closeTopWindow({},false)).done,false);
  assert.ok(layer.isConnected);
});
test("una pregunta, una autorización, un cierre",async()=>{
  const {layer,button}=modal(true);
  assert.ok(guardedClose(button,"Cerrar"));
  const first=await closeTopWindow({},false);
  const again=await closeTopWindow({},false);
  assert.equal(again.alreadyAsked,true);
  assert.equal(again.confirmationId,first.confirmationId);
  assert.equal(layer.isConnected,true);
  const args={confirmationId:first.confirmationId};
  assert.ok(takeVoiceConfirmation("close_window",args));
  assert.equal((await closeTopWindow(args,true)).closed,true);
  assert.equal(takeVoiceConfirmation("close_window",args),false);
});
test("un identificador ajeno no cierra la misma ventana",async()=>{
  const {layer}=modal(true);
  await closeTopWindow({},false);
  const wrong=await closeTopWindow({confirmationId:"otro"},true);
  assert.ok(wrong.needsVoiceConfirmation);
  assert.ok(layer.isConnected);
});
test("el permiso de una ventana no sirve en otra",async()=>{
  modal(true);
  const first=await closeTopWindow({},false);
  const {layer}=modal(true);
  const next=await closeTopWindow({confirmationId:first.confirmationId},true);
  assert.ok(next.needsVoiceConfirmation);
  assert.notEqual(next.confirmationId,first.confirmationId);
  assert.ok(layer.isConnected);
});
function answer(...parts){
  const reply=new ReviewReply();
  reply.offered("w",1,"La ventana tiene datos sin guardar. ¿La cierro sin guardar?","close_window");
  parts.forEach((s,i)=>reply.hear(i+2,s));
  return reply.agreed("w");
}
test("la orden explícita responde solo al cierre pendiente",()=>{
  assert.ok(answer("Ciérrala sin guardar"));
  assert.ok(answer("Sí, cierra la ventana sin guardar"));
  assert.ok(answer("Sí"));
  assert.ok(!answer("No la cierres"));
  assert.ok(!answer("¿Ciérrala sin guardar?"));
  assert.ok(!answer("Ciérrala sin guardar","espera"));
  assert.ok(!answer("Sí, pero guarda antes"));
  assert.ok(!answer("Cierra"));
});
test("el borde de un panel interior permite seguir en la ventana",()=>{
  const panel={scrollTop:100,clientHeight:100,scrollHeight:200};
  assert.equal(roomToScroll(panel,"down"),false);
  assert.equal(roomToScroll(panel,"up"),true);
});
