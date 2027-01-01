import test from "node:test";
import assert from "node:assert/strict";
import {BudgetMailHandoff,nextBudgetMail} from "../lib/niza-budget-coordinator.ts";
import {BudgetAnnouncements,checkedAnnouncement} from "../lib/niza-receipts.ts";
import {compatibleRecovery} from "../lib/niza-transcript-recovery.ts";
import {EngineSwitch} from "../lib/niza-engines.ts";
import {checkBudgetMail} from "../scripts/check-niza-budget-mail.mjs";

const context={turn:5,scope:2,pause:1,patient:7};
const target={patientId:7,budgetId:41};
const receipt={...target,saved:true,verified:true,draftId:"test"};
const name="list_patient_budgets", order="Envíalo por correo";
function saved(extra={}){
  const h=new BudgetMailHandoff();
  h.remember("save_budget_draft",{...receipt,...extra},{patientId:7},context,0);
  return h;
}
test("cambio de motor, desvío administrativo y doce consultas producen solo una preparación",()=>{
  assert.deepEqual(checkBudgetMail(),{target,stops:11,drafts:"stop",reply:"Falta comprobar el envío del presupuesto."});
  assert.deepEqual(nextBudgetMail("Guarda el presupuesto y envíaselo al correo del paciente",receipt,7),target);
  assert.deepEqual(nextBudgetMail("Guárdalo y envíaselo por correo",receipt,7),target);
});
test("no trasladar permisos ni reutilizar referencias dudosas",()=>{
  for(const extra of [{verified:false},{failed:true},{patientId:8},{budgetId:0},{draftId:""}])
    assert.equal(saved(extra).route(name,{},order,context,5),undefined);
  for(const extra of [{pause:2},{patient:8},{scope:3},{turn:7}])
    assert.equal(saved().route(name,{},order,{...context,...extra},5),undefined);
  for(const text of ["No lo envíes","Sí","¿Se envió?","Envíalo por WhatsApp","Envíalo a otra persona","Manda el presupuesto 24"])
    assert.equal(saved().route(name,{},text,context,5),undefined);
  for(const args of [{patientId:8},{query:"otro"},{offset:1},{budgetId:24}])
    assert.equal(saved().route(name,args,order,context,5),undefined);
  assert.equal(saved().route(name,{},order,context,120001),undefined);
  for(const action of ["send_budget_email","open_patient_record","edit_budget_draft"]){
    const h=saved();
    h.route(action,{},order,context,1);
    assert.equal(h.route(name,{},order,context,2),undefined);
  }
});
test("un fallo administrativo orienta a preparar, nunca a ejecutar ni a repetir",()=>{
  const h=saved();
  const fail='{"ok":false}';
  assert.deepEqual(JSON.parse(h.afterAdminFailure(fail,order,context,1)).nextStep,
    {action:"prepare_budget_email",arguments:target,message:"Retoma el correo del presupuesto verificado. Espera la confirmación. No repitas gestión ni listas."});
  assert.equal(h.afterAdminFailure(fail,"No lo envíes",context,1),fail);
  assert.equal(h.afterAdminFailure(fail,order,{...context,patient:12},1),fail);
  const unknown='{"ok":false,"uncertain":true}';
  assert.equal(h.afterAdminFailure(unknown,order,context,1),unknown);
  assert.deepEqual(h.route(name,target,order,context,1),target);
});
test("sin orden de envío se limitan solo lecturas repetidas en el mismo turno",()=>{
  const h=saved();
  for(const expected of [undefined,undefined,"stop"])assert.equal(h.route(name,{},"Lista",context,2),expected);
  assert.equal(h.route(name,{},"Lista",{...context,turn:6},3),undefined);
});
test("la aceptación se acredita por comprobante válido, mismo presupuesto y paciente",()=>{
  const a=new BudgetAnnouncements(), text="El presupuesto fue enviado.";
  const proof={...target,sent:true,receiptVerified:true,receiptId:"00000000-0000-4000-8000-000000000001"};
  for(const extra of [{patientId:8},{budgetId:45},{receiptId:""},{receiptVerified:false},{replayed:true},{error:"error"}]){
    const output=checkedAnnouncement("send_budget_email",JSON.stringify({...proof,...extra}),target);
    assert.equal(JSON.parse(output).uncertain,true);
    a.observe(2,"send_budget_email",output,target);
    assert.ok(a.mailCorrection(2,text));
  }
  a.observe(2,"send_budget_email",JSON.stringify(proof),target);
  assert.equal(a.reply(2,text),text);
  a.begin(3,"Envía el presupuesto");
  a.observe(2,"send_budget_email",JSON.stringify(proof),target);
  assert.ok(a.mailCorrection(3,"Enviado."));
  assert.equal(a.mailCorrection(3,"¿Envío el presupuesto?"),undefined);
  assert.equal(a.mailCorrection(3,"No se envió el presupuesto."),undefined);
});
test("compatibilidad de audio acotada al canal, nunca cambia cifras o negativas",()=>{
  const p="Envía el presupuesto por e-mail";
  assert.ok(compatibleRecovery(p,"Envía el presupuesto por correo electrónico"));
  assert.ok(compatibleRecovery("Guarda el presupuesto y envíase","Guarda el presupuesto y envíaselo"));
  for(const t of ["No envíes el presupuesto por correo","Envía el presupuesto 5 por correo","Envía el presupuesto por correo a otro"])
    assert.equal(compatibleRecovery(p,t),false);
});
test("paquete móvil grande evita el primer intento combinado y espera ambos acuses",async()=>{
  for(const mobile of [true,false]){
    const events=[];
    const engine=new EngineSwitch(e=>{
      events.push(e.session.delegation.responses);
      queueMicrotask(()=>engine.handle({type:"session.updated",client_event_id:e.event_id,session:e.session}));
      return true;
    },[{name:"list_patient_budgets",description:"x".repeat(104000)}],100,{presupuestos:"y".repeat(82000)});
    if(mobile)engine.useMobileBudgetPatches();
    assert.equal((await engine.select("presupuestos")).loaded,true);
    assert.equal(events.length,mobile?2:1);
    assert.ok(events[0].instructions);
    assert.ok(events.at(-1).tools);
    if(mobile)assert.equal(events[0].tools,undefined);
  }
});
