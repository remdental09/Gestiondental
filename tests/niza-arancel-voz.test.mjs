import test from "node:test";
import assert from "node:assert/strict";
import {backgroundRead} from "../lib/niza-background.ts";
import {tariffPage} from "../lib/niza-tariff-page.ts";
import {matchTariff} from "../lib/budget-one-step.ts";
import {resumesWork} from "../lib/live-order-resume.ts";
import {mobileMailDecision,newAppointmentEmailSession} from "../lib/live-appointment-email.ts";
const own={key:"custom:1",label:"Profilaxis",original:"Profilaxis",price:32000,group:"General",unit:"session",favorite:false};
const base={...own,key:"catalog:123",price:null,favorite:true};
test("La pregunta de precio no edita el borrador",()=>{
 const read=s=>backgroundRead("make_budget",'{"items":[{"treatment":"Profilaxis"}]}',false,s);
 assert.equal(JSON.parse(read("¿Cuánto cuesta la profilaxis?")?.arguments??"{}").query,"profilaxis");
 assert.equal(JSON.parse(read("Cuánto vale una profilaxis en el presupuesto por favor").arguments).query,"profilaxis");
 assert.equal(JSON.parse(read("Léeme mis prestaciones").arguments).source,"custom");
 for(const s of ["Agrega profilaxis al presupuesto","Cotiza profilaxis","Cuánto cuesta la profilaxis y agrega otra","Guarda el presupuesto"])assert.equal(read(s),undefined);
});
test("Distingue origen y valor ausente antes de paginar",()=>{
 const page=scope=>tariffPage([base,own],{},"",0,undefined,false,scope).results;
 assert.deepEqual(page("custom").map(t=>t.key),[own.key]);
 assert.deepEqual(page("catalog").map(t=>t.price),[null]);
 assert.equal(page("all").length,2);
 assert.equal(matchTariff("Profilaxis",null,0,[base,own])?.price,32000);
});
test("Una orden nueva de presupuesto permite retomar",()=>{
 for(const s of ["Léeme mis aranceles","Abre el borrador del presupuesto","Muéstrame las prestaciones","Añade una limpieza al presupuesto"])assert.ok(resumesWork(s),s);
 for(const s of ["Mis aranceles","No leas los aranceles","Espera","Si puedes agrega una limpieza"])assert.ok(!resumesWork(s),s);
});
test("Aviso de cambio por correo ambiguo solo permite revisar",()=>{
 const decide=s=>mobileMailDecision(newAppointmentEmailSession(),{},s,1000,4000);
 assert.equal(decide("Avísale al paciente por correo el cambio de cita"),"review");
 assert.equal(decide("No pues la otra hora y avisarle al paciente el cambio de correo el cambio de cita perdón"),"clarify");
 assert.equal(decide("No pues no hay que avisarle al paciente por correo el cambio de cita"),"denied");
 assert.equal(decide("No le avises por correo el cambio de cita"),"denied");
 assert.notEqual(decide("Avísale por WhatsApp"),"review");
});