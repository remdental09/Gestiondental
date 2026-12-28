import test from 'node:test';
import assert from 'node:assert/strict';
import {TranscriptRecovery} from '../lib/niza-transcript-recovery.ts';

// The technical production trace d9f7bc49 contains partial input, an output
// start, a lost recovery and a discarded overlap. It does not contain PCM or
// prove the acoustic interval. Replay those transitions with isolated test
// frames, keeping the boundary and rejection controls independent of the OS.
function rig(platform){
  let now=100, scope='isolated:test', stamp=null, resolve, requests=0;
  const accepted=[], losses=[], events=[];
  let signal;
  const recovery=new TranscriptRecovery({android:platform==='android',
    now:()=>now,scope:()=>scope,valid:()=>true,stamp:()=>stamp,
    newVoice(){},suspendAuthority(){},captureLoss:stage=>losses.push(stage),
    observe:(state,detail)=>events.push([state,detail?.reason]),
    transcribe:async(_wave,_ms,s)=>{requests++;signal=s;return new Promise(r=>resolve=r);},
    accept:(s,text)=>{accepted.push([s.turn,text]);return true;}});
  const frames=(n,voice=false,isolated=true,known=true)=>{
    for(let i=0;i<n;i++){now+=50;recovery.frame(new Int16Array(800),voice,isolated,known);}
  };
  const partial=(text='Dictar',turn=1,newTurn=false)=>{stamp={scope,turn,partial:text};recovery.partial(stamp,newTurn);};
  return {recovery,frames,partial,events,accepted,losses,get requests(){return requests;},get signal(){return signal;},
    finish:async text=>{resolve?.(text);await new Promise(r=>setImmediate(r));},move:()=>scope='isolated:other'};
}

for(const platform of ['pc','ios','android']){
  test(`${platform}: same-turn delta before the first local audio frame`,async()=>{
    const a=rig(platform);a.frames(6);a.partial('Dictar',1,true);a.frames(6,true);a.frames(30);
    assert.equal(a.requests,1);await a.finish('Dictar evolución');assert.equal(a.accepted.length,1);
  });
  test(`${platform}: isolate a closed mic segment when remote output starts before ordinary sealing`,async()=>{
    const a=rig(platform);a.frames(6);a.frames(8,true);a.partial();a.frames(10);a.frames(20,false,false);
    assert.equal(a.requests,1);await a.finish('Dictar evolución');assert.equal(a.accepted.length,1);
    const b=rig(platform);b.frames(6);b.frames(8,true);b.partial();b.frames(4);b.frames(20,false,false);
    assert.equal(b.requests,0);assert.ok(b.losses.includes('capture_output'));
  });
  test(`${platform}: one in-flight recovery tolerates a compatible ordinary extension only`,async()=>{
    for(const [delta,text,expected] of [['Dictar evolución','Dictar evolución',1],['Dictar evolución','Dictar',0],['No dictar','No dictar',0]]){
      const a=rig(platform);a.frames(6);a.frames(6,true);a.partial();a.frames(24);assert.equal(a.requests,1);
      a.partial(delta);await a.finish(text);assert.equal(a.requests,1);assert.equal(a.accepted.length,expected);
    }
  });
  test(`${platform}: mixed or unknown output, a new turn and scope change cannot revive a stopped order`,async()=>{
    for(const invalidation of [a=>a.frames(1,true,false),a=>a.frames(1,false,false,false),a=>{a.move();a.frames(1)},a=>a.partial('No',2,true),a=>a.partial('Sí, pero no',1)]){
      const a=rig(platform);a.frames(6);a.frames(6,true);a.partial('Sí');a.frames(24);assert.equal(a.requests,1);
      invalidation(a);await a.finish('Sí');assert.equal(a.accepted.length,0);assert.ok(a.signal.aborted);
    }
  });
  test(`${platform}: only a final containing words cancels an isolated recovery`,async()=>{
    const a=rig(platform);a.frames(6);a.frames(6,true);a.partial();a.frames(24);
    assert.equal(a.requests,1);a.recovery.nativeFinal(false);assert.equal(a.signal.aborted,false);
    await a.finish('Dictar evolución');assert.equal(a.accepted.length,1);
    const b=rig(platform);b.frames(6);b.frames(6,true);b.partial();b.frames(24);
    b.recovery.nativeFinal(true);assert.ok(b.signal.aborted);await b.finish('Dictar evolución');assert.equal(b.accepted.length,0);
  });
}
