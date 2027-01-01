import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { EngineSwitch, engineTools, engineUpdate, NIZA_ENGINES, selectEngineFunction } from "../lib/niza-engines.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { backgroundRead } from "../lib/niza-background.ts";
import { mobileToolProgress, mobileToolResult } from "../lib/live-mobile-progress.ts";
import { cause } from "../lib/niza-operations.ts";

// Mismo catálogo de tools/list que se incluye en la sesión, sin D1, pacientes ni red.
const require = createRequire(import.meta.url);
const {build} = createRequire(require.resolve("wrangler"))("esbuild");
const bundle = await build({
  stdin:{contents:"export {clinicalFunctions} from './lib/live-clinical.ts'",resolveDir:process.cwd(),loader:"ts"},
  alias:{"@":"."}, bundle:true, platform:"node", format:"esm", write:false, logLevel:"error",
  plugins:[{name:"aislado",setup(b){
    b.onResolve({filter:/^cloudflare:workers$/},()=>({path:"env",namespace:"test"}));
    b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:"export const env = {}"}));
  }}]
});
const {clinicalFunctions} = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const all = [...await clinicalFunctions("fixture",{vademecum:true}),selectEngineFunction];
test("evoluciones de Niza ofrecen un solo motor de entrada en voz y chat",()=>{
  for(const tools of [all,engineTools(all,"clinico"),engineTools(all,"clinico","evolucion")]){
    assert.equal(tools.filter(t=>t.name==="structure_clinical_evolution").length,1);
    assert.equal(tools.some(t=>t.name==="append_clinical_evolution"),false);
  }
});
const instructions = Object.fromEntries([...NIZA_ENGINES,"todos"].map(s=>[
  s,nizaInstructions(s,{engines:true,vademecum:true,mode:"manos"},"viernes, 25 de diciembre de 2026")]));
const size = event => Buffer.byteLength(JSON.stringify(event));
const ack = (e,actual) => ({type:"session.updated",client_event_id:e.event_id,session:{delegation:{responses:actual}}});
const panel = readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");

test("agenda redirigida desde el motor clínico usa la lectura registrada sin cambiar de motor",async()=>{
  const redirected=backgroundRead("manage_clinic_operations",JSON.stringify({action:"read",readTool:"list_agenda",readArgs:{from:"2026-12-21"}}),true,"Consulta la fecha");
  assert.equal(redirected.name,"list_agenda");
  const sent=[];
  const sw=new EngineSwitch(e=>{
    sent.push(e);
    if(sent.length===1)queueMicrotask(()=>sw.handle(ack(e)));
    return true;
  },all,25,instructions);
  assert.equal((await sw.select("clinico")).loaded,true);
  assert.equal(await sw.ensure(redirected.name,"manage_clinic_operations"),undefined);
  assert.equal(sw.engine,"clinico");
  assert.equal(sent.length,1);
  assert.match(panel,/recoveredRead\?\.name\s*===\s*item.name\s*\?\s*requestedItem\?\.name/);
  assert.equal((await sw.ensure("no_registrada","manage_clinic_operations")).reason,"unregistered");
  assert.equal((await sw.ensure("create_appointment","manage_clinic_operations")).reason,"engine_unavailable");
  assert.ok(sent.length>1);
});

test("si se pierde el primer acuse, recupera solo gestión sin enviar el catálogo completo sobredimensionado",async()=>{
  const events=[],steps=[],applied={};
  const sw=new EngineSwitch(e=>{
    events.push(e);
    if(size(e)>262144)throw new TypeError("mensaje demasiado grande");
    if(events.length>1){
      Object.assign(applied,e.session.delegation.responses);
      queueMicrotask(()=>sw.handle(ack(e,applied)));
    }
    return true;
  },all,30,instructions);
  const measurements=[];sw.observeLoads(s=>measurements.push(s));
  const result=await sw.select("gestion",(stage,code)=>steps.push({stage,code,ms:0}));
  assert.equal(result.loaded,true);
  assert.equal(sw.engine,"gestion");
  assert.ok(events.every(e=>size(e)<=262144));
  assert.equal(new Set(events.map(e=>e.event_id)).size,events.length);
  assert.equal(applied.instructions,instructions.gestion);
  assert.deepEqual(applied.tools,engineTools(all,"gestion"));
  assert.deepEqual(steps.map(p=>[p.stage,p.code]),[["engine_timeout","waiting"],["engine_split","ok"]]);
  assert.deepEqual(measurements.map(m=>[m.result,m.recovered]),[["engine_timeout",false],["ok",false],["ok",true]]);
  assert.equal(cause("executed",steps),"none");
  assert.equal(await sw.ensure("list_agenda"),undefined);
  assert.ok(events.every(e=>e.type==="session.update"));
});

test("las dos partes se confirman en orden, con límite negociado, instrucciones completas y sin invocar acciones",async()=>{
  const sent=[],guide="Guía: gestión y revisión";
  const sw=new EngineSwitch(e=>{sent.push(e);return true},all,500,instructions);
  sw.useChannelLimit(()=>180000);
  const change=sw.prepare("gestion",guide);
  assert.equal(sent.length,1);
  assert.equal(sent[0].session.delegation.responses.tools,undefined);
  assert.equal(sent[0].session.delegation.responses.instructions,instructions.gestion+"\n"+guide);
  sw.handle(ack(sent[0]));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,2);
  assert.notEqual(sw.engine,"gestion");
  assert.ok(sent.every(e=>size(e)<=180000));
  assert.deepEqual(sent[1].session.delegation.responses.tools,engineTools(all,"gestion"));
  sw.handle(ack(sent[0]));
  assert.notEqual(sw.engine,"gestion");
  sw.handle(ack(sent[1],{tools:engineTools(all,"gestion")}));
  assert.equal(await change,true);
  assert.equal(sw.engine,"gestion");
});

test("sin acuse final, con catálogo incompleto o con instrucciones ajenas, no se habilita una escritura",async()=>{
  for(const failure of ["sin_acuse","incompleto","distinto","rechazo","cerrado","demasiado_grande"]){
    const steps=[],events=[];
    const sw=new EngineSwitch(e=>{
      events.push(e);
      if(failure==="cerrado")return false;
      if(failure==="rechazo")queueMicrotask(()=>sw.handle({type:"error",error:{event_id:e.event_id}}));
      else if(!e.session.delegation.responses.tools)queueMicrotask(()=>sw.handle(ack(e)));
      else if(failure!=="sin_acuse")queueMicrotask(()=>sw.handle(ack(e,failure==="incompleto"?{tools:[]}:{instructions:"otra orden"})));
      return true;
    },all,20,instructions);
    sw.useChannelLimit(()=>failure==="demasiado_grande"?1024:180000);
    const blocked=await sw.ensure("create_appointment",undefined,(stage,code)=>steps.push({stage,code,ms:0}));
    assert.equal(blocked.reason,"engine_unavailable");
    assert.notEqual(sw.engine,"gestion");
    const signal={sin_acuse:"engine_timeout",incompleto:"engine_incomplete",distinto:"engine_incomplete",rechazo:"engine_rejected",cerrado:"engine_transport",demasiado_grande:"engine_size"}[failure];
    assert.equal(cause("blocked",steps),signal,failure);
    assert.ok(events.length<=2);
    if(failure==="demasiado_grande")assert.equal(events.length,0);
    if(events.length)sw.handle(ack(events.at(-1)));
    assert.notEqual(sw.engine,"gestion");
  }
});
test("la pantalla del teléfono distingue una carga fallida de una respuesta lista",()=>{
  const step=mobileToolProgress("select_engine");
  const status=mobileToolResult(step,JSON.stringify({loaded:false,patientSearch:{matchCount:1}}));
  assert.equal(status.phase,"error");
  assert.match(status.status,/herramientas/i);
  assert.equal(mobileToolResult(step,'{"loaded":true}').phase,"finished");
});

test("cada motor deja espacio para que OpenAI confirme la carga por el canal de voz",()=>{
  // El acuse devuelve la sesión completa: funciones e instructivo del motor más el instructivo de la voz. El 26-dic-2026
  // «gestion» (241.702 bytes) no recibió acuse y «clinico» (228.134) sí. Si un motor pasa de aquí, acortar o repartir;
  // no subir el tope sin comprobarlo con el servicio real.
  const limit=232000;
  for(const engine of NIZA_ENGINES){
    const bytes=size(engineUpdate(engineTools(all,engine),"speakdent_engine_1",instructions[engine]));
    assert.ok(bytes<=limit,`${engine}: ${bytes} de ${limit} bytes`);
  }
});

test("guardar un presupuesto carga su propio motor, más liviano que el que fallaba",async()=>{
  // Servicio simulado: aplica el cambio, pero no confirma si la sesión devuelta no cabe.
  const run=async catalog=>{
    const sent=[];
    const sw=new EngineSwitch(e=>{
      sent.push(e);
      queueMicrotask(()=>sw.handle(size(e)>235000 ? {type:"error",error:{message:"x"}} : ack(e)));
      return true;
    },catalog,25,instructions);
    return {sw,sent,result:await sw.ensure("save_budget_draft")};
  };
  const now=await run(all);
  assert.equal(now.result,undefined);
  assert.equal(now.sw.engine,"presupuestos");
  assert.equal(now.sent.length,1);
});

import {clinicalAreas,clinicalAreaForOrder} from "../lib/niza-clinical-areas.ts";
import {validEngineEvent,warningBytes} from "../lib/niza-engine-health.ts";

test("las cinco áreas cubren el catálogo autorizado completo, incluidos permisos reducidos",()=>{
  assert.match(instructions.clinico,/Si cambia el área/);
  assert.doesNotMatch(instructions.gestion,/Si cambia el área/);
  const examples=["Evoluciona la ficha","actualiza el periodontograma","consulta la dosis","busca la radiografía","revisa la anamnesis"];
  assert.deepEqual(examples.map(text=>clinicalAreaForOrder(text)),clinicalAreas);
  assert.equal(clinicalAreaForOrder("revisa la radiografía y el odontograma"),undefined);
  assert.equal(clinicalAreaForOrder("sí"),undefined);
  assert.equal(clinicalAreaForOrder("Hoy le hice una obturación en pieza 12"),undefined);
  assert.equal(clinicalAreaForOrder("el día de la última cita",true),"evolucion");
  assert.equal(clinicalAreaForOrder("una pieza",true),undefined);
  for(const allowed of [all,all.filter(t=>!t.name.startsWith("consult_"))]){
    const groups=clinicalAreas.map(area=>engineTools(allowed,"clinico",area));
    assert.deepEqual(new Set(groups.flat()),new Set(engineTools(allowed,"clinico")));
    for(const group of groups){
      assert.ok(engineTools(allowed,"directo").every(t=>group.includes(t)));
      assert.ok(size(engineUpdate(group,"speakdent_engine_1",instructions.clinico))<warningBytes);
    }
  }
  assert.deepEqual(new Set(NIZA_ENGINES.flatMap(e=>engineTools(all,e))),new Set(all));
});

test("cambia de área, recarga y recupera el catálogo sin transmitir contenido clínico",async()=>{
  const events=[],samples=[];
  const sw=new EngineSwitch(e=>{
    events.push(e);
    queueMicrotask(()=>sw.handle(ack(e,e.session.delegation.responses)));
    return true;
  },all,500,instructions);
  sw.observeLoads(s=>samples.push(s));
  assert.ok(await sw.prepare("clinico","dato privado","evolucion"));
  assert.equal(sw.describe(["manage_patient_image"])[0].loaded,false);
  assert.equal(await sw.ensure("manage_patient_image"),undefined);
  assert.equal(sw.clinicalArea,"imagenes");
  assert.ok(await sw.reload());
  assert.deepEqual(events[2].session.delegation.responses.tools,engineTools(all,"clinico","imagenes"));
  assert.ok(await sw.prepare("clinico","mixta"));
  assert.deepEqual(events[3].session.delegation.responses.tools,engineTools(all,"clinico"));
  assert.deepEqual(samples.map(s=>s.engine),["evolucion","imagenes","imagenes","clinico"]);
  assert.equal(JSON.stringify(samples).includes("privado"),false);
  samples.forEach((s,i)=>{
    assert.equal(s.bytes,size(events[i]));
    const event={...s,platform:"pc",build:0};
    assert.ok(validEngineEvent(event));
    for(const change of [{patient:5},{engine:"constructor"},{result:"texto"},{ms:-1},{platform:"otro"}])
      assert.equal(validEngineEvent({...event,...change}),false);
  });
  sw.observeLoads(()=>{throw Error("offline")});
  assert.ok((await sw.select("gestion")).loaded);
});
