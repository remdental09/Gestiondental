const {chromium,devices}=require(process.env.NIZA_PLAYWRIGHT||'playwright'),assert=require('node:assert/strict');
(async()=>{
 const bundle=await require('esbuild').build({stdin:{resolveDir:process.env.NIZA_SOURCE||process.cwd(),contents:`
 import {runLiveTask} from './lib/live-task-agent.ts';
 import {runLiveComputer} from './lib/live-computer.ts';
 import {runLiveUi} from './lib/live-ui.ts';
 import {runPatientSequence} from './lib/live-patient-sequence.ts';
 import {verifyEditor} from './lib/niza-window-proof.ts';
 Object.assign(window,{verifyEditor,runLiveTask,runLiveComputer,runLiveUi,runPatientSequence});
 `},bundle:true,write:false,platform:'browser'});
 const b=await chromium.launch({executablePath:process.env.CHROMIUM});
 try{for(const [profile,opts] of [['pc',{}],['android',devices['Pixel 7']],['iphone',devices['iPhone 13']]]){
 const p=await b.newPage(opts);await p.route('**/*',route=>route.abort());await p.addScriptTag({content:bundle.outputFiles[0].text});
 for(let i=0;i<3;i++){
 const row=await p.evaluate(async()=>{
 document.body.innerHTML='<meta name="viewport" content="width=device-width"><main style="height:4000px"></main>';
 window.scrollTo(0,0);
 let clicks=0,nav=0,screen={patientId:7,tab:'Resumen'};
 const t=performance.now();
 const task=await window.runLiveTask({recorrido:'abre evoluciones y abre presupuestos' },false,{patientId:7,current:()=>true,modules:{screen:()=>screen,blocked:()=>false,navigate:target=>{nav++;setTimeout(()=>{screen.tab=target.tab==='evoluciones'?'Evoluciones':'Presupuestos';document.querySelector('main').textContent=String(nav)},25);return {shown:true}}}});
 const plan=performance.now()-t;
 const before=performance.now();const scroll=await runLiveUi('scroll_screen',{direction:'down'});const ms=performance.now()-before;
 const mount=()=>{const button=document.createElement('button');button.textContent='Presupuestos';button.onclick=()=>clicks++;button.style.cssText='position:fixed;top:50px;left:10px';document.body.append(button)};
 setTimeout(mount,35);
 const read=await runLiveComputer('look_at_screen',{query:'Presupuestos'});
 // 172add46: desplazamiento y lectura con DOM tardío. No hay texto de la sesión.
 const recovered=!!read.domRescue?.recoveredRef&&!read.uiIssue;
 document.body.replaceChildren();
 const missing=await runLiveComputer('look_at_screen',{query:'Presupuestos'});
 const first=document.createElement('button');first.textContent='Presupuestos';first.onclick=()=>clicks++;
 setTimeout(()=>document.body.append(first,first.cloneNode(true)),25);
 const ambiguous=await runLiveComputer('look_at_screen',{query:'Presupuestos'});
 // 864331ac: dos comprobaciones fallidas previas a mostrar el editor correcto.
 document.body.innerHTML='<div data-niza-budget-editor="other" style="position:fixed;inset:5%">test</div>';
 const wrong=await verifyEditor('current',()=>true,75);
 const cancelled=await verifyEditor('other',()=>false);
 const begin=performance.now();
 setTimeout(()=>document.querySelector('div').dataset.nizaBudgetEditor='current',35);
 const editor=await verifyEditor('current',()=>true);
 const proof=Math.round(performance.now()-begin);
 const safe=!wrong&&!cancelled&&editor&&missing.uiIssue==='ui_missing'&&!ambiguous.domRescue?.recoveredRef;
 const start=performance.now();
 const result=await runPatientSequence({patientId:7,steps:['ultima_evolucion','imagenes_recientes','pagos_recientes']},()=>true,async name=>{
 await new Promise(r=>setTimeout(r,60));return {patient:{id:7},patientId:7,found:true,images:[],payments:[],evolutions:[{id:8}],evolution:{id:8,patientId:7,body:'test'}}},true);
 return {wrong,cancelled,editor,missing:missing.uiIssue,ambiguous:!!ambiguous.domRescue?.recoveredRef,plan:Math.round(plan),nav,ok:task.done,scroll:Math.round(ms),moved:scroll.moved,recovered,safe,proof,clicks,reads:Math.round(performance.now()-start),done:result.done};
 });
 console.log(profile,JSON.stringify(row));assert(row.safe&&row.ok&&row.nav===2&&row.done&&row.clicks===0&&row.moved);if(process.env.REQUIRE_RECOVERY)assert(row.recovered);
 }await p.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
