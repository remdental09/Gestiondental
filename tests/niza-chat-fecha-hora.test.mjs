import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chatStamp,chatTurnMessages} from "../components/use-niza-chat-history.ts";
test("cada mensaje escrito lleva su fecha y hora de Chile",()=>{
  assert.equal(chatStamp("2026-12-30T01:02:00.000Z"),"29 dic 2026, 22:02");
  assert.equal(chatStamp("x"),"");
  const [user,answer]=chatTurnMessages([{seq:1,turn_id:"t",user_text:"Hola",assistant_text:"Hola",status:"complete",created_at:"2026-12-30T01:02:00.000Z",completed_at:"2026-12-30T01:03:00.000Z"}]);
  assert.equal(chatStamp(user.at),"29 dic 2026, 22:02");assert.equal(chatStamp(answer.at),"29 dic 2026, 22:03");
  assert.match(readFileSync("components/gpt-live-panel.tsx","utf8"),/chatStamp\(item\.updated_at\)/);
});
