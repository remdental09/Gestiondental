import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LiveDictationBridge } from '../lib/live-dictation-bridge.ts';
const request=(id=7,active=()=>true)=>({patientId:id,transcript:'Relato ficticio',isCurrent:active});
const result={prepared:true,shown:true,saved:false,message:'Propuesta ficticia'};
test('solo el revisor de la ficha exacta ejecuta el dictado, una vez y sin escritura',async()=>{
 const bridge=new LiveDictationBridge();let calls=0;
 const cleanup=bridge.register({patientId:7,isOpen:()=>false,prepare:async()=>{calls++;return result}});
 assert.equal((await bridge.prepare(request(8))).prepared,false);
 assert.equal((await bridge.prepare(request())).prepared,true);assert.equal(calls,1);
 cleanup();assert.equal((await bridge.prepare(request())).prepared,false);assert.equal(calls,1);
});
test('no se vuelve a procesar con revisión abierta ni mientras responde el motor',async()=>{
 const bridge=new LiveDictationBridge();let calls=0,open=true,release;
 const pending=new Promise(resolve=>release=resolve);
 bridge.register({patientId:7,isOpen:()=>open,prepare:async()=>{calls++;await pending;return result}});
 assert.equal((await bridge.prepare(request())).prepared,false);open=false;
 const first=bridge.prepare(request());assert.equal((await bridge.prepare(request())).prepared,false);
 assert.equal(calls,1);release();assert.equal((await first).prepared,true);
});
test('si cambia la sesión o la ficha no confirma que la propuesta quedó visible',async()=>{
 const bridge=new LiveDictationBridge();let active=true;
 bridge.register({patientId:7,isOpen:()=>false,prepare:async()=>{active=false;return result}});
 assert.equal((await bridge.prepare(request(7,()=>active))).shown,false);
});
test('usa exclusivamente el motor de la ficha con contexto y bloquea acciones administrativas desde voz',()=>{
 const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
 const review=readFileSync(new URL('../components/clinical-dictation.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(panel,/fetch\("\/api\/dictation\/structure"/);
 assert.doesNotMatch(panel,/gd-dictation-load/);
 assert.match(panel,/await liveDictationBridge.prepare/);
 assert.match(review,/structure\(request.transcript, true, current, request.onAccepted, sessionNote\?\.body\)/);
 assert.match(review,/onAccepted\?\.\(\);[\s\S]*const response=await pendingResponse/);
 assert.match(review,/chart: Object.entries\(odontogram.teeth\)/);
 assert.match(review,/liveDictationBridge.register/);
 assert.match(review,/voiceOriginRef.current \|\| item.decision !== "accepted"/);
 assert.match(review,/budgetize && !voiceOriginRef.current/);
});

test('un control futuro originado por dictado de voz no crea citas por la vía clínica',()=>{
 const review=readFileSync(new URL('../components/clinical-dictation.tsx',import.meta.url),'utf8');
 assert.match(review,/!voiceOriginRef.current && controlItem\?\.decision === "accepted"/);
});
