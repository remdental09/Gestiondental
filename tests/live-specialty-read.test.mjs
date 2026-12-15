import {test} from "node:test";
import assert from "node:assert/strict";
import {readSpecialty,specialtyTool} from "../lib/live-specialty-read.ts";
import {newCase} from "../lib/endodontics.ts";
import {emptyOrtho} from "../lib/orthodontics.ts";
import {ClinicalContext} from "../lib/live-clinical-context.ts";
import {inEngine} from "../lib/niza-engines.ts";
import {routeLiveContext} from "../lib/live-context-route.ts";
const patientId=17;
const call=(specialty,args={},source={})=>readSpecialty({patientId,specialty,...args},{
 patientId,role:"dentista",current:()=>true,plans:[],today:"2026-12-15",read:async()=>null,...source
});
const reply=data=>({read:async()=>({patientId,...data})});
const implant={id:5,patientId,tooth:"2.5",phase:"cirugia",brand:"Ejemplo",torque:45,isq:null,history:[{phase:"plan",date:"2026-12-10"}],note:"privado"};
test("el motor clínico expone las siete especialidades",()=>{
 assert.ok(inEngine(specialtyTool.name,"clinico"));
 assert.equal(specialtyTool.parameters.properties.specialty.enum.length,7);
});
test("desde agenda abre solo la ficha identificada",async()=>{
 let view={section:"Agenda"};
 const result=await routeLiveContext(specialtyTool.name,{patientId},{active:()=>true,blocked:()=>false,screen:()=>view,navigate:t=>{view={section:"Ficha clínica",patientId:t.patientId};return {shown:true}},wait:async()=>{}});
 assert.equal(result,null);assert.equal(view.patientId,patientId);
});
test("implantología distingue la pieza chilena y conserva mediciones ausentes",async()=>{
 const r=await call("implantologia",{tooth:"13"},reply({implants:[implant,{...implant,tooth:"1.3"}]}));
 assert.equal(r.total,1);assert.equal(r.items[0].stage,"Cirugía");assert.equal(r.items[0].torque,45);
 assert.equal(r.items[0].isq,null);assert.ok(!JSON.stringify(r).includes("privado"));
});
test("varios implantes de una pieza se mantienen separados y paginados",async()=>{
 const src=reply({implants:Array.from({length:6},(_,id)=>({...implant,id:id+1}))});
 const r=await call("implantologia",{tooth:"2.5"},src);
 assert.equal(r.nextOffset,5);assert.equal(r.total,6);
 assert.equal((await call("implantologia",{offset:5},src)).items[0].id,6);
});
test("endodoncia muestra conductos, última sesión y estado real",async()=>{
 const c=newCase("a",26,"2026-01-02");
 c.canals=[{name:"MV",workingLength:20,apparentLength:30},{name:"P",workingLength:0}];
 c.sessions=[{date:"2026-02-01",steps:["Preparación"]},{date:"2026-01-02",steps:[]}];
 const r=await call("endodoncia",{tooth:"14"},reply({data:{cases:[c]}}));
 assert.equal(r.items[0].canals[0].workingLength,20);assert.equal(r.items[0].canals[1].workingLength,null);
 assert.equal(r.items[0].lastSession.date,"2026-02-01");assert.equal(r.items[0].status,"En curso");
});
test("periodoncia separa EPB, sitios de la pieza e indicadores de boca completa",async()=>{
 const exam={recordedAt:"2026-01-02",epb:{a:"2"},teeth:{26:{sites:{M:{depth:4,bleeding:true}}},25:{sites:{D:{depth:2,bleeding:false}}}}};
 const r=await call("periodoncia",{tooth:"2.6"},{exam});
 assert.equal(r.wholeExam.measured,2);assert.equal(r.selectedTooth.sites.M.depth,4);
 assert.equal(r.epb.a,"2");assert.equal(r.classification,null);
 assert.equal((await call("periodoncia",{}, {exam:{teeth:{},epb:{a:"0"}}})).wholeExam.bleedingPercent,null);
});
test("operatoria conserva caras y material sin crear hallazgos",async()=>{
 const chart={teeth:{},surfaces:{26:{O:{condition:"restored",restorationMaterial:"Resina"},M:{condition:"caries"}}}};
 const r=await call("operatoria",{tooth:"14"},{chart});
 assert.equal(r.recorded.surfaces.O.restorationMaterial,"Resina");assert.equal(r.recorded.surfaces.M.condition,"caries");
 assert.equal(r.recorded.status,null);assert.equal((await call("operatoria")).found,false);
});
test("rehabilitación no presenta prestaciones pendientes o revertidas como realizadas",async()=>{
 const b={patientId,id:1,status:"vigente",items:[{teeth:[26],label:"Corona"},{teeth:[26],label:"Prueba",status:"desevolucion",doneOn:"2026-12-02"}]};
 const plans=[b,{...b,id:2,isAlternative:true},{...b,id:3,patientId:88},{...b,id:4,status:"rechazado"}];
 const r=await call("rehabilitacion",{tooth:"2.6"},{plans});
 assert.deepEqual(r.budgetItems.items.map(i=>i.status),["pendiente","revertida"]);
 assert.equal(r.recorded.crown,null);
});
test("ortodoncia separa la última atención y el control planificado",async()=>{
 const data=emptyOrtho();data.plan.nextControlDate="2027-01-05";data.controls=[{date:"2026-12-11",aligner:"2"}];
 const r=await call("ortodoncia",{},reply({finished:false,data}));
 assert.equal(r.lastControl.aligner,"2");assert.equal(r.summary.nextControlDate,"2027-01-05");
});
test("CAD/CAM no incluye archivos ajenos, URL o escaneos generales al filtrar por pieza",async()=>{
 const items=[{id:1,patientId,kind:"escaneo",teeth:""},{id:2,patientId,kind:"diseno",teeth:"25, 26",url:"privado"}];
 const r=await call("cadcam",{tooth:"14"},reply({items}));
 assert.equal(r.total,1);assert.equal(r.items[0].id,2);assert.ok(!JSON.stringify(r).includes("privado"));
 assert.ok((await call("cadcam",{},reply({items:[{patientId:88}]}))).blocked);
});
for(const specialty of specialtyTool.parameters.properties.specialty.enum)test(specialty+" rechaza ficha distinta o rol no habilitado antes de leer",async()=>{
 let calls=0;
 for(const opts of [{role:"recepcion"},{role:"asistente"},{role:"otro"},{patientId:8},{current:()=>false}]){
  const r=await call(specialty,{}, {...opts,read:async()=>{calls++}});
  assert.equal(r.found,false);
 }
 assert.equal(calls,0);
});
test("cambio de ficha y regreso durante la lectura descarta la respuesta",async()=>{
 const ctx=new ClinicalContext();ctx.focus(patientId);
 const r=await call("implantologia",{}, {current:ctx.checkpoint(),read:async()=>{ctx.focus(9);ctx.focus(17);return {patientId,implants:[implant]}}});
 assert.ok(r.blocked);assert.equal(r.items,undefined);
});
test("sin conexión no se informa que no existan registros",async()=>{
 const r=await call("implantologia",{}, {read:async()=>{throw Error("sin red")}});
 assert.equal(r.found,false);assert.ok(r.error);assert.equal(r.total,undefined);
});
test("numeración contradictoria se aclara antes de consultar",async()=>{
 assert.ok((await call("implantologia",{tooth:"2.6",numbering:"chile"})).nextQuestion);
});

test("la pieza consultada sirve como referencia y una consulta general descarta el foco",async()=>{
 const ctx=new ClinicalContext();ctx.focus(patientId);
 const same=()=>ctx.resolve({patientId,intent:"misma_pieza"},{current:()=>true});
 const src=reply({implants:[implant]});
 ctx.specialtyFocus(patientId,await call("implantologia",{tooth:"13"},src));
 assert.equal((await same()).fdi,"2.5");
 ctx.specialtyFocus(patientId,await call("implantologia",{},src));
 assert.ok((await same()).nextQuestion);
 ctx.specialtyFocus(patientId,{found:true,patientId:8,toothFDI:27});
 assert.ok((await same()).nextQuestion);
});
