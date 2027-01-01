import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {LocalVoiceOffer, liveMicAccess} from "../lib/live-activation.ts";
import {LiveStartupTiming, liveRequestSummary, waitForLiveRequest, waitForLiveTrack} from "../lib/live-startup.ts";
import {setCallAudioSession} from "../lib/live-audio-route.ts";

const turn = () => new Promise(resolve => setImmediate(resolve));
function microphone(state="prompt") {
  const status = new EventTarget();
  status.state = state;
  status.set = state => { status.state = state; status.dispatchEvent(new Event("change")); };
  return status;
}

test("permiso concedido mientras abre el dispositivo adelanta la solicitud y nunca adelanta sesión lista", {timeout:2000}, async () => {
  let now=0;
  const trace = new LiveStartupTiming("button",()=>now);
  const status = microphone(), track = Promise.withResolvers();
  const access = liveMicAccess(trace,async()=>status);
  const old = waitForLiveRequest(track.promise,Promise.resolve(status.state),Promise.resolve());
  let sentOld=false;
  old.then(()=>{ sentOld=true; });
  const sending = waitForLiveRequest(track.promise,access.permission,Promise.resolve());
  await turn();
  now=200;
  trace.mark("ice");
  assert.equal(access.allowed(),false);
  now=325;
  status.set("granted");
  await sending;
  assert.equal(access.allowed(),true);
  access.stop();
  const request=trace.mark("request");
  assert.equal(request.marks.permission,325);
  assert.equal(request.marks.request,325);
  assert.equal(sentOld,false);
  const waiting = waitForLiveTrack(track.promise);
  now=1940;
  track.resolve({ok:true});
  await Promise.all([old,waiting]);
  assert.equal(sentOld,true);
  const mic=trace.mark("microphone");
  assert.equal(mic.marks.ready,undefined);
  assert.match(liveRequestSummary(mic),/en paralelo.*concedido/);
});

test("un cambio sin evento se detecta al releer el permiso", {timeout:3000}, async () => {
  let reads=0;
  const access=liveMicAccess(new LiveStartupTiming("button"), async()=>microphone(++reads===1?"prompt":"granted"));
  try {
    assert.equal(await access.permission,"granted");
    assert.equal(reads,2);
  } finally { access.stop(); }
});

test("permiso no consultable o pendiente requiere captura de este intento",async()=>{
  for (const query of [async()=>{throw TypeError("unsupported");},async()=>microphone()]) {
    const trace=new LiveStartupTiming("button");
    const access=liveMicAccess(trace,query);
    let sent=false;
    const track=Promise.withResolvers();
    const request=waitForLiveRequest(track.promise,access.permission,Promise.resolve()).then(()=>{sent=true;});
    await turn();
    assert.equal(sent,false);
    access.capture();
    await request;
    assert.ok(access.allowed());
    assert.match(liveRequestSummary(trace.mark("request")),/después de la captura.*(pendiente|no consultable)/);
    track.resolve({ok:true});
    access.stop();
  }
});

test("la denegación o revocación no autoriza un POST, ni se conserva el permiso al cancelar",async()=>{
  const state=microphone("granted"),trace=new LiveStartupTiming("button");
  const gate=liveMicAccess(trace,async()=>state);
  await gate.permission;
  state.set("denied");
  assert.equal(gate.allowed(),false);
  gate.stop();
  state.set("granted");
  assert.equal(gate.allowed(),false);
  assert.equal(trace.mark("failed").access,"Permiso denegado");
  const denied=liveMicAccess(new LiveStartupTiming("button"), async()=>microphone("denied"));
  await assert.rejects(waitForLiveRequest(Promise.resolve({ok:false,cause:Error("denied")}),denied.permission,Promise.resolve()),/denied/);
  denied.stop();
});

test("una pulsación prepara sólo WebRTC local, se reutiliza una vez y se destruye al cancelar o vencer",async()=>{
  const offer=new LocalVoiceOffer();
  let calls=0, closed=0;
  const create=()=>({peer:{
    signalingState:"stable",
    async createOffer(){calls++;return {type:"offer"};},
    async setLocalDescription(value){assert.equal(value.type,"offer");},
    close(){this.signalingState="closed";closed++;}
  }});
  offer.prepare(create);
  await turn();
  assert.equal(calls,1);
  const first=offer.take();
  assert.equal(await first.local,null);
  assert.equal(offer.take(),null);
  offer.cancel();
  assert.equal(closed,0);
  offer.prepare(create);
  offer.cancel();
  assert.equal(closed,1);
  offer.prepare(create,5);
  await new Promise(r=>setTimeout(r,15));
  assert.equal(closed,2);
  assert.equal(offer.take(),null);
  offer.prepare(()=>{throw Error("WebRTC no disponible")});
  assert.equal(offer.take(),null);
});

test("el audio de llamada se configura una vez y se restaura al terminar",()=>{
  let type="auto";const writes=[];
  const nav={audioSession:{get type(){return type;},set type(v){type=v;writes.push(v);}}};
  for(const on of [true,true,false,false])setCallAudioSession(on,nav);
  assert.deepEqual(writes,["play-and-record","auto"]);
});

test("captura, permiso y sesión usan hitos separados y la preparación táctil no abre voz",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  const start=panel.slice(panel.indexOf("const startSession = async"),panel.indexOf("const activeSeconds = usage?"));
  assert.ok(start.indexOf("liveMicAccess(startupTrace)")<start.indexOf("unlockSpeech()"));
  assert.ok(start.indexOf("setCallAudioSession(true)")<start.indexOf("acquireMicStream(borrowed)"));
  assert.ok(start.indexOf("access.capture()")<start.indexOf("await sender.replaceTrack(track)"));
  assert.match(start,/if \(access && !access.allowed\(\)\)/);
  assert.match(start,/message.type === "session.started"[\s\S]*?\.mark\("ready"\)/);
  const pre=panel.slice(panel.indexOf("onPointerDown={event => {\n          if (!event.isTrusted"),panel.indexOf("onPointerCancel={() => localOffer"));
  assert.match(pre,/localOffer.current.prepare\(\)/);
  assert.doesNotMatch(pre,/startSession|acquireMicStream|fetch\(/);
  assert.match(liveRequestSummary({marks:{request:2010,capture:1940,ice:200,close:2008}}),/cierre anterior/);
});
