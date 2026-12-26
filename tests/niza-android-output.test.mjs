import test from "node:test";
import assert from "node:assert/strict";
import { androidAudioGuard, audioRtpSample } from "../lib/android-audio-guard.ts";
import { ClinicalMonitor } from "../lib/niza-operation-client.ts";
import { validOperation } from "../lib/niza-operations.ts";

// 26-dic, Android: conexión → evento de salida → RTP (16:55), y RTP → evento (16:59).
// La versión afectada no midió energía. Las variantes de señal son controles de laboratorio.
function route(){
  const track={enabled:true,muted:false,readyState:"live"};
  const audio={srcObject:{getAudioTracks:()=>[track]},paused:false,muted:false,volume:1,currentTime:0};
  const s={active:true,now:10000,responseAt:0,haloAt:0,energy:0,duration:0,packets:0,
    events:[],repairs:[],notice:null,haloRunning:true};
  const guard=androidAudioGuard({
    active:()=>s.active,mic:()=>track,audio:()=>audio,
    replace:async()=>assert.fail("la salida no cambia el micrófono"),
    notify:n=>s.notice=n,report:(stage,code)=>s.events.push([stage,code]),
    restoreOutput:stage=>s.repairs.push(stage),
    output:()=>({now:s.now,responseAt:s.responseAt,haloAt:s.haloAt,haloRunning:s.haloRunning}),
    sample:async()=>audioRtpSample([{type:"inbound-rtp",kind:"audio",packetsReceived:s.packets,
      totalAudioEnergy:s.energy,totalSamplesDuration:s.duration}])
  });
  return Object.assign(s,{guard,audio,async tick(n=1){
    while(n--){s.now+=1000;s.packets+=25;s.duration++;audio.currentTime++;guard.check();
      await new Promise(resolve=>setImmediate(resolve));}
  },has:stage=>s.events.some(([key])=>key===stage)});
}
test("Android distingue energía recibida de micrófono y excluye datos de la conexión",()=>{
  assert.deepEqual(audioRtpSample([{type:"media-source",kind:"audio",totalAudioEnergy:4},
    {type:"inbound-rtp",kind:"audio",packetsReceived:5,totalAudioEnergy:0,totalSamplesDuration:2,ssrc:99},
    {type:"inbound-rtp",kind:"video",totalAudioEnergy:3}]),{energy:4,received:5,remoteEnergy:0,remoteDuration:2});
});
for(const first of ["evento","paquetes"])test("saludo sin señal, primero "+first+": un rescate local, sin reconectar",async()=>{
  const s=route();
  if(first==="paquetes")await s.tick(3);
  s.responseAt=s.now;
  await s.tick(10);
  assert.ok(s.has("audio_output_packets"));
  assert.deepEqual(s.repairs,["audio_output_silent"]);
  assert.equal(s.notice,"voice");
  s.haloAt=s.now;s.energy+=0.02;await s.tick(3);
  assert.equal(s.notice,null);
  assert.ok(s.has("audio_output_signal")&&s.has("audio_halo_signal")&&s.has("audio_output_recovered"));
  const receipts=[];const monitor=new ClinicalMonitor(e=>receipts.push(e));
  for(const [stage,code] of s.events)monitor.audioObservation("hands",stage,code);
  assert.ok(receipts.length&&receipts.every(e=>validOperation(e)));
});
test("señal remota sin halo repara solo el analizador",async()=>{
  const s=route();await s.tick(2);s.responseAt=s.now;s.haloRunning=false;s.energy+=0.04;
  await s.tick(10);assert.deepEqual(s.repairs,["audio_halo_inactive"]);assert.equal(s.notice,null);
  assert.ok(s.has("audio_output_signal"));assert.ok(!s.has("audio_halo_signal"));
});
test("sin respuesta, sin medición o con halo real no se interrumpe el audio",async()=>{
  const s=route();await s.tick(10);s.responseAt=s.now;s.energy=undefined;
  await s.tick(8);assert.ok(s.has("audio_signal_unknown"));assert.deepEqual(s.repairs,[]);
  s.energy=0;s.responseAt=s.haloAt=s.now;await s.tick(10);assert.deepEqual(s.repairs,[]);
});
test("una respuesta corta con señal y halo, la pestaña oculta y el cierre no disparan rescates",async()=>{
  const s=route();s.responseAt=s.haloAt=s.now;s.energy=0.03;await s.tick(7);
  assert.ok(s.has("audio_halo_signal"));assert.deepEqual(s.repairs,[]);
  s.responseAt=s.now;s.active=false;await s.tick(7);s.active=true;await s.tick(7);
  s.responseAt=s.now;s.guard.stop();await s.tick(7);assert.deepEqual(s.repairs,[]);
});
test("una respuesta retirada o contadores reiniciados no acreditan silencio",async()=>{
  const s=route();s.responseAt=s.now;await s.tick(2);s.responseAt=0;
  await s.tick(6);assert.deepEqual(s.repairs,[]);
  s.responseAt=s.now;await s.tick(2);s.duration=0;await s.tick(5);
  assert.deepEqual(s.repairs,[]);assert.ok(s.has("audio_signal_unknown"));
});
test("bloqueo de reproducción en Android, toque y reanudación sin duplicar sesiones",async()=>{
  const s=route();s.audio.paused=true;
  s.audio.play=async()=>{throw new DOMException("","NotAllowedError");};
  await s.tick(4);assert.ok(s.has("audio_output_denied"));assert.equal(s.notice,"voice");
  s.audio.play=async()=>{s.audio.paused=false;};s.guard.retry();await s.tick(2);
  assert.ok(s.has("audio_output_play"));assert.equal(s.notice,null);
});
test("cancelar después del rescate retira el aviso sin exigir voz ni reintentar al tocar",async()=>{
  const s=route();s.responseAt=s.now;await s.tick(8);assert.equal(s.notice,"voice");
  s.responseAt=0;await s.tick(2);assert.equal(s.notice,null);
  s.guard.retry();assert.deepEqual(s.repairs,["audio_output_silent"]);
  assert.ok(!s.has("audio_output_recovered"));
  s.responseAt=s.now;await s.tick(8);
  assert.deepEqual(s.repairs,["audio_output_silent","audio_output_silent"]);
});
test("el toque manual retira el aviso de señal ausente sin afirmar que se oyó",async()=>{
  const s=route();s.responseAt=s.now;await s.tick(8);assert.equal(s.notice,"voice");
  s.guard.retry();await s.tick(3);assert.equal(s.notice,null);
  assert.equal(s.repairs.length,2);assert.ok(!s.has("audio_output_recovered"));
});
