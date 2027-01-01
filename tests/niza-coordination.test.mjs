import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dispatchPlan} from "../lib/niza-dispatch.ts";
import {accountRead, coordinationScope, detachedRead, screenChangeBlocks} from "../lib/niza-coordination.ts";
import {recoverAction} from "../lib/niza-recovery.ts";
import {LiveStopLedger} from "../lib/live-stop-ledger.ts";

const changed = {patientChanged:true,sensitiveTurnChanged:false,editChanged:false};
const scope = (name,args={},extra={}) => coordinationScope({name,args,finalOrder:true,...extra});
const exact = {patientId:42,day:"2027-01-04",time:"10:00",agendaRef:"app:77"};
const panel = readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");

test("regresión: búsqueda y agenda no se deniegan si cambia la ficha visible",()=>{
  for (const name of ["find_patient","list_agenda","agenda_confirmations","get_appointment_availability","search_agenda_availability",
    "list_app_appointments","list_agenda_blocks","search_budget_tariffs","list_team","get_finance_report"]) {
    assert.equal(accountRead(name,{}),true,name);
    assert.equal(screenChangeBlocks(scope(name),changed),false,name);
  }
  assert.match(panel,/screenChangeBlocks\(callScope,\{/);
  assert.match(panel,/const callScope=parsedInput\?coordinationScope\(/);
});
test("lectura explícita conserva el destinatario capturado, incluso si cambió la ficha",()=>{
  for (const name of ["get_patient_record","list_patient_evolutions","get_evolution","get_dental_chart","list_patient_images","list_patient_payments","list_budget_treatments","list_clinical_documents"]) {
    assert.equal(scope(name,{patientId:42},{explicitPatient:42}),"identified-read",name);
    assert.equal(screenChangeBlocks(scope(name,{patientId:42},{explicitPatient:42}),changed),false,name);
    for (const wrong of [undefined,0,-1,41,"42",NaN]) {
      assert.equal(screenChangeBlocks(scope(name,{patientId:42},{explicitPatient:wrong}),changed),true,name);
    }
    assert.equal(scope(name,{}, {explicitPatient:42}),"screen",name);
    assert.equal(scope(name,{patientId:43},{explicitPatient:42}),"screen",name);
  }
});
test("una lectura sin pantalla no espera la carga de fichas, ni cambia un formulario",()=>{
  assert.equal(accountRead("manage_clinic_operations",{action:"list",area:"aranceles"}),true);
  assert.equal(accountRead("manage_clinic_operations",{action:"capabilities"}),true);
  assert.equal(accountRead("manage_clinic_operations",{action:"prepare",operation:"digest_send"}),false);
  assert.equal(accountRead("manage_clinic_operations",{action:"apply",reviewId:"r"}),false);
  assert.equal(dispatchPlan("manage_clinic_operations",{action:"list",area:"aranceles"}).requiresRecords,false);
  assert.equal(dispatchPlan("manage_clinic_operations",{action:"apply"}).requiresRecords,true);
  assert.match(panel,/!recordsReadyRef\.current && queued\.requiresRecords/);
  assert.match(panel,/const recordsMissing = !recordsReadyRef\.current && dispatch\.requiresRecords/);
  assert.match(panel,/\(!independentRead \|\| originalView\(\)\)/);
  assert.match(panel,/const present = async[^\n]+\n\s*if \(independentRead && !originalView\(\)\) return;/);
});
test("una apertura de agenda interna con fecha y orden final es lectura; mostrar sigue ligado a pantalla",()=>{
  assert.equal(scope("open_agenda_date",{}, {internalAgendaRead:true}),"account-read");
  assert.equal(scope("open_agenda_date",{}, {internalAgendaRead:true,finalOrder:false}),"screen");
  assert.equal(scope("open_agenda_date",{}, {internalAgendaRead:false}),"screen");
  assert.equal(scope("open_patient_record",{patientId:42},{explicitPatient:42}),"screen");
});
test("la cita y el correo con identidad y turno final no dependen de la pantalla",()=>{
  for (const name of ["create_appointment","send_appointment_email","prepare_appointment_whatsapp"]) {
    assert.equal(scope(name,exact,{explicitPatient:42}),"direct-agenda");
    assert.equal(detachedRead(scope(name,exact,{explicitPatient:42})),false);
    assert.equal(screenChangeBlocks(scope(name,exact,{explicitPatient:42}),changed),false);
    assert.equal(scope(name,exact,{explicitPatient:42,finalOrder:false}),"screen");
    assert.equal(scope(name,exact,{explicitPatient:43}),"screen");
    assert.equal(scope(name,{...exact,time:"mañana"},{explicitPatient:42}),"screen");
    assert.equal(scope(name,{...exact,day:""},{explicitPatient:42}),"screen");
  }
  assert.equal(scope("send_appointment_email",{...exact,agendaRef:""},{explicitPatient:42}),"screen");
  assert.match(panel,/\(mailComplete\(\)\|\|!mailAnswered&&courteous\(\)\) && !uiPausedRef\.current && !stopLedgerRef\.current\.stopped/);
  assert.match(panel,/\(mailAnswered\|\|authorizedText===utteranceRef\.current\|\|courteous\(\)\) && \(directAgendaAction \|\| originScope===handoffScope\.current\)/);
  assert.match(panel,/sendAppointmentEmail\(callArgs,voiceApproved,appointmentEmailSession\.current,active/);
});
test("ninguna modificación clínica, cobro, gestor, clic o escritura no clasificada gana una excepción",()=>{
  for (const name of ["save_budget_draft","save_clinical_review","fill_clinical_document","save_periodontal_exam","mark_teeth",
    "set_tooth_status","register_budget_payment","manage_patient_finance","manage_clinic_operations","move_app_appointment",
    "cancel_app_appointment","delete_reminder","read_clinical_file","press_button","click","unknown_tool"]) {
    const x=scope(name,{...exact, action:"apply"},{explicitPatient:42});
    assert.equal(x,"screen",name);
    assert.equal(screenChangeBlocks(x,changed),true,name);
    assert.equal(screenChangeBlocks(x,{...changed,patientChanged:false,sensitiveTurnChanged:true}),true,name);
    assert.equal(screenChangeBlocks(x,{...changed,patientChanged:false,editChanged:true}),true,name);
  }
});
test("parar al profesional sigue impidiendo ejecutar una escritura de cita aunque sea independiente",()=>{
  const ledger=new LiveStopLedger();
  ledger.queued("c","create_appointment");ledger.stop("stop_tool");
  assert.equal(scope("create_appointment",exact,{explicitPatient:42}),"direct-agenda");
  assert.equal(ledger.blocks("c","write","create_appointment"),true);
  assert.equal(ledger.blocks("r","read","list_agenda"),false);
  assert.match(panel,/stopLedgerRef\.current\.blocks\(item\.call_id, toolKind\(item\.name\), item\.name\)/);
});
test("recuperación real de lectura con mock HTTP y cambio de ficha: respuesta y un único reintento",async()=>{
  let screen=1, n=0;
  const read=scope("find_patient",{query:"Paciente ficticio"});
  const current=()=>detachedRead(read)||screen===1;
  const outcome=await recoverAction("find_patient",{query:"Paciente ficticio"},async()=>{
    if(++n===1){screen=2;return {status:503,body:{}};}
    return {status:200,body:{matchCount:1}};
  },current,async()=>{});
  assert.equal(outcome.body.matchCount,1);
  assert.equal(n,2);
  assert.match(panel,/\(independentRead \|\| item\.name === "create_appointment"/);
});
test("el mismo mecanismo no reenvía una cita incierta",async()=>{
  let writes=0;
  const result=await recoverAction("create_appointment",{...exact,minutes:30},async name=>{
    if(name==="create_appointment"){writes++;throw Error("red simulada");}
    return {status:200,body:{appointments:[]}};
  },()=>true,async()=>{});
  assert.equal(writes,1);
  assert.equal(result.body.uncertain,true);
});
test("el permiso de mostrar no se transforma en una condición de escritura o lectura",()=>{
  assert.match(panel,/visibleAction && !displayAllowed && !internalRecord/);
  assert.match(panel,/const blocked = unavailable \?\? recordScope\.problem \?\? \(clinicalStop\?\.stopped \? clinicalStop : lateConfirmationStop \?\? \(reviewStands\(\) \? undefined : clinicalStop\)\) \?\? \(stoppedByHuman/);
  assert.match(panel,/voiceApproved = !taskStop/);
});

test("el instructivo distingue explícitamente abrir y consultar en el teléfono",()=>{
  const instructions=readFileSync(new URL("../lib/niza-instructions.ts",import.meta.url),"utf8");
  assert.match(instructions,/En escritorio, cuando el profesional pida ver, abrir o mostrar/);
  assert.match(instructions,/En teléfono, abrir o consultar no autoriza mostrar: usa acceso interno y lecturas directas/);
  assert.doesNotMatch(instructions,/Cuando el profesional pida ver, abrir o mostrar una sección o algo de una ficha[^.]+muéstralo en pantalla/);
});
