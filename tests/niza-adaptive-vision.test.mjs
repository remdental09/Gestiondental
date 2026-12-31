import test from "node:test";
import assert from "node:assert/strict";
import { controlProof, watchToggle } from "../lib/niza-ui-proof.ts";
import { VisualRescue, visualObstacle } from "../lib/live-visual-rescue.ts";

// Controles aislados para reproducir las condiciones de 0f07084b y dbc24fe8, sin datos clínicos.
function field(){
  const doc={
    defaultView:{innerWidth:380,innerHeight:740,getComputedStyle:()=>({visibility:"visible",opacity:"1",display:"block"})},
    elementFromPoint:()=>node,
  };
  const node={
    ownerDocument:doc, isConnected:true, closest:()=>null, contains:other=>node===other,
    getBoundingClientRect:()=>({left:10,top:20,width:120,height:30}),
  };
  return node;
}

test("Comprobar el mismo valor dos veces sin reescribirlo ni confundir una caja tapada con una visible", async()=>{
  const node=field();
  let count=0;
  assert.equal((await controlProof(node,()=>{count++;})).visualVerified,true);
  assert.equal(count,2);
  count=0;
  const reset=await controlProof(node,()=>++count===1?undefined:"Cambió");
  assert.equal(reset.visualVerified,false);
  assert.equal(reset.done,false);
  node.ownerDocument.elementFromPoint=()=>({});
  const covered=await controlProof(node,()=>undefined,0);
  assert.equal(covered.visualVerified,false);
  assert.match(covered.message,/No repitas/);
  node.isConnected=false;
  assert.equal((await controlProof(node,()=>undefined,0)).done,false);
});

test("Un clic y el foco no prueban que se haya desplegado el panel", async()=>{
  const node=field();
  let expanded="false";
  node.getAttribute=name=>name==="aria-expanded"?expanded:null;
  const verify=watchToggle(node);
  assert.equal((await verify()).done,false);
  expanded="true";
  assert.equal((await verify()).visualVerified,true);
  assert.equal((await watchToggle(node)()).visualVerified,false);
});

test("Fecha e informe permiten volver a seleccionar la misma opción, un interruptor debe alternar",async()=>{
  const node=field();
  const attributes={"aria-pressed":"true","data-niza-selection":"true"};
  node.getAttribute=name=>attributes[name]??null;
  assert.equal((await watchToggle(node)()).visualVerified,true);
  const select=watchToggle(node);
  attributes["aria-pressed"]="false";
  assert.equal((await select()).done,false);
  const inactive=watchToggle(node);
  assert.equal((await inactive()).done,false);
  attributes["aria-pressed"]="true";
  assert.equal((await inactive()).visualVerified,true);
  delete attributes["data-niza-selection"];
  const toggle=watchToggle(node);
  assert.equal((await toggle()).done,false);
  attributes["aria-pressed"]="false";
  assert.equal((await toggle()).visualVerified,true);
});

test("Edge: registrar un clic ejecutado en el respaldo no certifica el resultado visual",async()=>{
  const rescue=new VisualRescue(()=>{});
  const effects=[],outcomes=[];
  for(const receipt of [{pressed:true,done:true},{pressed:true,done:true,visualVerified:false},{pressed:true,done:false}]){
    rescue.incident={tool:"find_ui_element",turn:1,measure:{endStall:code=>outcomes.push(code)}};
    rescue.capture={follow:async(_tool,_args,effect)=>effects.push(effect),finish:()=>{}};
    await rescue.outcome("click",JSON.stringify(receipt),1,()=>true);
  }
  assert.deepEqual(effects,[true,false,false]);
  assert.deepEqual(outcomes,["unresolved","unresolved","unresolved"]);
});

test("Las confirmaciones y las acciones ya intentadas no disparan video ni reintento",()=>{
  const missing={uiIssue:"ui_missing",done:false};
  for(const extra of [{pressed:true},{verified:false},{visualVerified:false},{cancelled:true},
    {needsVoiceConfirmation:true},{question:"?"},{written:["control"]},{partial:true},{saved:true},{blocked:true}])
    assert.equal(visualObstacle("press_button",{...missing,...extra}),false);
});

test("Antes de transmitir, reinspeccionar el control que termina de aparecer; cortar la pista al cambiar de contexto",async()=>{
  const doc=new EventTarget();
  let sensitive=false, attached=0, stopped=0, reads=0;
  doc.querySelector=()=>sensitive?{}:null;
  const previous={};
  for(const [name,value] of Object.entries({document:doc,window:new EventTarget(),location:{origin:"https://test.invalid"}})){
    previous[name]=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
  }
  const rescue=new VisualRescue(()=>{});
  const track=()=>({readyState:"live",enabled:false,getSettings:()=>({displaySurface:"browser"}),
    getCaptureHandle:()=>({handle:"test",origin:location.origin}),addEventListener(){},clone:track,stop(){stopped++;}});
  const missing=JSON.stringify({done:false,uiIssue:"ui_missing"}),args={label:"Control"};
  rescue.video={sender:{replaceTrack:async next=>{if(next)attached++;}}};
  rescue.source=track();rescue.key="test";
  try{
    const found=await rescue.outcome("press_button",missing,1,()=>true,undefined,args,
      ()=>++reads===2?{ref:"one",label:"Control",context:"",kind:"button",inView:true}:undefined);
    assert.equal(JSON.parse(found).matches[0].ref,"one");
    assert.equal(JSON.parse(found).done,false);
    assert.equal(attached,0);
    sensitive=true;
    await rescue.outcome("press_button",missing,2,()=>true,undefined,args);
    assert.equal(attached,0);
    sensitive=false;
    const pending=rescue.outcome("press_button",missing,3,()=>true,undefined,args);
    assert.equal(attached,1);
    sensitive=true;
    doc.dispatchEvent(new Event("visibilitychange"));
    assert.equal(stopped,1);
    assert.equal(await pending,missing);
    assert.equal(rescue.live,undefined);
    sensitive=false;
    let current=true;
    const cancelled=rescue.outcome("press_button",missing,4,()=>current,undefined,args);
    current=false;
    assert.equal(await cancelled,missing);
    assert.equal(stopped,2);
    assert.equal(rescue.live,undefined);
  }finally{
    rescue.stop();
    for(const [name,desc] of Object.entries(previous)){
      if(desc)Object.defineProperty(globalThis,name,desc);
      else delete globalThis[name];
    }
  }
});
