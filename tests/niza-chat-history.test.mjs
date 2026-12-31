import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { NIZA_CHAT_DDL } from "../app/niza-chat-history-schema.ts";
import { beginTurn, claimChatStep, conversation, createConversation, deleteConversation, exportTurnPage, finishChatStep, listConversations, pageTurns, recentContextTurns, validChatId } from "../app/niza-chat-history-db.ts";
import { NIZA_CHAT_AUDIO_DDL } from "../app/niza-chat-audio-db.ts";
import { chatContext } from "../lib/niza-chat-context.ts";
import { NizaTextChannel } from "../lib/niza-text-channel.ts";

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("PRAGMA foreign_keys=ON");
  const migration = readFileSync(new URL("../drizzle/0076_niza_chat_history.sql", import.meta.url), "utf8");
  const statements = migration.split("--> statement-breakpoint").map(s=>s.trim()).filter(Boolean);
  assert.deepEqual(NIZA_CHAT_DDL, statements);
  for (const statement of [...statements, NIZA_CHAT_AUDIO_DDL]) sql.exec(statement);
  const db = { prepare(query) {
    let args=[];
    return {
      bind(...values) { args=values; return this; },
      async first() { return sql.prepare(query).get(...args) ?? null; },
      async all() { return {results:sql.prepare(query).all(...args)}; },
      async run() { const result=sql.prepare(query).run(...args); return {meta:{changes:Number(result.changes)}}; },
    };
  }};
  return {db, close:()=>sql.close()};
}
const owner={space:"clinic-a",user:"doctor-a"}, colleague={space:"clinic-a",user:"doctor-b"}, otherSpace={space:"clinic-b",user:"doctor-a"};
async function complete(db, id, text, answer) {
  const turnId=crypto.randomUUID();
  assert.equal(await beginTurn(db,owner,id,turnId,text),true);
  const claim=await claimChatStep(db,owner,id,turnId,0);
  assert.ok(claim);
  assert.equal(await finishChatStep(db,owner,id,turnId,claim.token,answer),true);
  return turnId;
}
test("historial privado, paginado, exportable y eliminado en cascada",async()=>{
  const {db,close}=database();
  try {
    const c=await createConversation(db,owner);
    assert.ok(validChatId(c.id));
    for(let i=0;i<5;i++)await complete(db,c.id,"Pregunta "+i,"Respuesta "+i);
    assert.equal(await conversation(db,colleague,c.id),null);
    assert.equal(await conversation(db,otherSpace,c.id),null);
    assert.equal((await listConversations(db,colleague,0)).rows.length,0);
    assert.equal(await beginTurn(db,colleague,c.id,crypto.randomUUID(),"Intrusión"),false);
    assert.equal((await pageTurns(db,colleague,c.id,null)).rows.length,0);
    assert.equal(await deleteConversation(db,otherSpace,c.id),false);
    const p=await pageTurns(db,owner,c.id,null,2);
    assert.deepEqual(p.rows.map(x=>x.user_text),["Pregunta 3","Pregunta 4"]);
    const previous=await pageTurns(db,owner,c.id,p.next,2);
    assert.deepEqual(previous.rows.map(x=>x.user_text),["Pregunta 1","Pregunta 2"]);
    assert.equal((await exportTurnPage(db,owner,c.id,0)).length,5);
    assert.equal((await exportTurnPage(db,colleague,c.id,0)).length,0);
    assert.equal(await deleteConversation(db,owner,c.id),true);
    assert.equal((await exportTurnPage(db,owner,c.id,0)).length,0);
  } finally {close();}
});
test("un turno no se duplica ni permite repetir un paso clínico",async()=>{
  const {db,close}=database();
  try {
    const c=await createConversation(db,owner), id=crypto.randomUUID();
    assert.equal(await beginTurn(db,owner,c.id,id,"Consulta"),true);
    assert.equal(await beginTurn(db,owner,c.id,id,"Consulta"),true);
    assert.equal(await beginTurn(db,owner,c.id,id,"Otra consulta"),false);
    assert.equal(await claimChatStep(db,colleague,c.id,id,0),null);
    const claims=await Promise.all([claimChatStep(db,owner,c.id,id,0),claimChatStep(db,owner,c.id,id,0)]);
    assert.equal(claims.filter(Boolean).length,1);
    const first=claims.find(Boolean);
    assert.equal(await finishChatStep(db,owner,c.id,id,first.token,null),true);
    assert.equal(await claimChatStep(db,owner,c.id,id,0),null);
    const second=await claimChatStep(db,owner,c.id,id,1);
    assert.ok(second);
    assert.equal(await finishChatStep(db,owner,c.id,id,second.token,null,true),true);
    assert.equal(await claimChatStep(db,owner,c.id,id,2),null);
    assert.equal((await pageTurns(db,owner,c.id,null)).rows[0].status,"interrupted");
  } finally {close();}
});
test("el contexto recupera turnos relevantes con un límite y etiqueta las acciones incompletas",async()=>{
  const {db,close}=database();
  try {
    const c=await createConversation(db,owner);
    await complete(db,c.id,"Implante zirconio","Detalle de zirconio");
    for(let i=0;i<6;i++)await complete(db,c.id,"Consulta común "+i,"Respuesta "+"x".repeat(12000));
    await beginTurn(db,owner,c.id,crypto.randomUUID(),"Acción sin terminar");
    const rows=await recentContextTurns(db,owner,c.id,Number.MAX_SAFE_INTEGER);
    assert.equal(rows.length,8);
    const context=chatContext(rows,"zirconio");
    assert.match(context,/zirconio/);
    assert.match(context,/Acción sin terminar/);
    assert.equal(JSON.parse(context).recientes.at(-1).estado,"pending");
    assert.equal(JSON.parse(context).tarea_pendiente,undefined);
    assert.ok(context.length<18000);
    assert.equal(chatContext([],"hola"),"");
  } finally {close();}
});
test("el transporte guarda cada turno y mantiene la confirmación solo en memoria",async()=>{
  const oldFetch=globalThis.fetch, begins=[], requests=[];
  globalThis.fetch=async(_url,options)=>{begins.push(JSON.parse(options.body));return Response.json({ok:true});};
  const channel=new NizaTextChannel("manos",async(input,_mode,_signal,position)=>{
    requests.push({input:structuredClone(input),position:structuredClone(position)});
    return {output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Respuesta"}]}]};
  },crypto.randomUUID());
  const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
  const send=text=>{channel.send(JSON.stringify({type:"response.item.create",item:{type:"message",role:"user",content:[{type:"input_text",text}]}}));channel.send(JSON.stringify({type:"response.create"}));};
  try {
    channel.start();send("Primero");await wait();send("Segundo");await wait();
    assert.equal(begins.length,2);
    assert.equal(begins[0].text,"Primero");
    assert.notEqual(begins[0].turnId,begins[1].turnId);
    assert.equal(requests[0].position.step,0);
    assert.equal(requests[1].position.step,0);
    assert.equal(requests[1].input.length,1);
    assert.equal(requests[1].position.continuity.length,2);
  } finally {channel.close();globalThis.fetch=oldFetch;}
});

test("si se corta la conexión, muestra la respuesta que el servidor guardó sin repetir el pedido",async()=>{
  const run=async row=>{
    const oldFetch=globalThis.fetch, id=crypto.randomUUID(), texts=[], types=[];
    let turnId="", requests=0;
    globalThis.fetch=async(_url,options)=>{
      if(options.method==="POST"){turnId=JSON.parse(options.body).turnId;return Response.json({ok:true});}
      return Response.json({rows:[{turn_id:turnId,...row}]});
    };
    const channel=new NizaTextChannel("manos",async()=>{requests++;throw new TypeError("Load failed");},id);
    channel.addEventListener("message",({data})=>{const e=JSON.parse(data).event;if(e?.text)texts.push(e.text);if(e)types.push(e.type);});
    try {
      channel.start();
      channel.send(JSON.stringify({type:"response.item.create",item:{type:"message",role:"user",content:[{type:"input_text",text:"Haz un presupuesto"}]}}));
      channel.send(JSON.stringify({type:"response.create"}));
      await new Promise(resolve=>setTimeout(resolve,30));
      assert.equal(requests,1);
      return {texts,last:types.at(-1),state:channel.readyState};
    } finally {channel.close();globalThis.fetch=oldFetch;}
  };
  assert.deepEqual(await run({status:"complete",assistant_text:"¿Qué prestación?"}),{texts:["¿Qué prestación?"],last:"response.completed",state:"open"});
  const failed=await run({status:"interrupted",assistant_text:null});
  assert.equal(failed.last,"response.failed");assert.equal(failed.state,"closed");assert.match(failed.texts[0],/verifica su estado/);
});

test("el historial conserva respuestas extensas completas",async()=>{
  const {db,close}=database();
  try {
    const c=await createConversation(db,owner), answer="Respuesta clínica de prueba. ".repeat(1000);
    await complete(db,c.id,"Consulta extensa",answer);
    assert.equal((await pageTurns(db,owner,c.id,null)).rows[0].assistant_text,answer);
    assert.equal((await exportTurnPage(db,owner,c.id,0))[0].assistant_text,answer);
  } finally {close();}
});

test("una consulta interrumpida se recupera por identidad y conversación, incluso tras reabrir",async()=>{
  const {db,close}=database();
  try {
    const c=await createConversation(db,owner), id=crypto.randomUUID(), other=await createConversation(db,owner);
    const query="Muéstrame la última evolución de Paciente ficticio";
    await beginTurn(db,owner,c.id,id,query);
    const claim=await claimChatStep(db,owner,c.id,id,0);
    await finishChatStep(db,owner,c.id,id,claim.token,null,true);
    const rows=await recentContextTurns(db,owner,c.id,Number.MAX_SAFE_INTEGER);
    assert.equal(rows[0].status,"interrupted");
    assert.deepEqual(JSON.parse(chatContext(rows,"Continúa")).tarea_pendiente,{usuario:query,niza:"",estado:"interrupted"});
    assert.equal(JSON.parse(chatContext(rows,"Hola")).tarea_pendiente,undefined);
    assert.equal((await recentContextTurns(db,colleague,c.id,Number.MAX_SAFE_INTEGER)).length,0);
    assert.equal((await recentContextTurns(db,otherSpace,c.id,Number.MAX_SAFE_INTEGER)).length,0);
    assert.equal((await recentContextTurns(db,owner,other.id,Number.MAX_SAFE_INTEGER)).length,0);
    await complete(db,c.id,"Continúa","Claro. ¿Qué tarea quieres que continúe?");
    const afterClarification=await recentContextTurns(db,owner,c.id,Number.MAX_SAFE_INTEGER);
    assert.equal(JSON.parse(chatContext(afterClarification,"Sigue",true)).tarea_pendiente.usuario,query);
    await complete(db,c.id,"Consulta nueva","Resultado verificado");
    const afterDifferent=await recentContextTurns(db,owner,c.id,Number.MAX_SAFE_INTEGER);
    assert.equal(JSON.parse(chatContext(afterDifferent,"Continúa",true)).tarea_pendiente,undefined);
  } finally {close();}
});
test("una escritura interrumpida queda identificada pero no se acredita ni autoriza repetir",async()=>{
  const {db,close}=database();
  try{
    const c=await createConversation(db,owner), id=crypto.randomUUID();
    await beginTurn(db,owner,c.id,id,"Agenda cita ficticia");
    const claim=await claimChatStep(db,owner,c.id,id,0);
    await finishChatStep(db,owner,c.id,id,claim.token,null,true);
    const rows=await recentContextTurns(db,owner,c.id,Number.MAX_SAFE_INTEGER);
    const target=JSON.parse(chatContext(rows,"Retoma")).tarea_pendiente;
    assert.equal(target.estado,"interrupted");assert.equal(target.niza,"");
    const route=readFileSync(new URL("../app/api/niza/chat/route.ts",import.meta.url),"utf8");
    assert.match(route,/primero verifica su estado y solo actúa nuevamente con autorización nueva/);
    assert.match(route,/previous\[0\]\?\.status === "complete"/);
    assert.equal(await claimChatStep(db,owner,c.id,id,0),null);
  }finally{close();}
});
