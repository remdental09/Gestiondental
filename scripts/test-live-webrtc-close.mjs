// Explicit, isolated paid smoke test: at most one synthetic WebRTC session. No PHI.
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const standbyWav=process.env.LIVE_TEST_STANDBY_WAV;
const syntheticAudio=standbyWav?readFileSync(standbyWav).toString('base64'):null;
import {closeLiveSideband} from '../lib/live-sideband.ts';
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key){console.error('NOT EXECUTED: OPENAI_LIVE_TEST_API_KEY is not available in this runner.');process.exit(2);}
const {chromium}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const server=createServer((_,res)=>{res.setHeader('Content-Type','text/html');res.end('<html><title>SpeakDent synthetic voice close test</title></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser,page,sessionId,confirmed=false,observer,phase='startup';
const observed=[];
const allowed=new Set(['session.started','session.resumed','session.paused','session.input_transcript.delta','session.input_transcript.done','session.output_transcript.delta','session.closed','error']);
const waitEvent=async(type,after,ms)=>{const deadline=Date.now()+ms;while(Date.now()<deadline){const i=observed.findIndex((event,index)=>index>=after&&event===type);if(i>=0)return i;await new Promise(r=>setTimeout(r,100));}throw Object.assign(new Error('event timeout'),{name:'TimeoutError'});};
const sidebandFetch=async(url,init)=>{
 assert.ok(url.startsWith('https://api.openai.com/v1/live/sessions/'));
 assert.equal(init.headers.Upgrade,'websocket');
 const ws=new WebSocket(url.replace(/^https:/,'wss:'),{headers:{Authorization:init.headers.Authorization},handshakeTimeout:5000,followRedirects:false});
 const queued=[],listeners=new Map();let accepted=false;
 const emit=(type,event)=>{if(accepted)listeners.get(type)?.(event);else queued.push([type,event]);};
 ws.on('message',data=>emit('message',{data:data.toString()}));
 ws.on('close',()=>emit('close',{}));ws.on('error',()=>emit('error',{}));
 return await new Promise(resolve=>{
  let settled=false;
  const finish=result=>{if(!settled){settled=true;clearTimeout(timer);resolve(result);}};
  const timer=setTimeout(()=>{ws.terminate();finish({status:503});},6000);
  ws.once('open',()=>finish({status:101,webSocket:{
   addEventListener(type,listener){listeners.set(type,listener);},
   accept(){accepted=true;for(const [type,event] of queued.splice(0))listeners.get(type)?.(event);},
   send(raw){ws.send(raw);},close(){ws.close();}
  }}));
  ws.once('unexpected-response',(_req,res)=>{res.resume();finish({status:res.statusCode});ws.terminate();});
  ws.once('error',()=>finish({status:503}));
 });
};
try{
 browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 page=await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port);
 const offer=await page.evaluate(async encoded=>{
  const audio=encoded?new AudioContext():null;
  const destination=audio?.createMediaStreamDestination();
  const clip=audio&&encoded?await audio.decodeAudioData(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer):null;
  if(audio)await audio.resume();
  const stream=destination?.stream??await navigator.mediaDevices.getUserMedia({audio:true});
  if(audio&&clip&&destination){const silent=audio.createConstantSource();silent.offset.value=0;silent.connect(destination);silent.start();window.syntheticAudioGraph={audio,destination,clip,silent};}
  const peer=new RTCPeerConnection();
  peer.addTrack(stream.getAudioTracks()[0],stream);
  const channel=peer.createDataChannel('oai-events');
  const result={started:false,terminal:null,resumed:0,paused:0,events:[],inputEvents:[],eventShapes:[]};
  window.syntheticLive={peer,stream,channel,result,async play(){if(!audio||!clip||!destination)throw Error('synthetic audio missing');await audio.resume();const source=audio.createBufferSource();source.buffer=clip;const gain=audio.createGain();const samples=clip.getChannelData(0);let peak=0;for(const sample of samples)peak=Math.max(peak,Math.abs(sample));if(peak<0.01)throw Error('silent clip');gain.gain.value=Math.min(4,0.85/peak);source.connect(gain);gain.connect(destination);source.start();return {duration:Math.round(clip.duration*10)/10,state:audio.state,peak:Math.round(peak*100)/100};},async stats(){const reports=await peer.getStats();let packets=0,bytes=0,energy=0;for(const r of reports.values()){if(r.type==='outbound-rtp'&&r.kind==='audio'){packets+=r.packetsSent||0;bytes+=r.bytesSent||0;}if(r.type==='media-source'&&r.kind==='audio')energy+=r.totalAudioEnergy||0;}return {packets,bytes,energy:Math.round(energy*10000)/10000,connection:peer.connectionState};}};
  channel.addEventListener('message',e=>{try{const msg=JSON.parse(e.data);const m=msg.type==='response.event'&&msg.event&&typeof msg.event==='object'?msg.event:msg;if(typeof msg.type==='string'&&/^[a-z0-9_.]+$/.test(msg.type)&&result.eventShapes.length<100)result.eventShapes.push({type:msg.type,...(m!==msg&&typeof m.type==='string'&&/^[a-z0-9_.]+$/.test(m.type)?{nested:m.type}:{}),hasItemId:typeof m.item_id==='string'&&!!m.item_id,hasEventId:typeof m.event_id==='string'&&!!m.event_id});if(['input_audio_buffer.speech_started','input_audio_buffer.speech_stopped','session.input_transcript.delta','session.input_transcript.done','session.input_transcript.completed','conversation.item.input_audio_transcription.delta','conversation.item.input_audio_transcription.completed'].includes(m.type)&&result.inputEvents.length<100){const safe={type:m.type};for(const k of ['item_id','event_id','delta','transcript','text'])if(typeof m[k]==='string')safe[k]=m[k];result.inputEvents.push(safe)}if(['session.started','session.resumed','session.paused','session.input_transcript.delta','session.input_transcript.done','session.output_transcript.delta','session.closed','error'].includes(msg.type)&&result.events.length<80)result.events.push(msg.type);if(msg.type==='session.started')result.started=true;if(msg.type==='session.resumed')result.resumed++;if(msg.type==='session.paused')result.paused++;if(msg.type==='session.closed')result.terminal={reason:msg.reason,seconds:msg.usage?.seconds,id:msg.session?.id};}catch{}});
  await peer.setLocalDescription(await peer.createOffer());
  return peer.localDescription.sdp;
 },syntheticAudio);
 const response=await fetch('https://api.openai.com/v1/live/sessions',{
  method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({session:{model:process.env.LIVE_TEST_MODEL||'gpt-live-1.1',store:false,instructions:process.env.LIVE_BUDGET_CAPTURE_PATH?'Prueba ficticia. Responde brevemente en español.': 'Synthetic transport test; remain silent, do not reply or delegate.',delegation:process.env.LIVE_BUDGET_CAPTURE_PATH?{type:'responses',responses:{model:'gpt-6-luna',reasoning:{effort:'medium'},parallel_tool_calls:false,instructions:'Prueba ficticia, responde brevemente sin realizar acciones.',tools:[]}}:{type:'client'},...(process.env.LIVE_BUDGET_CAPTURE_PATH?{audio:{output:{voice:'marin'}}}:{}),...(syntheticAudio?{wake_policy:process.env.LIVE_BUDGET_CAPTURE_PATH?{type:'speech'}:{type:'speech',vad_threshold:0.2},...(process.env.LIVE_BUDGET_CAPTURE_PATH?{}:{idle_timeout_s:5}),client:{data_channel:{allowed_server_events:'all'}}}:{})},transport:{type:'webrtc',sdp:offer}}),
  signal:AbortSignal.timeout(20000)
 });
 if(!response.ok){
  const data=await response.json().catch(()=>null);
  const safe=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(value)?value:'';
  const details=[safe(data?.error?.code),safe(data?.error?.type),safe(data?.error?.param),safe(response.headers.get('x-request-id'))].filter(Boolean);
  throw Error('OpenAI create failed: HTTP '+response.status+(details.length?' ['+details.join(' | ')+']':''));
 }
 const body=await response.json();sessionId=body.session?.id;
 assert.ok(typeof sessionId==='string'&&sessionId.length>0,'missing session ID');
 if(syntheticAudio){
  phase='sideband_attach';
  observer=new WebSocket('wss://api.openai.com/v1/live/sessions/'+encodeURIComponent(sessionId)+'/attach',{headers:{Authorization:'Bearer '+key},handshakeTimeout:5000,followRedirects:false});
  observer.on('message',raw=>{try{const e=JSON.parse(raw.toString());if(allowed.has(e.type)&&observed.length<200){observed.push(e.type);if(!e.type.includes('transcript'))console.log('EVENT sideband '+e.type);}}catch{}});
  observer.on('error',()=>{});
  await new Promise((resolve,reject)=>{observer.once('open',resolve);observer.once('error',reject);observer.once('unexpected-response',(_req,res)=>{res.resume();observer.terminate();reject(Error('sideband unavailable'));});});
 }
 phase='webrtc_ready';
 await page.evaluate(async sdp=>window.syntheticLive.peer.setRemoteDescription({type:'answer',sdp}),body.transport?.sdp);
 await page.waitForFunction(()=>window.syntheticLive.channel.readyState==='open'&&window.syntheticLive.result.started,{},{timeout:20000});
 console.log('PASS: real WebRTC session started in isolated Chromium.');
 if(syntheticAudio){
  phase='first_audio';
  const start=observed.length;
  const initialBrowserCount=await page.evaluate(()=>window.syntheticLive.result.events.length);
  const baseline=await page.evaluate(()=>window.syntheticLive.stats());
  console.log('AUDIO first '+JSON.stringify(await page.evaluate(()=>window.syntheticLive.play())));
  await new Promise(r=>setTimeout(r,1500));
  const after=await page.evaluate(()=>window.syntheticLive.stats());
  console.log('RTP '+JSON.stringify({packets:after.packets-baseline.packets,bytes:after.bytes-baseline.bytes,energy:after.energy-baseline.energy,connection:after.connection}));
  assert.ok(after.packets>baseline.packets,'no outgoing RTP');
  await page.waitForFunction(n=>window.syntheticLive.result.events.slice(n).some(e=>e.startsWith('session.input_transcript.')),initialBrowserCount,{timeout:12000});
  console.log('PASS: first synthetic speech transcribed by OpenAI.');
  if(process.env.LIVE_BUDGET_CAPTURE_PATH){
   phase='budget_capture';
   await page.waitForFunction(()=>window.syntheticLive.result.inputEvents.some(e=>/^(session\.input_transcript\.(done|completed)|conversation\.item\.input_audio_transcription\.completed)$/.test(e.type)),{},{timeout:20000});
   const events=await page.evaluate(()=>window.syntheticLive.result.inputEvents);
   assert.ok(events.some(e=>e.type==='input_audio_buffer.speech_started'),'provider did not deliver speech start');
   writeFileSync(process.env.LIVE_BUDGET_CAPTURE_PATH,JSON.stringify(events),{mode:0o600});
   console.log('PASS: captured input events from the real provider for fictional budget replay.');
  }else{
  phase='idle_pause';
  const paused=await waitEvent('session.paused',start,20000);
  console.log('PASS: pause observed on sideband.');
  if(!observed.slice(0,paused).includes('session.resumed'))console.log('NOTE: no first session.resumed despite actual input transcription; testing explicit post-pause wake separately.');
  phase='post_pause_wake';
  await new Promise(r=>setTimeout(r,3000));
  const before=await page.evaluate(()=>window.syntheticLive.result.events.length);
  const wakeStart=observed.length;
  console.log('AUDIO second '+JSON.stringify(await page.evaluate(()=>window.syntheticLive.play())));
  await waitEvent('session.resumed',wakeStart,16000);
  await page.waitForFunction(n=>window.syntheticLive.result.events.slice(n).some(e=>e.startsWith('session.input_transcript.')),before,{timeout:12000});
  console.log('PASS: real standby pause and post-pause wake with new input transcription in the same session.');
  observer.close();observer=null;
  }
 }
 phase='terminal_close';
 const final=await closeLiveSideband(sessionId,key,sidebandFetch,15000);
 assert.ok(final,'missing sideband terminal event');
 assert.equal(final.reason,'close_requested');
 confirmed=true;
 await page.waitForFunction(()=>window.syntheticLive.result.terminal!==null,{},{timeout:10000});
 const client=await page.evaluate(()=>window.syntheticLive.result.terminal);
 assert.ok(client.id===sessionId,'terminal ID mismatch');assert.equal(client.reason,'close_requested');
 assert.equal(client.seconds,final.usage.seconds);
 console.log('PASS: sideband and WebRTC received matching session.closed; final seconds='+final.usage.seconds);
 if(syntheticAudio){assert.ok(final.usage.paused_seconds>0,'no standby duration reported');console.log('USAGE active='+final.usage.active_seconds+' paused='+final.usage.paused_seconds+' total='+final.usage.seconds);}
}catch(e){
 // Never print raw SDK errors, event objects, credentials, session IDs or SDP.
 if(syntheticAudio){try{console.log('DIAGNOSTIC phase='+phase+' sideband='+JSON.stringify(observed.filter(e=>!e.includes('transcript')))+' browser='+JSON.stringify(await page?.evaluate(()=>window.syntheticLive?.result.events||[])));if(process.env.LIVE_BUDGET_CAPTURE_PATH)console.log('EVENT SHAPES '+JSON.stringify(await page?.evaluate(()=>window.syntheticLive?.result.eventShapes||[])));}catch{}}
 console.error('FAIL: real WebRTC test not verified at '+phase+' ('+(e?.name==='AssertionError'?'assertion':e?.name==='TimeoutError'?'timeout':String(e?.message||'').startsWith('OpenAI create failed: HTTP ')?e.message:'transport')+').');
 process.exitCode=1;
}finally{
 if(observer){try{observer.terminate();}catch{}}
 if(sessionId&&!confirmed){const final=await closeLiveSideband(sessionId,key,sidebandFetch,8000);if(!final)console.error('Cleanup terminal event not confirmed; browser transport will be released.');else console.log('CLEANUP confirmed; active='+final.usage.active_seconds+' paused='+final.usage.paused_seconds+' total='+final.usage.seconds);}
 try{await page?.evaluate(()=>{const x=window.syntheticLive;if(x){try{if(x.channel.readyState==='open')x.channel.send(JSON.stringify({type:'session.close'}));}catch{}x.peer.close();x.stream.getTracks().forEach(t=>t.stop());}});}catch{}
 await browser?.close();await new Promise(resolve=>server.close(resolve));
}
