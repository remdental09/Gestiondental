import { clapTape } from "./niza-clap-tape.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DoubleClapDetector, clapFrameFeatures } from "../lib/niza-clap-detector.ts";

const quiet = new Float32Array(2048);
const clap = () => {
  const samples = new Float32Array(2048);
  for (let i = 0; i < 960; i++) samples[800 + i] = Math.sin(2 * Math.PI * 2200 * i / 48000) * 0.45 * Math.exp(-i / 190);
  return samples;
};
function calibrated() {
  const detector = new DoubleClapDetector();
  for (const t of [0, 100, 200, 300, 340, 390]) detector.process(quiet, t);
  return detector;
}

test("dos transitorios separados despiertan una sola vez", () => {
  const d = calibrated();
  assert.equal(d.process(clap(), 450), 1);
  assert.equal(d.process(clap(), 465), 1);
  for (const t of [490, 520, 550]) d.process(quiet, t);
  assert.equal(d.process(clap(), 750), 1);
  assert.equal(d.process(quiet, 800), 1);
  assert.equal(d.process(quiet, 1000), 1);
  assert.equal(d.process(quiet, 1200), 2);
  assert.equal(d.process(quiet, 1250), 2);
});

test("un aplauso repetido en ventanas solapadas no cuenta dos veces", () => {
  const d = calibrated();
  assert.equal(d.process(clap(), 450), 1);
  for (const t of [470, 490, 520, 600, 700]) assert.notEqual(d.process(clap(), t), 2);
  assert.equal(d.process(quiet, 1700), 0);
});

test("descarta impulsos demasiado próximos o separados y vuelve a contar", () => {
  const d = calibrated();
  assert.equal(d.process(clap(), 450), 1);
  d.process(quiet, 470); d.process(quiet, 515);
  assert.equal(d.process(clap(), 540), 0);
  d.process(quiet, 580); d.process(quiet, 630);
  assert.equal(d.process(clap(), 1800), 1);
  d.process(quiet, 1840); d.process(quiet, 1890);
  assert.equal(d.process(clap(), 2100), 1);
  d.process(quiet, 2140);
  assert.equal(d.process(quiet, 2520), 2);
});

test("un tono sostenido y ruido bajo no activan la escucha", () => {
  const d = calibrated();
  const tone = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 0.18) * 0.3);
  const noise = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 2.7) * 0.005);
  assert.ok(clapFrameFeatures(clap()).crest > 2.8);
  for (let t = 500; t < 2000; t += 20) assert.equal(d.process(t % 40 ? tone : noise, t), 0);
});

test("la espera por aplausos usa micrófono local y conserva la activación por frase", () => {
  const hook = readFileSync(new URL("../components/use-niza-clap-wake.ts", import.meta.url), "utf8");
  const listener = readFileSync(new URL("../lib/niza-clap-wake.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(hook, /getUserMedia/);
  assert.match(listener, /createMediaStreamSource/);
  assert.doesNotMatch(hook + listener, /fetch\(|RTCPeerConnection|SpeechRecognition|MediaRecorder/);
  assert.match(listener, /this\.pause\(\);\s*this\.rearm = [^;]+;\s*this\.wake\(\)/);
  assert.match(hook, /visibilitychange/);
  assert.match(panel, /claps\.enable\(\)/);
  assert.match(panel, /void wake\.enable\(\)/);
});

import { NizaClapWake } from "../lib/niza-clap-wake.ts";
import { acquireMicStream, releaseMicStream } from "../lib/mic-stream.ts";

function listening(accept = true) {
  const captures = [], tracks = [];
  const tape = clapTape();
  let frame, voice;
  function create() {
    const track = { enabled: true, readyState: "live", muted: false,
      stop() { this.readyState = "ended"; },
      async applyConstraints(options) { this.options = options; } };
    tracks.push(track);
    return { active:true, getTracks:()=>[track], getAudioTracks:()=>[track], clone:create };
  }
  const listener = new NizaClapWake({
    createContext:()=>({state:"running",sampleRate:48000,resume:async()=>{},close:async()=>{},
      createMediaStreamSource:()=>({connect(){},disconnect(){}}),
      createAnalyser:()=>({getFloatTimeDomainData(data){tape.read(data);}})}),
    getStream:async()=>{const stream=create();captures.push(stream);return stream;},
    releaseMic(){},requestFrame(cb){frame=cb;return 1;},cancelFrame(){}
  },()=>{},()=>{if(accept)voice=listener.takeForVoice();});
  listener.setAvailable(true);
  listener.enable();
  return {listener,tracks,captures,activate(){
    for(const t of [0,100,200,300,340,390,450,465,490,520,550,750,800,970,1200]){
      tape.advance(t,[450,465,750].includes(t));
      frame(t);
    }
    return voice;
  }};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test("doble aplauso, conversación, cierre y botón comparten una captura",async()=>{
  const {listener,tracks,captures,activate}=listening();
  await tick();
  const voice=await acquireMicStream(activate());
  assert.equal(voice,captures[0]);
  assert.equal(tracks[0].options.noiseSuppression,true);
  listener.setAvailable(false);
  listener.returnAfterVoice(voice);
  releaseMicStream(voice,0);
  assert.equal(tracks[1].enabled,false);
  listener.setAvailable(true);
  await tick();
  assert.equal(tracks[1].options.noiseSuppression,false);
  const manual=listener.takeForVoice();
  listener.pause();
  assert.equal(manual.getAudioTracks()[0],tracks[1]);
  assert.equal(captures.length,1);
  listener.returnAfterVoice(manual);
  releaseMicStream(manual,0);
  listener.stop();
  assert.ok(tracks.every(t=>t.readyState==="ended"));
});
test("se descarta una activación ignorada, una pista muda y el retorno oculto",async()=>{
  const ignored=listening(false), muted=listening(), hidden=listening();
  await tick();
  ignored.activate();
  muted.tracks[0].muted=true;
  assert.equal(muted.listener.takeForVoice(),null);
  muted.listener.pause();
  const voice=hidden.activate();
  hidden.listener.returnAfterVoice(voice);
  releaseMicStream(voice,0);
  hidden.listener.clearReturn();
  for(const item of [ignored,muted,hidden]) {
    assert.ok(item.tracks.every(t=>t.readyState==="ended"));
    item.listener.stop();
  }
});
