// Synthetic provider smoke. No clinical information, no production login, one session per browser.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key){console.log('NOT EXECUTED: isolated Live test credential is unavailable.');process.exit(2);}
const {chromium,webkit,devices}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const engine=process.argv[2]==='webkit'?'webkit':'chromium';
const server=createServer((_,res)=>{res.setHeader('Content-Type','text/html');res.end('<html><title>Niza synthetic mobile chat</title></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser,page,phase='browser',sessionId,finalized=false;
try{
  browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
  page=await browser.newPage({...devices[engine==='webkit'?'iPhone 13':'Pixel 7']});
  await page.goto('http://127.0.0.1:'+server.address().port);
  phase='offer_without_microphone';
  const offer=await page.evaluate(async()=>{
    const peer=new RTCPeerConnection();
    const sender=peer.addTransceiver('audio',{direction:'sendrecv'}).sender;
    const channel=peer.createDataChannel('oai-events');
    const state={started:false,done:0,tool:null,text:'',error:false,terminal:false};
    window.nizaSmoke={peer,sender,channel,state};
    channel.onmessage=({data})=>{
      try{
        const message=JSON.parse(data),event=message.event;
        if(message.type==='session.started')state.started=true;
        if(message.type==='session.closed')state.terminal=true;
        if(message.type==='error')state.error=true;
        if(message.type!=='response.event')return;
        if(event?.type==='response.output_item.done'&&event.item?.type==='function_call')state.tool=event.item;
        if(event?.type==='response.output_text.delta')state.text+=event.delta||'';
        if(event?.type==='response.output_text.done'&&!state.text)state.text=event.text||'';
        if(['response.completed','response.done'].includes(event?.type))state.done++;
        if(['response.failed','response.incomplete','response.cancelled'].includes(event?.type))state.error=true;
      }catch{}
    };
    await peer.setLocalDescription(await peer.createOffer());
    if(peer.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{peer.removeEventListener('icegatheringstatechange',check);reject(Error('ICE timeout'));},10000);
      function check(){if(peer.iceGatheringState==='complete'){clearTimeout(timer);peer.removeEventListener('icegatheringstatechange',check);resolve();}}
      peer.addEventListener('icegatheringstatechange',check);check();
    });
    if(sender.track!==null)throw Error('microphone unexpectedly captured');
    return peer.localDescription.sdp;
  });
  phase='provider_session';
  const response=await fetch('https://api.openai.com/v1/live/sessions',{
    method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({session:{model:'gpt-live-1.1',store:false,instructions:'Remain silent until a request arrives.',delegation:{type:'responses',responses:{model:'gpt-6-luna',parallel_tool_calls:false,instructions:'For the synthetic connection test, call chat_ping once with value PING-42. After the result, return exactly CHAT-OK-42.',tools:[{type:'function',name:'chat_ping',description:'Synthetic read-only connection check',parameters:{type:'object',properties:{value:{type:'string'}},required:['value'],additionalProperties:false},strict:true}]}}},transport:{type:'webrtc',sdp:offer}}),
    signal:AbortSignal.timeout(20000)
  });
  if(!response.ok)throw Error('provider_http_'+response.status);
  const data=await response.json();sessionId=data.session?.id;assert.ok(sessionId);
  phase='session_started';
  await page.evaluate(sdp=>window.nizaSmoke.peer.setRemoteDescription({type:'answer',sdp}),data.transport.sdp);
  await page.waitForFunction(()=>window.nizaSmoke.state.started&&window.nizaSmoke.channel.readyState==='open',null,{timeout:25000});
  phase='typed_input';
  await page.evaluate(()=>{
    const {channel,sender}=window.nizaSmoke;
    if(sender.track!==null)throw Error('microphone unexpectedly captured');
    channel.send(JSON.stringify({type:'response.item.create',event_id:'synthetic_input_1',item:{type:'message',role:'user',content:[{type:'input_text',text:'Ejecuta la prueba de conexión con el valor PING-42.'}]}}));
    channel.send(JSON.stringify({type:'response.create',event_id:'synthetic_response_1'}));
  });
  phase='tool';
  await page.waitForFunction(()=>{const s=window.nizaSmoke.state;return s.error||(s.done>=1&&s.tool);},null,{timeout:45000});
  const first=await page.evaluate(()=>window.nizaSmoke.state);
  assert.equal(first.error,false);assert.equal(first.tool?.name,'chat_ping');assert.equal(JSON.parse(first.tool.arguments).value,'PING-42');
  phase='tool_result';
  await page.evaluate(()=>{
    const {channel,state}=window.nizaSmoke;state.text='';
    channel.send(JSON.stringify({type:'response.item.create',event_id:'synthetic_tool_1',item:{type:'function_call_output',call_id:state.tool.call_id,output:'CHAT-OK-42'}}));
    channel.send(JSON.stringify({type:'response.create',event_id:'synthetic_response_2'}));
  });
  await page.waitForFunction(()=>{const s=window.nizaSmoke.state;return s.error||s.done>=2;},null,{timeout:45000});
  const last=await page.evaluate(()=>window.nizaSmoke.state);
  assert.equal(last.error,false);assert.match(last.text,/CHAT-OK-42/);
  phase='close';
  await page.evaluate(()=>window.nizaSmoke.channel.send(JSON.stringify({type:'session.close',event_id:'synthetic_close'})));
  await page.waitForFunction(()=>window.nizaSmoke.state.terminal,null,{timeout:20000});finalized=true;
  console.log('PASS: '+engine+' mobile emulation connected without a microphone, submitted text, completed a tool round trip and received a written reply.');
}catch(error){
  // Do not print raw provider errors, arguments, session IDs or credentials.
  console.error('FAIL: '+engine+' phase='+phase+' ('+(String(error?.message).match(/^provider_http_\d+$/)?.[0]||error?.name||'unknown')+').');
  process.exitCode=1;
}finally{
  if(!finalized){try{await page?.evaluate(()=>{const x=window.nizaSmoke;if(x?.channel.readyState==='open')x.channel.send(JSON.stringify({type:'session.close'}));});}catch{}}
  try{await page?.evaluate(()=>window.nizaSmoke?.peer.close());}catch{}
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
