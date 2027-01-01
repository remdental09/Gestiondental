import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { NIZA_CHAT_DDL } from "../app/niza-chat-history-schema.ts";
import { beginTurn, conversation, createConversation, deleteConversation, pageTurns } from "../app/niza-chat-history-db.ts";
import { audioMime, chatAudio, deleteConversationWithAudio, NIZA_CHAT_AUDIO_DDL, saveChatAudio, withChatAudio } from "../app/niza-chat-audio-db.ts";
import { chatTurnMessages } from "../components/use-niza-chat-history.ts";
import { byteRange } from "../lib/byte-range.ts";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

function setup() {
  const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
  assert.equal(read("drizzle/0091_niza_chat_audio.sql").trim(),NIZA_CHAT_AUDIO_DDL);
  for(const statement of [...NIZA_CHAT_DDL,NIZA_CHAT_AUDIO_DDL])sql.exec(statement);
  const db={prepare(query){let args=[];return{bind(...values){args=values;return this;},
    async first(){return sql.prepare(query).get(...args)??null;},async all(){return{results:sql.prepare(query).all(...args)};},
    async run(){return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}};}};}};
  const files=new Map(),bucket={async put(key,value){files.set(key,value);},async delete(keys){for(const key of [keys].flat())files.delete(key);}};
  return{db,sql,files,bucket};
}
const owner={space:"clinic-a",user:"doctor-a"},others=[{space:"clinic-a",user:"doctor-b"},{space:"clinic-b",user:"doctor-a"}];
const note={bytes:new Uint8Array(500),mime:"audio/mp4",durationMs:4200};

test("nota de voz: queda con su mensaje, no se duplica y solo la abre su dueño",async()=>{
  const {db,files,bucket}=setup(),c=await createConversation(db,owner),turn=crypto.randomUUID();
  assert.equal(await saveChatAudio(db,bucket,owner,c.id,turn,note),false,"sin mensaje no hay audio");
  await beginTurn(db,owner,c.id,turn,"Hola");
  for(const other of others){
    assert.equal(await saveChatAudio(db,bucket,other,c.id,turn,note),false);
  }
  assert.equal(files.size,0);
  assert.equal(await saveChatAudio(db,bucket,owner,c.id,turn,note),true);
  assert.equal(await saveChatAudio(db,bucket,owner,c.id,turn,note),true);
  await Promise.all([1,2].map(()=>saveChatAudio(db,bucket,owner,c.id,turn,note)));
  assert.equal(files.size,1);
  assert.equal((await chatAudio(db,owner,c.id,turn)).duration_ms,4200);
  for(const other of others)assert.equal(await chatAudio(db,other,c.id,turn),null);
  const {rows}=await pageTurns(db,owner,c.id,null),[message]=chatTurnMessages(await withChatAudio(db,owner,c.id,rows));
  assert.deepEqual(message.audio,{src:`/api/niza/chat/audio?id=${c.id}&turn=${turn}`,ms:4200});
  assert.equal((await withChatAudio(db,others[0],c.id,rows))[0].audio,undefined);
});
test("envíos simultáneos del mismo audio dejan un solo archivo",async()=>{
  const {db,files,bucket}=setup(),c=await createConversation(db,owner),turn=crypto.randomUUID();
  await beginTurn(db,owner,c.id,turn,"Hola");
  assert.deepEqual(await Promise.all([1,2,3].map(()=>saveChatAudio(db,bucket,owner,c.id,turn,note))),[true,true,true]);
  assert.equal(files.size,1);assert.ok(files.has((await chatAudio(db,owner,c.id,turn)).object_key));
});
test("al eliminar la conversación se borra el audio; si no se puede borrar, la conversación queda",async()=>{
  const {db,sql,files,bucket}=setup(),c=await createConversation(db,owner),turn=crypto.randomUUID();
  await beginTurn(db,owner,c.id,turn,"Hola");await saveChatAudio(db,bucket,owner,c.id,turn,note);
  assert.equal(await deleteConversationWithAudio(db,bucket,others[0],c.id),false);assert.equal(files.size,1,"otro usuario no borra");
  await assert.rejects(deleteConversationWithAudio(db,{async delete(){throw new Error("R2");}},owner,c.id));
  await assert.rejects(deleteConversationWithAudio(db,undefined,owner,c.id));
  assert.ok(await conversation(db,owner,c.id));
  assert.equal(await deleteConversationWithAudio(db,bucket,owner,c.id),true);
  assert.equal(files.size,0);assert.equal(sql.prepare("SELECT count(*) AS n FROM niza_chat_audio").get().n,0);
});
test("un audio que llega mientras se elimina la conversación también se borra",async()=>{
  const {db,files,bucket}=setup(),c=await createConversation(db,owner),[one,two]=[crypto.randomUUID(),crypto.randomUUID()];
  await beginTurn(db,owner,c.id,one,"Hola");await beginTurn(db,owner,c.id,two,"Otra");await saveChatAudio(db,bucket,owner,c.id,one,note);
  let late=true;
  const racing={...bucket,async delete(keys){await bucket.delete(keys);if(late){late=false;assert.equal(await saveChatAudio(db,bucket,owner,c.id,two,note),true);}}};
  assert.equal(await deleteConversationWithAudio(db,racing,owner,c.id),true);
  assert.equal(files.size,0);assert.equal(await conversation(db,owner,c.id),null);
});
test("si la conversación se elimina durante la subida, el archivo no queda suelto",async()=>{
  const {db,files,bucket}=setup(),c=await createConversation(db,owner),turn=crypto.randomUUID();
  await beginTurn(db,owner,c.id,turn,"Hola");
  const slow={...bucket,async put(key,value){await bucket.put(key,value);await deleteConversation(db,owner,c.id);}};
  assert.equal(await saveChatAudio(db,slow,owner,c.id,turn,note),false);
  assert.equal(files.size,0);
});
test("rangos para Safari y formatos admitidos",()=>{
  assert.equal(byteRange(null,100),null);
  assert.deepEqual(byteRange("bytes=0-1",100),{start:0,end:1});
  assert.deepEqual(byteRange("bytes=10-",100),{start:10,end:99});
  assert.deepEqual(byteRange("bytes=-10",100),{start:90,end:99});
  assert.deepEqual(byteRange("bytes=0-999",100),{start:0,end:99});
  assert.equal(byteRange("bytes=100-",100),"invalid");
  assert.equal(audioMime("audio/webm;codecs=opus"),"audio/webm");assert.equal(audioMime("text/html"),null);
});
