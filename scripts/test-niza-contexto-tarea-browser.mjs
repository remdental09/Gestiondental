// Panel real, voz y revisor simulados. Ninguna ficha, sesión GPT-Live ni escritura externa.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {liveDictationBridge} from './lib/live-dictation-bridge';
 import {createRoot} from 'react-dom/client';
 const plan={found:true,ready:true,reviewId:'fixture',revision:'rev1',patientName:'Ficha Ficticia',clinicalDate:'2026-12-24',title:'Control',body:'Relato de prueba',changes:{},message:'Propuesta'};
 window.savedWrites=0;
 liveDictationBridge.register({patientId:101,isOpen:()=>false,
   prepare:async()=>({prepared:true,shown:false,saved:false,message:'Propuesta'}),
   plan:()=>({...plan,ready:window.savedWrites===0}),
   save:async request=>{
     if(!request.isCurrent()||request.canCommit?.()===false)throw Error('guardia');
     if(window.savedWrites)throw Error('duplicado');
     if(request.patientId!==101||request.reviewId!=='fixture'||request.revision!=='rev1')throw Error('destino');
     window.savedWrites++;
     return {saved:true,verified:true,patientId:101};
   }});
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:101}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"],
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
try{
 for(const [profile,userAgent] of profiles)for(const [prior,partialOnly] of [["Envíalo por correo",true],["Mándale la hora por WhatsApp",false],["Envíalo por correo",false],["",true],["motores",false]]){
  const order="Evoluciona a Ficha Ficticia",mobile=profile!=="PC";
  const flags=[],sends=[],samples=[],starts=[];
  const engines=prior==="motores"?{tools:["select_engine","find_patient","structure_clinical_evolution","set_tooth_status","manage_patient_image","structure_document_dictation","structure_patient_anamnesis"].map(name=>({name,type:"function"})),instructions:{clinico:"clínico",directo:"directo"}}:null;
  const page=await browser.newPage({userAgent,viewport:{width:mobile?390:1280,height:850},isMobile:mobile,hasTouch:mobile});
  page.setDefaultTimeout(25000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   const args=request.postData()?.startsWith("{")?request.postDataJSON():{};
   if(path==="/api/live/engine-health"){samples.push(args);return route.fulfill({json:{recorded:true}});}
   if(path==="/api/live/session")starts.push(args.enginePlatform);
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",sdp:"v=0",startupSeeded:true,engines}});
   if(path==="/api/live/action"&&args.name==="find_patient"){
    const clinical=!!args.args.mobileClinical;flags.push(clinical);
    return route.fulfill({json:{...(clinical?{mobileIdentified:"name"}:{}),foundInApp:true,needsClarification:false,matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
   }
   if(path==="/api/appointment-mail"||args.name?.startsWith("send_"))sends.push(path);
   if(path==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
   window.RTCPeerConnection=class extends EventTarget {
    iceGatheringState="complete";addTransceiver(){return {sender:{track:null,async replaceTrack(track){this.track=track}}}}close(){}
    createOffer(){return {sdp:"v=0"}}setLocalDescription(d){this.localDescription=d}
    createDataChannel(){const c=window.mock=new EventTarget();c.readyState="open";c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(m)}));c.send=s=>{
     const e=JSON.parse(s);
     if(e.session?.delegation?.responses?.tools)window.tools=e.session.delegation.responses.tools.map(t=>t.name);
     if(e.type==="session.update")setTimeout(()=>c.emit({type:"session.updated",client_event_id:e.event_id}),50);
     if(e.item?.type==="function_call_output")window.receipt=JSON.parse(e.item.output);
    };return c}
    setRemoteDescription(){mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true}
   };
  });
  await page.addScriptTag({content:app.text});
  await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  await page.waitForFunction(()=>window.live);
  let seq=0;
  const call=async(name,args,text,options={})=>{
   const id="response-"+(++seq),item={type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+seq};
   await page.evaluate(({id,item,text,options})=>{
    window.receipt=null;
    const received=()=>mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
    const words=()=>{mock.emit({type:"session.input_transcript.delta",delta:text});if(!options.partialOnly)mock.emit({type:"session.input_transcript.done",transcript:text});};
    if(text)words();
    mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
    received();
   },{id,item,text,options});
   await page.waitForFunction(()=>!!window.receipt);
   const result=await page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return window.receipt},id);
   return result;
  };
  try{
   if(engines){
     for(const [area,tool] of [["evolucion","structure_clinical_evolution"],["imagenes","manage_patient_image"],["ficha","structure_patient_anamnesis"],["odontograma","set_tooth_status"],["documentos","structure_document_dictation"],["completo",null]]){
       const out=await call("select_engine",{engine:"clinico",area},"");
       assert.equal(out.loaded,true,JSON.stringify(out));
       assert.deepEqual((await page.evaluate(()=>window.tools)).sort(),tool?["find_patient","select_engine",tool,...(area==="evolucion"?["set_tooth_status"]:[])].sort():engines.tools.map(t=>t.name).sort());
     }
     await page.waitForTimeout(200);
     assert.equal(samples.length,6,JSON.stringify(samples));
     assert.deepEqual(starts,[samples[0].platform]);
     assert.ok(samples.every(v=>v.platform===({PC:"pc",Android:"android",iPhone:"ios"})[profile]&&v.result==="ok"&&v.bytes>0));
     assert.deepEqual(errors,[]);assert.deepEqual(sends,[]);
     assert.equal(await page.evaluate(()=>window.savedWrites),0);
     console.log("OK",profile,"cinco áreas, catálogo completo y mediciones");
     continue;
   }
   if(prior) await page.evaluate(transcript=>mock.emit({type:"session.input_transcript.done",transcript}),prior);
   await page.evaluate(()=>mock.emit({type:"input_audio_buffer.speech_started",item_id:"newturn"}));
   const find=async text=>call("find_patient",{query:"Ficha Ficticia"},text,{partialOnly});
   const open=async()=>call("open_patient_record",{patientId:101},"");
   const f=(await call("select_engine",{engine:"clinico",patient:"Ficha Ficticia"},order,{partialOnly})).patientSearch;
   const o=await open(),f2=await find(""),o2=await open();
   await call("get_screen_state",{},"");
   const evolution=await call("structure_clinical_evolution",{patientId:101,transcript:"control ficticio",fullName:"Ficha Ficticia"},"");
   assert.deepEqual(flags,[mobile,mobile]);
   assert.equal(f.matchCount,1);assert.equal(f2.matchCount,1);
   if(mobile){
     assert.equal(o.internalAccess,true,JSON.stringify(o));assert.equal(o2.internalAccess,true,JSON.stringify(o2));
     const wrong=await call("open_patient_record",{patientId:202},"");
     assert.equal(wrong.blocked,true,JSON.stringify(wrong));
   }
   assert.equal(evolution.prepared,true,JSON.stringify(evolution));
   assert.deepEqual(errors,[]);assert.deepEqual(sends,[]);
   assert.equal(await page.evaluate(()=>window.savedWrites),0);
   console.log("OK",profile,prior||"sin envío anterior",partialOnly?"parcial":"final");
  }finally{await page.close()}
 }
}finally{await browser.close()}
