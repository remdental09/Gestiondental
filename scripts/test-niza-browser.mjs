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
const {makeFinanceReport}=await import('../lib/finance-report.ts');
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
for(const [width,voice] of [[390,true],[390,false],[1280,true],[1280,false]]){
 if(process.env.NIZA_CASE && process.env.NIZA_CASE!==width+'-'+voice)continue;
 const p=await browser.newPage({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,...(width<600?{userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36'}:{})});
 p.setDefaultTimeout(12000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,670))});
 let dentalNumbering='chile',dictated='';
 let exams=0,writes=0,emails=0,call,receipt,seq=0;
 const data={viewer:{registered:true,spaceRole:width===390?(voice?'dentista':'admin'):'titular',name:'Prueba',budgetCreationScope:'a'.repeat(64)},patients:[1,2].map(id=>({id,name:'Ficha de prueba '+id,phone:"",birthDate:"",status:"",allergies:"",history:"",reason:"",rut:'',email:'test@example.test'})),trash:[],notes:[],appointments:[],clinicalImages:[],periodontalExams:{1:[{id:20,recordedAt:'2026-01-01T12:00:00.000Z',teeth:{36:{mobility:'I'}}}],2:[]},toothStatuses:{},payments:[],budgets:[]};
 await p.route('**/*',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  const body=r.postData()?.startsWith('{')?r.postDataJSON():{};
  const send=json=>route.fulfill({json});
  if(path==='/api/dental-numbering'){if(r.method()==='PUT')dentalNumbering=body.numbering;return send({numbering:dentalNumbering})}
  if(path==='/api/dictation/structure')dictated=JSON.stringify(body);
  if(path==='/api/anamnesis')return send({anamnesis:null});
  if(path==='/api/auditoria')return send({findings:[]});
  if(path==='/api/finanzas'){
   const query=new URL(r.url()).searchParams,from=query.get('from')||'2026-12-01',to=query.get('to')||'2026-12-31';
   const mock={budgets:[{id:1,patient_id:1,author_id:'profesional',author_name:'Prueba',status:'vigente',items:JSON.stringify([{label:'Control',amount:100000,doneOn:from}])}],patients:[{id:1,name:'Ficha de prueba 1'}],payments:[{id:1,patient_id:1,budget_id:1,amount:30000,method:'transferencia',paid_on:from}],movements:[],closures:[],events:[],adjustments:[]};
   return send(makeFinanceReport(mock,from,to,data.viewer.spaceRole==='dentista'?'profesional':undefined));
  }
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
  if(path==='/api/live/session')return send({sessionId:'simulada',sdp:'v=0',startupSeeded:true,engines:{tools:['get_finance_report','open_section','get_screen_state','consult_specialty_record','manage_periodontal_reading','manage_clinic_operations','get_dental_chart','save_periodontal_exam','open_patient_record','mark_teeth','structure_clinical_evolution','read_patient_anamnesis','open_budget_draft','edit_budget_draft','get_budget_draft','show_budget_draft','save_budget_draft','prepare_budget_email','send_budget_email'].map(name=>({name}))}});
  if(path==='/api/presupuesto/pdf')return route.fulfill({body:'PDF simulado',headers:{'X-Budget-Issued-At':new Date().toISOString(),'X-Budget-Digest':createHash('sha256').update('PDF simulado').digest('hex')}});
  if(path==='/api/presupuesto/enviar'){
   if(r.method()==='POST'){emails++;return send({ok:true,...body.confirmation,receiptId:randomUUID()})}
   return send({preview:{to:'test@example.test',from:'sender@example.test'}});
  }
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
     const e=JSON.parse(s);(window.sentEvents??=[]).push(e);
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
 if(process.env.NIZA_MODULES){
  const {SPEAKDENT_SECTIONS,SPEAKDENT_PATIENT_TABS}=await import('../lib/speakdent-map.ts');
  async function open(text,name,args){
   let result=await run(text,name,args);
   if(result.needsVoiceConfirmation)result=await run('Sí, '+text,name,{...args,confirmationId:result.confirmationId});
   return result;
  }
  for(const {id} of SPEAKDENT_SECTIONS){
   const result=await open('Abre la sección '+id,'open_section',{section:id});
   assert.equal(result.shown,true,id+' '+JSON.stringify(result));assert.equal(result.state.section,id);
   if(id==='Finanzas y Auditoría'){
    const panel=p.getByTestId('finance-panel');await panel.getByText('Producción realizada',{exact:true}).waitFor();
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Finanzas no debe desbordar el ancho');
   }
  }
  for(const {id,label} of SPEAKDENT_PATIENT_TABS){
   const result=await open('Abre la ficha de prueba 1 en '+label,'open_patient_record',{tab:id});
   assert.equal(result.shown,true,id+' '+JSON.stringify(result));assert.equal(result.state.patientId,1);assert.equal(result.state.tab,label);
  }
  assert.deepEqual(errors,[]);
  console.log('OK módulos',data.viewer.spaceRole,width,voice?'voz':'chat');
  await p.close();continue;
 }
 // NIZA_NUMERACION=1: la misma frase con cada nomenclatura de Configuración, y al cambiarla con Niza abierta.
 if(process.env.NIZA_NUMERACION){
  const check=async(tooth,label)=>{
   let opened=await run('Muéstrame en pantalla la ficha de prueba 1 en la pieza 14','open_patient_record',{tab:'odontograma',tooth:'14'});
   if(opened.needsVoiceConfirmation)opened=await run('Sí','open_patient_record',{tab:'odontograma',tooth:'14',confirmationId:opened.confirmationId});
   assert.equal(opened.shown,true,JSON.stringify(opened));
   await p.waitForFunction(value=>[...document.querySelectorAll('[data-live-tooth]')].some(e=>e.getAttribute('data-live-tooth')===value),String(tooth));
   const marks=await run('Pieza 14 corona','mark_teeth',{fullName:'Ficha de prueba 1',changes:[{tooth:'14',status:'Corona'}]});
   assert.ok(marks.question?.includes(label),JSON.stringify(marks));
  };
  await check(26,'14 (FDI 2.6)');
  let changed=await run('Cambia la nomenclatura a FDI','manage_clinic_operations',{patientId:undefined,action:'execute',operation:'numbering_update',fields:{numbering:'fdi'}});
  if(changed.confirmationId)changed=await run('Sí','manage_clinic_operations',{patientId:undefined,action:'apply',reviewId:changed.reviewId,confirmationId:changed.confirmationId});
  assert.equal(changed.numbering,'fdi',JSON.stringify(changed));assert.equal(dentalNumbering,'fdi');
  if(voice)await p.waitForFunction(()=>window.sentEvents.some(e=>e.event_id==='speakdent_numbering'&&e.content.includes('eligió FDI')));
  await check(14,'1.4 (Chile 5)');
  await run('Abre la ficha de prueba 1 en evoluciones','open_patient_record',{tab:'evoluciones'});
  await run('Evoluciona: resina oclusal en la pieza 14. Listo','structure_clinical_evolution',{fullName:'Ficha de prueba 1',transcript:'Se realiza resina oclusal en la pieza 14.'}).catch(e=>{if(!dictated)throw e});
  assert.match(dictated,/pieza 1\.4/);
  assert.deepEqual(errors,[]);
  console.log('OK nomenclatura',width,voice?'voz':'chat');
  await p.close();continue;
 }
 const finances=await run('Consulta el informe financiero de diciembre','get_finance_report',{from:'2026-12-01',to:'2026-12-31',section:'debtors'});
 assert.equal(finances.done,true,JSON.stringify(finances));assert.equal(finances.summary.totalOwed,70000);assert.equal(finances.summary.collected,30000);
 const consult=await run('Consulta periodoncia de la segunda ficha','consult_specialty_record',{patientId:2,specialty:'periodoncia'});
 assert.equal(consult.patientId,2,JSON.stringify(consult));assert.equal(consult.exam,null);
 // Equivalencia operativa: la misma consulta por ID funciona desde Pacientes (antes solo desde Inicio) sin cambiar de pantalla.
 {
 let agenda=await run('Abre la sección Pacientes','open_section',{section:'Pacientes'});
 if(agenda.needsVoiceConfirmation)agenda=await run('Sí, abre la sección Pacientes','open_section',{section:'Pacientes',confirmationId:agenda.confirmationId});
 assert.equal(agenda.state?.section,'Pacientes',JSON.stringify(agenda));
 const fromAgenda=await run('Consulta periodoncia de la segunda ficha','consult_specialty_record',{patientId:2,specialty:'periodoncia'});
 assert.equal(fromAgenda.patientId,2,'desde Pacientes '+JSON.stringify(fromAgenda));
 const still=await run('¿Dónde estamos?','get_screen_state');
 assert.equal(still.section,'Pacientes',JSON.stringify(still));assert.equal(still.patientId,undefined);
 let home=await run('Abre la sección Inicio','open_section',{section:'Inicio'});
 if(home.needsVoiceConfirmation)home=await run('Sí, abre la sección Inicio','open_section',{section:'Inicio',confirmationId:home.confirmationId});
 assert.equal(home.state?.section,'Inicio',JSON.stringify(home));
 }
 const reading={examId:20,toothFDI:36};
 const query=await run('Consulta movilidad','manage_periodontal_reading',{...reading,operation:'list'});
 assert.equal(query.exams?.[0].reading.mobility,'I',JSON.stringify(query));
 const change={...reading,operation:'update',reading:{mobility:'II'}};
 const ask=await run('Corrige la movilidad a dos','manage_periodontal_reading',change);
 assert.ok(ask.question?.includes('Ficha de prueba 1'),JSON.stringify(ask));
 assert.equal(data.periodontalExams[1][0].teeth[36].mobility,'I');
 const corrected=await run('Sí, confirmo','manage_periodontal_reading',{...change,confirmationId:ask.confirmationId});
 assert.equal(corrected.verified,true,JSON.stringify(corrected));
 assert.equal(data.periodontalExams[1][0].teeth[36].mobility,'II');
 assert.equal(await p.locator('[role=dialog]').count(),0);
 const exam={fullName:'Ficha de prueba 1',teeth:{},epb:{1:'2'}};
 await run('Abre la ficha de prueba 1 en periodontograma','open_patient_record',{tab:'periodontograma'});
 const wrongPatient=await run('Guarda el examen','save_periodontal_exam',{...exam,patientId:2});
 assert.notEqual(wrongPatient.saved,true);
 const review=await run('Guarda el examen periodontal de la ficha 1','save_periodontal_exam',exam);
 assert.equal(review.needsVoiceConfirmation,true,JSON.stringify(review));assert.equal(exams,0);
 const saved=await run('Sí, confirmo','save_periodontal_exam',{...exam,confirmationId:review.confirmationId});
 assert.equal(saved.verified,true,JSON.stringify(saved));assert.equal(saved.examId,41);assert.equal(exams,1);
 const capabilities=await run('Qué puedes hacer en configuración','manage_clinic_operations',{action:'capabilities',screen:'Configuración'});
 assert.ok(capabilities.operations.includes('numbering_update'));
 if(voice){
  assert.equal((await run('Consulta clínica','select_engine',{engine:'clinico'})).loaded,true);
  const perio=await run('Qué puedes hacer en periodontograma','manage_clinic_operations',{action:'capabilities',screen:'periodontograma'});
  assert.ok(perio.availability.some(t=>t.name==='get_dental_chart'&&t.loaded));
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
  assert.equal((await run('Guárdalo','save_budget_draft',{})).verified,true);
  await run('Guárdalo','save_budget_draft',{});assert.equal(writes,1);
  const mail=await run('Envíalo por correo','prepare_budget_email',{budgetId:19});
  assert.equal(emails,0);assert.equal(mail.needsVoiceConfirmation,true);
  assert.equal((await run('Sí, envíalo','send_budget_email',{...mail.arguments,confirmationId:mail.confirmationId})).sent,true);assert.equal(emails,1);
 }
 assert.deepEqual(errors,[]);
 console.log('OK',width,voice?'voz':'chat',seq);
 }catch(e){console.error(width,voice,receipt,(await p.locator('body').innerText()).slice(-450));throw e}
 await p.close();
}
}finally{await browser.close();await draftMf.dispose()}
