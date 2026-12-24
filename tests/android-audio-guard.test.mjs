import test from "node:test";
import assert from "node:assert/strict";
import { androidAudioGuard } from "../lib/android-audio-guard.ts";

function rig(){
  const mic={readyState:"live",enabled:true,muted:false};
  const audio={paused:false,srcObject:{},async play(){s.plays++;if(s.blocked)throw Error("NotAllowedError");audio.paused=false}};
  const s={mic,audio,plays:0,swaps:0,active:true,blocked:true,notice:null};
  const guard=androidAudioGuard({
    active:()=>s.active, mic:()=>s.mic, audio:()=>s.audio,
    replace:async()=>{s.swaps++;return true}, notify:value=>s.notice=value
  });
  return Object.assign(s,{guard,async tick(n=1){while(n--){guard.check();await Promise.resolve()}}});
}
test("Android: salida bloqueada desde el inicio sin evento pause y recuperación por toque",async()=>{
  const s=rig();s.audio.paused=true;
  await s.tick(10);assert.equal(s.plays,1);assert.equal(s.notice,"voice");
  s.blocked=false;s.guard.retry();assert.equal(s.plays,2);
  await s.tick();assert.equal(s.notice,null);assert.equal(s.swaps,0);
});
test("Android: silencio, chat, dictado y segundo plano no cambian la entrada",async()=>{
  const s=rig();await s.tick(20);s.mic.enabled=false;s.mic.muted=true;await s.tick(10);
  s.active=false;s.mic.enabled=true;s.audio.paused=true;await s.tick(10);
  assert.equal(s.plays+s.swaps,0);assert.equal(s.notice,null);
});
test("Android: interrupción transitoria y luego persistente, sin bucle de permisos",async()=>{
  const s=rig();s.mic.muted=true;await s.tick(2);s.mic.muted=false;await s.tick();
  assert.equal(s.swaps,0);s.mic.muted=true;await s.tick(20);
  assert.equal(s.swaps,1);assert.equal(s.notice,"mic");
  s.mic.muted=false;await s.tick();assert.equal(s.notice,null);
});
test("Android: no reactiva una salida retirada ni actúa tras cerrar",async()=>{
  const s=rig();s.audio.paused=true;await s.tick(4);
  s.audio.srcObject=null;s.guard.retry();assert.equal(s.plays,1);
  s.guard.stop();s.audio.srcObject={};s.guard.retry();await s.tick(8);assert.equal(s.plays,1);
});
test("Android: recuperación automática sin interrumpir una sesión sana",async()=>{
  const s=rig();s.blocked=false;s.audio.paused=true;await s.tick(8);
  assert.equal(s.plays,1);assert.equal(s.notice,null);assert.equal(s.swaps,0);
});
