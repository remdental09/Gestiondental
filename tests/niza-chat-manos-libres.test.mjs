import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {NizaTextChannel} from '../lib/niza-text-channel.ts';
import {LiveResponseGate} from '../lib/live-response-gate.ts';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const panel=read('../components/gpt-live-panel.tsx');
const voice=read('../app/api/live/session/route.ts');
const route=read('../app/api/niza/chat/route.ts');
const transport=read('../lib/niza-text-channel.ts');
const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
const item=(type,more)=>({type,...more});
const message=text=>item('message',{role:'assistant',content:[item('output_text',{text})]});
const sendUser=(channel,text)=>channel.send(JSON.stringify({type:'response.item.create',item:{type:'message',role:'user',content:[{type:'input_text',text}]}}));
const create=channel=>channel.send(JSON.stringify({type:'response.create',event_id:'turn'}));
test('el chat sigue en la pantalla manos libres pero nunca abre la sesión de voz',()=>{
  assert.match(panel,/data-testid="niza-chat"/);
  assert.match(panel,/data-testid="niza-launcher"[\s\S]*?\{chatPanel\}/);
  assert.match(panel,/startSession\("button","text"\)/);
  assert.match(panel,/const visibleVoice = !startsInChat && !resumesMobileCall/);
  assert.match(panel,/const borrowed = visibleVoice \? claps\.takeForVoice\(\) : null/);
  assert.match(panel,/if \(startsInChat\) \{\s*channel = new NizaTextChannel[\s\S]*?\} else \{[\s\S]*?micReady = acquireMicStream\(borrowed\)\.then/);
  assert.match(panel,/if \(channel instanceof NizaTextChannel\) \{ channel.start\(\); return; \}/);
  assert.match(voice,/\.chat === true\) return json/);
  assert.doesNotMatch(transport,/RTCPeerConnection|getUserMedia|\/api\/live\/session/);
  assert.match(transport,/\/api\/niza\/chat/);
  assert.match(route,/api.openai.com\/v1\/responses/);
  assert.doesNotMatch(route,/\/v1\/live\/sessions|reserveLive\(|readLiveCredit\(/);
  assert.match(route,/aiLimitResponse\(owner, "text"/);
  assert.match(route,/store: false/);
  assert.match(route,/spaceRoleOf\(user\)/);
  assert.match(panel,/const wakeReady = !chatOpen &&/);
  assert.match(panel,/!sessionOpen \|\| chatOpen\) return;\s*setCallAudioSession\(true\)/);
  assert.match(panel,/sessionOpen && !chatOpen \? Math.max\(elapsed/);
  assert.match(panel,/if \(!startsInChat\) startSilenceClock\(\)/);
  assert.match(panel,/Cerrar chat escrito/);
  assert.match(panel,/if \(floating && !sessionOpen && !draft && !error && !chatOpen\)/);
});
test('chat usa el catálogo y ejecutor comunes, con el mismo mecanismo de confirmación',()=>{
  assert.match(route,/clinicalFunctions\(user.userId/);
  assert.match(route,/confirmationId/);
  assert.match(panel,/const handledCalls = new Set<string>\(\);\s*channelRef.current = channel/);
  assert.match(panel,/orchestratorRef.current.enqueue\(operationEpoch/);
  assert.match(panel,/requestChatResponseRef.current = \(\) => \{ continuation.request\(\); flushContinuation\(\); \}/);
  assert.match(panel,/utteranceRef.current=text.slice\(-600\)/);
});
test('canal escrito conserva turnos y ejecuta una sola continuación por resultado de herramienta',async()=>{
  const inputs=[];
  const channel=new NizaTextChannel('pantalla',async input=>{
    inputs.push(structuredClone(input));
    if(inputs.length===1)return {output:[item('function_call',{call_id:'c1',name:'list_agenda',arguments:'{}'})]};
    return {output:[message('Agenda consultada')]};
  });
  let active=0,pending=0,calls=0,reply='';
  const gate=new LiveResponseGate(event=>{channel.send(JSON.stringify(event));return true;});
  const flush=()=>gate.flush(active,pending);
  channel.addEventListener('message',event=>{
    const e=JSON.parse(event.data).event;
    if(!e)return;
    if(e.type==='response.created'){active++;gate.started();}
    if(e.type==='response.output_item.done'){
      calls++;pending++;
      queueMicrotask(()=>{
        const result=JSON.stringify({type:'response.item.create',item:{type:'function_call_output',call_id:e.item.call_id,output:'{"count":0}'}});
        channel.send(result);channel.send(result); // el resultado repetido no se añade
        pending--;gate.request();flush();
      });
    }
    if(e.type==='response.output_text.done')reply=e.text;
    if(e.type==='response.completed'){active--;flush();}
  });
  channel.start();sendUser(channel,'¿Qué tengo mañana?');gate.request();flush();
  await wait();await wait();
  assert.equal(calls,1);assert.equal(inputs.length,2);
  assert.deepEqual(inputs[1].map(x=>x.type),['message','function_call','function_call_output']);
  assert.equal(reply,'Agenda consultada');
  sendUser(channel,'Gracias');gate.request();flush();await wait();
  assert.equal(inputs.length,3);assert.equal(inputs[2].at(-1).role,'user');
  channel.close();
});
test('una falla no reenvía instrucciones ni continúa una cadena incierta',async()=>{
  let attempts=0;const events=[];
  const channel=new NizaTextChannel('manos',async()=>{attempts++;throw Error('network');});
  channel.addEventListener('message',event=>events.push(JSON.parse(event.data)));
  channel.start();sendUser(channel,'Agendar');create(channel);await wait();
  assert.equal(attempts,1);
  assert.equal(channel.readyState,'closed');
  assert.ok(events.some(e=>e.event?.type==='response.failed'));
  assert.throws(()=>create(channel));
});
test('cerrar durante una consulta cancela la solicitud y descarta la respuesta tardía',async()=>{
  let resolve,signal;const events=[];
  const channel=new NizaTextChannel('manos',(_input,_mode,s)=>{signal=s;return new Promise(r=>resolve=r);});
  channel.addEventListener('message',event=>events.push(JSON.parse(event.data)));
  channel.start();sendUser(channel,'Consulta');create(channel);await wait();
  channel.close();assert.equal(signal.aborted,true);
  resolve({output:[item('function_call',{call_id:'late',name:'create_appointment',arguments:'{}'})]});await wait();
  assert.ok(!events.some(e=>e.event?.type==='response.output_item.done'));
});

test('chat de manos libres ocupa la pantalla y mantiene controles de voz compactos',()=>{
  assert.match(panel,/const expandedChat = floating && launcher && !draft && chatOpen/);
  assert.match(panel,/expandedChat \? "fixed inset-x-0 top-0[^"]*h-dvh[^"]*overflow-hidden/);
  assert.match(panel,/data-testid="niza-chat-compact-header"/);
  assert.match(panel,/aria-label="Cerrar chat escrito y volver al modo de voz"/);
  assert.match(panel,/data-testid="niza-chat-voice-volume"/);
  assert.match(panel,/expandedChat \? "min-h-0 flex-1[^"]*overflow-y-auto[^"]*" : "max-h-44/);
  assert.match(panel,/expandedChat \? "flex shrink-0 items-end gap-2/);
  assert.match(panel,/window\.visualViewport/);
  assert.match(panel,/viewport\.addEventListener\("resize",sync\)/);
  assert.match(panel,/height:chatViewport\.height,top:chatViewport\.top/);
  assert.match(panel,/chatFollowLatest\.current\) history\.scrollTop = history\.scrollHeight/);
  assert.match(panel,/item\.role==="user"\?"justify-end":"justify-start"/);
});

test("chat móvil ofrece acceso visible y diferenciado a SpeakDent",()=>{
 const panel=readFileSync("components/gpt-live-panel.tsx","utf8");
 const header=panel.split('data-testid="niza-chat-compact-header"')[1].split('</header>')[0];
 assert.match(header,/data-testid="niza-chat-open-speakdent"/);
 assert.match(header,/Ir a SpeakDent/);
 assert.match(header,/setChatMode\(false\);chooseNizaMode\("pantalla", false\)/);
 assert.match(header,/bg-\[#146b63\]/);
 assert.match(header,/Cerrar chat escrito y volver al modo de voz/);
});
