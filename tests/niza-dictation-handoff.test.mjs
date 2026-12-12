import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DictationHandoff,handoffPhase,HANDOFF_TEXT,speakHandoffNotice} from '../lib/live-dictation-handoff.ts';
import {LiveDictationBridge} from '../lib/live-dictation-bridge.ts';
const proposal={prepared:true,shown:true,saved:false,message:'synthetic'};
test('motor acknowledged handoff survives voice epoch only, never a different chart',async()=>{
 const bridge=new LiveDictationBridge();let voice=true,scope=true,calls=0,resolve;
 const wait=new Promise(r=>resolve=r);
 const h=new DictationHandoff(()=>voice,()=>scope,true);
 bridge.register({patientId:7,isOpen:()=>false,prepare:async req=>{calls++;req.onAccepted?.();await wait;assert.equal(req.isCurrent(),true);return proposal;}});
 const result=bridge.prepare({patientId:7,transcript:'synthetic',isCurrent:h.isCurrent,onAccepted:()=>h.accept()});
 assert.equal(h.detached,true);voice=false;assert.equal(h.isCurrent(),true);
 assert.equal((await bridge.prepare({patientId:7,transcript:'duplicate',isCurrent:()=>true})).prepared,false);
 resolve();assert.deepEqual(await result,proposal);assert.equal(calls,1);
 scope=false;assert.equal(h.isCurrent(),false);
});
test('rejected or concurrent operation never closes voice',async()=>{
 const bridge=new LiveDictationBridge(),h=new DictationHandoff(()=>true,()=>true,true);
 assert.equal((await bridge.prepare({patientId:7,transcript:'synthetic',isCurrent:h.isCurrent,onAccepted:()=>h.accept()})).prepared,false);
 assert.equal(h.detached,false);
 const blocked=new DictationHandoff(()=>true,()=>true,false);blocked.accept();assert.equal(blocked.detached,false);
});
test('replacing the handler invalidates an accepted job even if the patient number is unchanged',async()=>{
 const bridge=new LiveDictationBridge();let resolve,valid;
 const wait=new Promise(r=>resolve=r);const h=new DictationHandoff(()=>true,()=>true,true);
 const remove=bridge.register({patientId:7,isOpen:()=>false,prepare:async req=>{req.onAccepted?.();await wait;valid=req.isCurrent();return proposal}});
 const pending=bridge.prepare({patientId:7,transcript:'synthetic',isCurrent:h.isCurrent,onAccepted:()=>h.accept()});
 remove();bridge.register({patientId:7,isOpen:()=>false,prepare:async()=>proposal});resolve();
 assert.equal((await pending).shown,false);assert.equal(valid,false);
});
test('local notices distinguish prepared literal and uncertain from saved and do not call a provider',()=>{
 assert.equal(handoffPhase(proposal),'proposal');assert.equal(handoffPhase({...proposal,motorFailed:true}),'literal');
 assert.equal(handoffPhase({...proposal,shown:false}),'uncertain');assert.match(HANDOFF_TEXT.proposal,/no está guardada/);
 assert.equal(speakHandoffNotice('proposal'),false);
 const local=readFileSync(new URL('../lib/live-dictation-handoff.ts',import.meta.url),'utf8');
 assert.doesNotMatch(local,/fetch\(|\/api\/live/);assert.match(local,/v.localService/);
});
test('handoff invokes ordinary voice close only after leaving dialog scope, with existing review still visible',()=>{
 const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
 assert.match(panel,/if\(closeAfterHandoff\).*finishSession\(\)/);
 assert.match(panel,/returnToMicRef.current=false;\s*setLauncher\(false\)/);
 assert.match(panel,/pendingCallsRef.current===1/);
 assert.match(panel,/sessionOpen\|\|!handoffNotice/);
});
