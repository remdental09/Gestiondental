import test from "node:test";
import assert from "node:assert/strict";
import {audioAccess} from "../app/niza-audio-access.ts";

test("solo el principal revisa al segundo, sin elegir otras cuentas ni modificar audios",async()=>{
  const config={DEVELOPER_EMAILS:"first@example.invalid,second@example.invalid,third@example.invalid",
    CLINIC_OWNERS:JSON.stringify({"second@example.invalid":"owner-two"})};
  const access=(name,target,action="open")=>audioAccess(config,name+"@example.invalid","owner-"+name,target,action,["open","list"]);
  assert.equal((await access("FIRST","2")).personal,"owner-two");
  for(const name of ["second","third","other"]){
    assert.equal((await access(name,null)).personal,"owner-"+name);
    for(const target of ["1","2","3"])assert.equal(await access(name,target),null);
  }
  assert.equal(await access("first","3"),null);
  assert.equal(await access("first","2","delete"),null);
  config.CLINIC_OWNERS="{}";
  assert.equal(await access("first","2"),null);
});
