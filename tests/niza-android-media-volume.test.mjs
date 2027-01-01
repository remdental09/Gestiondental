import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = p => readFileSync(new URL(p,import.meta.url),"utf8");
test("hands-free volume always controls Niza output only, including the Android capsule",()=>{
  const panel=read("../components/gpt-live-panel.tsx");
  const bar=read("../components/voice-volume-bar.tsx");
  assert.match(panel,/<VoiceVolumeBar percent=\{voicePercent\} onChange=\{\(value, dragging\) => \{ void changeVoiceVolume\("set", value, \{ dragging \}\)/);
  assert.doesNotMatch(panel,/MediaVolumeController|nativeMediaVolumeBridge|SpeakDentMediaVolume|mediaController|mediaPercent/);
  assert.doesNotMatch(bar,/media\??:|Volumen multimedia de Android|setStreamVolume/);
  assert.match(bar,/aria-label="Volumen de la voz de Niza"/);
  assert.match(bar,/no cambia el volumen del teléfono ni el micrófono/);
  const gain=read("../lib/live-voice-volume.ts");
  assert.doesNotMatch(gain,/getUserMedia|applyConstraints|setStreamVolume|SpeakDentMediaVolume|setMicEchoCancellation/);
});
test("new Android capsule does not expose a system volume setter to the web",()=>{
  const java=read("../android/app/src/main/java/cl/speakdent/niza/MainActivity.java");
  assert.doesNotMatch(java,/SpeakDentMediaVolume|setStreamVolume\(|installMediaVolumeBridge|addWebMessageListener/);
});
