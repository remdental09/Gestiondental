import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAndroidDevice, LEGACY_NIZA_MODE_KEY, NIZA_MODE_KEY, NIZA_RELAUNCH_HIDDEN_MS, NIZA_VISIT_MODE_KEY, shouldRelaunchNiza, shouldShowNizaLauncher, startupNizaMode, storedNizaMode } from "../lib/install-app.ts";

const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const CAPSULA = ANDROID_CHROME + " SpeakDentApp/1";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");

test("Android se reconoce en Chrome y en la cápsula; iPhone y PC no", () => {
  assert.equal(isAndroidDevice(ANDROID_CHROME), true);
  assert.equal(isAndroidDevice(CAPSULA), true);
  assert.equal(isAndroidDevice(IPHONE), false);
  assert.equal(isAndroidDevice(PC), false);
});

test("Android parte en manos libres sin elección guardada, instalado o en el navegador", () => {
  assert.equal(startupNizaMode({ visit: null, stored: null, installed: false, android: true }), "manos");
  assert.equal(startupNizaMode({ visit: null, stored: null, installed: true, android: true }), "manos");
  assert.equal(startupNizaMode({ visit: null, stored: null, installed: false, android: false }), "pantalla", "PC sigue con pantalla");
});

test("«Ir a SpeakDent» deja con pantalla solo esta visita; la próxima apertura vuelve a manos libres", () => {
  assert.equal(startupNizaMode({ visit: "pantalla", stored: null, installed: true, android: true }), "pantalla", "misma visita");
  assert.equal(startupNizaMode({ visit: null, stored: null, installed: true, android: true }), "manos", "visita nueva");
  assert.match(panel, /chooseNizaMode\("pantalla", false\)/, "el botón «Ir a SpeakDent» no guarda la elección");
  assert.equal(NIZA_VISIT_MODE_KEY, "gd-niza-modo-visita");
});

test("el interruptor manual sí se recuerda", () => {
  assert.equal(startupNizaMode({ visit: null, stored: "pantalla", installed: true, android: true }), "pantalla");
  assert.equal(startupNizaMode({ visit: null, stored: "manos", installed: false, android: false }), "manos");
});

test("la «pantalla» guardada por la versión anterior no deja al teléfono pegado; su «manos» se respeta", () => {
  assert.notEqual(NIZA_MODE_KEY, LEGACY_NIZA_MODE_KEY);
  assert.equal(storedNizaMode(null, "pantalla"), null);
  assert.equal(storedNizaMode(null, "manos"), "manos");
  assert.equal(storedNizaMode("pantalla", "manos"), "pantalla", "la clave nueva manda");
  assert.equal(startupNizaMode({ visit: null, stored: storedNizaMode(null, "pantalla"), installed: true, android: true }), "manos");
});

test("en Android la pantalla de Niza sale al abrir y al volver de segundo plano", () => {
  const handsFreeHome = true; // Android aunque no esté instalada
  assert.equal(shouldShowNizaLauncher({ search: "", installed: handsFreeHome, shownThisVisit: false }), true);
  assert.equal(shouldRelaunchNiza({ installed: handsFreeHome, hiddenMs: NIZA_RELAUNCH_HIDDEN_MS, nizaOpen: false }), true);
  assert.match(panel, /const handsFreeHome = installed \|\| android;/);
  assert.match(panel, /shouldRelaunchNiza\(\{ installed: handsFreeHome && homeMode === "manos"/, "al volver vale lo guardado, no el «Ir a SpeakDent» de la visita");
});
