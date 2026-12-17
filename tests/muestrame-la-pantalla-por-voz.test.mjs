import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { endsWithShowScreen, isShowScreenPhrase } from "../lib/live-show-phrase.ts";
import { LIVE_VIEW_INSTRUCTION } from "../lib/live-view.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("pedir ver la pantalla tal como está se reconoce completo", () => {
  for (const text of ["Muéstrame lo que estás viendo", "muéstrame la pantalla", "Niza, muéstrame lo que ves", "muéstrame la pantalla del software", "muéstrame lo que estás viendo centrado en la pantalla", "quiero ver la pantalla", "muéstrame lo que tienes en pantalla"])
    assert.equal(isShowScreenPhrase(text), true, text);
  assert.equal(endsWithShowScreen("Ya terminé. Muéstrame la pantalla"), true);
});

test("lo que nombra otra cosa o es ambiguo lo sigue resolviendo Niza", () => {
  for (const text of ["muéstrame la radiografía", "muéstrame eso", "muéstramelo en pantalla", "muéstrame la evolución de Pérez", "muéstrame la pantalla de presupuestos", "muéstrame la ficha", "abre la pantalla de agenda", "vuelve al micrófono", "pasa a la agenda"])
    assert.equal(endsWithShowScreen(text), false, text);
});

test("el panel la ejecuta solo: retira la pantalla del micrófono y centra lo abierto", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /else if \(phrase\) \{ mobileDisplayRequestRef\.current=explicitMobileDisplay\(phrase\); if \(endsWithShowScreen\(phrase\)\) void showScreenByVoiceRef\.current\(\)/);
  assert.match(panel, /else \{ mobileDisplayRequestRef\.current=explicitMobileDisplay\(text\); if \(endsWithShowScreen\(text\)\) void showScreenByVoiceRef\.current\(\)/);
  const fn = panel.slice(panel.indexOf("const showScreenByVoice = async () =>"), panel.indexOf("const showScreenByVoiceRef"));
  assert.match(fn, /if \(!floating \|\| !launcherRef\.current \|\| draftRef\.current/);
  assert.match(fn, /setLauncher\(false\);\s*await settle\(\);/);
  assert.match(fn, /current\?\.patientId && !activePanelVisible\(\)/);
  assert.match(fn, /bringPointIntoView\(\{ kind: "patient", patientId: current\.patientId, tab: current\.tab \?\? "" \}\)/);
});

test("la regla de Niza no gasta una vuelta en get_screen_state y muestra de una vez", () => {
  assert.doesNotMatch(LIVE_VIEW_INSTRUCTION, /confirma que quedó bien con get_screen_state/);
  assert.match(LIVE_VIEW_INSTRUCTION, /no llames get_screen_state aparte\) y enseguida show_app/);
  assert.match(LIVE_VIEW_INSTRUCTION, /Si solo pide ver la pantalla o «lo que estás viendo», llama show_app de una vez, sin abrir nada/);
});
