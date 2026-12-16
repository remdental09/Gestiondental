import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {MediaVolumeController, nativeMediaVolumeBridge} from "../lib/android-media-volume.ts";
const read = p => readFileSync(new URL(p,import.meta.url),"utf8");
test("native bridge reads effective volume and coalesces rapid slider changes",()=>{
  const sent=[],updates=[],errors=[];
  const bridge={onmessage:null,postMessage: s=>sent.push(JSON.parse(s))};
  const c=new MediaVolumeController(bridge,v=>updates.push(v),()=>errors.push(true));
  const reply=(id,percent,ok=true)=>bridge.onmessage({data:JSON.stringify({id,percent,ok})});
  c.refresh(); c.set(20); c.set(80); c.refresh();
  assert.equal(sent.length,1); reply(sent[0].id,40);
  assert.equal(sent.length,2);assert.equal(sent[1].percent,80);
  reply(sent[0].id,2);reply(sent[1].id,79);
  assert.deepEqual(updates,[40,79]);c.refresh();reply(sent[2].id,60);
  assert.deepEqual(updates,[40,79,60]);c.set(100);reply(sent[3].id,60,false);
  assert.deepEqual(errors,[true]);c.close();assert.equal(bridge.onmessage,null);
});
test("browser does not claim native control",()=>assert.equal(nativeMediaVolumeBridge(),null));
test("Android only exposes the multimedia volume of the exact trusted origin and main frame",()=>{
  const java=read("../android/app/src/main/java/cl/speakdent/niza/MainActivity.java");
  assert.match(java,/Collections\.singleton\("https:\/\/" \+ HOST\)/);
  assert.match(java,/if \(!isMainFrame/);
  assert.match(java,/setStreamVolume\(AudioManager\.STREAM_MUSIC, index, 0\)/);
  assert.match(java,/getStreamVolume\(AudioManager\.STREAM_MUSIC\)/);
  assert.doesNotMatch(java,/\.addJavascriptInterface\(/);
  const panel=read("../components/gpt-live-panel.tsx");
  assert.match(panel,/media=\{mediaPercent !== null\}/);
});
