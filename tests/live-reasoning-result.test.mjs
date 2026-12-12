import test from "node:test";
import assert from "node:assert/strict";
import {reasoningResult} from "../lib/live-reasoning-result.ts";
const done={type:"response.event",delegation_id:"d",event:{type:"response.completed",response:{id:"r",status:"completed",output:[],usage:{input_tokens:30,output_tokens:5}}}};
const item=(response_id="r",delegation_id="d",text="A17")=>({type:"response.event",delegation_id,event:{type:"response.output_item.done",response_id,item:{id:"i",type:"message",content:[{type:"output_text",text}]}}});
test("Live empty lifecycle output reconstructed from exact response items",()=>{
 assert.deepEqual(reasoningResult([item("old"),item("r","other","WRONG"),item(),item()],done),{output:"A17",usage:done.event.response.usage,itemCount:1});
});
test("missing item is not success",()=>assert.equal(reasoningResult([],done).output,""));
test("reject non-completed lifecycle",()=>assert.equal(reasoningResult([item()],{...done,event:{...done.event,response:{...done.event.response,status:"incomplete"}}}),null));
