import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
const route=readFileSync(new URL('../app/api/live/session/route.ts',import.meta.url),'utf8');
test('el chat está en la pantalla manos libres existente y reutiliza su canal',()=>{
  assert.match(panel,/data-testid="niza-chat"/);
  assert.match(panel,/data-testid="niza-launcher"[\s\S]*?\{chatPanel\}/);
  assert.match(panel,/const text=chatText\.trim\(\), channel=channelRef\.current/);
  assert.match(panel,/type:"response\.item\.create"[\s\S]*?role:"user"[\s\S]*?type:"input_text",text/);
  assert.match(panel,/requestChatResponseRef\.current\(\)/);
  assert.match(panel,/requestChatResponseRef\.current = \(\) => \{ continuation\.request\(\); flushContinuation\(\); \}/);
});
test('chat silencioso no cambia el volumen general ni deja el micrófono abierto',()=>{
  assert.match(panel,/!chatOpenRef\.current && nizaMicOpen/);
  assert.match(panel,/remoteStreamRef\.current\?\.getAudioTracks\(\)\.forEach\(track => \{ track\.enabled = !open/);
  assert.match(panel,/track\.enabled = !chatOpenRef\.current/);
  assert.match(panel,/const wakeReady = !chatOpen &&/);
  assert.match(panel,/useNizaWake\(wakeDevice !== "none" && wakeListensHere\(wakePlace\) && wakeReady/);
});
test('el modo escrito no necesita el despertar por voz para conectar y conserva la protección de sesión',()=>{
  assert.match(panel,/chat: chatOpenRef\.current/);
  assert.match(route,/\.chat === true \? \{\} : \{ wake_policy: \{ type: "speech" \} \}/);
  assert.match(route,/reserveLive\(/);
  assert.match(panel,/if \(workingNow\(\)\)/);
  assert.match(panel,/if \(!responseBusyRef\.current && pendingOutputs===0\) completeChat/);
});
