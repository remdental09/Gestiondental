import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as role from "../lib/role-policy.ts";
import * as agenda from "../lib/agenda-box.ts";

const read = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");
const source = read("app/api/agenda-box/route.ts");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup(access="dentista"){
  const events=[],writes=[],api={};
  const modules={
    "@/app/chatgpt-auth":{getChatGPTUser:async()=>({userId:"demo"}),spaceRoleOf:()=>access},
    "@/lib/role-policy":role,"@/lib/agenda-box":agenda,
    "@/app/account-events":{recordEvent:async(_,kind,id,detail)=>events.push({kind,id,detail})},
    "@/app/agenda-box-db":{
      addBlock:async(_,body)=>{writes.push(body);return {ok:true,block:{id:1}};},
      getActiveBlock:async()=>({id:1,reason:"Original"}),
      skipBlockOccurrence:async(_,block,day)=>{writes.push({block,day});return true;},
      removeBlock:async(_,id)=>{writes.push(id);return id===1;},
    },
    "@/app/agenda-block-google":{syncAgendaBlock:async()=>"sin_conexion"},
    "@/app/after-response":{afterResponse:async()=>null},
  };
  runInNewContext(compiled,{exports:api,require:name=>modules[name]??{},URL,Response});
  const post=body=>api.POST(new Request("https://example.test/api/agenda-box",{method:"POST",headers:{origin:"https://example.test"},body:JSON.stringify(body)}));
  return {post,writes,events};
}
test("la ventana diaria y el diálogo comparten el motivo opcional, separado por día y bloqueo",()=>{
  for(const path of ["components/agenda-block-dialog.tsx","components/agenda-box-day.tsx"]){
    const ui=read(path);
    assert.match(ui,/<AgendaUnlockReason key=\{day \+ ":" \+ /);
    assert.match(ui,/action: "quitarBloqueo".*unlockReason/);
  }
  const field=read("components/agenda-unlock-reason.tsx");
  assert.match(field,/Motivo del desbloqueo \(opcional\)/);
  assert.doesNotMatch(field,/required/);
});
test("la API deja crear y quitar sin motivo, y separa el motivo del retiro del original",async()=>{
  for(const reason of [undefined,"","   ","  Cambio de   planes  "]){
    const {post,writes,events}=setup();
    assert.equal((await post({action:"bloquear",day:"2099-07-07",start:"00:00",end:"24:00",reason})).status,201);
    assert.equal((await post({action:"quitarBloqueo",id:1,occurrenceDay:"2099-07-07",unlockReason:reason})).status,200);
    assert.equal((await post({action:"quitarBloqueo",id:1,unlockReason:reason})).status,200);
    assert.equal(writes.length,3);
    assert.equal(writes[1].block.reason,"Original");
    assert.equal(events.length,3);
    assert.equal(events[0].detail.unlockReason,undefined);
    for(const e of events.slice(1)){
      assert.equal(e.kind,"agenda.desbloquear");
      assert.equal(e.detail.unlockReason,reason?.trim()?"Cambio de planes":undefined);
    }
    assert.equal(events[1].detail.occurrenceDay,"2099-07-07");
  }
});
test("sin permiso o sin bloqueo no queda motivo de desbloqueo",async()=>{
  for(const [access,status] of [["asistente",403],["dentista",404]]){
    const {post,events}=setup(access);
    assert.equal((await post({action:"quitarBloqueo",id:99,unlockReason:"Reunión"})).status,status);
    assert.equal(events.length,0);
  }
});
