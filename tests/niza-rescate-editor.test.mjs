import assert from "node:assert/strict";
import test from "node:test";
import {verifyDraftEditor} from "../lib/niza-window-proof.ts";

// Reloj por fotogramas. Las acciones que alteren el formulario o activen un
// botón fallan porque este editor solo admite desplazamiento y animación.
async function simulate(t,config={}){
  let time=0,scrolls=0,finishes=0,visible=!!config.visible;
  const doc={
    hidden:!!config.hidden,defaultView:{innerWidth:500,innerHeight:500},
    elementFromPoint:()=>config.covered?null:editor,
    querySelectorAll:selector=>selector.includes("role")&&config.other?[editor,other]:[editor],
  };
  const other={isConnected:true,getClientRects:()=>[{}],dataset:{}};
  let editor={...other,ownerDocument:doc,closest:()=>null,
    dataset:{nizaBudgetEditor:"key",nizaBudgetBoundId:"draft",state:config.state??"open",liveBusy:config.busy},
    contains:hit=>hit===editor,
    getBoundingClientRect:()=>({left:0,right:300,top:visible?10:600,bottom:800}),
    getAnimations:()=>[
      {animationName:"genie-close",finish(){assert.fail("No se debe intervenir en el cierre");}},
      ...(config.animated?[{animationName:"genie-open",playState:"paused",finish(){finishes++;visible=true;}}]:[]),
    ],
    scrollIntoView(){scrolls++;visible=true;if(config.replace)editor={...editor};},
  };
  t.mock.method(Date,"now",()=>time);
  const globals={document:doc,getComputedStyle:()=>({opacity:"1"}),requestAnimationFrame:callback=>{
    queueMicrotask(()=>{time+=50;callback();});
    return 1;
  }};
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
  const proof=await verifyDraftEditor(config.key??"key",config.draft??"draft",()=>time<(config.cancelAt??Infinity));
  assert.ok(time<=2450);
  return {...proof,scrolls,finishes};
}
test("Editor en primer plano sin desplazamiento ni rescate",async t=>{
  assert.deepEqual(await simulate(t,{visible:true}),{visualVerified:true,editorRescueAttempted:false,editorRescued:false,scrolls:0,finishes:0});
});
test("El mismo editor vuelve a la vista una sola vez y se verifica",async t=>{
  assert.deepEqual(await simulate(t),{visualVerified:true,editorRescueAttempted:true,editorRescued:true,scrolls:1,finishes:0});
});
test("Solo finalizar la animación de apertura detenida",async t=>{
  assert.deepEqual(await simulate(t,{animated:true}),{visualVerified:true,editorRescueAttempted:true,editorRescued:true,scrolls:0,finishes:1});
});
for(const config of [{other:true},{draft:"old"},{key:"previous"},{hidden:true},{state:"closed"},{busy:"true"},{cancelAt:200}]){
  test("Sin rescate ante otra ventana, identidad o estado "+JSON.stringify(config),async t=>{
    assert.deepEqual(await simulate(t,config),{visualVerified:false,editorRescueAttempted:false,editorRescued:false,scrolls:0,finishes:0});
  });
}
for(const config of [{covered:true},{replace:true},{cancelAt:700}]){
  test("No acreditar el rescate sin dos lecturas actuales "+JSON.stringify(config),async t=>{
    assert.deepEqual(await simulate(t,config),{visualVerified:false,editorRescueAttempted:true,editorRescued:false,scrolls:1,finishes:0});
  });
}
