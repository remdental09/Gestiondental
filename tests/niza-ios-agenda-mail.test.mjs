import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {internalAgendaRange} from "../lib/live-navigation.ts";
import {displayGate} from "../lib/live-display-gate.ts";
import {settledAppointmentMail,appointmentCommunicationBlocked,appointmentCommunicationTurn} from "../lib/niza-appointment-message.ts";
import {newAppointmentEmailSession,sendAppointmentEmail} from "../lib/live-appointment-email.ts";
import {classify,cause,device} from "../lib/niza-operations.ts";
import {checkedEffect} from "../lib/niza-verification.ts";
const day="2031-01-06", args={agendaRef:"app:13",day,time:"10:00",patientId:42};
const mail="send_appointment_email";
const preview={eventId:-13,patientId:42,startAt:day+"T13:00:00Z",email:"prueba@example.invalid",from:"sender@example.invalid",patientName:"Demo",day,time:"10:00",previousSentAt:null};
test("iPhone Safari: una fecha se consulta sin activar la vista",()=>{
  assert.equal(device("iPhone Safari",5).platform,"ios");
  assert.equal(displayGate({mobile:true,latest:"consulta la agenda",atCall:"",sameTurn:true}).allowed,false);
  assert.equal(displayGate({mobile:true,latest:"muéstrame la agenda",atCall:"",sameTurn:true}).allowed,true);
  assert.deepEqual(internalAgendaRange({day}),{from:day,to:day});
  assert.deepEqual(internalAgendaRange({day:"2031-01-12",view:"week"}),{from:day,to:"2031-01-12"});
  assert.equal(internalAgendaRange({day:"2031-02-29"}),null);
  const v={from:day,to:day,count:1,appointments:[args],signalsCheck:"complete",sources:{googleCheck:"live_enabled_calendars"},internalAccess:true};
  for(const name of ["list_agenda","open_agenda_date"]){
    assert.equal(classify(name,v,[]),"read");
    assert.equal(checkedEffect(name,"read",v,[],false),true);
    assert.equal(classify(name,{...v,count:0,appointments:[]} ,[]),"empty");
    assert.equal(classify(name,{...v,signalsCheck:"partial"},[]),"partial");
    assert.equal(classify(name,{...v,sources:{googleCheck:"imported_only"}},[]),"partial");
    assert.equal(classify(name,{},[{stage:"http",code:"ok",ms:42}]),"unknown");
  }
});
test("la orden completa define el canal y solo ella habilita el correo",()=>{
  for(const text of ["Envíale la cita por correo sin abrir pantallas","Manda el correo de confirmación","Envíala por correo"]){
    const mode=appointmentCommunicationTurn(null,text);
    assert.equal(mode,"email");
    assert.equal(appointmentCommunicationBlocked(mail,mode,false,text,false),false);
  }
  for(const text of ["no le envíes la cita por correo","no","detente","sin enviar correo"])
    assert.equal(appointmentCommunicationTurn("email",text),null);
  for(const mode of [null,"pending","whatsapp"])assert(appointmentCommunicationBlocked(mail,mode,false,"",false));
  for(const signal of ["appointment_channel","appointment_voice","display_gate","communication_gate"])
    assert.equal(cause("blocked",[{stage:signal,code:"blocked",ms:0},{stage:"context",code:"blocked",ms:0}]),signal);
});
test("correo directo: un solo POST con la cita verificada y aceptación del proveedor",async()=>{
  const session=newAppointmentEmailSession(),calls=[];
  const request=async(url,opts)=>{
    calls.push(opts.method??"GET");
    if(opts.method==="POST"){
      const data=JSON.parse(opts.body);
      assert.equal(data.expected.patientId,42);assert.equal(data.eventId,-13);
      return Response.json({delivery:"gmail_accepted"});
    }
    return Response.json({preview});
  };
  const result=await sendAppointmentEmail(args,false,session,()=>true,request);
  assert.equal(result.verified,true);assert.equal(result.sent,true);
  assert.equal((await sendAppointmentEmail(args,false,session,()=>true,request)).sent,false);
  assert.deepEqual(calls,["GET","POST"]);
});
test("una cita distinta, una interrupción o un reenvío sin confirmar no envían",async()=>{
  for(const [change,active] of [[{patientId:43},true],[{previousSentAt:"2030-01-01"},true],[{},false],[{email:""},true]]){
    let posts=0;
    const result=await sendAppointmentEmail(args,false,newAppointmentEmailSession(),()=>active,async(_url,opts)=>{
      if(opts.method==="POST")posts++;
      return Response.json({preview:{...preview,...change}});
    });
    assert.notEqual(result.sent,true);assert.equal(posts,0);
  }
});
test("enrutamiento móvil: no espera visual para lecturas ni navegación para la consulta interna",()=>{
  const s=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  assert.match(s,/if \(!agendaRead && !statusCall/);
  assert.match(s,/internalAgenda\?"list_agenda":item.name/);
  assert.match(s,/visibleAction&&!displayAllowed&&!internalRecord\?"display_gate"/);
  assert(s.indexOf("const communicationBlocked =")>s.indexOf("const displayAllowed ="));
  assert(s.indexOf("const range=internalAgenda?")<s.indexOf("} else if (internalRecord)"));
});

test("deltas de iPhone: solo una orden explícita, vigente y ya estable",()=>{
  const phrase="Niza, envíale el correo de confirmación de la cita sin abrir pantallas";
  assert(settledAppointmentMail(phrase,phrase,1000,3000));
  for(const text of ["correo","¿se envió el correo de la cita?","no le envíes el correo de cita",phrase+" pero espera",phrase+" si corresponde","manda la cita por WhatsApp"])
    assert.equal(settledAppointmentMail(text,text,1000,3000),false,text);
  assert.equal(settledAppointmentMail(phrase,phrase,1000,1200),false);
  assert.equal(settledAppointmentMail(phrase,phrase,1000,20000),false);
  assert.equal(settledAppointmentMail(phrase,"otra orden",1000,3000),false);
});
