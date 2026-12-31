import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as reasonRules from "../lib/niza-block-reason.ts";
import {declinesAction,voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import {canUseLiveAgendaWrite} from "../lib/live-agenda-role.ts";

const {LastBlockChange,refusesReason,BLOCK_REASON}=reasonRules;
const load=(path,modules)=>{
  const code=ts.transpileModule(readFileSync(new URL("../"+path,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const api={};
  runInNewContext(code,{exports:api,require:name=>{assert.ok(name in modules,name);return modules[name];},Date,JSON,Number,Promise});
  return api;
};
function setup(){
  const sql=new DatabaseSync(":memory:"),synced=[];
  sql.exec("CREATE TABLE agenda_blocks(id INTEGER PRIMARY KEY,owner_id,day,start_time,end_time,reason,created_at,removed_at,excluded_days DEFAULT '')");
  const db={prepare(query){const bind=(...params)=>({run:async()=>sql.prepare(query).run(...params),first:async()=>sql.prepare(query).get(...params)??null});
    return {bind,run:async()=>sql.exec(query)};}};
  const events=load("app/account-events.ts",{"cloudflare:workers":{env:{DB:db}},"@/app/chatgpt-auth":{personalIdOf:u=>u.userId,spaceRoleOf:()=>"titular"}});
  const api=load("app/niza-block-reason.ts",{
    "@/app/professionals-db":{database:async()=>db},"@/app/account-events":events,"@/lib/niza-block-reason":reasonRules,
    "@/app/agenda-box-db":{getActiveBlock:async(owner,id)=>sql.prepare("SELECT *, start_time AS start, end_time AS end FROM agenda_blocks WHERE owner_id=? AND id=? AND removed_at IS NULL").get(owner,id)??null},
    "@/app/mcp-agenda-blocks":{afterVerification:(owner,id,verified)=>{if(verified)synced.push(id);return "pendiente";}},
  });
  const add=(id,reason="Bloqueado",removed=null,excluded="",owner="A")=>sql.prepare("INSERT INTO agenda_blocks VALUES(?,?,'2099-07-07','10:00','11:00',?,?,?,?)").run(id,owner,reason,new Date().toISOString(),removed,excluded);
  const reasonOf=id=>sql.prepare("SELECT reason FROM agenda_blocks WHERE id=?").get(id).reason;
  const log=()=>{try{return sql.prepare("SELECT kind,ref,detail FROM account_events ORDER BY id").all();}catch{return [];}};
  const slot={day:"2099-07-07",start:"10:00",end:"11:00"};
  return {sql,save:input=>api.saveBlockReason({userId:"A",email:"demo@example.invalid"},input.operation==="created"?{...slot,...input}:input),add,reasonOf,log,synced};
}

test("el motivo se guarda en el bloqueo recién creado, sin reemplazar otro motivo ni tocar otra cuenta",async()=>{
  const s=setup();s.add(1);s.add(2,"Almuerzo");s.add(3,"Bloqueado",new Date().toISOString());s.add(4,"Bloqueado",null,"","B");
  const r=await s.save({operation:"created",blockId:1,reason:"  Reunión   de equipo "});
  assert.equal(r.verified,true);assert.equal(s.reasonOf(1),"Reunión de equipo");assert.deepEqual(s.synced,[1]);
  assert.equal((await s.save({operation:"created",blockId:1,reason:"Reunión de equipo"})).verified,true);
  for(const [blockId,reason] of [[1,"Otro"],[2,"Vacaciones"],[3,"Vacaciones"],[4,"Vacaciones"],[9,"Vacaciones"],[1,""],["1","x"]])
    assert.equal((await s.save({operation:"created",blockId,reason})).saved,false,blockId+reason);
  assert.equal(s.reasonOf(2),"Almuerzo");assert.equal(s.reasonOf(4),"Bloqueado");
  assert.doesNotMatch(JSON.stringify(s.log()),/Reunión/);
});
test("si otra persona cambió el horario antes del motivo, no se agrega y se avisa",async()=>{
  const s=setup();s.add(1);
  s.sql.prepare("UPDATE agenda_blocks SET end_time='12:00' WHERE id=1").run();
  const r=await s.save({operation:"created",blockId:1,reason:"Reunión"});
  assert.equal(r.saved,false);assert.equal(r.blockChanged,true);assert.equal(s.reasonOf(1),"Bloqueado");assert.deepEqual(s.synced,[]);
  assert.equal((await s.save({operation:"created",blockId:1,reason:"Reunión",end:undefined})).saved,false);
  assert.equal((await s.save({operation:"created",blockId:1,reason:"Reunión",end:"12:00"})).verified,true);
});
test("el motivo del desbloqueo queda en la actividad del equipo una sola vez y conserva el original",async()=>{
  const s=setup();s.add(1,"Almuerzo",new Date().toISOString());s.add(2,"Curso",null,"2099-07-14");s.add(3,"Curso");s.add(4,"Curso",new Date(Date.now()-3600000).toISOString());
  for(let i=0;i<2;i++)assert.equal((await s.save({operation:"removed",blockId:1,reason:"Cambio de planes"})).verified,true);
  assert.equal((await s.save({operation:"removed",blockId:2,occurrenceDay:"2099-07-14",reason:"Se suspendió"})).verified,true);
  for(const input of [{blockId:3},{blockId:4},{blockId:2,occurrenceDay:"2099-07-21"},{blockId:9}])
    assert.equal((await s.save({operation:"removed",reason:"x",...input})).saved,false,JSON.stringify(input));
  assert.equal(s.reasonOf(1),"Almuerzo");
  const log=s.log();assert.equal(log.length,2);
  assert.equal(log[0].kind,"agenda.desbloquear.motivo");assert.equal(JSON.parse(log[0].detail).unlockReason,"Cambio de planes");
  assert.equal(JSON.parse(log[1].detail).occurrenceDay,"2099-07-14");
});
test("solo negarse a dar el motivo lo descarta; un «no» dentro del motivo se guarda",()=>{
  for(const text of ["No","No, gracias","No hace falta","Nada","Déjalo así","Sin motivo","No, así está bien","No lo hagas","Detente"]){
    assert.equal(refusesReason(text),true,text);
    assert.equal(declinesAction(BLOCK_REASON,text)&&voiceWithdrawal(BLOCK_REASON,"effect",text),true,text);
  }
  for(const text of ["No atiendo ese día","Sí, porque no hay luz","Vacaciones","No hay pacientes","Se canceló el curso","Cancelación del curso","Falta de personal",""])
    assert.equal(refusesReason(text),false,text);
});
test("recuerda solo el último cambio verificado sin motivo y lo olvida a los diez minutos",()=>{
  const last=new LastBlockChange(),question="¿Quiere agregar un motivo?";
  last.observe("create_agenda_block",{saved:true,verified:true,block:{id:8,day:"2099-07-07",start:"10:00",end:"11:00"},optionalReasonQuestion:question},0);
  assert.deepEqual(last.target(1000),{operation:"created",blockId:8,day:"2099-07-07",start:"10:00",end:"11:00"});assert.equal(last.target(600001),undefined);
  last.observe("remove_agenda_block",{saved:false,verified:false,blockId:9},2000);
  assert.equal(last.target(3000).blockId,8);
  last.observe("remove_agenda_block",{saved:true,verified:true,blockId:9,occurrenceDay:"2099-07-14",optionalReasonQuestion:question},3000);
  assert.deepEqual(last.target(3001),{operation:"removed",blockId:9,occurrenceDay:"2099-07-14"});
  last.observe("create_agenda_block",{saved:true,verified:true,block:{id:10,reason:"Curso"}},4000);
  assert.equal(last.target(4001),undefined);
});
test("solo titular, administrador y dentista pueden guardarlo por voz",()=>{
  assert.equal(canUseLiveAgendaWrite("dentista",BLOCK_REASON),true);
  for(const role of ["recepcion","asistente"])assert.equal(canUseLiveAgendaWrite(role,BLOCK_REASON),false);
});

test("61ef336f · una edición verificada del mismo bloqueo no obliga a editar de nuevo para el motivo",async()=>{
  const {optionalAgendaReason}=await import("../lib/niza-dia-agenda.ts");
  const name="create_agenda_block",block={id:9,day:"2099-07-07",start:"10:00",end:"11:00",reason:"Bloqueado"};
  const change={saved:true,verified:true,block};
  for(const patch of [{},{id:12},{day:"2099-07-08"},{reason:"Curso"},{end:"12:00"},{reason:undefined}]){
    const last=new LastBlockChange();
    last.observe(name,optionalAgendaReason(name,change),1000);
    const receipt=optionalAgendaReason(name,{...change,edited:true,block:{...block,...patch}});
    assert.equal(receipt.optionalReasonQuestion,undefined);
    last.observe(name,receipt,1200);
    const target=last.target(1300);
    if(!Object.keys(patch).length||patch.end){
      assert.equal(target.blockId,9);
      assert.equal(target.end,patch.end??block.end);
    }else assert.equal(target,undefined);
    assert.equal(last.target(601001),undefined);
  }
});
