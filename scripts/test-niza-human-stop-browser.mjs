// Desde la raíz, con esbuild y playwright-core instalados. Todo el tráfico se intercepta.
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
// Motor real de borradores de presupuesto sobre D1 local (Miniflare): el navegador conversa con él como en producción.
const {runDraftOperation}=await import('../lib/budget-draft-service.ts');
const {normalizeBudgetItems,withBudgetItemIds}=await import('../lib/budget-plans.ts');
const {Miniflare}=createRequire(require.resolve('wrangler'))('miniflare');
const draftMf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("x")}}',compatibilityDate:'2026-05-01',d1Databases:{DB:'niza-browser-'+randomUUID()}});
const draftDb=await draftMf.getD1Database('DB');
await draftDb.batch(readFileSync(new URL('../drizzle/0079_budget_drafts.sql',import.meta.url),'utf8').replace(/^--(?!>).*$/gm,'').split('--> statement-breakpoint').map(x=>x.trim()).filter(Boolean).map(x=>draftDb.prepare(x)));
const {outputFiles:[app]}=await build({stdin:{contents:`
  import Home from './app/page';
  import {createRoot} from 'react-dom/client';
  import {runLiveComputer} from './lib/live-computer';
  import {refFor} from './lib/live-refs';
  Object.assign(window,{runLiveComputer,refFor});
  createRoot(document.querySelector('#app')).render(<Home/>);`,loader:'tsx',resolveDir:process.cwd()},
  plugins:[{name:'wasm',setup(b){b.onResolve({filter:/wasm\?url$/},()=>({external:false,path:'test',namespace:'wasm'}));b.onLoad({filter:/.*/,namespace:'wasm'},()=>({contents:'export default ""'}))}}],
  write:false,bundle:true,jsx:'automatic',define:{'process.env':'{}','process.env.NODE_ENV':'"production"',__BUILD_TIME__:'"2026-12-19T12:00:00Z"'}});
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
for(const [width,voice] of [[1280,true]]){
 if(process.env.NIZA_CASE && process.env.NIZA_CASE!==width+'-'+voice)continue;
 const p=await browser.newPage({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,...(width<600?{userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36'}:{})});
 p.setDefaultTimeout(12000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,670))});
 let exams=0,writes=0,emails=0,call,receipt,seq=0;
 const data={viewer:{registered:true,spaceRole:width===390?(voice?'dentista':'admin'):'titular',name:'Prueba',budgetCreationScope:'a'.repeat(64)},patients:[1,2].map(id=>({id,name:'Ficha de prueba '+id,phone:"",birthDate:"",status:"",allergies:"",history:"",reason:"",rut:'',email:'test@example.test'})),trash:[],notes:[],appointments:[],clinicalImages:[],periodontalExams:{1:[{id:20,recordedAt:'2026-01-01T12:00:00.000Z',teeth:{36:{mobility:'I'}}}],2:[]},toothStatuses:{},payments:[],budgets:[]};
 await p.route('**/*',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  const body=r.postData()?.startsWith('{')?r.postDataJSON():{};
  const send=json=>route.fulfill({json});
  if(path==='/api/dental-numbering')return send({numbering:'chile'});
  if(path==='/api/anamnesis')return send({anamnesis:null});
  if(path==='/api/auditoria')return send({findings:[]});
  if(path==='/api/live/action'&&body.name==='save_periodontal_exam'){
   assert.equal(body.approved,true);
   assert.equal(body.args.patientId,1);
   exams++;
   return send({saved:true,verified:true,patient:{id:1},examId:41,recordedAt:new Date().toISOString(),compact:true});
  }
  if(path==='/api/clinical'){
   if(body.action==='updatePerioToothReading'){
    assert.equal(body.examId,20);assert.equal(body.patientId,1);
    data.periodontalExams[1][0].teeth[36]=body.reading;
    return send({ok:true});
   }
   if(body.action==='addBudget'){writes++;const budget={...body,id:19,status:'pendiente'};data.budgets=[budget];return send({budget})}
   return send(data)
  }
  if(path==='/api/presupuesto/borradores'){
   const {op,...rest}=body;
   return send(await runDraftOperation(op,rest,{db:draftDb,owner:{space:'espacio-'+width+'-'+voice,user:'dentista'},
    patient:async id=>data.patients.find(x=>x.id===id)??null,budgetSource:async()=>null,hasPayments:async()=>false,
    readBudget:async id=>{const b=data.budgets.find(x=>x.id===id);return b?{id:b.id,patientId:b.patientId,title:b.title,items:b.items,parentBudgetId:null}:null},
    persist:async input=>{
     if(input.action!=='addBudget')return {status:400,body:{error:'no simulado'}};
     const prior=data.budgets.find(b=>b.creationRequestId===input.creationRequestId);
     if(prior)return {status:200,body:{budget:{id:prior.id,patientId:prior.patientId},replayed:true}};
     writes++;const budget={...input,items:withBudgetItemIds(normalizeBudgetItems(input.items,true)),id:19,status:'pendiente'};data.budgets=[budget];
     return {status:201,body:{budget:{id:19,patientId:input.patientId}}};
    }}));
  }
  if(path==='/api/niza/chat/history')return send({conversation:{id:'mock',updated_at:'2026-01-01',title:'Simulación'},rows:[],next:null});
  if(path==='/api/niza/chat'){
   if(call){const c=call;call=null;return send({output:[c]})}
   receipt=JSON.parse(body.input.at(-1).output);
   return send({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Recibo '+seq}]}]});
  }
  if(path==='/api/live/session')return send({sessionId:'simulada',sdp:'v=0',startupSeeded:true,engines:{tools:['stop_ui_actions','open_section','get_screen_state','consult_specialty_record','manage_periodontal_reading','manage_clinic_operations','get_dental_chart','save_periodontal_exam','open_patient_record','read_patient_anamnesis','open_budget_draft','edit_budget_draft','get_budget_draft','show_budget_draft','save_budget_draft','prepare_budget_email','send_budget_email'].map(name=>({name}))}});
  if(path==='/api/presupuesto/pdf')return route.fulfill({body:'PDF simulado',headers:{'X-Budget-Issued-At':new Date().toISOString(),'X-Budget-Digest':createHash('sha256').update('PDF simulado').digest('hex')}});
  if(path==='/api/presupuesto/enviar'){
   if(r.method()==='POST'){emails++;return send({ok:true,...body.confirmation,receiptId:randomUUID()})}
   return send({preview:{to:'test@example.test',from:'sender@example.test'}});
  }
  if(path==='/api/live/usage')return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
  if(path==='/api/mejora')return send({clinicians:[],overall:[],dictados:0,casos:0});
  if(process.env.NIZA_MODULES) return route.fulfill({status:404,json:{error:'Sin datos simulados'}});
  return send({});
 });
 await p.goto('http://localhost/');
 await p.addStyleTag({content:style});
 await p.evaluate(()=>{
  window.RTCPeerConnection=class extends EventTarget{
   iceGatheringState='complete';addTransceiver(){return {sender:{track:null,async replaceTrack(track){this.track=track}}}} close(){}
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
 await p.locator('[data-testid="niza-desktop-expand"]:visible, [data-testid="niza-launcher"]:visible, [data-testid="niza-phone-hands-free"]:visible').first().waitFor();
 if(await p.getByTestId('niza-desktop-expand').isVisible())await p.getByTestId('niza-desktop-expand').click();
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
 async function emit(text,name,args={}){
  const item={type:'function_call',name,arguments:JSON.stringify({patientId:1,...args}),call_id:'hs'+(++seq)};
  await p.evaluate(({item,text})=>{window.receipt=null;mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'session.input_transcript.done',transcript:text});mock.emit({type:'response.event',event:{type:'response.output_item.done',item}})},{item,text});
 }
 await run('Abre la ficha de prueba 1 en periodontograma','open_patient_record',{tab:'periodontograma'});
 const exam={fullName:'Ficha de prueba 1',teeth:{},epb:{1:'2'}};
 const stopBtn=p.getByTestId('niza-stop');
 await stopBtn.waitFor({state:'detached',timeout:4000}); // sin trabajo no hay botón Detener
 // Un clic del profesional con Niza quieta no cambia nada.
 await p.mouse.click(5,5);await p.waitForTimeout(400);
 assert.equal(await p.getByText('Niza se detuvo').count(),0);
 const review=await run('Guarda el examen periodontal de la ficha 1','save_periodontal_exam',exam);
 let release;const gate=new Promise(r=>release=r);
 await p.route('**/api/live/action',async route=>{await gate;await route.fulfill({json:{saved:true,verified:true,patient:{id:1},examId:41,recordedAt:new Date().toISOString(),compact:true}})});
 // 1) Botón Detener mientras Niza guarda.
 await emit('Sí, confirmo','save_periodontal_exam',{...exam,confirmationId:review.confirmationId});
 await stopBtn.waitFor({timeout:5000});
 await stopBtn.click();
 await p.getByText('Niza se detuvo').first().waitFor({timeout:3000});
 assert.equal(await stopBtn.count(),0,'tras detener el botón desaparece');
 release();await p.waitForTimeout(300);
 // 2) Esc dos veces.
 let release2;const gate2=new Promise(r=>release2=r);
 await p.unroute('**/api/live/action');
 await p.route('**/api/live/action',async route=>{await gate2;await route.fulfill({json:{saved:true,verified:true,patient:{id:1},examId:41,recordedAt:new Date().toISOString(),compact:true}})});
 const review2=await run('Guarda de nuevo el examen','save_periodontal_exam',exam);
 await emit('Sí, confirmo','save_periodontal_exam',{...exam,confirmationId:review2.confirmationId});
 await stopBtn.waitFor({timeout:5000});
 await p.keyboard.press('Escape');
 assert.equal(await p.getByText('Niza se detuvo').count(),0,'una sola Esc no detiene');
 await p.keyboard.press('Escape');
 await p.getByText('Niza se detuvo').first().waitFor({timeout:3000});
 release2();await p.waitForTimeout(300);
 // 3) El mouse del profesional pausa lo que Niza hace.
 let release3;const gate3=new Promise(r=>release3=r);
 await p.unroute('**/api/live/action');
 await p.route('**/api/live/action',async route=>{await gate3;await route.fulfill({json:{saved:true,verified:true,patient:{id:1},examId:41,recordedAt:new Date().toISOString(),compact:true}})});
 const review3=await run('Guarda otra vez el examen','save_periodontal_exam',exam);
 await emit('Sí, confirmo','save_periodontal_exam',{...exam,confirmationId:review3.confirmationId});
 await stopBtn.waitFor({timeout:5000});
 await p.mouse.click(5,300);
 await p.getByText('Niza se detuvo').first().waitFor({timeout:3000});
 release3();await p.waitForTimeout(300);
 // 3b) Detenida, nada que escriba corre sin orden; una orden nueva que llega solo por trozos (sin transcripción final) la reanuda.
 const callOnly=async(name,args={})=>{
  const item={type:'function_call',name,arguments:JSON.stringify({patientId:1,...args}),call_id:'solo'+(++seq)};
  await p.evaluate(item=>{window.receipt=null;mock.emit({type:'response.event',event:{type:'response.output_item.done',item}})},item);
  await p.waitForFunction(()=>window.receipt);return p.evaluate(()=>window.receipt);
 };
 assert.equal((await callOnly('open_budget_draft',{newDraft:true})).stopped,true,'sin orden nueva sigue detenida');
 // «Niza, …» puede terminar en «detente»: la llamada espera la frase completa y no corre.
 await p.waitForTimeout(1700);
 await p.evaluate(()=>{mock.emit({type:'session.input_transcript.delta',delta:'Niza, '});mock.emit({type:'response.event',event:{type:'response.created',response:{id:'eco'}}});setTimeout(()=>mock.emit({type:'session.input_transcript.delta',delta:'detente'}),400)});
 assert.equal((await callOnly('open_budget_draft',{newDraft:true})).stopped,true,'otro detente no reanuda');
 await p.waitForTimeout(1700);
 await p.evaluate(()=>{for(const delta of ['Ahora ','abre un ','presupuesto nuevo'])mock.emit({type:'session.input_transcript.delta',delta})});
 await p.evaluate(()=>mock.emit({type:'response.event',event:{type:'response.created',response:{id:'nueva'}}}));
 const resumed=await callOnly('open_budget_draft',{newDraft:true});
 assert.notEqual(resumed.stopped,true,'la orden por trozos reanuda: '+JSON.stringify(resumed));
 assert.equal(await p.getByText('Niza se detuvo').count(),0,'el aviso se retira');
 // La pantalla no lee nombres de funciones al detenerse.
 const halted=await callOnly('stop_ui_actions');
 assert.equal(halted.stopped,true,JSON.stringify(halted));
 await p.getByText('Me detuve.').first().waitFor({timeout:3000});
 assert.match(await p.getByTestId('gpt-live-navigation').innerText(),/^Me detuve\.[^_]*Lo preparado quedó tal cual\.$/);
 await p.screenshot({path:'/tmp/niza-detenida-'+width+'.png'});
 // 4) Si el profesional cambia la pantalla a mano, Niza lo sabe en su siguiente resultado; si Niza navega, no hay aviso.
 await p.unroute('**/api/live/action');
 await p.waitForTimeout(3200);
 await p.getByRole('button',{name:'Pacientes'}).first().click();
 await p.waitForTimeout(600);
 const hand=await run('¿Dónde estamos?','get_screen_state');
 assert.match(hand.handChange||'',/cambió la pantalla a mano/,JSON.stringify(hand));
 const again=await run('¿Dónde estamos?','get_screen_state');
 assert.equal(again.handChange,undefined,'el aviso llega una sola vez');
 const nav=await run('Abre Inicio','open_section',{section:'Inicio'});
 await p.waitForTimeout(600);
 const after=await run('¿Dónde estamos?','get_screen_state');
 assert.equal(nav.handChange,undefined);assert.equal(after.handChange,undefined,'lo que navega Niza no es un cambio a mano');
 assert.deepEqual(errors,[]);
 console.log('OK detener',width);
 }catch(e){console.error(width,voice,receipt,(await p.locator('body').innerText()).slice(-450));throw e}
 await p.close();
}
}finally{await browser.close();await draftMf.dispose()}
