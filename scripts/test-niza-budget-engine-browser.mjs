// Prueba de extremo a extremo del motor de presupuestos de Niza en Chromium (SIMULADA: GPT-Live y la API se imitan).
// La app real (app/page.tsx + panel de Niza + diálogo del PDF) corre en el navegador; el motor de borradores real
// (lib/budget-draft-service.ts) corre sobre D1 local (Miniflare) con la migración 0078. Datos 100 % ficticios.
// Uso: npm run build (para el CSS) y luego node --experimental-strip-types scripts/test-niza-budget-engine-browser.mjs
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {ClinicalMonitor} from '../lib/niza-operation-client.ts';
import {learningReport} from '../lib/niza-learning.ts';
import {parseBatch} from '../lib/niza-operation-input.ts';
import {readFilters} from '../lib/niza-operation-report.ts';
import {readImpact} from '../app/niza-impact-db.ts';
import {recordOperations,operationReport,flowHistory} from '../app/niza-operations-db.ts';
import {runTask} from '../app/niza-task-server.ts';
import {runDraftOperation} from '../lib/budget-draft-service.ts';
import {PRESTACIONES,prestacionLabel} from '../lib/prestaciones-catalog.ts';
import {effectiveTariffUnit} from '../lib/arancel-smart.ts';
import {normalizeBudgetItems,withBudgetItemIds,budgetVersionData} from '../lib/budget-plans.ts';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright-core'))}catch{({chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright'))}
const req=(name,...via)=>{try{return require(name)}catch{for(const v of via){try{return createRequire(require.resolve(v))(name)}catch{}}throw new Error('Falta '+name)}};
const {build}=req('esbuild','vite','wrangler');
const {Miniflare}=createRequire(require.resolve('wrangler'))('miniflare');
const {outputFiles:[app]}=await build({stdin:{contents:`
  import Home from './app/page';
  import {NizaOperationCenter} from './components/niza-operation-center';
  window.showCenter=()=>{const panel=document.body.appendChild(document.createElement('dialog'));panel.showModal();createRoot(panel).render(<NizaOperationCenter/>);};
  import {createRoot} from 'react-dom/client';
  createRoot(document.querySelector('#app')).render(<Home/>);`,loader:'tsx',resolveDir:process.cwd()},
  plugins:[{name:'wasm',setup(b){b.onResolve({filter:/wasm\?url$/},()=>({external:false,path:'test',namespace:'wasm'}));b.onLoad({filter:/.*/,namespace:'wasm'},()=>({contents:'export default ""'}))}}],
  write:false,bundle:true,jsx:'automatic',define:{'process.env':'{}','process.env.NODE_ENV':'"production"',__BUILD_TIME__:'"2026-12-19T12:00:00Z"'}});
const css='dist/client/_next/static/css/';
const style=readFileSync(css+readdirSync(css).find(n=>n.endsWith('.css')),'utf8');
// PDF real (una página), para que la vista previa lo dibuje como en producción.
const pdfDoc=await PDFDocument.create();const pg=pdfDoc.addPage([595,842]);pg.drawText('Presupuesto ficticio de prueba',{x:60,y:760,size:18,font:await pdfDoc.embedFont(StandardFonts.Helvetica)});
const pdfBytes=Buffer.from(await pdfDoc.save());const pdfDigest=createHash('sha256').update(pdfBytes).digest('hex');

// D1 local compartida por todas las páginas: así se prueba continuidad entre canales, recargas y sesiones nuevas.
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("x")}}',compatibilityDate:'2026-05-01',d1Databases:{DB:'e2e-'+randomUUID()}});
const db=await mf.getD1Database('DB');
const sql=readFileSync(new URL('../drizzle/0079_budget_drafts.sql',import.meta.url),'utf8').replace(/^--(?!>).*$/gm,'');
await db.batch(sql.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
const operations=readFileSync(new URL('../drizzle/0083_niza_operations.sql',import.meta.url),'utf8');
await db.batch(operations.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
const taskSchema=readFileSync(new URL('../drizzle/0090_niza_tasks.sql',import.meta.url),'utf8');
await db.batch(taskSchema.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
const store={budgets:[],nextId:3270,writes:0,emails:0,prints:0,lostOnce:false};
const patients=[1,2].map(id=>({id,name:'Ficha de prueba '+id,phone:'',birthDate:'',status:'',allergies:'',history:'',reason:'',rut:'',email:'paciente'+id+'@example.test'}));
const tariffs=PRESTACIONES.map(p=>({key:'catalog:'+p.code,label:prestacionLabel(p.name),original:p.name,group:p.group,price:p.code==='5003001'?40000:null,unit:effectiveTariffUnit(p.name),favorite:false}));
let diagnostics=true;
const draftCtx=()=>({tariffs:async()=>tariffs,db,owner:{space:diagnostics?'diagnostico-prueba':'clinica-prueba',user:'dentista-prueba'},
  patient:async id=>patients.find(p=>p.id===id)??null,
  budgetSource:async(patientId,id)=>{const b=store.budgets.find(x=>x.id===id&&x.patientId===patientId);return b?{id:b.id,patientId,title:b.title,items:b.items,parentBudgetId:null,version:budgetVersionData(b),editable:true}:null},
  hasPayments:async()=>false,
  readBudget:async id=>{const b=store.budgets.find(x=>x.id===id);return b?{id:b.id,patientId:b.patientId,title:b.title,items:b.items,parentBudgetId:null}:null},
  persist:async input=>{
   if(input.action==='resolveBudgetCreation'){const b=store.budgets.find(x=>x.creationRequestId===input.creationRequestId);return {status:200,body:b?{creationStatus:'committed',budget:{id:b.id,patientId:b.patientId}}:{creationStatus:'missing'}}}
   if(input.action==='addBudget'){
    const prior=store.budgets.find(x=>x.creationRequestId===input.creationRequestId);
    if(prior)return {status:200,body:{budget:{id:prior.id,patientId:prior.patientId},replayed:true}};
    store.writes++;const items=withBudgetItemIds(normalizeBudgetItems(input.items,true));
    const b={id:store.nextId++,patientId:input.patientId,title:input.title,items,status:'Borrador',creationRequestId:input.creationRequestId,isAlternative:false,parentBudgetId:null,editable:true,createdAt:new Date().toISOString()};
    store.budgets.push(b);
    if(store.loseNext){store.loseNext=false;throw new Error('conexión perdida tras guardar');}
    return {status:201,body:{budget:{id:b.id,patientId:b.patientId}}};
   }
   return {status:400,body:{error:'acción no simulada'}};
  }});

const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/opt/pw-browsers/chromium',args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const results=[];
async function session({width,voice,label,profile}){
 const p=await browser.newPage({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,...(width<600?{userAgent:profile==='iPhone'?'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1':'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36'}:{})});
 p.setDefaultTimeout(15000);
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,600))});
 let call,receipt,seq=0;
 const data=()=>({viewer:{registered:true,spaceRole:'titular',name:'Prueba',budgetCreationScope:'a'.repeat(64)},patients,trash:[],notes:[],appointments:[],clinicalImages:[],periodontalExams:{1:[],2:[]},toothStatuses:{},payments:[],budgets:store.budgets.map(({creationRequestId:_c,...b})=>b)});
 await p.route('**/*',async route=>{
  const r=route.request(),url=new URL(r.url()),path=url.pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  const body=r.postData()?.startsWith('{')?r.postDataJSON():{};
  const send=(json,status=200)=>route.fulfill({json,status});
  if(url.host==='127.0.0.1:18763'){ // SpeakDent Print local, simulado
   if(path==='/printers')return send({ok:true,printers:[{name:'Impresora ficticia',default:true}]});
   store.prints++;return send({ok:true,state:'submitted',jobId:'job-1',printer:'Impresora ficticia'});
  }
  if(path==='/api/live/operations'){
   if(r.method()==='POST'){
    const batch=await parseBatch(new Request(url,{method:'POST',headers:{origin:url.origin,'content-type':'application/json'},body:r.postData()}));
    if(!batch)return send({recorded:false},400);
    const receipts=await recordOperations(db,batch);
    return send({recorded:true,receipts});
   }
   if(url.searchParams.has('learning')){
    const report=await operationReport(db,readFilters(new URLSearchParams()),Date.now());
    return send(learningReport(report.recent));
   }
   const flow=url.searchParams.get('flow');
   if(flow)return send(await flowHistory(db,flow));
   // Como en GET /api/live/operations, impact selecciona el informe y no es un filtro.
   const params=new URLSearchParams(url.searchParams);
   const impact=params.get('impact')==='1';
   if(impact)params.delete('impact');
   const filter=readFilters(params);
   if(!filter)return send({error:"Filtro inválido."},400);
   return send(impact?await readImpact(db,filter):await operationReport(db,filter,Date.now()));
  }
  if(path==='/api/presupuesto/borradores'){
   if(store.offline)return route.abort('internetdisconnected');
   const {op,...rest}=body;
   if(profile&&op==="compose"){
    const task=await runTask(new Request(url,{method:"POST",headers:{"content-type":"application/json",origin:url.origin,
      "x-niza-task":r.headers()["x-niza-task"]??""},body:r.postData()}),{
       db,scope:{actor:"dentista-prueba",space:"diagnostico-prueba",role:"titular"},
       run:async()=>Response.json(await runDraftOperation(op,rest,draftCtx()))
      });
    return route.fulfill({status:task.status,headers:Object.fromEntries(task.headers),body:await task.text()});
   }
   return send(await runDraftOperation(op,rest,draftCtx()));
  }
  if(path==='/api/dental-numbering')return send({numbering:'chile'});
  if(path==='/api/anamnesis')return send({anamnesis:null});
  if(path==='/api/auditoria')return send({findings:[]});
  if(path==='/api/mejora')return send({clinicians:[],overall:[],dictados:0,casos:0});
  if(path==='/api/clinical')return send(data());
  if(path==='/api/presupuesto/formato')return send({error:'sin diseño propio: usa el formato base'},404);
  if(path==='/api/presupuesto/pdf')return route.fulfill({body:pdfBytes,contentType:'application/pdf',headers:{'X-Budget-Issued-At':new Date().toISOString(),'X-Budget-Digest':pdfDigest}});
  if(path==='/api/presupuesto/enviar'){
   if(body?.op==='prepare')return send({prepared:true,sent:false,patientId:body.patientId,budgetId:body.budgetId,mode:body.mode,
    proof:{issuedAt:new Date().toISOString(),digest:pdfDigest},preview:{to:'paciente1@example.test',from:'clinica@example.test'}});
   if(r.method()==='POST'){store.emails++;return send({ok:true,...body.confirmation,receiptId:randomUUID()})}
   return send({preview:{to:'paciente1@example.test',from:'clinica@example.test'}});
  }
  if(path==='/api/niza/chat/history')return send({conversation:{id:'mock',updated_at:'2026-01-01',title:'Simulación'},rows:[],next:null});
  if(path==='/api/niza/chat'&&body.input?.at(-1)?.role==='user'&&!call)
    return send({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Listo, guardé el presupuesto.'}]}]});
  if(path==='/api/niza/chat'){if(call){const c=call;call=null;return send({output:[c]})}receipt=JSON.parse(body.input.at(-1).output);return send({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Recibo '+seq}]}]})}
  if(path==='/api/live/session')return send({sessionId:'simulada',sdp:'v=0',startupSeeded:true});
  return send({});
 });
 await p.goto('http://localhost/');
 await p.addStyleTag({content:style});
 await p.evaluate(()=>{
  try{sessionStorage.setItem('gd-print-session-key','b'.repeat(64))}catch{}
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
 await p.locator('[data-testid="niza-desktop-expand"]:visible, [data-testid="niza-launcher"]:visible, [data-testid="niza-phone-hands-free"]:visible').first().waitFor();
 if(await p.getByTestId('niza-desktop-expand').isVisible())await p.getByTestId('niza-desktop-expand').click();
 await p.getByText('Escribir a Niza',{exact:true}).first().waitFor();
 if(voice){await p.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();await p.waitForFunction(()=>window.live)}
 else await p.getByText('Escribir a Niza',{exact:true}).first().click();
 async function run(text,name,args={},options={}){
  const item={type:'function_call',name,arguments:JSON.stringify(args),call_id:'t'+(++seq)};
  if(voice&&options.fragments){
   await p.evaluate(({item,events})=>{
    window.receipt=null;
    for(const event of events)mock.emit(event);
    mock.emit({type:'response.event',event:{type:'response.output_item.done',item}});
   },{item,events:options.fragments});
   await p.waitForFunction(()=>window.receipt,null,{timeout:30000});receipt=await p.evaluate(()=>window.receipt);
  }else if(voice&&options.noTranscript){
   // La transcripción de la orden nunca llega (solo speech_started y la llamada).
   await p.evaluate(({item})=>{window.receipt=null;mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'response.event',event:{type:'response.output_item.done',item}})},{item});
   await p.waitForFunction(()=>window.receipt,null,{timeout:30000});receipt=await p.evaluate(()=>window.receipt);
  }else if(voice&&options.noiseAfterOrder){
   // Ruido o eco tras la orden, sin ninguna transcripción: la orden ya dicha sigue vigente (se resuelve por tiempo).
   await p.evaluate(({item,text})=>{window.receipt=null;mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'session.input_transcript.done',transcript:text});mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'input_audio_buffer.speech_stopped'});mock.emit({type:'response.event',event:{type:'response.output_item.done',item}})},{item,text});
   await p.waitForFunction(()=>window.receipt,null,{timeout:30000});receipt=await p.evaluate(()=>window.receipt);
  }else if(voice){
   await p.evaluate(({item,text,delay,partial})=>{window.receipt=null;mock.emit({type:'input_audio_buffer.speech_started',item_id:'voice-'+item.call_id});if(partial)mock.emit({type:'session.input_transcript.delta',delta:partial});if(delay){mock.emit({type:'response.event',event:{type:'response.output_item.done',item}});setTimeout(()=>mock.emit({type:'session.input_transcript.done',transcript:text,item_id:'voice-'+item.call_id}),delay)}else{mock.emit({type:'session.input_transcript.done',transcript:text,item_id:'voice-'+item.call_id});mock.emit({type:'response.event',event:{type:'response.output_item.done',item}})}},{item,text,delay:options.transcriptDelay??0,partial:options.partial});
   await p.waitForFunction(()=>window.receipt,null,{timeout:30000});receipt=await p.evaluate(()=>window.receipt);
  }else{
   call=item;await p.locator('[data-testid="niza-chat"] textarea').fill(text);await p.getByTestId('niza-chat-send').click();
   await p.getByText('Recibo '+seq).waitFor({timeout:30000});
  }
  await p.waitForTimeout(80);
  return receipt;
 }
 const close=async()=>{assert.deepEqual(errors,[]);await p.close()};
 return {p,run,close,label};
}
const ok=(name,detail='')=>{results.push(name);console.log('OK',name,detail)};
const resina={label:'Resina compuesta',toothInput:'FDI 4.6',surfaces:['oclusal','mesial'],priceInput:'$85.000'};
try{
 if(process.argv.includes("--edit-plan")){
  const partial=text=>({fragments:[{type:"input_audio_buffer.speech_started"},
   {type:"session.input_transcript.delta",delta:text},{type:"input_audio_buffer.speech_stopped"}]});
  for(const [i,profile] of ["PC","Android","iPhone"].entries()){
   let s=await session({profile,width:profile==="PC"?1280:390,voice:true});
   const patientId=1, first={treatment:"Exodoncia simple",where:"2."+(5+i)};
   const single={treatment:"Control",where:"1."+(5+i)};
   const started=await s.run("","make_budget",{patientId:2,target:"nuevo",items:[single]},
     partial("Prepara un control y ponle un valor de noventa mil"));
   assert.ok(started.draftId,JSON.stringify(started));
   const source={patientId:2,draftId:started.draftId,revision:started.revision};
   const carried=profile==="Android"
    ?await s.run("","edit_budget_draft",{...source,operation:"update",index:0,row:{unitPrice:90000}},partial("Por favor"))
    :await s.run("","make_budget",{...source,target:"en_curso",items:[{...single,price:"90 mil"}]},partial("Por favor"));
   assert.ok(carried.priceVerified&&!carried.saved,JSON.stringify(carried));
   const onlyRow=await runDraftOperation("get",source,draftCtx());
   assert.equal(onlyRow.items.length,1);assert.equal(onlyRow.items[0].amount,90000);
   await s.close();
   s=await session({profile,width:profile==="PC"?1280:390,voice:true});
   const prepared=await s.run("Prepara un plan de prueba con exodoncia simple y control","make_budget",
    {patientId,target:"nuevo",title:"Plan "+profile,items:[first,{treatment:"Control"}]});
   assert.ok(prepared.draftId,JSON.stringify(prepared));
   const target={patientId,draftId:prepared.draftId};
   const shown=await s.run("Muéstrame el borrador","show_budget_draft",target);
   assert.ok(shown.visualVerified,JSON.stringify(shown));
   const view=await s.run("Mira el plan completo","look_at_screen",{});
   assert.equal(view.budgetEditor?.rows.length,2,JSON.stringify(view.budgetEditor));
   assert.equal(view.budgetEditor.draftId,target.draftId);
   assert.equal(view.budgetEditor.revision,prepared.revision);
   const batch={...target,revision:prepared.revision,operation:"batch",title:"Plan revisado",changes:[
    {index:0,row:{priceInput:"90 mil",phase:"Fase 2"}},{index:1,row:{unitPrice:35000,quantity:2}}]};
   const swapped=await s.run("Exodoncia simple a noventa mil y control a treinta y cinco mil","edit_budget_draft",{
    ...target,revision:prepared.revision,operation:"batch",changes:[{index:0,row:{unitPrice:35000}},{index:1,row:{unitPrice:90000}}]});
   assert.equal(swapped.changed,false,JSON.stringify(swapped));
   assert.equal((await runDraftOperation("get",target,draftCtx())).revision,prepared.revision);
   const result=await s.run("Corrige el título a plan revisado, exodoncia a noventa mil en fase dos y dos controles a treinta y cinco mil",
     "edit_budget_draft",batch);
   assert.ok(result.priceVerified&&result.batchVerified&&result.changed&&!result.saved,JSON.stringify(result));
   assert.doesNotMatch(JSON.stringify(result),/90000|35000/);
   const read=()=>runDraftOperation("get",target,draftCtx());
   const proof=await read();
   assert.equal(proof.title,"Plan revisado");
   assert.equal(proof.items.length,2);
   assert.equal(proof.items[0].amount,90000);
   assert.equal(proof.items[1].amount,70000);
   assert.equal(proof.items[0].phase,"Fase 2");
   assert.equal(Number(proof.revision),Number(prepared.revision)+1);
   const state=await s.run("Revisa cómo quedó","get_screen_state",{});
   assert.equal(state.budgetEditor?.revision,proof.revision,JSON.stringify(state.budgetEditor));
   assert.equal(state.budgetEditor.rows[1].quantity,2);
   const status=await s.run("","edit_budget_draft",{...target,revision:proof.revision,operation:"update",index:1,row:{unitPrice:65000}},partial("Sí, ¿ya está listo? ¿Algún problema?"));
   assert.equal(status.statusOnly,true,JSON.stringify(status));
   assert.equal((await read()).revision,proof.revision);
   for(const name of ["save_budget_draft","get_budget_draft","make_budget"]){
     const only=await s.run("Sí, ¿cómo va el presupuesto?",name,{...target,revision:proof.revision});
     assert.ok(only.statusOnly&&!only.saved,JSON.stringify(only));
     assert.equal((await read()).revision,proof.revision);
   }
   const rejected=await s.run("No, espera","edit_budget_draft",{...target,revision:proof.revision,operation:"batch",
    changes:[{index:0,row:{phase:"Fase 3"}}]});
   assert.ok(!rejected.changed&&!rejected.batchVerified);
   assert.equal((await read()).revision,proof.revision);
   const bad=await s.run("Cambia las etapas","edit_budget_draft",{...batch,revision:proof.revision,changes:[
    {index:0,row:{phase:"Fase 3"}},{index:4,row:{phase:"Fase 4"}}]});
   assert.equal(bad.ok,false);assert.equal((await read()).revision,proof.revision);
   const priced=await s.run("","make_budget",{...target,revision:proof.revision,target:"en_curso",items:[{treatment:"Exodoncia simple",price:"95 mil"}]},
    partial("Edita el precio de exodoncia simple a noventa y cinco mil"));
   assert.equal(priced.priceVerified,true,JSON.stringify(priced));
   const after=await read();
   assert.equal(after.items.length,2);assert.equal(after.items[0].amount,95000);
   assert.equal(after.items[1].amount,70000);
   assert.equal(store.writes+store.emails,0);
   if(process.env.DRAFT_SCREENSHOT)await s.p.screenshot({path:process.env.DRAFT_SCREENSHOT+"-"+profile+".png"});
   await s.close();
   ok(profile+" · visión, edición conjunta, relectura, estado y corrección sin duplicar");
  }
 }else if(process.argv.includes("--draft-view")){
  // Mismo borrador, voces simuladas y ninguna orden de guardar o enviar.
  const seed=await session({width:1280,voice:true,profile:"PC"});
  const prepared=await seed.run("Prepara un presupuesto con exodoncia simple en la 2.7 a 65000 pesos","make_budget",
    {patientId:1,target:"nuevo",items:[{treatment:"Exodoncia simple",where:"2.7",price:"65000"}]});
  assert.ok(prepared.draftId,JSON.stringify(prepared));
  await seed.close();
  const target={patientId:1,draftId:prepared.draftId};
  const original=await runDraftOperation("get",target,draftCtx());
  const partial=text=>({fragments:[
   {type:"input_audio_buffer.speech_started"},
   {type:"session.input_transcript.delta",delta:text},
   {type:"input_audio_buffer.speech_stopped"}
  ]});
  for(const {profile,fromList} of [{profile:"PC",fromList:true},{profile:"PC"},{profile:"Android"},{profile:"iPhone"}]){
   const s=await session({profile,width:profile==="PC"?1280:390,voice:true});
   const editor=s.p.locator("[data-niza-budget-editor]:visible");
   const verify=async result=>{
    assert.ok(result.shown&&result.visualVerified&&result.draftId===target.draftId,JSON.stringify(result));
    assert.equal(result.patientId,target.patientId);
    assert.equal(result.operationPhase,"observed");
    assert.notEqual(result.needsVoiceConfirmation,true);
    assert.equal(await editor.count(),1);
    assert.equal(await editor.getAttribute("data-niza-budget-bound-id"),target.draftId);
   };
   await s.run("Muéstrame la ficha de prueba 1","open_patient_record",{patientId:1,tab:"presupuestos"});
   if(fromList){
    // La lista visible basta aunque el modelo no haya leído ni pase el ID.
    const row=s.p.locator("[data-niza-budget-draft-id]");
    await row.waitFor();
    assert.equal(await row.getAttribute("data-niza-budget-draft-id"),target.draftId);
   }else{
    const draft=await s.run("Lee el borrador de la ficha 1","get_budget_draft",{patientId:1});
    assert.equal(draft.draftId,target.draftId,JSON.stringify(draft));
   }
   assert.equal(await editor.count(),0);
   const first=await s.run("","show_budget_draft",fromList?{}:target,partial("El borrador"));
   if(profile==="PC"){
    await verify(first);
   }else{
    assert.notEqual(first.shown,true,JSON.stringify(first));
    assert.equal(await editor.count(),0,"El teléfono espera una petición explícita");
    await verify(await s.run("Muéstrame el borrador","show_budget_draft",target));
   }
   const key=await editor.getAttribute("data-niza-budget-editor");
   const title=editor.getByPlaceholder("Plan de tratamiento",{exact:true});
   const previousTitle=await title.inputValue();
   await title.fill("Cambio local de prueba");
   // Reproducir un editor abierto pero fuera de vista sin desmontarlo y sin
   // simular el resultado de la verificación. Pausamos la animación real.
   assert.ok(await editor.evaluate(el=>{
    const opening=el.getAnimations().find(a=>a.animationName==="genie-open");
    if(!opening)return false;
    el.style.setProperty("--genie-dx","180vw");
    opening.pause();opening.currentTime=0;
    return el.getBoundingClientRect().left>innerWidth;
   }));
   const retry=await s.run("","show_budget_draft",target,partial("No lo veo aún"));
   await verify(retry);
   assert.equal(retry.editorRescued,true,JSON.stringify(retry));
   assert.equal(await editor.getAttribute("data-niza-budget-editor"),key,"Sin crear otro editor");
   assert.equal(await title.inputValue(),"Cambio local de prueba");
   for(const conflict of [{...target,patientId:2},{...target,draftId:randomUUID()}]){
    const rejected=await s.run("No lo veo aún","show_budget_draft",conflict);
    assert.notEqual(rejected.shown,true,JSON.stringify(rejected));
    assert.equal(await editor.getAttribute("data-niza-budget-bound-id"),target.draftId);
   }
   const label=fromList?"PC-lista":profile;
   if(process.env.DRAFT_SCREENSHOT)await s.p.screenshot({path:process.env.DRAFT_SCREENSHOT+"-"+label+".png"});
   // Dejar el editor intacto antes del cierre manual, que sincroniza cambios.
   await title.fill(previousTitle);
   await s.p.keyboard.press("Escape");await editor.waitFor({state:"hidden"});
   for(const [text,args] of [
    ["No lo abras",target],
    ["Solo dime el total del borrador",target],
    ["Abre el borrador",{...target,save:true}]
   ]){
    const blocked=await s.run(text,"show_budget_draft",args);
    assert.notEqual(blocked.shown,true,JSON.stringify(blocked));
    assert.equal(await editor.count(),0);
   }
   const restored=await runDraftOperation("get",target,draftCtx());
   assert.equal(restored.revision,original.revision);
   assert.deepEqual(restored.items,original.items);
   assert.equal(store.writes,0);assert.equal(store.emails,0);
   await s.close();ok("Apertura por identidad, recuperación visual y negativa · "+label);
  }
 }else if(process.argv.includes("--combined-order")){
  for(const profile of ["PC","Android","iPhone"]){
   const s=await session({profile,width:profile==="PC"?1280:390,voice:true});
   await s.run("Abre la ficha de prueba 1","open_patient_record",{patientId:1,tab:"evoluciones"});
   const start=store.writes,prior=store.emails;
   const prepared=await s.run("Prepara un presupuesto con exodoncia simple para la 2.7 a 65000 pesos","make_budget",{patientId:1,target:"nuevo",items:[{treatment:"Exodoncia simple",where:"2.7",price:"65000"}]});
   assert.ok(prepared.draftId,JSON.stringify(prepared));
   const shown=await s.run("Muéstramelo, que no lo veo","show_budget_draft",{draftId:prepared.draftId});
   assert.ok(shown.shown&&shown.visualVerified&&shown.draftId===prepared.draftId,JSON.stringify(shown));
   assert.equal(shown.operationPhase,"observed");
   const saved=await s.run("Exacto, ahí sí. Bien, perfecto, guárdalo y envíalo","save_budget_draft",{patientId:1,draftId:prepared.draftId});
   assert.ok(saved.verified&&saved.saved&&saved.mailReview?.needsVoiceConfirmation,JSON.stringify(saved));
   assert.equal(store.writes,start+1);
   assert.equal(store.emails,prior);
   const {confirmationId}=saved.mailReview;
   assert.equal(saved.operationPhase,"awaiting_confirmation");
   assert.ok(saved.mailReview.question.includes(String(saved.budgetId)));
   assert.equal(saved.nextQuestion,saved.mailReview.question);
   const target=profile==="Android"?{...saved.mailReview.arguments,confirmationId}:{confirmationId};
   const delivered=await s.run("Sí.","send_budget_email",target);
   assert.ok(delivered.sent&&delivered.receiptVerified,JSON.stringify(delivered));
   assert.equal(store.emails,prior+1);
   await s.run("Sí","send_budget_email",{confirmationId});
   assert.equal(store.emails,prior+1);
   assert.equal(store.writes,start+1);
   await s.close();ok("Orden compuesta, sí y repetición sin duplicados "+profile);
  }
 }else if(process.argv.includes("--control-only")){
  for(const profile of ["iPhone","Android","PC"]){
   const s=await session({profile,width:profile==="PC"?1280:390,voice:true});
   const writes=store.writes;
   const before=await db.prepare("SELECT count(*) n FROM niza_operations WHERE tool='make_budget' AND points LIKE '%route_server%'").first('n');
   const made=await s.run("","make_budget",{patientId:1,target:"nuevo",save:true,items:[{treatment:"Exodoncia simple",where:"2.7",price:"65 mil"}]},
     {fragments:[{type:"session.input_transcript.delta",delta:"Prepara un presupuesto de exodoncia"}]});
   assert.equal(made.priceProposed,true,JSON.stringify(made));
   assert.equal(store.writes,writes);
   assert.doesNotMatch(JSON.stringify(made),/65 mil|65000|65[.]000/);
   const accepted=await s.run("Sí","make_budget",{...made.arguments,confirmationId:made.confirmationId});
   assert.equal(accepted.verified,true,JSON.stringify(accepted));
   assert.equal(store.writes,writes+1);
   assert.equal(store.budgets.at(-1).items.length,1);assert.equal(store.budgets.at(-1).items[0].amount,65000);
   const again=await s.run("Sí","make_budget",{...made.arguments,confirmationId:made.confirmationId});
   assert.notEqual(again.saved,true,JSON.stringify(again));assert.equal(store.writes,writes+1);
   const changed=await s.run("No, espera, mejor noventa mil","make_budget",{patientId:1,target:"nuevo",save:true,items:[{treatment:"Exodoncia simple",where:"2.7",price:"65 mil"}]});
   assert.notEqual(changed.saved,true);assert.equal(store.writes,writes+1);
   const orders=await db.prepare("SELECT count(*) n FROM niza_tasks WHERE phase='verified'").first('n');
   assert.equal(orders,writes+1);
   for(let i=0;i<50;i++){
    const now=await db.prepare("SELECT count(*) n FROM niza_operations WHERE tool='make_budget' AND points LIKE '%route_server%'").first('n');
    if(now>=before+2)break;
    if(i===49)assert.fail("Faltan las dos rutas del servidor en el Centro");
    await s.p.waitForTimeout(100);
   }
   if(process.env.CENTER_SCREENSHOT){
    await s.p.evaluate(()=>window.showCenter());
    const center=s.p.getByTestId("niza-operation-center");
    await center.getByRole("button",{name:"Presupuestos",exact:true}).click();
    const operation=center.locator(".nd-row").filter({hasText:"Servidor · respuesta al dispositivo"}).first();
    await operation.waitFor();
    assert.ok(await center.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await operation.screenshot({path:process.env.CENTER_SCREENSHOT+"-"+profile+".png"});
   }
   await s.close();ok("Propuesta, aceptación, repetición y negativa · "+profile);
  }
 }else{
 if(!process.argv.includes("--recovery-only")){
 // La respuesta de Niza y el Centro deben coincidir, incluso después de releer D1.
 for(const [width,voice] of [[1280,false],[390,true]]){
  const s=await session({width,voice});
  const patientId=voice?2:1;
  const d=await s.run('Prepara un presupuesto para la ficha de prueba '+patientId,'open_budget_draft',{patientId,newDraft:true});
  assert.ok(d.draftId,JSON.stringify(d));
  const failed=await s.run('Guárdalo','save_budget_draft',{draftId:d.draftId});
  const reason='Prestación 1: falta el nombre de la prestación.';
  assert.equal(failed.message,reason);
  assert.equal(failed.nizaDiagnostic?.reason,reason);
  assert.equal(failed.nizaDiagnostic.registration,"verified");
  await s.p.getByTestId("niza-registration").filter({hasText:"Registrado en el Centro"}).first().waitFor({state:"attached"});
  assert.equal(store.writes,0);
  const mode=voice?"mode IN ('screen','hands')":"mode='text'";
  for(let n=0;n<50;n++){
   const row=await db.prepare("SELECT points FROM niza_operations WHERE tool='save_budget_draft' AND result='failed' AND "+mode).first();
   if(row){assert.doesNotMatch(row.points,/Ficha de prueba|example[.]test/);break;}
   if(n===49)assert.fail('No se recibió el rechazo en D1');
   await s.p.waitForTimeout(100);
  }
  // Respuesta de éxito ficticia sin ninguna llamada. Solo se inyectan eventos del transporte.
  const order='Guarda el presupuesto de PRUEBA_RESERVADA';
  if(voice){
   await s.p.evaluate(text=>{
    mock.emit({type:'input_audio_buffer.speech_started'});
    mock.emit({type:'session.input_transcript.done',transcript:text});
    mock.emit({type:'session.output_transcript.done',transcript:'Listo, guardé el presupuesto.'});
    mock.emit({type:'input_audio_buffer.speech_started'});
    mock.emit({type:'session.input_transcript.done',transcript:'Gracias'});
   },order);
  }else{
   await s.p.locator('[data-testid="niza-chat"] textarea').fill(order);
   await s.p.getByTestId('niza-chat-send').click();
   await s.p.waitForFunction(()=>document.querySelector('[data-testid=niza-chat]')?.innerText.includes('Falta comprobar el guardado del presupuesto.'));
  }
  for(let n=0;n<60;n++){
   const row=await db.prepare("SELECT points FROM niza_operations WHERE tool='intent_review' AND result='unsupported_claim' AND "+mode).first();
   if(row){assert.match(row.points,/want_save_budget/);assert.doesNotMatch(row.points,/PRUEBA_RESERVADA|guardé|first_call/);break}
   if(n===59)assert.fail('Falta la alerta por éxito sin ejecución en '+mode);
   await s.p.waitForTimeout(100);
  }
  assert.equal(store.writes,0);
  if(voice){
   // Dos recorridos independientes con la misma omisión, sin enviar órdenes clínicas.
   for(let i=0;i<2;i++){
    const events=[],monitor=new ClinicalMonitor(e=>events.push({...e,build:Date.parse('2026-12-19T12:00:00Z'),platform:'android'}));
    monitor.intent.voiceSession('hands');
    monitor.intent.heard(1,'hands','Guarda el presupuesto');
    for(let j=0;j<3;j++)monitor.begin('get_budget_operation_status','hands',performance.now(),()=>[]).finish({ok:true});
    monitor.stop('closed');
    await recordOperations(db,events);
   }
  }
  await s.p.evaluate(()=>window.showCenter());
  const center=s.p.getByTestId('niza-operation-center');
  await center.getByRole('button',{name:'Órdenes por revisar',exact:true}).click();
  const omission=center.locator('.nd-row').filter({hasText:'Éxito anunciado sin evidencia suficiente'}).filter({hasText:voice?/Manos libres|Con pantalla/:/Chat/});
  await omission.getByText('Guardar presupuesto · Sin acción asociada').first().waitFor();
  await omission.first().getByText('Selección de acciones de Niza',{exact:true}).waitFor();
  await omission.first().getByText(/Niza anunció un éxito sin comprobante/).waitFor();
  if(voice){
   const loop=center.locator('.nd-row').filter({hasText:'Posible ciclo'}).first();
   await loop.getByText(/se repitió 3 veces/).waitFor();
   if(process.env.CENTER_SCREENSHOT)await loop.screenshot({path:process.env.CENTER_SCREENSHOT+'-ciclo.png'});
   await center.getByText('Aprendizaje técnico y comparación de versiones',{exact:true}).click();
   await center.getByText('Reincidencias y puntos ciegos · versión actual',{exact:true}).click();
   await center.getByText(/2 órdenes con posible ciclo/).waitFor();
   await center.getByText(/2 registros en 2 recorridos/).first().waitFor();
   await center.getByText('Aprendizaje técnico y comparación de versiones',{exact:true}).click();
  }
  ok('Éxito sin ejecución detectado en '+(voice?'voz simulada':'chat'),'sin escritura');
  await center.getByRole('button',{name:'Presupuestos',exact:true}).click();
  await center.locator('.nd-row').filter({hasText:'Abrir borrador'}).first().waitFor();
  assert.equal(await center.getByLabel('Área',{exact:true}).inputValue(),'budgets');
  await center.getByRole('button',{name:'Presupuestos por revisar',exact:true}).click();
  const match=center.locator('.nd-row').filter({hasText:reason}).filter({hasText:voice?/Manos libres|Con pantalla/:/Chat/});
  await match.waitFor();
  await match.locator('..').getByRole('button',{name:/Ver recorrido/}).click();
  await center.getByRole('heading',{name:/Recorrido /}).waitFor();
  await match.waitFor();
  assert.equal(await match.getByText(reason,{exact:true}).count(),1);
  await match.getByText('Presupuestos de SpeakDent',{exact:true}).waitFor();
  assert.ok(await center.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.CENTER_SCREENSHOT)await match.screenshot({path:process.env.CENTER_SCREENSHOT+'-'+width+'.png'});
  ok('Rechazo en Centro y recorrido '+(voice?'voz simulada':'chat'),reason);
  await s.close();
 }
 diagnostics=false;
 if(!process.argv.includes('--diagnostics-only')){
 for(const [width,voice] of [[390,true],[390,false],[1280,true],[1280,false]]){
  const tag=(voice?'voz':'chat')+' '+width+'px';
  // A/B: crear desde Inicio, resina 46 O+M $85.000, guardar; folio y persistencia.
  let s=await session({width,voice});
  const created=await s.run('Hazme un presupuesto nuevo para la ficha de prueba 1','open_budget_draft',{patientId:1,newDraft:true});
  assert.equal(created.created,true,JSON.stringify(created));
  assert.equal(await s.p.locator('[role=dialog]').count(),0,'no abre ventanas');
  const added=await s.run('Agrega una resina compuesta en la 4.6 oclusal y mesial por 85 mil','edit_budget_draft',{draftId:created.draftId,revision:created.revision,operation:'add',row:resina});
  assert.equal(added.changed,true,JSON.stringify(added));assert.deepEqual(added.activeRow.surfaces,['M','O']);
  const before=store.writes;
  const saved=await s.run('Guárdalo','save_budget_draft',{},voice?{transcriptDelay:3500}:{});
  assert.equal(saved.verified,true,JSON.stringify(saved));
  const folio=saved.budgetId;assert.equal(store.writes,before+1);
  assert.deepEqual(store.budgets.find(b=>b.id===folio).items[0].teeth,[46]);
  // I: repetir la orden no crea otro.
  const again=await s.run('Guárdalo','save_budget_draft',{draftId:created.draftId});
  assert.equal(again.budgetId,folio);assert.equal(store.writes,before+1);
  ok('A/B guardar '+tag,'folio '+folio);
  if(voice){
   if(width===390){
    const writes=store.writes;
    const partial=(text,name,args={},extra=[])=>s.run('',name,args,{fragments:text?[
     {type:'session.output_transcript.delta',delta:'Listo.'},
     {type:'session.input_transcript.delta',delta:text},...extra]:[]});
    const ids=new Set();
    for(const patientId of [1,2]){
     const made=await partial('Prepara otro presupuesto de exodoncia para la ficha de prueba '+patientId,'make_budget',
      {patientId,target:'nuevo',items:[{treatment:'Exodoncia simple',where:patientId===1?'2.7':'2.6',price:'65 mil'}]});
     assert.ok(made.draftId,JSON.stringify(made));
     const repeated=await partial('','make_budget',{items:[{price:'65 mil',treatment:'Exodoncia simple',where:patientId===1?'2.7':'2.6'}],target:'nuevo',patientId});
     assert.equal(repeated.reason,'same_turn_retry',JSON.stringify(repeated));
     assert.equal(repeated.executed,false);
     const target={patientId,draftId:made.draftId};
     if(patientId===2){
      const conflict=await partial('Guárdalo','save_budget_draft',{patientId:1,draftId:created.draftId});
      assert.notEqual(conflict.saved,true,JSON.stringify(conflict));
      assert.equal(store.writes,writes+1);
     }
     const done=await partial('Guárdalo','save_budget_draft',target);
     assert.equal(done.verified,true,JSON.stringify(done));
     assert.equal(store.budgets.find(b=>b.id===done.budgetId)?.patientId,patientId);
     assert.equal(store.budgets.find(b=>b.id===done.budgetId).items[0].amount,40000,'Niza no impone los 65 mil que la persona no dictó');
     ids.add(done.budgetId);
     assert.equal(store.budgets.find(b=>b.id===done.budgetId)?.items.length,1);
     const retry=await partial('','save_budget_draft',target);
     assert.equal(retry.budgetId,done.budgetId,JSON.stringify(retry));
     const wrong=await partial('','save_budget_draft',{patientId:3-patientId});
     assert.notEqual(wrong.saved,true,JSON.stringify(wrong));
     assert.equal(store.writes,writes+patientId);
    }
    assert.equal(ids.size,2);
    ok('Turnos sin final, dos pacientes y reintentos '+tag,'dos escrituras');
   }
   // J: un ruido sin transcripción tras «Guárdalo» no deja el guardado pendiente (8:37 del 20-dic).
   const noisy=await s.run('Hazme un presupuesto nuevo para la ficha de prueba 1','open_budget_draft',{patientId:1,newDraft:true});
   assert.equal(noisy.created,true,JSON.stringify(noisy));
   const noisyAdd=await s.run('Agrega una resina compuesta en la 4.6 oclusal y mesial por 85 mil','edit_budget_draft',{draftId:noisy.draftId,revision:noisy.revision,operation:'add',row:resina});
   assert.equal(noisyAdd.changed,true,JSON.stringify(noisyAdd));
   const afterNoise=await s.run('Guárdalo','save_budget_draft',{},{noiseAfterOrder:true});
   assert.equal(afterNoise.verified,true,JSON.stringify(afterNoise));
   ok('J ruido sin transcripción '+tag,'folio '+afterNoise.budgetId);
   // K: la transcripción nunca llega: como la receta, la llamada de Niza basta; guarda una sola vez, sin preguntar.
   const k=await s.run('Hazme un presupuesto nuevo para la ficha de prueba 1','open_budget_draft',{patientId:1,newDraft:true});
   const kAdd=await s.run('Agrega una resina compuesta en la 4.6 oclusal y mesial por 85 mil','edit_budget_draft',{draftId:k.draftId,revision:k.revision,operation:'add',row:resina});
   assert.equal(kAdd.changed,true,JSON.stringify(kAdd));
   const writesK=store.writes;
   const kDone=await s.run('','save_budget_draft',{},{noTranscript:true});
   assert.equal(kDone.verified,true,JSON.stringify(kDone));assert.equal(store.writes,writesK+1);assert.notEqual(kDone.needsVoiceConfirmation,true);
   const kAgain=await s.run('','save_budget_draft',{draftId:k.draftId},{noTranscript:true});
   assert.equal(kAgain.budgetId,kDone.budgetId);assert.equal(store.writes,writesK+1,'sin duplicar');
   ok('K sin transcripción, guarda directo '+tag,'folio '+kDone.budgetId);
  }
  // Un paso (21-dic-2026): toda la orden en una llamada, sin abrir ventanas; falta un valor → una pregunta → guarda.
  const writes1=store.writes;
  const one=await s.run('Hazle un presupuesto a la ficha de prueba 1: corona de zirconio en la 3.6 y exodoncia de la 4.8, y guárdalo','make_budget',
   {patientId:1,target:'nuevo',save:true,items:[{treatment:'corona de zirconio',where:'3.6'},{treatment:'exodoncia simple',where:'4.8'}]});
  assert.equal(one.needsPriceDecision,true,JSON.stringify(one));assert.equal(one.items,undefined,'Niza recibe solo las filas cortas');assert.equal(one.rows.length,2);assert.equal(store.writes,writes1);
  assert.equal(await s.p.locator('[role=dialog]').count(),0,'no abre ventanas');
  const priced=await s.run('Trescientos cincuenta mil, y guárdalo','make_budget',{patientId:1,target:'en_curso',save:true,...(voice?{}:{revision:one.revision}),items:[{index:0,price:'350 mil'}]});
  assert.equal(priced.verified,true,JSON.stringify(priced));assert.equal(store.budgets.find(b=>b.id===priced.budgetId).items.reduce((s,i)=>s+i.amount,0),390000);
  if(voice){assert.equal(priced.totals,undefined);assert.doesNotMatch(JSON.stringify(priced),/350[.]?000|390[.]?000/);}else assert.equal(priced.totals.total,390000);assert.equal(priced.draftId,one.draftId);assert.equal(store.writes,writes1+1);
  const follow=await s.run('Guárdalo','save_budget_draft',{draftId:one.draftId});
  assert.equal(follow.budgetId,priced.budgetId);assert.equal(store.writes,writes1+1,'sin duplicar');
  // «Déjalos por definir» basta para guardar sin valores (antes volvía a preguntar).
  const open1=await s.run('Hazle otro presupuesto: corona en la 1.1','make_budget',{patientId:1,target:'nuevo',items:[{treatment:'corona',where:'1.1'}]});
  assert.match(open1.question,/valor/);
  const later=await s.run('Déjalo por definir y guárdalo','save_budget_draft',{draftId:open1.draftId,allowUndefinedValues:true});
  assert.equal(later.verified,true,JSON.stringify(later));
  // Regresión de PFU natural: una indicación contraria en la propuesta no crea ninguna fila.
  const writesFidelity=store.writes;
  const wrong=await s.run('Una corona fija unitaria sobre diente natural, no de sustitución','make_budget',{patientId:1,target:'nuevo',save:true,items:[{treatment:'Prótesis fija unitaria de sustitución',where:'1.1',price:'350 mil'}]});
  assert.equal(wrong.reason,'tariff_intent_mismatch',JSON.stringify(wrong));assert.equal(store.writes,writesFidelity);
  const fidelityPrepared=await s.run('Una corona fija unitaria sobre diente natural','make_budget',{patientId:1,target:'nuevo',items:[{treatment:'Prótesis fija unitaria sobre diente natural',where:'1.1'}]});
  assert.match(fidelityPrepared.rows[0].treatment,/diente natural/i);
  const fidelityAsk=await s.run(voice&&width===1280?'Sí':'Guárdalo','save_budget_draft',{draftId:fidelityPrepared.draftId});
  assert.equal(fidelityAsk.needsPriceDecision,true,JSON.stringify(fidelityAsk));assert.equal(fidelityAsk.needsVoiceConfirmation,true);assert.equal(store.writes,writesFidelity);
  if(voice&&width===1280){
   const noiseResult=await s.p.evaluate(async({args,confirmationId})=>{
    window.receipt=null;
    mock.emit({type:'input_audio_buffer.speech_started'});
    mock.emit({type:'input_audio_buffer.speech_stopped'});
    await new Promise(resolve=>setTimeout(resolve,4300));
    mock.emit({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call',name:'save_budget_draft',call_id:'noise-price-confirm',arguments:JSON.stringify({...args,confirmationId})}}});
    for(let n=0;n<200&&!window.receipt;n++)await new Promise(resolve=>setTimeout(resolve,50));
    return window.receipt;
   },{args:fidelityAsk.arguments,confirmationId:fidelityAsk.confirmationId});
   assert.notEqual(noiseResult?.saved,true,JSON.stringify(noiseResult));
   assert.equal(noiseResult?.reason,'price_response_pending',JSON.stringify(noiseResult));
   assert.equal(store.writes,writesFidelity,'ruido no confirma precios pendientes');
  }
  const wrongCompose=await s.run('Déjalo por definir y guárdalo','make_budget',{patientId:2,target:'nuevo',save:true,allowUndefinedValues:true,items:[{treatment:'Exodoncia simple',where:'2.8'}]});
  assert.equal(wrongCompose.reason,'price_reply_save_only',JSON.stringify(wrongCompose));assert.equal(wrongCompose.arguments.draftId,fidelityPrepared.draftId);assert.equal(wrongCompose.arguments.patientId,1);assert.equal(store.writes,writesFidelity);
  const fidelityAccepted=await s.run('Sí, guárdalo','save_budget_draft',{...fidelityAsk.arguments,confirmationId:fidelityAsk.confirmationId});
  assert.equal(fidelityAccepted.verified,true,JSON.stringify(fidelityAccepted));assert.equal(store.writes,writesFidelity+1);
  if(voice){
   const beforeChangedTurn=store.writes;
   const changed=await s.p.evaluate(async()=>{
    window.receipt=null;mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'session.input_transcript.delta',delta:'Haz un presupuesto de exodoncia y guárdalo'});
    mock.emit({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call',name:'make_budget',call_id:'stale-save',arguments:JSON.stringify({patientId:1,target:'nuevo',save:true,items:[{treatment:'exodoncia simple',where:'1.8'}]})}}});
    setTimeout(()=>{mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'session.input_transcript.done',transcript:'No lo guardes'});},100);
    for(let n=0;n<200&&!window.receipt;n++)await new Promise(r=>setTimeout(r,50));return window.receipt;
   });
   assert.equal(changed.saved,false,JSON.stringify(changed));assert.equal(store.writes,beforeChangedTurn);
  }
  const denied=await s.run('Hazle un presupuesto con exodoncia de la 1.8, no lo guardes todavía','make_budget',{patientId:1,target:'nuevo',save:true,items:[{treatment:'exodoncia simple',where:'1.8'}]});
  assert.equal(denied.saved,false,JSON.stringify(denied));
  const beforeOldTicket=store.writes;
  const oldTicket=await s.run('Sí','save_budget_draft',{...fidelityAsk.arguments,confirmationId:fidelityAsk.confirmationId});
  assert.equal(oldTicket.saved,false,JSON.stringify(oldTicket));assert.equal(store.writes,beforeOldTicket);
  await s.run('Descártalo','discard_budget_draft',{draftId:denied.draftId}).then(async a=>{if(a.needsVoiceConfirmation)await s.run('Sí','discard_budget_draft',{...a.arguments,confirmationId:a.confirmationId})});
  ok('Un paso '+tag,'folio '+priced.budgetId);
  if(voice){
   // El profesional sigue dictando mientras se anota: ninguna de las dos órdenes se pierde.
   const talk=await s.p.evaluate(async()=>{const out=[];const send=mock.send;mock.send=x=>{const e=JSON.parse(x);if(e.item?.type==='function_call_output')out.push(JSON.parse(e.item.output));return send(x)};
    const call=(id,args)=>mock.emit({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call',name:'make_budget',call_id:id,arguments:JSON.stringify(args)}}});
    mock.emit({type:'session.input_transcript.done',transcript:'Presupuesto con exodoncia de la 2.8'});call('d1',{patientId:2,target:'nuevo',items:[{treatment:'exodoncia simple',where:'2.8'}]});
    mock.emit({type:'input_audio_buffer.speech_started'});mock.emit({type:'session.input_transcript.done',transcript:'y también la 3.8'});
    for(let i=0;out.length<1&&i<200;i++)await new Promise(r=>setTimeout(r,50));
    call('d2',{patientId:2,target:'en_curso',items:[{treatment:'exodoncia simple',where:'3.8'}]});
    for(let i=0;out.length<2&&i<200;i++)await new Promise(r=>setTimeout(r,50));mock.send=send;return out});
   assert.equal(talk[0].ok,true,JSON.stringify(talk[0]));assert.equal(talk[1].rows?.length,2,JSON.stringify(talk[1]));
   const drop=await s.run('Descarta ese borrador','discard_budget_draft',{draftId:talk[1].draftId});
   if(drop.needsVoiceConfirmation){
    assert.deepEqual(drop.arguments.draftIds,[talk[1].draftId]);
    const dropped=await s.run('Sí','discard_budget_draft',{...drop.arguments,confirmationId:drop.confirmationId});
    assert.equal(dropped.discarded,true,JSON.stringify(dropped));
   }
   ok('Sigue dictando '+tag);
  }
  // F: vista previa desde Inicio por folio (sin patientId), visible de verdad.
  await s.p.waitForTimeout(400);
  const shown=await s.run('Muéstrame el presupuesto '+folio,'preview_budget_pdf',{budgetId:folio},voice?{transcriptDelay:3500}:{});
  assert.equal(shown.shown,true,JSON.stringify(shown));assert.equal(shown.visible,true);
  assert.equal(await s.p.locator(`[data-budget-print-dialog][data-budget-id="${folio}"]`).isVisible(),true);
  await s.p.screenshot({path:`/tmp/e2e-preview-${width}.png`});
  ok('F vista previa '+tag);
  // Cerrar la vista previa y volver a la conversación (por voz con close_budget_preview; en el chat, el profesional la cierra).
  if(voice){
   const closed=await s.run('Cierra la vista previa','close_budget_preview',{patientId:1,budgetId:folio});
   assert.equal(closed.closed,true,JSON.stringify(closed));
  }else await s.p.keyboard.press('Escape');
  await s.p.locator('[data-budget-print-dialog]').waitFor({state:'detached'});
  // M: imprimir con SpeakDent Print (simulado) sin abrir la vista previa.
  const prints=store.prints;
  const printed=await s.run('Imprime el presupuesto '+folio,'print_budget',{budgetId:folio});
  assert.equal(printed.printRequested,true,JSON.stringify(printed));assert.equal(store.prints,prints+1);
  assert.equal(await s.p.locator('[data-budget-print-dialog]').count(),0);
  assert.equal((await s.run('No la imprimas todavía','print_budget',{budgetId:folio})).printRequested,false,'con una negativa explícita no imprime');
  ok('M impresión sin vista previa '+tag);
  // H: enviar por correo sin abrir ventanas.
  const mails=store.emails;
  const mail=await s.run('Envía el presupuesto '+folio+' por correo','prepare_budget_email',{budgetId:folio});
  assert.equal(mail.needsVoiceConfirmation,true,JSON.stringify(mail));
  assert.equal(await s.p.locator('[data-budget-print-dialog]').count(),0,'el correo no abre la vista previa');
  const sent=await s.run('Sí, envíalo','send_budget_email',{...mail.arguments,confirmationId:mail.confirmationId});
  assert.equal(sent.sent,true,JSON.stringify(sent));assert.equal(store.emails,mails+1);
  ok('H correo sin vista previa '+tag);
  // G: «muéstramelo» tras consultar el folio.
  await s.run('¿Cuánto suma el presupuesto '+folio+'?','list_patient_budgets',{patientId:1,budgetId:folio});
  const g=await s.run('Muéstramelo','preview_budget_pdf',{budgetId:folio});
  assert.equal(g.shown,true,JSON.stringify(g));
  if(voice)await s.run('Cierra la vista previa','close_budget_preview',{patientId:1,budgetId:folio});else await s.p.keyboard.press('Escape');
  await s.p.locator('[data-budget-print-dialog]').waitFor({state:'detached'});
  ok('G «muéstramelo» '+tag);
  // Sin pedido expreso no se muestra nada.
  const silent=await s.run('Revisa el presupuesto '+folio,'preview_budget_pdf',{budgetId:folio});
  assert.equal(silent.displayNotRequested,true,JSON.stringify(silent));
  // C/D/E: borrador por esta vía; luego se cambia de pantalla y se cierra la app.
  const c=await s.run('Haz un presupuesto para la ficha de prueba 2','open_budget_draft',{patientId:2,newDraft:true});
  const c1=await s.run('Agrega destartraje por 40 mil','edit_budget_draft',{draftId:c.draftId,revision:c.revision,operation:'add',row:{label:'Destartraje',priceInput:'40 mil'}});
  assert.equal(c1.changed,true);
  if(width<600){
    const internal=await s.run('Abre la ficha de prueba 1','open_patient_record',{patientId:1,tab:'evoluciones'});
    assert.equal(internal.internalAccess,true,JSON.stringify(internal));
    assert.equal(internal.patientId,1);
    assert.equal(internal.displayed,false);
    assert.equal(internal.operationPhase,'observed');
    ok('Consulta interna de ficha '+tag);
  }
  const nav=await s.run(width<600?'Muéstrame la ficha de prueba 1':'Abre la ficha de prueba 1','open_patient_record',{patientId:1,tab:'evoluciones'});
  assert.equal(nav.shown,true,JSON.stringify(nav));
  await s.close();
  // Otra sesión (recarga de la app) y el OTRO canal: recupera el borrador, lo edita y lo guarda.
  s=await session({width,voice:!voice});
  const listed=await s.run('¿Qué presupuestos tengo pendientes?','list_budget_drafts',{});
  assert.ok(listed.drafts.some(d=>d.draftId===c.draftId&&d.patientName==='Ficha de prueba 2'),JSON.stringify(listed));
  const r=await s.run('Sigue con el de la ficha 2','resume_budget_draft',{patientId:2});
  assert.equal(r.draftId,c.draftId);assert.equal(r.items.length,1);
  const r2=await s.run('Agrega un control por 20 mil','edit_budget_draft',{draftId:r.draftId,revision:r.revision,operation:'add',row:{label:'Control',priceInput:'20 mil'}});
  assert.equal(r2.changed,true,JSON.stringify(r2));
  // E: sin conexión, la edición no se pierde en silencio.
  store.offline=true;
  const off=await s.run('Cámbiale el título','edit_budget_draft',{draftId:r.draftId,revision:r2.revision,operation:'title',title:'Plan periodontal'});
  assert.equal(off.ok,false);assert.equal(off.offline,true);
  store.offline=false;
  const savedC=await s.run('Guárdalo','get_budget_operation_status',{},!voice?{transcriptDelay:3500}:{});
  assert.equal(savedC.verified,true,JSON.stringify(savedC));assert.equal(store.budgets.find(b=>b.id===savedC.budgetId).items.reduce((s,i)=>s+i.amount,0),60000);
  if(!voice)assert.equal(savedC.totals,undefined);else assert.equal(savedC.totals.total,60000);
  ok('C/D/E continuidad '+tag+' → '+(!voice?'voz':'chat'),'folio '+savedC.budgetId);
  // K: dos borradores de la misma ficha → pide elegir.
  const k1=await s.run('Nuevo presupuesto «Plan A» para la ficha 1','open_budget_draft',{patientId:1,newDraft:true,title:'Plan A'});
  // Un borrador vacío nunca se duplica: el segundo «nuevo» crea uno, el tercero lo reutiliza.
  const k2=await s.run('Otro presupuesto nuevo para la ficha 1','open_budget_draft',{patientId:1,newDraft:true});
  assert.notEqual(k1.draftId,k2.draftId);
  const k3=await s.run('Y otro presupuesto nuevo para la ficha 1','open_budget_draft',{patientId:1,newDraft:true});
  assert.equal(k3.draftId,k2.draftId,JSON.stringify(k3));assert.equal(k3.reusedEmpty,true);
  // Sin draftId, una lectura de la ficha debe pedir elección; «Guárdalo» en el mismo
  // contexto puede referirse al último borrador creado y no es una solicitud ambigua.
  const choose=await s.run('Consulta los borradores de la ficha 1','get_budget_draft',{patientId:1});
  assert.equal(choose.needsChoice,true,JSON.stringify(choose));assert.match(String(choose.message),/borradores/);
  // J: otra ficha sin borrador no toma el de la ficha 1.
  const j=await s.run('Lee el borrador de la ficha 2','get_budget_draft',{patientId:2});
  assert.equal(j.ok,false);
  // Mostrar un borrador y cerrarlo: no se pierde.
  const shownDraft=await s.run('¿Puedes abrirlo?','show_budget_draft',{draftId:k1.draftId},!voice?{transcriptDelay:3500}:{});
  assert.equal(shownDraft.shown,true,JSON.stringify(shownDraft));
  await s.p.locator('[role=dialog]').first().waitFor();
  await s.p.keyboard.press('Escape');await s.p.waitForTimeout(400);
  const still=await s.run('Sigue con ese borrador','get_budget_draft',{draftId:k1.draftId});
  assert.equal(still.ok,true);assert.equal(still.status==='draft'||still.status==='ready',true);
  // Caso de Luis (20-dic-2026): «Elimina los otros 2» + «Sí». El vacío se va con la orden; «Plan A» (con título propio) pide UN sí vinculado.
  const both={patientId:1,draftIds:[k1.draftId,k2.draftId]};
  const ask=await s.run('Elimina los otros 2','discard_budget_draft',both);
  assert.equal(ask.needsVoiceConfirmation,true,JSON.stringify(ask));assert.deepEqual(ask.discardedDraftIds,[k2.draftId]);assert.match(String(ask.question),/Plan A/);
  const refused=await s.run('Sí','discard_budget_draft',{patientId:1,draftIds:[k1.draftId]});
  assert.notEqual(refused.discarded,true,'un sí sin el confirmationId de esa misma llamada no descarta: '+JSON.stringify(refused));
  assert.deepEqual(ask.arguments,{patientId:1,draftIds:[k1.draftId]},'el sí queda atado a los borradores resueltos');
  const yes=await s.run('Sí','discard_budget_draft',{...ask.arguments,confirmationId:ask.confirmationId});
  assert.equal(yes.discarded,true,JSON.stringify(yes));assert.deepEqual(yes.discardedDraftIds,[k1.draftId]);
  const none=await s.run('Lee los borradores de la ficha 1','list_budget_drafts',{patientId:1});
  assert.equal(none.count,0,JSON.stringify(none));
  ok('K/J varios borradores, vacío sin duplicar, descarte con un solo sí '+tag);
  await s.close();
 }
 // I en navegador: la conexión se corta justo después de que el servidor creó el folio.
 const s=await session({width:1280,voice:true});
 const d=await s.run('Haz un presupuesto para la ficha 1','open_budget_draft',{patientId:1,newDraft:true});
 await s.run('Agrega resina por 85 mil','edit_budget_draft',{draftId:d.draftId,revision:d.revision,operation:'add',row:resina});
 store.loseNext=true;const writes=store.writes;
 const lost=await s.run('Guárdalo','save_budget_draft',{draftId:d.draftId});
 assert.equal(lost.uncertain,true,JSON.stringify(lost));
 const retry=await s.run('Guárdalo','save_budget_draft',{draftId:d.draftId});
 assert.equal(retry.verified,true,JSON.stringify(retry));assert.equal(store.writes,writes+1,'un solo folio');
 ok('I sin duplicados tras corte','folio '+retry.budgetId);
 await s.close();
 }
 }
 {
  const first=await session({width:390,voice:true});
  const d=await first.run('Nuevo presupuesto para ficha 2','open_budget_draft',{patientId:2,newDraft:true});
  const edit=await first.run('Agrega resina por 85 mil','edit_budget_draft',{draftId:d.draftId,revision:d.revision,operation:'add',row:resina});
  assert.equal(edit.changed,true,JSON.stringify(edit));
  await first.close();
  const next=await session({width:390,voice:true});
  const writes=store.writes;
  const list=await next.run('Qué borradores tiene','list_budget_drafts',{patientId:2});
  assert.equal(list.count,1,JSON.stringify(list));
  await next.run('¿Está guardado?','get_budget_operation_status',{patientId:2});
  await next.run('Guárdalo','get_budget_operation_status',{patientId:1});
  assert.equal(store.writes,writes);
  await next.run('Lee los borradores de la ficha 2','list_budget_drafts',{patientId:2});
  const saved=await next.run('Guarda el presupuesto','get_budget_operation_status',{patientId:2},{partial:'Guarda',transcriptDelay:350});
  assert.equal(saved.verified,true,JSON.stringify(saved));
  assert.equal(saved.draftId,d.draftId);
  await next.run('¿Está guardado?','get_budget_operation_status',{patientId:2});
  assert.equal(store.writes,writes+1);
  const another=await next.run('Nuevo presupuesto para ficha 2','open_budget_draft',{patientId:2,newDraft:true});
  await next.run('Agrega resina por 85 mil','edit_budget_draft',{draftId:another.draftId,revision:another.revision,operation:'add',row:resina});
  await next.run('Nuevo presupuesto para ficha 1','open_budget_draft',{patientId:1,newDraft:true});
  await next.run('Lista todos los borradores','list_budget_drafts',{});
  const choice=await next.run('Guárdalo','save_budget_draft',{});
  assert.equal(choice.needsChoice,true,JSON.stringify(choice));
  assert.equal(store.writes,writes+1);
  await next.run('Lista los de ficha 2','list_budget_drafts',{patientId:2});
  const direct=await next.run('Guárdalo','save_budget_draft',{});
  assert.equal(direct.verified,true,JSON.stringify(direct));
  assert.equal(direct.draftId,another.draftId);
  assert.equal(store.writes,writes+2);
  await next.close();
  ok('Voz sin editor tras recarga, lista única y consulta de estado con orden expresa');
 }
 {
  const replay=await session({width:1280,voice:true});
  const prepared=await replay.run('Presupuesto nuevo con corona en 1.1','make_budget',{patientId:1,target:'nuevo',items:[{treatment:'corona',where:'1.1'}]});
  const asked=await replay.run('Guárdalo','save_budget_draft',{draftId:prepared.draftId});
  assert.equal(asked.needsVoiceConfirmation,true,JSON.stringify(asked));
  let currentQuestion=asked;
  const before=store.writes;
  for(const [name,args] of [
   ['save_budget_draft',{draftId:prepared.draftId,allowUndefinedValues:true}],
   ['make_budget',{patientId:1,target:'en_curso',draftId:prepared.draftId,save:true,allowUndefinedValues:true,items:[]}],
  ]){
   const result=await replay.p.evaluate(async({name,args})=>{
    window.receipt=null;
    mock.emit({type:'input_audio_buffer.speech_started'});
    mock.emit({type:'session.input_transcript.done',transcript:'Guárdalo sin precio'});
    mock.emit({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call',name,call_id:'anonymous-'+name,arguments:JSON.stringify(args)}}});
    for(let n=0;n<200&&!window.receipt;n++)await new Promise(resolve=>setTimeout(resolve,50));
    return window.receipt;
   },{name,args});
   assert.notEqual(result?.saved,true,JSON.stringify(result));
   assert.equal(result?.reason,'price_confirmation_invalid',JSON.stringify(result));
   assert.equal(result?.needsVoiceConfirmation,true,JSON.stringify(result));
   assert.match(result?.question,/valores por definir/i);
   currentQuestion=result;
   assert.equal(store.writes,before,'un final anónimo no autoriza valores pendientes');
  }
  const reread=await runDraftOperation('get',{draftId:prepared.draftId},draftCtx());
  assert.equal(reread.savedBudgetId??null,null);
  assert.equal(reread.revision,asked.arguments.revision);
  const accepted=await replay.run('Sí, guárdalo','save_budget_draft',{...currentQuestion.arguments,confirmationId:currentQuestion.confirmationId});
  assert.equal(accepted.verified,true,JSON.stringify(accepted));
  assert.equal(store.writes,before+1);
  await replay.run('Sí, guárdalo','save_budget_draft',{...currentQuestion.arguments,confirmationId:currentQuestion.confirmationId});
  assert.equal(store.writes,before+1,'la confirmación no duplica el folio');
  await replay.close();
  ok('Final anónimo no autoriza guardar ni recomponer');
 }
 {
  const early=await session({width:1280,voice:true});
  const prepared=await early.run('Presupuesto nuevo con corona en 1.1','make_budget',{patientId:1,target:'nuevo',items:[{treatment:'corona',where:'1.1'}]});
  const before=store.writes;
  const asked=await early.p.evaluate(async({draftId})=>{
   window.receipt=null;
   mock.emit({type:'input_audio_buffer.speech_started',item_id:'before-price-question'});
   mock.emit({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call',name:'save_budget_draft',call_id:'ask-during-speech',arguments:JSON.stringify({draftId})}}});
   for(let n=0;n<200&&!window.receipt;n++)await new Promise(resolve=>setTimeout(resolve,50));
   return window.receipt;
  },{draftId:prepared.draftId});
  assert.equal(asked?.needsVoiceConfirmation,true,JSON.stringify(asked));
  const rejected=await early.p.evaluate(async({args,confirmationId})=>{
   window.receipt=null;
   mock.emit({type:'input_audio_buffer.speech_started'});
   mock.emit({type:'input_audio_buffer.speech_started',item_id:'before-price-question'});
   mock.emit({type:'session.input_transcript.done',item_id:'before-price-question',transcript:'Sí'});
   mock.emit({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call',name:'save_budget_draft',call_id:'late-before-offer',arguments:JSON.stringify({...args,confirmationId})}}});
   for(let n=0;n<200&&!window.receipt;n++)await new Promise(resolve=>setTimeout(resolve,50));
   return window.receipt;
  },{args:asked.arguments,confirmationId:asked.confirmationId});
  assert.notEqual(rejected?.saved,true,JSON.stringify(rejected));
  assert.equal(store.writes,before,'un audio iniciado antes de la pregunta no autoriza valores pendientes');
  assert.ok(rejected?.needsVoiceConfirmation||rejected?.reason==='price_transcript_pending',JSON.stringify(rejected));
  const nextQuestion=rejected.needsVoiceConfirmation?rejected:asked;
  const accepted=await early.run('Sí, guárdalo','save_budget_draft',{...nextQuestion.arguments,confirmationId:nextQuestion.confirmationId});
  assert.equal(accepted.verified,true,JSON.stringify(accepted));
  assert.equal(store.writes,before+1);
  await early.close();
  ok('Audio anterior a la pregunta no autoriza precios pendientes');
 }
 }
 console.log('\nTodos los escenarios del navegador pasaron:',results.length);
}finally{await browser.close();await mf.dispose()}
