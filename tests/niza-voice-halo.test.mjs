import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NizaVoiceHalo, rmsOf, voiceHaloFrame } from '../lib/niza-voice-halo.ts';

test('halo follows real amplitude and fades after the voice stops', () => {
  assert.equal(rmsOf(new Float32Array([0.25,-0.25,0.25,-0.25])), 0.25);
  assert.equal(rmsOf(new Float32Array(1024)), 0);
  const silence = voiceHaloFrame(0,0,-Infinity,0);
  assert.equal(silence.speaking,false);
  assert.equal(silence.level,0);
  const soft = voiceHaloFrame(0.04,0,-Infinity,30);
  const loud = voiceHaloFrame(0.2,0,-Infinity,30);
  assert.ok(loud.level > soft.level && soft.level > 0);
  assert.equal(loud.speaking,true);
  const pause = voiceHaloFrame(0,loud.level,loud.heardAt,120);
  assert.equal(pause.speaking,true);
  assert.ok(pause.level < loud.level);
  let frame=pause;
  for(let t=150;t<1500;t+=30) frame=voiceHaloFrame(0,frame.level,frame.heardAt,t);
  assert.equal(frame.speaking,false);
  assert.ok(frame.level<0.001);
  assert.equal(voiceHaloFrame(NaN,0,-Infinity,0).level,0);
});

test('remote analyser is read-only, reattaches and releases without touching playback', async () => {
  const original=globalThis.window;
  let nextId=0, closed=0, disconnected=0, resumed=0, amplitude=0.1, attached;
  const frames=new Map();
  const analyser={
    fftSize:0,
    getFloatTimeDomainData(samples){samples.fill(amplitude);},
    disconnect(){disconnected++;}
  };
  class Context {
    state='running';
    resume(){resumed++;return Promise.resolve();}
    close(){closed++;this.state='closed';return Promise.resolve();}
    createAnalyser(){return analyser;}
    createMediaStreamSource(stream){attached=stream;return {connect(node){assert.equal(node,analyser);},disconnect(){disconnected++;}};}
  }
  globalThis.window={AudioContext:Context,requestAnimationFrame(cb){frames.set(++nextId,cb);return nextId;},cancelAnimationFrame(id){frames.delete(id);}};
  const step=now=>{const [id,cb]=frames.entries().next().value;frames.delete(id);cb(now);};
  try{
    const meter=new NizaVoiceHalo();
    assert.equal(resumed,1);
    const remote={getAudioTracks:()=>[{}]};
    const samples=[];
    meter.attach(remote,(level,speaking)=>samples.push({level,speaking}));
    assert.equal(attached,remote);
    step(30);
    assert.ok(samples[0].level>0 && samples[0].speaking);
    amplitude=0;
    step(250);
    assert.equal(samples.at(-1).speaking,false);
    meter.attach(remote,()=>{});
    assert.equal(frames.size,1);
    meter.close();
    assert.equal(frames.size,0);
    assert.equal(closed,1);
    assert.equal(disconnected,4);
    meter.attach(remote,()=>assert.fail('closed meter published'));
    assert.equal(frames.size,0);
  }finally{if(original===undefined)delete globalThis.window;else globalThis.window=original;}
});

test('unsupported Web Audio never blocks a session', () => {
  const original=globalThis.window;
  globalThis.window={AudioContext:class {constructor(){throw Error('unsupported');}}};
  try{
    const meter=new NizaVoiceHalo();
    assert.doesNotThrow(()=>meter.attach({getAudioTracks:()=>[{}]},()=>{}));
    assert.doesNotThrow(()=>meter.close());
  }finally{if(original===undefined)delete globalThis.window;else globalThis.window=original;}
});

test('launcher attaches only remote audio and keeps the existing playback and stop button', () => {
  const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
  assert.match(panel,/voiceHaloRef\.current\?\.attach\(event\.streams\[0\], paintVoiceHalo\)/);
  assert.match(panel,/audioRef\.current\.srcObject = event\.streams\[0\]/);
  assert.match(panel,/voiceHaloRef\.current\?\.close\(\)/);
  assert.match(panel,/data-testid="niza-voice-halo"/);
  assert.match(panel,/radial-gradient\(circle/);
  assert.match(panel,/prefers-reduced-motion: reduce/);
  assert.match(panel,/haloSpeaking \? "Hablando" : "Escuchando"/);
  assert.match(panel,/onClick=\{\(\) => listening \? finishSession\(\) : void startSession\(\)\}/);
});
