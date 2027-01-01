import test from "node:test";
import assert from "node:assert/strict";
import { sendChatWithPolicy, readProviderFailure, validTranscriptionKeywords } from "../lib/dictation/openai-request-policy.ts";
import { transcribeDentalAudio } from "../lib/dictation/openai-transcription.ts";
const req = { model: "test-model", reasoning_effort: "low", messages: [] };
const fail = (code, param) => Response.json({error:{code,param,message:"PRIVATE sk-secret patient name"}},{status:400,headers:{"x-request-id":"req_123abc"}});

test("400 desconocido o de esquema no se reintenta", async () => {
  for (const [code,param] of [["invalid_request_error","response_format"],["unsupported_parameter","tools"],["context_length_exceeded","messages"],["",""]]) {
    let calls=0;
    await assert.rejects(sendChatWithPolicy("structure","test-key",req,async () => {calls++;return fail(code,param);}), /HTTP 400/);
    assert.equal(calls,1);
  }
});
test("incompatibilidad confirmada se corrige una vez y se recuerda por clave y modelo", async () => {
  const seen=[];
  const send=async body=>{seen.push(body);return "reasoning_effort" in body?fail("unsupported_parameter","reasoning_effort"):Response.json({ok:true});};
  await sendChatWithPolicy("structure","cache-key",req,send);
  await sendChatWithPolicy("agent","cache-key",req,send);
  await sendChatWithPolicy("agent","other-key",req,send);
  assert.deepEqual(seen.map(body=>"reasoning_effort" in body),[true,false,false,true,false]);
  assert.equal(req.reasoning_effort,"low");
});
test("no memoriza si la corrección también falla",async()=>{
  const seen=[];
  const send=async body=>{seen.push(body);return fail("unsupported_parameter","reasoning_effort");};
  for(let i=0;i<2;i++) await assert.rejects(sendChatWithPolicy("review","failed-cache-key",req,send),/HTTP 400/);
  assert.deepEqual(seen.map(body=>"reasoning_effort" in body),[true,false,true,false]);
});
test("diagnóstico descarta texto del proveedor y campos no reconocidos",async()=>{
  const failure=await readProviderFailure(fail("sk-private","patient_name"));
  assert.deepEqual(failure,{status:400,code:"",param:"",requestId:"req_123abc"});
});
test("keywords filtra caracteres prohibidos también del glosario personal",()=>{
  assert.deepEqual(validTranscriptionKeywords(["  mesial ","Mesial","x<y","a>b","a\nb","a\rb","zirconio"]),["mesial","zirconio"]);
});
test("audio 400 por archivo no reenvía; error de keywords sí reduce una vez",async()=>{
  const audio=new Blob(["sample"],{type:"audio/webm"});
  let calls=0;
  await assert.rejects(transcribeDentalAudio(audio,"fake",{fetcher:async()=>{calls++;return fail("invalid_value","file");}}),/no aceptó/);
  assert.equal(calls,1);
  const counts=[];
  const result=await transcribeDentalAudio(audio,"fake",{personalKeywords:["bad<term"],fetcher:async(_url,init)=>{
    const terms=init.body.getAll("keywords[]");
    assert.ok(!terms.includes("bad<term"));counts.push(terms.length);
    return counts.length===1?fail("array_above_max_length","keywords[0]"):Response.json({text:"control"});
  }});
  assert.equal(result.vocabulary,"base");assert.equal(counts.length,2);assert.ok(counts[1]<counts[0]);
});
