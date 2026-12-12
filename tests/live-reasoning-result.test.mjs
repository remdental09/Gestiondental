import test from "node:test";
import assert from "node:assert/strict";
import {reasoningResult} from "../lib/live-reasoning-result.ts";
const done={type:"response.event",delegation_id:"d",event:{type:"response.completed",response:{id:"r",status:"completed",output:[],usage:{input_tokens:30,output_tokens:5}}}};
const created=(id="r",delegation_id="d")=>({type:"response.event",delegation_id,event:{type:"response.created",response:{id}}});
const item=(text="A17",delegation_id="d",response_id=undefined)=>({type:"response.event",delegation_id,event:{type:"response.output_item.done",...(response_id?{response_id}:{}),item:{id:"i",type:"message",content:[{type:"output_text",text}]}}});
test("Live output items without response_id bind to current response of exact delegation",()=>{
 assert.deepEqual(reasoningResult([created("old"),item("OLD"),created(),created("other","other"),item("WRONG","other"),item("WRONG","d","old"),item(),item(),done],done),{output:"A17",usage:done.event.response.usage,itemCount:1});
});
test("missing item or response start is not success",()=>{assert.equal(reasoningResult([created()],done).output,"");assert.equal(reasoningResult([item()],done),null);});
test("reject non-completed lifecycle",()=>assert.equal(reasoningResult([created(),item()],{...done,event:{...done.event,response:{...done.event.response,status:"incomplete"}}}),null));
test("previous completion and post-completion items cannot satisfy current response",()=>{
 const previous={...done,event:{...done.event,response:{...done.event.response,id:"old"}}};
 assert.equal(reasoningResult([created("old"),item("OLD"),previous,created(),done,item()],done).output,"");
});
