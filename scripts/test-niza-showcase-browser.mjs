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
for(const [width,voice] of [[1366,true]]){
 if(process.env.NIZA_CASE && process.env.NIZA_CASE!==width+'-'+voice)continue;
 const p=await browser.newPage({viewport:{width,height:768},deviceScaleFactor:process.env.SHOTS?2:1,isMobile:width<600,hasTouch:width<600,...(width<600?{userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36'}:{})});
 p.setDefaultTimeout(12000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,670))});
 let exams=0,writes=0,emails=0,call,receipt,seq=0;
 const data={viewer:{registered:true,spaceRole:width===390?(voice?'dentista':'admin'):'titular',name:'Prueba',budgetCreationScope:'a'.repeat(64)},patients:[1,2].map(id=>({id,name:'Ficha de prueba '+id,phone:"",birthDate:"",status:"",allergies:"",history:"",reason:"",rut:'',email:'test@example.test'})),trash:[],notes:[],appointments:[],clinicalImages:[],periodontalExams:{1:[{id:20,recordedAt:'2026-01-01T12:00:00.000Z',teeth:{36:{mobility:'I'}}}],2:[]},toothStatuses:{},payments:[],budgets:[]};
 const taskSaves=[];let reading=null,readFails=false;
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
  const chart=()=>data.toothStatuses[1]??={teeth:{},surfaces:{},history:[]};
  if(path==='/api/live/action'&&body.name==='list_patient_evolutions'){await reading;if(readFails)return route.fulfill({status:500,json:{error:'simulado'}});return send({evolutions:data.notes.filter(n=>n.clinicalDate===body.args.fromDate).map(({id,title,clinicalDate})=>({id,title,clinicalDate})),nextCursor:null})}
  if(path==='/api/live/action'&&body.name==='get_dental_chart')return send(chart());
  if(path==='/api/clinical'&&body.action==='readQuickEvolution'){
    if(readFails)return route.fulfill({status:500,json:{error:'simulado'}});
    const note=data.notes.find(n=>n.requestId===body.requestId&&n.patientId===body.patientId);
    return send({note,events:chart().history.filter(e=>e.sourceEvolutionId===note?.id)});
  }
  if(path==='/api/clinical'&&body.action==='addNote'){const note={requestId:body.requestId,id:data.notes.length+50,patientId:body.patientId,title:body.title,body:body.body,clinicalDate:body.clinicalDate,date:body.clinicalDate,status:'vigente',recordedAt:new Date().toISOString(),createdAt:new Date().toISOString()};data.notes.unshift(note);taskSaves.push('nota');return send({ok:true,note})}
  if(path==='/api/clinical'&&body.action==='setToothSurface'){const c=chart();c.surfaces[body.tooth]={...c.surfaces[body.tooth],[body.surface]:body.finding};c.history.push({id:body.sourceActionId,recordedAt:new Date().toISOString(),source:"evolution",tooth:body.tooth,eventType:"surface",surface:body.surface,clinicalDate:body.clinicalDate,sourceEvolutionId:body.sourceEvolutionId,sourceActionId:body.sourceActionId,title:body.historyTitle,after:{surfaces:c.surfaces[body.tooth]}});taskSaves.push(body.tooth+body.surface);return send({ok:true,odontogram:c})}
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
  if(path==='/api/live/session')return send({sessionId:'simulada',sdp:'v=0',startupSeeded:true,engines:{tools:['complete_task','stop_ui_actions','close_window','press_button','look_at_screen','choose_option','resolve_clinical_context','make_budget','click','fill_form','open_section','get_screen_state','consult_specialty_record','manage_periodontal_reading','manage_clinic_operations','get_dental_chart','save_periodontal_exam','open_patient_record','read_patient_anamnesis','open_budget_draft','edit_budget_draft','get_budget_draft','show_budget_draft','save_budget_draft','prepare_budget_email','send_budget_email'].map(name=>({name}))}});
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
 // Lo que Niza va haciendo queda a la vista en el computador (22-dic-2026, pedido de Luis).
 const shot=name=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+'/'+name+'.png'}):undefined;
 const where=()=>p.evaluate(()=>({tab:document.querySelector('[role=tab][data-state=active]')?.textContent?.trim()??'',steps:[...document.querySelectorAll('[data-testid=niza-steps] li')].map(li=>li.dataset.state+' '+li.innerText.replace(/\s+/g,' '))}));
 await run('Abre la sección Pacientes','open_section',{section:'Pacientes'});
 const idle=await p.evaluate(()=>document.querySelectorAll('.niza-pointer').length);
 assert.equal(idle,0,'sin pulsar nada no hay puntero');
 // 1) Presupuesto por voz desde otra pantalla: se abre la ficha en Presupuestos y se ve el borrador con sus filas.
 const t0=Date.now();
 const made=await run('Hazle un presupuesto a la ficha de prueba 1 con corona de zirconio en la 3.6 por 250 mil y una limpieza','make_budget',{target:'nuevo',items:[{treatment:'Corona de zirconio',tooth:'3.6',price:'250 mil'},{treatment:'Limpieza dental',price:'40 mil'}]});
 console.log('make_budget',Date.now()-t0,'ms',JSON.stringify(made).slice(0,500));
 assert.equal(made.ok,true,JSON.stringify(made));
 await p.getByTestId('budget-open-drafts').waitFor({timeout:6000});
 await p.waitForTimeout(700);
 let seen=await where();console.log(seen);
 assert.equal(seen.tab,'Presupuestos');assert.ok(seen.steps.some(x=>/Armar presupuesto/.test(x)),JSON.stringify(seen));
 await shot('1-presupuesto');
 // 2) Guardarlo: el plan guardado aparece en la misma pestaña.
 const saved=await run('Guárdalo','save_budget_draft',{});
 assert.equal(saved.verified,true,JSON.stringify(saved));
 await p.waitForTimeout(900);await shot('2-guardado');
 // 3) Un clic: el puntero de Niza llega al botón y lo enmarca antes de pulsar.
 // Primero, el profesional toma el control mientras el puntero viaja: no se pulsa.
 await emit('Abre editar datos','click',{label:'Editar datos'});
 await p.locator('.niza-ring').first().waitFor({timeout:3000});await p.mouse.click(5,5);
 await p.waitForFunction(()=>window.receipt);await p.waitForTimeout(400);
 assert.equal((await p.evaluate(()=>window.receipt)).pressed,false);
 assert.equal(await p.getByText('Editar datos del paciente',{exact:true}).count(),0,'detenida, no abre la ventana');
 await p.waitForTimeout(2000);
 const clicking=emit('Abre editar datos','click',{label:'Editar datos'});
 await p.locator('.niza-ring').first().waitFor({timeout:3000});await shot('3-puntero');
 await clicking;await p.waitForFunction(()=>window.receipt);
 await p.waitForTimeout(400);
 assert.equal(await p.locator('.niza-ring:not([hidden])').count(),0,'el recuadro del botón no flota sobre la ventana que abrió');
 // 4) Llenar un formulario: las cajas escritas quedan enmarcadas.
 const filled=await run('El celular es 9 8765 4321 y la comuna es Ñuñoa','fill_form',{form:'editar_datos',fields:[{label:'celular',text:'9 8765 4321'},{label:'comuna',text:'Ñuñoa'}]});
 console.log('fill_form',JSON.stringify(filled).slice(0,400));
 assert.ok(filled.written?.length>=2,JSON.stringify(filled));
 assert.ok(await p.locator('.niza-ring:not([hidden])').count()>=2,'las cajas quedan enmarcadas');
 await shot('4-formulario');
 // 5) Con el formulario abierto y sin guardar, preparar otra cosa no mueve la pantalla.
 const other=await run('Hazle un presupuesto a la ficha 2 con una limpieza','make_budget',{patientId:2,target:'nuevo',items:[{treatment:'Limpieza dental',price:'40 mil'}]});
 assert.equal(other.ok,true,JSON.stringify(other));
 await p.waitForTimeout(500);
 assert.equal((await run('¿Dónde estamos?','get_screen_state')).patientId,1,'el formulario abierto se conserva');
 seen=await where();console.log(seen);
 // 5b) Odontograma en un computador de menos de 1536 px: elegir una pieza no bloquea la página y el doble clic la abre en grande.
 await p.keyboard.press('Escape');await p.keyboard.press('Escape');await p.waitForTimeout(400);
 await run('Muéstrame el odontograma de la ficha 1','open_patient_record',{tab:'odontograma'});await p.waitForTimeout(600);
 await run('Elige la pieza 3.4','click',{label:'Seleccionar pieza FDI 3.4'});
 assert.deepEqual(await p.evaluate(()=>[document.body.style.overflow,document.querySelectorAll('[role=dialog]').length]),['',0]);
 const large=await run('Haz doble clic en la 3.6','click',{label:'Seleccionar pieza FDI 3.6',double:true,expect:'odontograma editable'});
 assert.equal(large.verified,true,JSON.stringify(large).slice(0,600));await p.waitForTimeout(700);await shot('5-pieza-en-grande');
 // 5c) Ventanas, paneles y desplegables como lugar de trabajo; la pieza elegida se conserva (22-dic-2026, segunda lista de Luis).
 const screen=()=>run('¿Dónde estamos?','get_screen_state');
 assert.match((await screen()).dialog,/FDI 3\.6/);assert.deepEqual((await screen()).tooth,{fdi:'3.6',chile:'30'});
 let list=await run('Abre estado general','click',{label:'Estado general'});
 assert.ok(list.options.includes('Corona'),JSON.stringify(list).slice(0,600));await p.waitForTimeout(200);await shot('6-desplegable-en-ventana');
 assert.equal((await screen()).panel,'Estado general');
 const all=await run('Cierra todo','close_window',{all:true});
 assert.equal(all.closed,true,JSON.stringify(all));assert.equal((await screen()).dialog,undefined);
 // Otra pieza, de un cuadrante que no se veía; y con la ventana de una pieza abierta, la siguiente.
 assert.equal((await run('Elige la 2.5','click',{label:'pieza 2.5'})).done,true);assert.equal((await screen()).tooth.fdi,'2.5');
 await run('Ábrela en grande','click',{label:'pieza 2.5',double:true});
 assert.equal((await run('Ahora la 1.4','press_button',{label:'la pieza 1.4'})).done,true);assert.deepEqual([(await screen()).tooth.fdi,(await screen()).dialog],['1.4',undefined]);
 const same=await run('Márcala','resolve_clinical_context',{intent:'misma_pieza'});assert.equal(same.fdi,'1.4',JSON.stringify(same));
 const crown=await run('Ponle corona','choose_option',{label:'Estado general',option:'Corona'});
 assert.equal(crown.done,true);assert.match(crown.message,/todavía NO está guardado/);assert.ok(crown.state.form.buttons.includes('Confirmar y guardar'),JSON.stringify(crown.state));
 await run('Cierra','close_window');
 // La referencia que dejó de existir se reencuentra en la misma pantalla, y en otra no.
 const ref=(await run('Mira','look_at_screen',{query:'pieza FDI 1.4'})).view.find(line=>/^e\d+ botón/.test(line)).split(' ')[0];
 await run('Evoluciones','click',{label:'Evoluciones'});
 const lost=await run('Esa','click',{ref});assert.equal(lost.done,false);assert.ok(lost.view.length>5,'trae la pantalla de ahora');
 await run('Odontograma','click',{label:'Odontograma'});assert.equal((await screen()).tooth.fdi,'1.4','la pieza se conserva al cambiar de pestaña');
 assert.equal((await run('Esa','click',{ref})).done,true);
 for(const label of ['Sin alertas','Acceso rápido: abrir módulos','Documentación']){
  const opened=await run('Abre '+label,'click',{label});assert.equal(opened.done,true,label);
  if(label!=='Documentación')assert.ok(opened.state.panel&&opened.view[1].startsWith('Encima está abierto'),JSON.stringify(opened).slice(0,500));
  const shut=await run('Ciérrala','close_window');assert.equal(shut.closed,true,label+' '+JSON.stringify(shut));assert.equal((await screen()).panel,undefined);
 }
 // 6) El puntero no recibe clics ni aparece en lo que Niza lee de la pantalla.
 assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('.niza-showcase')).pointerEvents),'none');
 assert.deepEqual(errors,[]);
 // Una orden de varios pasos (22-dic-2026): observa, hace un paso, vuelve a observar, pregunta solo lo que falta y espera el «sí».
 for(let i=0;i<4;i++){const open=await run('Ciérralo todo','close_window',{all:true});if(open.confirmationId)await run('Sí','close_window',{all:true,confirmationId:open.confirmationId});else break}
 await run('Abre el odontograma de la ficha 1','open_patient_record',{patientId:1,tab:'odontograma'});
 await run('La pieza 2.5','click',{label:'pieza 2.5'});
 let task=await run('Agrega una resina compuesta','complete_task',{prestacion:'una resina compuesta'});
 assert.deepEqual([task.nextQuestion,task.missing],['¿En qué caras?',['caras']]);assert.equal(taskSaves.length,0);
 await shot('tarea-pregunta-caras');
 task=await run('Mesial y oclusal','complete_task',{caras:'mesial y oclusal'});
 assert.match(task.question,/2\.5: obturación en Mesial, Oclusal \(Resina compuesta\)/);assert.equal(taskSaves.length,0);
 const old=task.confirmationId;
 // Un «sí» con otros datos no guarda: vuelve a leer lo que cambió.
 task=await run('No, solo oclusal','complete_task',{caras:'oclusal',confirmationId:old});
 assert.match(task.question,/obturación en Oclusal \(Resina/);assert.equal(taskSaves.length,0);
 await shot('tarea-espera-autorizacion');
 task=await run('Sí','complete_task',{caras:'oclusal',confirmationId:task.confirmationId});
 assert.deepEqual([task.saved,task.verified,taskSaves.join()],[true,true,'nota,25O']);
 // «Detente» mientras relee la ficha antes de guardar: no se guarda.
 const second={prestacion:'una resina compuesta',pieza:'2.6',caras:'oclusal'};
 task=await run('Una resina oclusal en la 2.6','complete_task',second);assert.equal(task.needsVoiceConfirmation,true,JSON.stringify(task));
 let release;reading=new Promise(resolve=>{release=resolve});
 await emit('Sí','complete_task',{...second,confirmationId:task.confirmationId});await p.waitForTimeout(400);
 
 // Con la ventana de revisión abierta, «Detener» se ve, recibe el toque y no cierra la ventana.
 await p.getByTestId('niza-stop').waitFor({timeout:3000});await shot('detener-sobre-la-ventana');
 await p.getByTestId('niza-stop').click({timeout:3000});await p.waitForTimeout(300);
 assert.equal(await p.getByTestId('niza-stop').count(),0);assert.equal(await p.getByTestId('clinical-review').count(),1,'la ventana sigue abierta');
 release();reading=null;
 await p.waitForTimeout(1500);assert.equal(taskSaves.join(),'nota,25O');
 // Si la ficha no se puede releer, no afirma que guardó.
 task=await run('Sigue con la 2.6','complete_task',second);assert.equal(task.needsVoiceConfirmation,true,JSON.stringify(task));
 readFails=true;task=await run('Sí','complete_task',{...second,confirmationId:task.confirmationId});readFails=false;
 assert.deepEqual([task.done,task.saved,task.uncertain],[false,undefined,true],JSON.stringify(task));assert.equal(taskSaves.join(),'nota,25O,nota,26O');
 // La corona viene con zirconio puesto de fábrica: no se da por dicho.
 task=await run('Ponle una corona a la 1.4','complete_task',{prestacion:'una corona',pieza:'1.4'});
 assert.deepEqual(task.missing,['material']);
 task=await run('De cerámica','complete_task',{prestacion:'una corona',pieza:'1.4',material:'cerámica'});
 assert.match(task.nextQuestion,/no calza/);
 const shut=await run('Ciérrala','close_window',{all:true});if(shut.confirmationId)await run('Sí','close_window',{all:true,confirmationId:shut.confirmationId});
 // Secuencia en cualquier pantalla: se detiene antes de guardar y donde algo no resulta.
 task=await run('Edita la comuna y guarda','complete_task',{pasos:[{accion:'pulsar',en:'Editar datos'},{accion:'escribir',en:'Comuna',valor:'Ñuñoa'},{accion:'pulsar',en:'Guardar'}]});
 assert.equal(task.needsVoiceConfirmation,true);assert.deepEqual(task.pendingSteps,['pulsar «Guardar»']);
 assert.equal(task.completedSteps,2);assert.equal(task.totalSteps,3);
 console.log('OK mostrar',width);
 }catch(e){console.error(width,voice,receipt,(await p.locator('body').innerText()).slice(-450));throw e}
 await p.close();
}
}finally{await browser.close();await draftMf.dispose()}
