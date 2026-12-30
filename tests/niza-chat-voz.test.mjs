import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const voice=read("components/niza-chat-voice.tsx"),panel=read("components/gpt-live-panel.tsx");

// El recorrido completo está en scripts/test-niza-chat-voz-browser.mjs.
test("chat por voz: usa el dictado, no la conversación en vivo",()=>{
  assert.match(voice,/createAudioTranscription\(\)/);
  assert.doesNotMatch(voice,/startSession|api\/live/);
});
test("chat por voz: solo el botón Enviar manda el mensaje; cualquier otro cierre lo deja en la caja",()=>{
  assert.equal(voice.match(/finish\(true\)/g)?.length,1);
  assert.match(voice,/finish\(true\)\}[^>]*niza-chat-voice-send/);
  assert.match(voice,/heard\.current = ""; audio\.current = null; send\.current = false/);
  assert.match(voice,/now = send\.current && written === startedWith\.current;/);
});
test("chat por voz: pasa por el mismo envío que lo escrito y descarta al cambiar de conversación",()=>{
  assert.match(panel,/else if \(send \|\| text\.length>4000\) submitChat\(text\);/);
  assert.match(panel,/<NizaChatVoice draft=\{chatText\} conversation=\{archive\.selected\}/);
  assert.match(voice,/active\.abort\(\);[\s\S]{0,140}\}, \[conversation\]\)/);
});
