import test from "node:test";
import assert from "node:assert/strict";
import {androidAudioGuard,audioRtpSample} from "../lib/android-audio-guard.ts";
import {voiceEventStage,expectedVoiceEvent} from "../lib/niza-audio-events.ts";
import {resetVoiceVolumeForTests,bindVoiceOutput,changeVoiceVolume,voiceVolume,syncVoiceOutput} from "../lib/live-voice-volume.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {proposals} from "../scripts/niza-triage.mjs";
import {IntentMonitor} from "../lib/niza-intent.ts";
import {VoiceTurns} from "../lib/niza-voice-turns.ts";

function rig(){
 const track={enabled:true,readyState:"live",muted:false};
 const remote={...track},media={getAudioTracks:()=>[remote]};
 const audio={paused:false,muted:false,volume:1,srcObject:media,currentTime:0,play:async()=>{audio.paused=false}};
 const s={track,remote,media,audio,mic:track,active:true,expected:false,conn:"connected",notice:null,ready:false,retries:0,swaps:0,failures:0,events:[],stats:{sent:1,received:1,energy:0},amplified:false};
 const guard=androidAudioGuard({
  active:()=>s.active,mic:()=>s.mic,audio:()=>s.audio,expectedOutput:()=>s.expected,
  connection:()=>s.conn,sample:async()=>({...s.stats}),replace:async()=>{s.swaps++;return true},
  amplified:()=>s.amplified,restoreOutput:()=>s.retries++,notify:v=>s.notice=v,ready:v=>s.ready=v,
  report:(...args)=>s.events.push(args),stalled:()=>s.failures++});
 return Object.assign(s,{guard,async tick(n=1,onTick=()=>{}){while(n--){onTick();guard.check();await Promise.resolve();await Promise.resolve()}},has(stage,code="failed"){return this.events.some(e=>e[0]===stage&&e[1]===code)}});
}
test("audio healthy: inactivity is not proof of a broken mic or remote track",async()=>{
 const s=rig();s.remote.muted=true;await s.tick(20);assert.equal(s.notice,null);assert.equal(s.ready,true);assert.equal(s.swaps+s.retries,0);
 s.track.enabled=false;s.track.muted=true;await s.tick(20);assert.equal(s.notice,null);assert.equal(s.swaps,0);
});
test("missing mic or remote track is not represented as a healthy audio route",async()=>{
 const s=rig();s.mic=null;await s.tick(10);assert.equal(s.notice,"mic");assert.equal(s.ready,false);assert.equal(s.swaps,1);assert.ok(s.has("audio_mic_missing"));
 s.mic=s.track;s.audio.srcObject=null;await s.tick(10);assert.equal(s.notice,"voice");assert.equal(s.retries,1);assert.ok(s.has("audio_output_missing"));
 s.audio.srcObject=s.media;await s.tick();assert.equal(s.notice,null);assert.equal(s.ready,true);assert.ok(s.has("audio_output_missing","ok"));
});
test("transport: observes RTP but never treats silence as packet loss",async()=>{
 const s=rig();await s.tick(12);assert.ok(s.has("audio_input_packets","ok"));assert.ok(s.has("audio_output_packets","ok"));assert.equal(s.notice,null);
 await s.tick(12,()=>s.stats.energy++);assert.ok(s.has("audio_mic_rtp"));assert.equal(s.notice,"mic");assert.equal(s.swaps,1);
 await s.tick(4,()=>s.stats.sent++);assert.equal(s.notice,null);
});
test("response events without arriving packets or advancing clock are detected",async()=>{
 const s=rig();s.expected=true;await s.tick(15,()=>s.audio.currentTime++);assert.equal(s.notice,"voice");assert.ok(s.has("audio_output_rtp"));
 await s.tick(15,()=>s.stats.received++);assert.ok(s.has("audio_output_clock"));assert.equal(s.notice,"voice");
 s.expected=false;await s.tick();assert.equal(s.notice,null);
});
test("remote mute or zero direct volume is distinguished from an amplified route",async()=>{
 const s=rig();s.audio.muted=true;s.amplified=true;await s.tick(8);assert.equal(s.notice,null);
 s.amplified=false;await s.tick(8);assert.ok(s.has("audio_output_muted"));
 s.audio.muted=false;s.remote.muted=true;s.expected=true;await s.tick(8);assert.ok(s.has("audio_output_track"));
});
test("persistent failure requests bounded recovery and eventual close; interruption and stop ignore stale samples",async()=>{
 const s=rig();s.conn="disconnected";await s.tick(33);assert.ok(s.has("audio_connection"));assert.equal(s.notice,"connection");assert.ok(s.failures>0);assert.equal(s.swaps+s.retries,0);
 s.active=false;await s.tick(4);assert.equal(s.notice,null);const n=s.failures;s.guard.stop();s.active=true;await s.tick(50);assert.equal(s.failures,n);
});
test("RTP summary keeps numeric audio counters only",()=>{
 assert.deepEqual(audioRtpSample([{type:"outbound-rtp",kind:"audio",packetsSent:5,id:"private",ssrc:2},{type:"inbound-rtp",mediaType:"audio",packetsReceived:9},{type:"media-source",kind:"audio",totalAudioEnergy:0.4},{type:"inbound-rtp",kind:"video",packetsReceived:200}]),{sent:5,received:9,energy:0.4});
});
test("amplifier suspension returns to a single audible route without another render",async()=>{
 const node=()=>({gain:{},connect(){},disconnect(){}});let changed;let removes=0;
 const ctx={state:"running",destination:{},createMediaStreamSource:node,createGain:node,close:async()=>{},resume:async()=>{},addEventListener:(_,fn)=>changed=fn,removeEventListener:()=>removes++};
 resetVoiceVolumeForTests(()=>ctx);const audio={muted:false,srcObject:{}};
 bindVoiceOutput(audio,audio.srcObject);await changeVoiceVolume("up");assert.equal(audio.muted,true);
 ctx.state="suspended";changed();assert.equal(audio.muted,false);assert.equal(voiceVolume(),100);assert.equal(removes,1);
 ctx.state="running";syncVoiceOutput();assert.equal(audio.muted,false);resetVoiceVolumeForTests();
});
test("diagnostics distinguish events present on the wire from turn interpretation",()=>{
 assert.equal(voiceEventStage({type:"session.input_transcript.delta",delta:"private"}),"audio_input_delta");
 assert.equal(voiceEventStage({type:"response.event",event:{type:"conversation.item.input_audio_transcription.completed",transcript:"private"}}),"audio_input_final");
 assert.equal(voiceEventStage({type:"response.output_audio.delta",delta:"private"}),"audio_output_generated");
 assert.equal(voiceEventStage({type:"response.function_call_arguments.done"}),undefined);
 const collected=[];const intent=new IntentMonitor(r=>collected.push(r));intent.voiceSession("hands");const voice=new VoiceTurns(intent);
 voice.event({type:"session.input_transcript.delta",event_id:"same",item_id:"one",delta:"Consulta la agenda"}, "hands");
 voice.event({type:"session.input_transcript.done",event_id:"same",item_id:"one",transcript:"Consulta la agenda"}, "hands");
 intent.stop("connection");voice.stop();
 assert.ok(collected.some(r=>r.points.some(p=>p.stage==="voice_final")));
});
test("technical route failure is accepted, contains no clinical text, and selects the regression suite",()=>{
 const events=[];const monitor=new ClinicalMonitor(e=>events.push(e));
 monitor.audioObservation("hands","audio_output_rtp","failed");monitor.audioObservation("hands","audio_output_rtp","failed");
 monitor.audioObservation("hands","audio_input_final","ok");
 assert.equal(events.length,2);assert.ok(events.every(e=>validOperation(e)));assert.equal(events[0].tool,"audio_route_check");
 const p=proposals({failures:[{tool:"audio_route_check",signal:"audio",result:"failed",platform:"android",mode:"hands",flows:2,stages:["audio_output_rtp.failed"]}],verified:[]});
 assert.equal(p[0].test,"tests/niza-audio-health.test.mjs");
});

test("late final stays with its original turn, and output completion does not demand more RTP",()=>{
 const collected=[];const intent=new IntentMonitor(r=>collected.push(r));intent.voiceSession("hands");const voice=new VoiceTurns(intent);
 voice.event({type:"session.input_transcript.delta",item_id:"one",delta:"Consulta agenda"},"hands");
 voice.event({type:"input_audio_buffer.speech_started"},"hands");
 voice.event({type:"session.input_transcript.delta",item_id:"two",delta:"Busca paciente"},"hands");
 voice.event({type:"session.input_transcript.done",item_id:"one",transcript:"Consulta agenda"},"hands");
 intent.stop("connection");voice.stop();
 const reviews=collected.filter(r=>r.result!=="voice_connected");
 assert.equal(reviews.length,2);assert.equal(reviews.filter(r=>r.points.some(p=>p.stage==="voice_final")).length,1);
 assert.equal(expectedVoiceEvent({type:"session.output_transcript.delta"}),"begin");
 assert.equal(expectedVoiceEvent({type:"session.output_transcript.done"}),"end");
 assert.equal(expectedVoiceEvent({type:"response.event",event:{type:"response.done"}}),"end");
});
test("cada rescate registra su propio recorrido y duración sin ocultar un segundo HTTP 429",()=>{
 const events=[],m=new ClinicalMonitor(e=>events.push(e));const first=crypto.randomUUID(),second=crypto.randomUUID();
 for(const id of [first,second]){
  m.audioObservation("hands","audio_recovery_requested","uncertain",{id,ms:0});
  m.audioObservation("hands","audio_recovery_busy","failed",{id,ms:270});
 }
 assert.equal(events.length,4);assert.equal(events[0].flow,events[1].flow);assert.notEqual(events[1].flow,events[2].flow);assert.equal(events[1].ms,270);assert.ok(events.every(e=>validOperation(e)));
});
test("unavailable remote receiver API does not throw or interrupt other tools",()=>{
 const mic={readyState:"live",enabled:true,muted:false};
 const guard=androidAudioGuard({active:()=>true,mic:()=>mic,audio:()=>null,replace:async()=>false,notify:()=>{},restoreOutput:()=>{throw TypeError("No receivers API")}});
 assert.doesNotThrow(()=>{for(let i=0;i<9;i++)guard.check();});guard.stop();
});
