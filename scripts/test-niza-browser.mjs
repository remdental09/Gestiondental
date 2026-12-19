// Desde la raíz, con esbuild y playwright-core instalados. Todo el tráfico se intercepta.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
const {outputFiles:[app]}=await build({stdin:{contents:`
  import Home from './app/page';
  import {createRoot} from 'react-dom/client';
  import {runLiveComputer} from './lib/live-computer';
  import {refFor} from './lib/live-refs';
  Object.assign(window,{runLiveComputer,refFor});
  createRoot(document.querySelector('#app')).render(<Home/>);`,loader:'tsx',resolveDir:process.cwd()},
  plugins:[{name:'wasm',setup(b){b.onResolve({filter:/wasm\?url$/},()=>({external:false,path:'test',namespace:'wasm'}));b.onLoad({filter:/.*/,namespace:'wasm'},()=>({contents:'export default ""'}))}}],
  write:false,bundle:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"',__BUILD_TIME__:'"2026-12-19T12:00:00Z"'}});
const css='dist/client/_next/static/css/';
const style=readFileSync(css+readdirSync(css).find(n=>n.endsWith('.css')),'utf8');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
for (const width of [390,1280]) {
 const p=await browser.newPage({viewport:{width,height:800}});
 await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
 await p.goto('http://localhost/');
 const bundle=await build({stdin:{contents:"import {runLiveComputer} from './lib/live-computer';import {refFor} from './lib/live-refs';Object.assign(window,{runLiveComputer,refFor})",resolveDir:process.cwd()},write:false,bundle:true});
 await p.addScriptTag({content:bundle.outputFiles[0].text});
 const result=await p.evaluate(async()=>{
  document.querySelector('main').innerHTML=['Ingreso','Corona'].map(title=>`<form aria-label="${title}"><label>Detalle<input required></label><select aria-label="Material"><option>Resina</option><option>Zirconio</option><option disabled>Oro</option></select><button>Guardar</button></form>`).join('');
  const writes=[];
  for(const f of document.forms)f.onsubmit=e=>{e.preventDefault();writes.push(f.ariaLabel)};
  const first=document.forms[0].querySelector('button'),second=document.forms[1];
  const context='Corona';
  const ambiguous=await runLiveComputer('click',{label:'Guardar'});
  const wrong=await runLiveComputer('click',{ref:refFor(first),context});
  const invalid=await runLiveComputer('click',{label:'Guardar',context});
  const typed=await runLiveComputer('type_text',{label:'Detalle',context,text:'Pieza 1.2'});
  const selected=await runLiveComputer('choose_option',{label:'Material',context,option:'Zirconio'});
  const disabled=await runLiveComputer('choose_option',{label:'Material',context,option:'Oro'});
  await runLiveComputer('click',{label:'Guardar',context});
  second.querySelector('input').oninput=e=>{e.target.value='rechazado'};
  const reverted=await runLiveComputer('type_text',{label:'Detalle',context,text:'Otro'});
  return {writes,values:[...document.querySelectorAll('select')].map(s=>s.value),done:[ambiguous,wrong,invalid,typed,selected,disabled,reverted].map(r=>r.done)};
 });
 assert.deepEqual(result,{writes:['Corona'],values:['Resina','Zirconio'],done:[false,false,false,true,true,false,false]});
 console.log('OK formularios',width);
 await p.close();
}
for(const [width,voice] of [[390,true],[390,false],[1280,true],[1280,false]]){
 const p=await browser.newPage({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,...(width<600?{userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36'}:{})});
 p.setDefaultTimeout(5000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,670))});
 let writes=0,emails=0,call,receipt,seq=0;
 const data={viewer:{registered:true,spaceRole:'titular',name:'Prueba',budgetCreationScope:'a'.repeat(64)},patients:[1,2].map(id=>({id,name:'Ficha de prueba '+id,phone:"",birthDate:"",status:"",allergies:"",history:"",reason:"",rut:'',email:'test@example.test'})),trash:[],notes:[],appointments:[],clinicalImages:[],periodontalExams:[],toothStatuses:[],payments:[],budgets:[]};
 await p.route('**/*',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  const body=r.postData()?.startsWith('{')?r.postDataJSON():{};
  const send=json=>route.fulfill({json});
  if(path==='/api/dental-numbering')return send({numbering:'chile'});
  if(path==='/api/anamnesis')return send({anamnesis:null});
  if(path==='/api/auditoria')return send({findings:[]});
  if(path==='/api/clinical'){
   if(body.action==='addBudget'){writes++;const budget={...body,id:19,status:'pendiente'};data.budgets=[budget];return send({budget})}
   return send(data)
  }
  if(path==='/api/niza/chat/history')return send({conversation:{id:'mock',updated_at:'2026-01-01',title:'Simulación'},rows:[],next:null});
  if(path==='/api/niza/chat'){
   if(call){const c=call;call=null;return send({output:[c]})}
   receipt=JSON.parse(body.input.at(-1).output);
   return send({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Recibo '+seq}]}]});
  }
  if(path==='/api/live/session')return send({sessionId:'simulada',sdp:'v=0',engines:{tools:['read_patient_anamnesis','open_budget_draft','edit_budget_draft','get_budget_draft','show_budget_draft','save_budget_draft','prepare_budget_email','send_budget_email'].map(name=>({name}))}});
  if(path==='/api/presupuesto/pdf')return route.fulfill({body:'PDF simulado',headers:{'X-Budget-Issued-At':new Date().toISOString(),'X-Budget-Digest':'a'.repeat(64)}});
  if(path==='/api/presupuesto/enviar'){
   if(r.method()==='POST'){emails++;return send({ok:true,to:'test@example.test'})}
   return send({preview:{to:'test@example.test',from:'sender@example.test'}});
  }
  return send({});
 });
 await p.goto('http://localhost/');
 await p.addStyleTag({content:style});
 await p.evaluate(()=>{
  window.RTCPeerConnection=class extends EventTarget{
   iceGatheringState='complete';addTrack(){return {}} close(){}
   createOffer(){return {sdp:'v=0'}}setLocalDescription(d){this.localDescription=d}
   createDataChannel(){const c=window.mock=new EventTarget();c.readyState='open';c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(m)}));c.send=s=>{
     const e=JSON.parse(s);
     if(e.type==='session.update')setTimeout(()=>c.emit({type:'session.updated',client_event_id:e.event_id}),50);
     if(e.item?.type==='function_call_output')window.receipt=JSON.parse(e.item.output);
    };return c}
   setRemoteDescription(){mock.dispatchEvent(new Event('open'));mock.emit({type:'session.started'});window.live=true}
  };
 });
 await p.addScriptTag({content:app.text});
 try{
 await p.getByText('Escribir a Niza',{exact:true}).first().waitFor();
 if(voice){await p.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').click();await p.waitForFunction(()=>window.live)}
 else await p.getByText('Escribir a Niza',{exact:true}).first().click();
 async function run(text,name,args={}){
  const item={type:'function_call',name,arguments:JSON.stringify({patientId:1,...args}),call_id:'test'+(++seq)};
  if(voice){
   await p.evaluate(({item,text})=>{window.receipt=null;mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'session.input_transcript.done',transcript:text});mock.emit({type:'response.event',event:{type:'response.output_item.done',item}})}, {item,text});
   await p.waitForFunction(()=>window.receipt);receipt=await p.evaluate(()=>window.receipt);
  }else{
   call=item;await p.locator('[data-testid="niza-chat"] textarea').fill(text);await p.getByTestId('niza-chat-send').click();
   await p.getByText('Recibo '+seq).waitFor();
  }
  await p.waitForTimeout(100);
  return receipt;
 }
 const history=await run('Consulta los antecedentes','read_patient_anamnesis');
 assert.equal(history.readOnly,true);assert.equal(history.patientId,1);
 assert.equal((await run('Prepara un presupuesto','open_budget_draft')).prepared,true);
 let d=await run('Continúa donde quedamos','get_budget_draft');
 const row={label:'Corona de zirconio',priceInput:'250 mil',toothInput:'12'};
 assert.equal((await run('Corona de zirconio en pieza 12 por 250 mil','edit_budget_draft',{revision:d.revision,operation:'add',row})).changed,true);
 assert.equal((await run('Completa los datos','show_budget_draft')).displayNotRequested,true);
 assert.equal(await p.locator('[role=dialog]').count(),0);
 assert.equal((await run('Otra ficha','get_budget_draft',{patientId:2})).ok,false);
 d=await run('Lee el borrador','get_budget_draft');
 assert.equal((await run('Cámbialo a 300 mil','edit_budget_draft',{operation:'update',index:0,row:{unitPrice:300000},revision:d.revision})).changed,true);
 d=await run('Revisa','get_budget_draft');
 assert.equal(d.items.length,1);assert.equal(d.items[0].amount,300000);assert.deepEqual(d.items[0].teeth,[24]);
 if(width===390){
  assert.equal((await run('Muéstrame el presupuesto','show_budget_draft')).shown,true);
  await p.locator('[role=dialog]').first().waitFor();
 }else{
  assert.equal((await run('Guárdalo','save_budget_draft',{revision:d.revision})).verified,true);
  await run('Guárdalo','save_budget_draft',{revision:d.revision});assert.equal(writes,1);
  const mail=await run('Envíalo por correo','prepare_budget_email',{budgetId:19});
  assert.equal(emails,0);assert.equal(mail.needsVoiceConfirmation,true);
  assert.equal((await run('Sí, envíalo','send_budget_email',{...mail.arguments,confirmationId:mail.confirmationId})).sent,true);assert.equal(emails,1);
 }
 assert.deepEqual(errors,[]);
 console.log('OK',width,voice?'voz':'chat',seq);
 }catch(e){console.error(width,voice,receipt,(await p.locator('body').innerText()).slice(-450));throw e}
 await p.close();
}
}finally{await browser.close()}
