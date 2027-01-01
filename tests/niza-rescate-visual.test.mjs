import test from "node:test";
import {claimClinicalVoice} from "../lib/clinical-voice-owner.ts";
import assert from "node:assert/strict";
import { VisualRescue, reserveRescue, visualObstacle } from "../lib/live-visual-rescue.ts";

import { ClinicalMonitor } from "../lib/niza-operation-client.ts";
import { validOperation } from "../lib/niza-operations.ts";
import { readFilters, reportScope } from "../lib/niza-operation-report.ts";

const missing={done:false,message:"No veo «Guardar» en esta pantalla."};
test("rescate solo ante un obstáculo visual y sin acción ejecutada",()=>{
  assert.ok(visualObstacle("click",missing));
  assert.ok(visualObstacle("find_ui_element",{done:true,total:0,message:"No encontré ese elemento en la vista activa."}));
  assert.ok(visualObstacle("press_button",{pressed:false,message:"«Guardar» está detrás de la ventana «Vista»."}));
  assert.ok(visualObstacle("type_text",{done:false,message:"«Nombre» está desactivado: revisa."}));
  for(const extra of [{pressed:true},{done:true},{needsVoiceConfirmation:true},{partial:true},{uncertain:true},{blocked:true},{message:"No tienes permiso."},{message:"Error de red."}])
    assert.equal(visualObstacle("click",{...missing,...extra}),false);
  for(const name of ["send_budget_email","open_patient_record","save_clinical_review","stop_ui_actions","look_at_screen"])
    assert.equal(visualObstacle(name,missing),false);
});

function setup(t){
  let handle,source,choose,now="off";
  const sent=[],notes=[];
  const origin="https://test.invalid";
  class Track extends EventTarget {
    enabled=true;readyState="live";
    stop(){this.readyState="ended";}
    getSettings(){return {displaySurface:"browser"};}
    getCaptureHandle(){return {origin,handle};}
    clone(){return Object.assign(new Track(),{enabled:this.enabled});}
  }
  const devices={setCaptureHandleConfig(c){handle=c.handle;},
    async getDisplayMedia(options){
      assert.equal(options.audio,false);
      assert.equal(options.surfaceSwitching,"exclude");
      source=new Track();choose?.(source);
      return {getVideoTracks:()=>[source],getTracks:()=>[source]};
    }};
  const doc={hidden:false,querySelector:()=>null};
  const win={};win.top=win;
  const globals={navigator:{mediaDevices:devices,userAgent:"Chrome/133.0",maxTouchPoints:0},location:{origin},document:doc,window:win,
    RTCRtpSender:{getCapabilities:()=>({codecs:[{mimeType:"video/H264"}]})}};
  for(const [key,value] of Object.entries(globals)){
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else delete globalThis[key];});
  }
  const sender={async replaceTrack(track){sent.push(track);}};
  const peer={addTransceiver(type,opts){assert.equal(type,"video");assert.equal(opts.direction,"sendonly");return {sender,currentDirection:"sendonly"};}};
  const rescue=new VisualRescue(s=>now=s);
  const connect=(mobile=false,model="gpt-live-1.2",developer=true,server=developer)=>{
    const next={...peer};
    reserveRescue(next,mobile,developer);
    rescue.connect(next,model,s=>notes.push(s),server);
  };
  t.after(()=>rescue.close());
  return {rescue,connect,source:()=>source,state:()=>now,select:fn=>choose=fn,sent,sender,notes,doc,
    run:(turn=1,tool="click",result=missing)=>rescue.outcome(tool,JSON.stringify(result),turn,()=>true)};
}
test("DOM primero incluso con video autorizado. El motor local corta el respaldo",async t=>{
  const x=setup(t);x.connect();await x.rescue.authorize();
  for(const state of ["visible","deshabilitado","cubierto"]){
    const result={...missing,domRescue:{controls:[{matches:true,state}]}};
    assert.deepEqual(JSON.parse(await x.run(1,"click",result)),result);
  }
  assert.equal(x.sent.length,0);
  const pending=x.run(2);
  await new Promise(resolve=>setTimeout(resolve,40));
  const release=claimClinicalVoice();
  try{
    await pending;
    assert.ok(x.sent[0] && !x.sent[0].enabled);
    assert.equal(x.sent.at(-1),null);
    const count=x.sent.length;await x.run(3);
    assert.equal(x.sent.length,count);
  }finally{release();}
});

test("el diagnóstico registra lectura DOM sin almacenar la vista",()=>{
  const rows=[], monitor=new ClinicalMonitor(row=>rows.push(row));
  const call=monitor.begin("get_screen_state","screen",performance.now(),()=>[]);
  call.finish({section:"agenda",domView:{controls:[{control:"prueba privada",ref:"e77"}]}});
  assert.ok(rows[0].points.some(p=>p.stage==="dom_view"&&p.code==="ok"));
  assert.ok(validOperation(rows[0]));
  assert.doesNotMatch(JSON.stringify(rows),/prueba privada|e77"/);
});

test("sin permiso, en móvil o con Live 1.1 nunca se envía video",async t=>{
  const x=setup(t);
  x.connect(true);await x.rescue.authorize();assert.equal(x.source(),undefined);
  x.connect(false,"gpt-live-1.1");await x.rescue.authorize();assert.equal(x.source(),undefined);
  x.connect();await x.run();assert.equal(x.sent.length,0);
  for(const choice of [s=>s.getCaptureHandle=()=>({origin:"https://test.invalid",handle:"otra"}),s=>s.getSettings=()=>({displaySurface:"monitor"}),s=>s.getCaptureHandle=()=>null]){
    x.select(choice);await x.rescue.authorize();assert.equal(x.source().readyState,"ended");assert.equal(x.state(),"denied");
  }
  assert.equal(x.sent.length,0);
});
test("la sesión mantiene audio, solo adjunta el clon al fallar y se desactiva al resolver",async t=>{
  const x=setup(t);x.connect();await x.rescue.authorize();
  assert.equal(x.source().enabled,false);assert.equal(x.sent.length,0);
  await x.run(1,"click",{done:true});assert.equal(x.sent.length,0);
  assert.ok(JSON.parse(await x.run()).visualRescue);
  assert.equal(x.sent[0].enabled,true);assert.notEqual(x.sent[0],x.source());
  await x.run(1,"look_at_screen",{done:true});assert.equal(x.state(),"sharing");
  await x.run(1,"click",{done:true});assert.equal(x.state(),"armed");
  assert.equal(x.sent[0].readyState,"ended");assert.equal(x.sent.at(-1),null);
  await x.run();assert.equal(x.sent.length,2);
  const next=x.run(2);x.rescue.disarm();await next;
  assert.equal(x.source().readyState,"ended");assert.equal(x.sent.at(-1),null);
});
test("cambio de pestaña y cierre con conexión en curso no dejan video",async t=>{
  const x=setup(t);x.connect();await x.rescue.authorize();
  const p=x.run();x.source().dispatchEvent(new Event("capturehandlechange"));await p;
  assert.equal(x.state(),"available");assert.equal(x.sent[0].readyState,"ended");
  await x.rescue.authorize();const q=x.run(2);x.rescue.close();await q;
  assert.equal(x.state(),"off");assert.equal(x.source().readyState,"ended");
  assert.equal(x.sent.at(-1),null);
});
test("si no salen fotogramas se conserva el fallo original y se desconecta",async t=>{
  const x=setup(t);x.connect();await x.rescue.authorize();
  x.sender.getStats=async()=>new Map();
  assert.deepEqual(JSON.parse(await x.run()),missing);
  assert.equal(x.state(),"armed");assert.equal(x.sent.at(-1),null);
});
test("corte por tiempo sin depender de otra respuesta del modelo",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const x=setup(t);x.connect();await x.rescue.authorize();
  const p=x.run();t.mock.timers.tick(12000);await p;
  assert.equal(x.state(),"armed");assert.equal(x.sent[0].readyState,"ended");assert.equal(x.sent[1],null);
});

test("el atasco queda documentado sin video, sin texto y sin confundir observación con éxito",async t=>{
  const x=setup(t), rows=[], monitor=new ClinicalMonitor(row=>rows.push(row));
  const run=(tool,result)=>x.rescue.outcome(tool,JSON.stringify(result),1,()=>true,reason=>{
    const m=monitor.begin("stall_"+tool,"hands",performance.now(),()=>[]);
    m.startStall(reason);
    return m;
  });
  await run("click",{done:false,message:"«Dato privado» está detrás de la ventana «Vista»."});
  assert.equal(rows[0].signal,"ui_covered");
  await run("look_at_screen",{done:true});
  assert.equal(rows.length,1);
  await run("click",{done:true});
  assert.equal(rows[1].result,"retry_ok");
  assert.equal(rows[1].id,rows[0].id);
  assert.equal(rows[1].points[0].stage,"video_off");
  await run("find_ui_element",{done:true,total:0,message:"No encontré ese elemento en la vista activa."});
  await run("click",{done:true});
  assert.equal(rows.at(-1).result,"unresolved");
  assert.ok(rows.every(row=>validOperation(row)));
  assert.ok(!JSON.stringify(rows).includes("Dato privado"));
  assert.ok(reportScope(readFilters(new URLSearchParams("area=stalls")),Date.now()).values.includes("stall_click"));
});
test("rescate con video conserva la causa al vencer el tiempo",async t=>{
  const x=setup(t), rows=[], monitor=new ClinicalMonitor(row=>rows.push(row));
  x.connect();await x.rescue.authorize();
  await x.rescue.outcome("click",JSON.stringify(missing),1,()=>true,reason=>{
    const m=monitor.begin("stall_click","hands",performance.now(),()=>[]);
    m.startStall(reason);
    return m;
  });
  x.rescue.stop("rescue_timeout");x.rescue.close();
  assert.equal(rows.length,2);
  assert.equal(rows[1].result,"rescue_timeout");
  assert.equal(rows[1].signal,"ui_missing");
  assert.equal(rows[1].points[0].stage,"video_on");
  assert.ok(validOperation(rows[1]));
});

test("Windows solo inicia con permiso y atasco, sin abrir el selector, y descarta video tardío",async t=>{
  const x=setup(t),bridge=new EventTarget(),messages=[];
  const send=data=>bridge.dispatchEvent(new MessageEvent("message",{data}));
  bridge.postMessage=value=>messages.push(value);
  Object.assign(window,{speakDentDesktop:1,chrome:{webview:bridge},
    addEventListener(){},removeEventListener(){}});
  location.origin="https://speakdent.cl";
  let stopped=0;
  const track=()=>Object.assign(new EventTarget(),{stop(){stopped++;},readyState:"live"});
  x.doc.hasFocus=()=>true;
  x.doc.createElement=()=>({getContext:()=>({}),captureStream:()=>({getVideoTracks:()=>[track()]})});
  delete navigator.mediaDevices.getDisplayMedia;
  x.connect(false,undefined,false);
  assert.deepEqual(messages,["niza.status"]);
  await x.run();
  assert.equal(messages.length,1);
  send({nizaEnabled:true});
  await x.run(1,"click",{done:true});
  assert.equal(messages.length,1);
  const first=x.run();
  assert.match(messages[1],/^niza.start:/);
  send({nizaEnabled:false});
  await first;
  assert.equal(stopped,1);
  assert.equal(x.state(),"desktopOff");
  assert.equal(messages[2],messages[1].replace("start","end"));
  send({nizaEnabled:true});
  const second=x.run(2);
  assert.match(messages[3],/^niza.start:/);
  send({id:messages[1].slice(11),ended:true});
  assert.equal(x.state(),"sharing");
  x.rescue.close();
  await second;
  assert.equal(stopped,2);
  assert.ok(x.sent.every(t=>t===null));
  assert.equal(x.source(),undefined);
});

test("Chrome ordinario no ofrece video ni abre el selector, incluso si se invoca autorizar",async t=>{
  const x=setup(t);
  let offers=0;
  reserveRescue({addTransceiver(){offers++;}},false);
  assert.equal(offers,0);
  for(const [view,server] of [[false,false],[false,true],[true,false]]){
    x.connect(false,undefined,view,server);
    await x.rescue.authorize();
    await x.run();
    assert.equal(x.source(),undefined);
    assert.equal(x.sent.length,0);
    assert.equal(x.state(),"off");
  }
});
test("una autorización en dos llamadas de desarrollador, sin pista enviada entre ellas",async t=>{
  const x=setup(t);
  let prompts=0;
  x.select(()=>prompts++);
  x.connect();await x.rescue.authorize();
  const original=x.source();
  assert.ok(JSON.parse(await x.run()).visualRescue);
  x.rescue.endCall();
  assert.equal(x.state(),"standby");
  assert.equal(x.sent.at(-1),null);
  assert.equal(x.sent[0].readyState,"ended");
  assert.equal(original.enabled,false);
  assert.equal(original.readyState,"live");
  await x.run(2);
  assert.equal(x.sent.length,2);
  x.connect();await x.rescue.authorize();
  await x.run(1,"click",{done:true});
  assert.equal(x.sent.length,2);
  assert.ok(JSON.parse(await x.run()).visualRescue);
  assert.equal(prompts,1);
  x.rescue.endCall();
  x.rescue.disarm();
  assert.equal(original.readyState,"ended");
  x.connect();assert.equal(x.state(),"available");
});
test("revocación de Chrome y pérdida del rol liberan la captura entre llamadas",async t=>{
  const x=setup(t);
  x.connect();await x.rescue.authorize();x.rescue.endCall();
  x.source().dispatchEvent(new Event("ended"));
  assert.equal(x.state(),"off");
  x.connect();await x.rescue.authorize();x.rescue.endCall();
  x.connect(false,undefined,true,false);
  assert.equal(x.state(),"off");
  assert.equal(x.source().readyState,"ended");
});

test("PC: la lectura genérica de las 16:04 no prueba un atasco, ni lo autoriza una detención",async t=>{
  const x=setup(t);x.connect();await x.rescue.authorize();
  const run=(name,result,args={},current=true)=>x.rescue.outcome(name,JSON.stringify(result),4,()=>current,undefined,args);
  await run("list_buttons",{buttons:[],fields:[],selects:[]});
  await run("look_at_screen",{done:true,view:[]});
  await run("look_at_screen",{done:true,uiIssue:"ui_missing"},{query:"  "});
  await run("look_at_screen",{done:false,verified:false,uiIssue:"ui_missing"},{query:"Guardar",expect:"Guardado"});
  await run("find_ui_element",{done:true,total:0},{query:"campo"},false);
  await run("scroll_screen",{done:false,blocked:true,signal:"context_change"});
  for(const extra of [{cancelled:true},{pressed:true},{written:["x"]},{uiIssue:"ui_restricted"},{uiIssue:"human_stop"},{uiIssue:"ui_wrong_context"},{needsConfirmation:true},{verified:false}]){
    await run("click",{...missing,...extra});
  }
  assert.equal(x.sent.length,0);
});

test("PC: buscar localmente antes del video y documentar los fotogramas sin guardar etiquetas",async t=>{
  const x=setup(t),rows=[],monitor=new ClinicalMonitor(row=>rows.push(row));
  x.connect();await x.rescue.authorize();
  let count=0;
  x.sender.getStats=async()=>new Map([[0,{type:"outbound-rtp",kind:"video",framesSent:count++}]]);
  const run=(name,result,turn,lookup)=>x.rescue.outcome(name,JSON.stringify(result),turn,()=>true,reason=>{
    const m=monitor.begin(turn<=2?"stall_find_ui_element":"stall_"+name,"hands",performance.now(),()=>[]);m.startStall(reason);return m;
  },{query:"campo solicitado"},lookup);
  const empty={buttons:[],selects:[],fields:[]};
  const hit=JSON.parse(await run("list_buttons",empty,1,()=>({ref:"e2",label:"campo solicitado"})));
  assert.equal(hit.matches[0].ref,"e2");assert.equal(x.sent.length,0);
  for(const [turn,name,result] of [[1,"list_buttons",empty],[2,"look_at_screen",{done:true,uiIssue:"ui_missing"}],[3,"find_ui_element",{done:true,total:2}],[4,"scroll_to_element",{done:false,moved:false,inView:false}]]){
    assert.ok(JSON.parse(await run(name,result,turn)).visualRescue);
    x.rescue.stop();
    assert.equal(rows.at(-1).tool,turn<=2?"stall_find_ui_element":"stall_"+name);
    assert.equal(rows.at(-1).result,"unresolved");
    assert.ok(rows.at(-1).points.some(p=>p.stage==="video_frames"&&p.code==="ok"));
    assert.ok(!JSON.parse(await run(name,result,turn)).visualRescue);
  }
  assert.ok(rows.every(row=>validOperation(row)));
  assert.ok(!JSON.stringify(rows).includes("campo solicitado"));
});

test("Edge · un solo rearme cuando el contador se congela y vuelve a enviar",async t=>{
  const x=setup(t);x.connect();await x.rescue.authorize();
  x.sender.getStats=async()=>new Map([[0,{type:"outbound-rtp",kind:"video",framesSent:x.sent.length===3?2:1}]]);
  assert.ok(JSON.parse(await x.run()).visualRescue);
  assert.deepEqual(x.sent,[x.sent[0],null,x.sent[0]]);
  x.rescue.stop();
  assert.equal(x.sent.at(-1),null);
});
