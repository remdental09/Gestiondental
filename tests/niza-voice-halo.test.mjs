import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NizaVoiceHalo, rmsOf, voiceHaloFrame } from '../lib/niza-voice-halo.ts';
import { drawNizaHalo, haloLightField, NIZA_HALO_STAGE, NIZA_BUTTON_RADIUS } from '../lib/niza-halo-render.ts';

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
  const frames=new Map(), intervals=new Map();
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
  globalThis.window={AudioContext:Context,requestAnimationFrame(cb){frames.set(++nextId,cb);return nextId;},cancelAnimationFrame(id){frames.delete(id);},setInterval(cb){intervals.set(++nextId,cb);return nextId;},clearInterval(id){intervals.delete(id);}};
  const originalDocument=globalThis.document, originalPerformance=Object.getOwnPropertyDescriptor(globalThis,'performance');
  globalThis.document={hidden:false};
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
    // En segundo plano requestAnimationFrame se detiene: el temporizador sigue midiendo la voz.
    globalThis.document.hidden=true;
    amplitude=0.1;
    const before=samples.length;
    globalThis.performance={now:()=>400};
    [...intervals.values()][0]();
    assert.equal(samples.length,before+1);
    assert.equal(samples.at(-1).speaking,true);
    globalThis.document.hidden=false;
    [...intervals.values()][0]();
    assert.equal(samples.length,before+1,'con la app visible solo mide el cuadro de animación');
    meter.attach(remote,()=>{});
    assert.equal(frames.size,1);
    assert.equal(intervals.size,1);
    meter.close();
    assert.equal(frames.size,0);
    assert.equal(intervals.size,0);
    assert.equal(closed,1);
    assert.equal(disconnected,4);
    meter.attach(remote,()=>assert.fail('closed meter published'));
    assert.equal(frames.size,0);
  }finally{
    if(original===undefined)delete globalThis.window;else globalThis.window=original;
    if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;
    if(originalPerformance)Object.defineProperty(globalThis,'performance',originalPerformance);
  }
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
  assert.match(panel,/voiceHaloRef\.current\?\.attach\(remote, paintVoiceHalo\)/);
  assert.match(panel,/audioRef\.current\.srcObject = remote/);
  assert.match(panel,/voiceHaloRef\.current\?\.close\(\)/);
  assert.match(panel,/data-testid="niza-voice-halo"/);
  assert.match(panel,/drawNizaHalo\(halo,/);
  assert.match(panel,/data-testid="niza-halo-stage"/);
  assert.match(panel,/className=\{"relative isolate flex aspect-square w-full max-w-\[min\(15rem,34dvh\)\] min-w-0 items-center justify-center justify-self-center " \+ \(listening \? "" : "-my-6"\)\}/);
  assert.match(panel,/pointer-events-none absolute inset-0 size-full/);
  assert.doesNotMatch(panel,/halo\.style\.transform|halo\.style\.opacity/);
  assert.match(panel,/prefers-reduced-motion: reduce/);
  assert.match(panel,/haloSpeaking \? "Hablando" : "Escuchando"/);
  assert.match(panel,/const endByButton = \(\) => \{\s*monitorRef\.current\?\.stop\("manual_end"\);\s*finishSession\(\);\s*\}/);
  assert.match(panel,/onClick=\{event => listening \? endByButton\(\) : void startSession\("button","voice",event\.isTrusted\)\}/);
});

test('light expands gently with voice but always ends inside reserved space', () => {
  assert.equal(haloLightField(0,0).strength,0);
  assert.equal(haloLightField(NaN,0).strength,0);
  assert.ok(haloLightField(0.9,0).radius>haloLightField(0.1,0).radius);
  for(const level of [0,0.02,0.1,0.5,1,3]){
    for(let t=0;t<10000;t+=37){
      const f=haloLightField(level,t);
      assert.ok(f.radius>NIZA_BUTTON_RADIUS);
      assert.ok(f.radius-1+Math.hypot(f.dx,f.dy)<NIZA_HALO_STAGE/2);
      assert.ok(f.radius<NIZA_HALO_STAGE/2);
    }
  }
  assert.deepEqual(haloLightField(0.6,1000,true),haloLightField(0.6,2000,true));
});

test('canvas light fades to transparent without clipping, respects DPR and clears on silence', () => {
  const original=globalThis.window;
  globalThis.window={devicePixelRatio:3};
  const gradients=[];let cleared=0,filled=0;
  const ctx={
    setTransform(x,b,c,y){assert.equal(x,2);assert.equal(y,2);},
    clearRect(x,y,w,h){assert.deepEqual([x,y,w,h],[0,0,240,240]);cleared++;},
    createRadialGradient(x,y,inner,x2,y2,radius){
      assert.equal(inner,0);assert.equal(x,x2);assert.equal(y,y2);
      assert.ok(Math.hypot(x-120,y-120)+radius<120);
      const stops=[];gradients.push(stops);
      return {addColorStop(offset,rgba){assert.ok(offset>=0&&offset<=1);stops.push([offset,Number(rgba.split(',').at(-1).slice(0,-1))]);}};
    },
    fillRect(){filled++;}
  };
  const canvas={width:240,height:240,getContext:()=>ctx};
  try{
    drawNizaHalo(canvas,1,1700,false);
    assert.equal(canvas.width,480);assert.equal(canvas.height,480);
    assert.equal(filled,2);
    for(const stops of gradients){
      assert.deepEqual(stops.at(-1),[1,0]);
      for(let i=1;i<stops.length;i++){
        assert.ok(stops[i][0]>stops[i-1][0]);
        assert.ok(stops[i][1]<=stops[i-1][1]);
      }
    }
    drawNizaHalo(canvas,0,1800,false);
    assert.equal(cleared,2);assert.equal(filled,2);
  }finally{if(original===undefined)delete globalThis.window;else globalThis.window=original;}
});
