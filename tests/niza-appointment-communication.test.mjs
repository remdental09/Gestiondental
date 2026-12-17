import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appointmentCommunicationTurn, appointmentCommunicationBlocked, prepareAppointmentWhatsApp, isPreparedWhatsAppUrl, APPOINTMENT_WHATSAPP } from "../lib/niza-appointment-message.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";

const now = new Date("2026-12-17T15:00:00Z");
const base = { source:"app", id:100, patientId:17, patientName:"Paciente Ficticia", phone:"+56 9 1234 5678", day:"2026-12-31", start:"22:00", status:"agendada", google:false, reason:"No incluir información clínica" };
const rows = [base,{...base,id:101,start:"23:30",declined:true},{...base,id:102,day:"2027-01-06",start:"10:00"}];
const args = { agendaRef:"app:100",patientId:17,day:"2026-12-31",time:"22:00" };

test("tres citas: el recordatorio usa la hora elegida y no confirma asistencia ni envía",()=>{
  const before=JSON.stringify(rows);
  const result=prepareAppointmentWhatsApp(rows,args,true,now);
  assert.equal(result.prepared,true);
  assert.equal(result.sent,false);
  assert.equal(result.requiresManualSend,true);
  assert.ok(isPreparedWhatsAppUrl(result.whatsappUrl));
  const url=new URL(result.whatsappUrl);
  assert.equal(url.hostname,"wa.me");
  assert.equal(url.pathname,"/56912345678");
  const message=url.searchParams.get("text");
  assert.match(message,/Paciente.*31 de diciembre.*22:00/);
  assert.doesNotMatch(message,/23:30|información clínica|confirmada/);
  assert.equal(JSON.stringify(rows),before);
});

test("se rechaza otra ficha, hora modificada, cita pasada, declinada, teléfono inválido y Google sin verificar",()=>{
  for(const data of [{...args,patientId:18},{...args,time:"23:30"},{...args,agendaRef:"app:101",time:"23:30"},{...args,day:"2026-12-01"}]) {
    assert.equal(prepareAppointmentWhatsApp(rows,data,true,now).prepared,false);
  }
  for(const change of [{phone:""},{status:"cancelada"},{patientId:null},{google:true}]){
    const result=prepareAppointmentWhatsApp([{...base,...change}],args,false,now);
    assert.equal(result.prepared,false);
    assert.equal(result.sent,false);
    assert.ok(!("whatsappUrl" in result));
  }
  assert.equal(isPreparedWhatsAppUrl("https://evil.example/?text=x"),false);
});

test("conserva el objetivo al elegir fecha, preguntar, cerrar una ventana y escoger WhatsApp",()=>{
  let state=null;
  const step=text=>state=appointmentCommunicationTurn(state,text);
  assert.equal(step("Envíale la hora a Paciente Ficticia de la cita"),"pending");
  assert.equal(step("Del 31 a las 22"),"pending");
  assert.equal(appointmentCommunicationBlocked("set_appointment_status",state,false,"Del 31 a las 22",false),true);
  assert.equal(appointmentCommunicationBlocked("press_button",state,false,"Del 31 a las 22",false),true);
  assert.equal(appointmentCommunicationBlocked("open_patient_record",state,false,"Del 31 a las 22",true),true);
  assert.equal(step("Por qué la abriste"),"pending");
  assert.equal(appointmentCommunicationBlocked("close_window",state,false,"Por qué la abriste",false),true);
  assert.equal(step("Ciérrala"),"pending");
  assert.equal(appointmentCommunicationBlocked("close_window",state,false,"Ciérrala",false),false);
  assert.equal(appointmentCommunicationBlocked("close_window",state,false,"Confirmo",false),true);
  assert.equal(appointmentCommunicationBlocked("close_window",state,false,"Confirmo",false,true),false);
  assert.equal(step("Mándale la hora por wasap"),"whatsapp");
  assert.equal(step("Envíala desde SpeakDent"),"whatsapp");
  assert.equal(step("No por correo"),"whatsapp");
  assert.equal(appointmentCommunicationBlocked(APPOINTMENT_WHATSAPP,state,false,"Envíala desde SpeakDent",false),false);
  assert.equal(appointmentCommunicationBlocked("press_button",state,true,"Muéstrame la agenda",false),true);
  assert.equal(appointmentCommunicationBlocked("open_agenda_date",state,true,"Muéstrame la agenda",true),false);
  assert.equal(step("Marca la cita como confirmada"),null);
  assert.equal(appointmentCommunicationBlocked("set_appointment_status",state,false,"Marca la cita",false),false);
  assert.equal(appointmentCommunicationBlocked(APPOINTMENT_WHATSAPP,"pending",false,"Del 31",false),true);
});

test("el mismo permiso de navegación se usa una sola vez y no vale para otro formulario",()=>{
  const scoped={section:"Agenda",sourceSection:"Ficha clínica",sourcePatient:17,editRevision:2,epoch:3};
  const offered=askVoiceConfirmation("open_section",scoped,"¿Salir de la ficha?");
  assert.equal(takeVoiceConfirmation("open_section",{...scoped,confirmationId:offered.confirmationId}),true);
  assert.equal(takeVoiceConfirmation("open_section",{...scoped,confirmationId:offered.confirmationId}),false);
  const newOffer=askVoiceConfirmation("open_section",scoped,"¿Salir de la ficha?");
  assert.equal(takeVoiceConfirmation("open_section",{...scoped,editRevision:3,confirmationId:newOffer.confirmationId}),false);
});

test("el ejecutor común prepara en el servidor, no usa clics y no pasa el enlace privado al modelo",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const panel=read("components/gpt-live-panel.tsx"), route=read("app/api/live/action/route.ts");
  assert.match(panel,/const directCommunication = item.name===APPOINTMENT_WHATSAPP/);
  assert.match(panel,/else if \(!retryReasoning && !engineCall && directCommunication\) try/);
  assert.match(panel,/const \{whatsappUrl:_privateLink,\.\.\.receipt\}=result/);
  assert.match(panel,/href=\{appointmentWhatsApp.url\}/);
  assert.match(route,/loadAgendaRange\(user.userId, day, day, false\)/);
  assert.match(route,/prepareAppointmentWhatsApp\(rows, args, googleChecked\)/);
  assert.match(read("lib/live-context-route.ts"),/inNizaChat\(field\)/);
  assert.match(read("lib/live-context-route.ts"),/inNizaChat\(node\)/);
  assert.match(panel,/navigationTool \? scopeNavigation\(\) : callArgs/);
});
