import test from "node:test";
import assert from "node:assert/strict";
import { singleListedBudget, resolveBudgetSave, runBudgetSave, recoverSaveFromBudgetStatus } from "../lib/niza-budget-save.ts";
import { NizaTrace } from "../lib/live-diagnostic-trace.ts";
import { diagnosticSample } from "../lib/live-diagnostics.ts";
import { incidentFromTrace } from "../lib/live-diagnostic-history.ts";
const ready={ok:true,prepared:true,saved:false,patientId:7,draftId:"d1",revision:"2"};
const saved={ok:true,saved:true,verified:true,patientId:7,draftId:"d1",budgetId:42};

test("guardar recupera la identidad y revisión actuales del borrador activo", async () => {
  const calls=[];
  const handler=async(name,args)=>{calls.push([name,args]);return ready;};
  assert.deepEqual(await resolveBudgetSave("Guárdalo",{},7,handler,()=>true),{args:{patientId:7,draftId:"d1",revision:"2"}});
  assert.deepEqual(calls,[["get_budget_draft",{patientId:7}]]);
});
test("no autoriza sin orden, con otro paciente ni con revisión antigua", async () => {
  const handler=async()=>ready;
  for(const [text,args,id] of [["No lo guardes",{},7],["Guárdalo",{patientId:8},7],["Guárdalo",{revision:"1"},7],["Guárdalo",{draftId:"otro"},7]]) {
    assert.ok("error" in await resolveBudgetSave(text,args,id,handler,()=>true));
  }
});
test("un borrador de otro paciente requiere identificar también al paciente exacto",async()=>{
  const other={...ready,patientId:8,draftId:"d2"};
  const reads=async()=>other;
  assert.equal((await resolveBudgetSave("Guárdalo",{draftId:"d2"},7,reads,()=>true)).reason,"patient_mismatch");
  assert.deepEqual(await resolveBudgetSave("Guarda el presupuesto de la ficha ficticia",{draftId:"d2",patientId:8},7,reads,()=>true),{args:{patientId:8,draftId:"d2",revision:"2"}});
});
test("al retomar otro canal pregunta al motor y conserva motivos y opciones de borradores", async () => {
  const calls=[];
  const found=await resolveBudgetSave("Guárdalo",{},null,async(name,args)=>{calls.push(args);return ready;},()=>true);
  assert.deepEqual(found,{args:{patientId:7,draftId:"d1",revision:"2"}});
  assert.deepEqual(calls,[{}]);
  const several={ok:false,reason:"several_drafts",needsChoice:true,drafts:[{draftId:"d1"},{draftId:"d2"}],message:"Hay 2 borradores sin guardar."};
  const result=await resolveBudgetSave("Guárdalo",{},null,async()=>several,()=>true);
  assert.equal(result.reason,"several_drafts");assert.deepEqual(result.details.drafts,several.drafts);
});
test("una lectura tardía no autoriza guardar", async () => {
  let active=true;
  const result=await resolveBudgetSave("Guardar presupuesto",{},7,async()=>{active=false;return ready;},()=>active);
  assert.equal(result.reason,"save_context_changed");
});
const harness=(text,patch={})=>{
  const calls=[], offers=[];
  const trace=new NizaTrace("save_budget_draft",0);
  const options={text:()=>text,supplied:{},activePatient:7,handler:async(name,args,approved)=>{calls.push({name,args,approved});return name==="get_budget_draft"?ready:saved;},
    current:()=>true,confirmed:false,offerConfirmation:args=>{offers.push(args);return {needsVoiceConfirmation:true,confirmationId:"token",arguments:args};},trace,...patch};
  return {calls,offers,trace,options};
};
test("primera orden directa desde voz o texto envía exactamente una escritura, sin pedir otro sí",async()=>{
  for(const phrase of ["Guárdalo","Guardar presupuesto","Termínalo","Déjalo listo","Confirma el presupuesto"]){
    const h=harness(phrase);
    const result=await runBudgetSave(h.options);
    assert.equal(result.verified,true,phrase);
    assert.deepEqual(h.calls,[{name:"get_budget_draft",args:{patientId:7},approved:undefined},{name:"save_budget_draft",args:{patientId:7,draftId:"d1",revision:"2"},approved:true}],phrase);
    assert.equal(h.offers.length,0);
    assert.equal(diagnosticSample("save_budget_draft",JSON.stringify(result),100).outcome,"verified");
  }
});
test("un sí aislado pide una confirmación vinculada a la revisión; solo el sí posterior autorizado escribe",async()=>{
  const first=harness("Sí");
  const question=await runBudgetSave(first.options);
  assert.equal(question.needsVoiceConfirmation,true);assert.equal(question.saved,false);
  assert.deepEqual(first.offers,[{patientId:7,draftId:"d1",revision:"2"}]);
  assert.equal(first.calls.length,1);
  const second=harness("Sí",{confirmed:true,supplied:question.arguments});
  assert.equal((await runBudgetSave(second.options)).verified,true);assert.equal(second.calls.length,2);
  const denied=harness("No",{confirmed:true,supplied:question.arguments});
  assert.equal((await runBudgetSave(denied.options)).reason,"save_intent_required");assert.equal(denied.calls.length,0);
});
test("la misma frase puede completarse mientras se lee, pero un turno cancelado o negado no escribe",async()=>{
  for(const [final,valid,expected] of [["Guarda el presupuesto.",true,true],["No lo guardes",true,false],["Guárdalo",false,false]]){
    let phrase="Guárdalo",active=true,writes=0;
    const h=harness(phrase,{text:()=>phrase,current:()=>active,handler:async(name)=>{if(name==="get_budget_draft"){phrase=final;active=valid;return ready;}writes++;return saved;}});
    const result=await runBudgetSave(h.options);
    assert.equal(result.saved,expected);assert.equal(writes,expected?1:0);
  }
});
test("un error de lectura no se confunde con un borrador inexistente ni pierde las opciones",async()=>{
  for(const answer of [{ok:false,reason:"permission",message:"No autorizado"},{ok:false,reason:"several_drafts",needsChoice:true,drafts:[{draftId:"d1"},{draftId:"d2"}],message:"Elige un borrador"},{ok:true,patientId:7,revision:"2"}]){
    const h=harness("Guárdalo",{handler:()=>answer});
    const result=await runBudgetSave(h.options);
    assert.equal(result.saved,false);
    assert.equal(result.reason,answer.reason??"draft_response_invalid");
    assert.deepEqual(result.drafts,answer.drafts);
    const sample=diagnosticSample("save_budget_draft",JSON.stringify(result),10);
    const incident=incidentFromTrace(h.trace.finish(JSON.stringify(result)),sample);
    if(answer.needsChoice)assert.equal(incident,null);
    else assert.equal(incident.group,"budget");
    assert.doesNotMatch(JSON.stringify(incident),/d1|No autorizado/);
  }
});
test("una consulta de estado solo recupera la orden explícita pendiente del borrador ya identificado",()=>{
  assert.equal(recoverSaveFromBudgetStatus("Guárdalo",{},"d1",7,false),true);
  assert.equal(recoverSaveFromBudgetStatus("¿Está guardado?",{},"d1",7,false),false);
  assert.equal(recoverSaveFromBudgetStatus("Guarda la receta",{},"d1",7,false),false);
  assert.equal(recoverSaveFromBudgetStatus("Guárdalo",{patientId:8},"d1",7,false),false);
  assert.equal(recoverSaveFromBudgetStatus("Guárdalo",{},"d1",7,true),false);
  assert.equal(recoverSaveFromBudgetStatus("Guárdalo",{},null,7,false),false);
  for(const text of ["¿Por qué falla guardar el presupuesto?","¿Es necesario guardar este presupuesto?","Revisa si guardar el presupuesto funciona","Quiero guardar el presupuesto de Ana, pero primero revisa los valores","Guarda el presupuesto de otra ficha"])
    assert.equal(recoverSaveFromBudgetStatus(text,{},"d1",7,false),false,text);
});

test("la consulta de guardado no lee ni escribe; una orden nominada requiere identidad específica",async()=>{
  for(const text of ["¿Por qué falla guardar el presupuesto?","¿Es necesario guardar el presupuesto?","Revisa si guardar el presupuesto funciona","Quiero guardar el presupuesto de Ana, pero primero revisa los valores"]){
    const h=harness(text);assert.equal((await runBudgetSave(h.options)).reason,"save_intent_required",text);assert.equal(h.calls.length,0,text);
  }
  const named=harness("Guarda el presupuesto de otra ficha");
  assert.equal((await runBudgetSave(named.options)).reason,"draft_identity_required");assert.equal(named.calls.length,0);
});

test("recuperar desde estado confirma la frase final y nunca guarda un borrador fijado por una frase parcial",async()=>{
  const options={supplied:{draftId:"d1",patientId:7},contextualRecovery:true};
  for(const final of ["Guarda el presupuesto de otra ficha","¿Por qué falla guardar el presupuesto?","Sí"]){
    const h=harness(final,options);
    assert.equal((await runBudgetSave(h.options)).reason,"save_intent_required",final);assert.equal(h.calls.length,0,final);
  }
  let text="Guarda el presupuesto",writes=0;
  const h=harness(text,{...options,text:()=>text,handler:async name=>{if(name==="get_budget_draft"){text="Guarda el presupuesto de otra ficha";return ready;}writes++;return saved;}});
  assert.equal((await runBudgetSave(h.options)).reason,"save_intent_required");assert.equal(writes,0);
  const authorized=harness("Guárdalo",options);assert.equal((await runBudgetSave(authorized.options)).verified,true);
});

test("no permite que el modelo autorice por su cuenta un guardado sin precio",async()=>{
  const plain=harness("Guárdalo",{supplied:{allowUndefinedValues:true}});
  await runBudgetSave(plain.options);
  assert.equal(plain.calls.at(-1).args.allowUndefinedValues,undefined);
  for(const [phrase,confirmed] of [["Guárdalo sin precio",false],["Sí",true]]){
    const h=harness(phrase,{supplied:{allowUndefinedValues:true},confirmed});await runBudgetSave(h.options);
    assert.equal(h.calls.at(-1).args.allowUndefinedValues,true);
  }
  const query=harness("¿Se puede guardar este presupuesto?");
  assert.equal((await runBudgetSave(query.options)).reason,"save_intent_required");
  assert.equal(query.calls.length,0);
  const comment=harness("Guarda el presupuesto con prestaciones sin precio que me preocupan",{supplied:{draftId:"d1",patientId:7,allowUndefinedValues:true}});
  await runBudgetSave(comment.options);
  assert.equal(comment.calls.at(-1).name,"save_budget_draft");assert.equal(comment.calls.at(-1).args.allowUndefinedValues,undefined);
});

test("guardar y enviar en una sola frase guarda una vez sin autorizar el correo",async()=>{
  for(const phrase of ["Ok guarda y envíalo","Guárdalo y envíalo","Guarda el presupuesto y envíalo","Niza, guarda el presupuesto y mándalo"]){
    const h=harness(phrase);
    const result=await runBudgetSave(h.options);
    assert.equal(result.verified,true,phrase);
    assert.deepEqual(h.calls.map(c=>c.name),["get_budget_draft","save_budget_draft"],phrase);
    assert.equal(h.offers.length,0);
    const recovered=harness(phrase,{contextualRecovery:true,supplied:{patientId:7,draftId:"d1"}});
    assert.equal((await runBudgetSave(recovered.options)).verified,true,phrase);
  }
  for(const phrase of ["No lo guardes y envíalo","Cuando esté listo, guárdalo y envíalo","Guarda la receta y envíala","¿Cómo guardo el presupuesto y lo envío?"]){
    const h=harness(phrase);
    assert.equal((await runBudgetSave(h.options)).reason,"save_intent_required",phrase);
    assert.equal(h.calls.length,0,phrase);
  }
});


test("guardar desde el editor usa su borrador aunque exista otro recordado",async()=>{
  for(const phrase of ["Pulsa Guardar","Guárdalo sin precio","Guárdalo"]){
    const calls=[];
    const visible={...ready,draftId:"visible-b",patientId:9,revision:"4"};
    const h=harness(phrase,{editorControl:true,activePatient:null,supplied:{},handler:async(name,args,approved)=>{
      calls.push({name,args,approved});
      return name==="get_budget_draft"?visible:{...saved,draftId:"visible-b",patientId:9};
    }});
    assert.equal((await runBudgetSave(h.options)).verified,true,phrase);
    assert.deepEqual(calls[0],{name:"get_budget_draft",args:{},approved:undefined});
    assert.deepEqual(calls[1],{name:"save_budget_draft",args:{draftId:"visible-b",patientId:9,revision:"4",...(phrase.includes("sin precio")?{allowUndefinedValues:true}:{})},approved:true});
  }
  const denied=harness("No pulses Guardar",{editorControl:true,activePatient:null});
  assert.equal((await runBudgetSave(denied.options)).reason,"save_intent_required");
  assert.equal(denied.calls.length,0);
});

test("cambiar el editor durante la lectura impide guardar",async()=>{
  let active=true,writes=0;
  const h=harness("Pulsa Guardar",{editorControl:true,activePatient:null,current:()=>active,handler:async name=>{
    if(name==="get_budget_draft"){active=false;return ready;}
    writes++;return saved;
  }});
  assert.equal((await runBudgetSave(h.options)).reason,"save_context_changed");
  assert.equal(writes,0);
});

test("voz sin transcripción: sigue la ruta del chat (pregunta hablada atada al borrador) y no deja un «pendiente»", async () => {
  const calls=[];
  const handler=async(name,args)=>{calls.push(name);return name==="get_budget_draft"?{ok:true,draftId:"d1",patientId:7,revision:"3"}:{ok:true,saved:true,verified:true,budgetId:5}};
  const base={text:()=>"",supplied:{},activePatient:7,handler,current:()=>true,transcriptMissing:true,offerConfirmation:input=>({needsVoiceConfirmation:true,confirmationId:"c1",arguments:input})};
  const offer=await runBudgetSave({...base,confirmed:false});
  assert.equal(offer.saved,false);assert.equal(offer.needsVoiceConfirmation,true);
  assert.deepEqual(offer.arguments,{patientId:7,draftId:"d1",revision:"3"});
  assert.ok(!calls.includes("save_budget_draft"),"no guarda sin el sí");
  const done=await runBudgetSave({...base,confirmed:true});
  assert.equal(done.verified,true);assert.ok(calls.includes("save_budget_draft"));
  // Con transcripción que no ordena guardar, sigue sin guardar.
  const none=await runBudgetSave({...base,text:()=>"Cuéntame del clima",transcriptMissing:false,confirmed:false});
  assert.equal(none.saved,false);assert.equal(none.reason,"save_intent_required");
});

test("guardar como la receta: la llamada de Niza basta (sin transcripción ni pregunta) y solo una negativa explícita la frena", async () => {
  const calls=[];
  const handler=async(name)=>{calls.push(name);return name==="get_budget_draft"?{ok:true,draftId:"d1",patientId:7,revision:"3"}:{ok:true,saved:true,verified:true,budgetId:5}};
  const base={supplied:{},activePatient:7,handler,current:()=>true,confirmed:false,trustModelCall:true,offerConfirmation:()=>{throw new Error("no debe preguntar")}};
  for (const said of ["", "Puede guardarlo?", "Déjalo listo", "Sí", "Guárdalo, no lleva descuento"]) {
    calls.length=0;
    const r=await runBudgetSave({...base,text:()=>said});
    assert.equal(r.verified,true,said);assert.ok(calls.includes("save_budget_draft"),said);
  }
  for (const said of ["No lo guardes", "Todavía no", "Espera", "Guárdalo después"]) {
    calls.length=0;
    const r=await runBudgetSave({...base,text:()=>said});
    assert.equal(r.saved,false,said);assert.ok(!calls.includes("save_budget_draft"),said);
  }
});

test("con un editor visible, la llamada de Niza también basta (sin texto) y una negativa lo frena", async () => {
  const calls=[];
  const handler=async(name)=>{calls.push(name);return name==="get_visible_budget_draft"||name==="get_budget_draft"?{ok:true,draftId:"dB",patientId:7,revision:"9"}:{ok:true,saved:true,verified:true,budgetId:6}};
  const base={supplied:{},activePatient:null,handler,current:()=>true,confirmed:false,trustModelCall:true,editorControl:true,offerConfirmation:()=>{throw new Error("no debe preguntar")}};
  const ok=await runBudgetSave({...base,text:()=>""});
  assert.equal(ok.verified,true);
  calls.length=0;
  const denied=await runBudgetSave({...base,text:()=>"No lo guardes"});
  assert.equal(denied.saved,false);assert.ok(!calls.includes("save_budget_draft"));
});

test("Lista por voz conserva solo una identidad y detiene una revisión modificada",async()=>{
  const draft={draftId:"d1",patientId:7,revision:"r1",status:"ready",title:"Ejemplo"};
  const list={ok:true,count:1,drafts:[draft]};
  const target=singleListedBudget(list,7);
  assert.deepEqual(target,{draftId:"d1",patientId:7,revision:"r1"});
  assert.equal(singleListedBudget(list,8),null);
  for(const invalid of [{...list,count:2,drafts:[draft,draft]},{...list,ok:false},{...list,count:0,drafts:[]},
      ...[{revision:""},{status:"saved"},{status:"uncertain"},{patientId:null}].map(change=>({...list,drafts:[{...draft,...change}]}))])
    assert.equal(singleListedBudget(invalid,undefined),null);
  const result=await runBudgetSave({supplied:target,activePatient:7,text:()=>"Guarda el presupuesto",current:()=>true,
    confirmed:false,contextualRecovery:true,offerConfirmation:()=>assert.fail(),
    handler:name=>{assert.equal(name,"get_budget_draft");return {...draft,ok:true,revision:"r2"};}});
  assert.equal(result.reason,"stale_revision");
});
