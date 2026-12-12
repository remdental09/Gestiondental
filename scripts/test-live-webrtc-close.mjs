// Explicit, isolated paid smoke test: at most one synthetic WebRTC session. No PHI.
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const standbyWav=process.env.LIVE_TEST_STANDBY_WAV;
const syntheticAudio=standbyWav?readFileSync(standbyWav).toString('base64'):null;
import {closeLiveSideband} from '../lib/live-sideband.ts';
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key){console.error('NOT EXECUTED: OPENAI_LIVE_TEST_API_KEY is not available in this runner.');process.exit(2);}
const {chromium}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const server=createServer((_,res)=>{res.setHeader('Content-Type','text/html');res.end('<html><title>SpeakDent synthetic voice close test</title></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser,page,sessionId,confirmed=false;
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
  const peer=new RTCPeerConnection();
  peer.addTrack(stream.getAudioTracks()[0],stream);
  const channel=peer.createDataChannel('oai-events');
  const result={started:false,terminal:null,resumed:0,paused:0};
  window.syntheticLive={peer,stream,channel,result,play(){if(!audio||!clip||!destination)throw Error('synthetic audio missing');const source=audio.createBufferSource();source.buffer=clip;source.connect(destination);source.start();}};
  channel.addEventListener('message',e=>{try{const msg=JSON.parse(e.data);if(msg.type==='session.started')result.started=true;if(msg.type==='session.resumed')result.resumed++;if(msg.type==='session.paused')result.paused++;if(msg.type==='session.closed')result.terminal={reason:msg.reason,seconds:msg.usage?.seconds,id:msg.session?.id};}catch{}});
  await peer.setLocalDescription(await peer.createOffer());
  return peer.localDescription.sdp;
 },syntheticAudio);
 const response=await fetch('https://api.openai.com/v1/live/sessions',{
  method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({session:{model:'gpt-live-1.1',store:false,instructions:'Synthetic transport test; remain silent, do not reply or delegate.',delegation:{type:'client'},...(syntheticAudio?{wake_policy:{type:'speech'},idle_timeout_s:5}:{})},transport:{type:'webrtc',sdp:offer}}),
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
 await page.evaluate(async sdp=>window.syntheticLive.peer.setRemoteDescription({type:'answer',sdp}),body.transport?.sdp);
 await page.waitForFunction(()=>window.syntheticLive.channel.readyState==='open'&&window.syntheticLive.result.started,{},{timeout:20000});
 console.log('PASS: real WebRTC session started in isolated Chromium.');
 if(syntheticAudio){
  await page.evaluate(()=>window.syntheticLive.play());
  await page.waitForFunction(()=>window.syntheticLive.result.resumed>0,{},{timeout:12000});
  await page.waitForFunction(()=>window.syntheticLive.result.paused>0,{},{timeout:15000});
  const before=await page.evaluate(()=>window.syntheticLive.result.resumed);
  await page.evaluate(()=>window.syntheticLive.play());
  await page.waitForFunction(n=>window.syntheticLive.result.resumed>n,before,{timeout:12000});
  console.log('PASS: real standby pause and second wake in the same session.');
 }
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
 console.error('FAIL: real WebRTC closure not verified ('+(e?.name==='AssertionError'?'assertion':e?.name==='TimeoutError'?'timeout':String(e?.message||'').startsWith('OpenAI create failed: HTTP ')?e.message:'transport')+').');
 process.exitCode=1;
}finally{
 if(sessionId&&!confirmed){const final=await closeLiveSideband(sessionId,key,sidebandFetch,8000);if(!final)console.error('Cleanup terminal event not confirmed; browser transport will be released.');}
 try{await page?.evaluate(()=>{const x=window.syntheticLive;if(x){try{if(x.channel.readyState==='open')x.channel.send(JSON.stringify({type:'session.close'}));}catch{}x.peer.close();x.stream.getTracks().forEach(t=>t.stop());}});}catch{}
 await browser?.close();await new Promise(resolve=>server.close(resolve));
}
